import asyncio
from collections import deque

import pytest

from app.core import config
from app.services import agents, mcp_protocol as mp, mcp_tools, settings

TOOL = {"name": "echo", "description": "d", "inputSchema": {"type": "object"}, "annotations": {"readOnlyHint": True}}
MODERN_META = {mp.PV: mp.MODERN, mp.CC: {}}


def run(msg, ctx=None):
    return asyncio.run(mp.handle(msg, ctx or mp.Ctx()))


def req(method, params=None, rid=1):
    msg = {"jsonrpc": "2.0", "id": rid, "method": method}
    if params is not None:
        msg["params"] = params
    return msg


@pytest.fixture
def engine(monkeypatch):
    state = {"allowed": True, "policy": "allow", "risky": False, "remembered": False, "asked": [], "run": None, "prechecked": []}

    async def fake_run(name, args, ctx):
        if state["run"] is not None:
            return state["run"](name, args)
        return {"text": f"ran {name}", "structured": {"args": args}}

    async def fake_precheck(name, args, ctx=None):
        state["prechecked"].append(name)

    async def fake_ask(client, tool, args, cost, ctx=None):
        state["asked"].append((client, tool))

    monkeypatch.setattr(settings, "agents_allowed", lambda: state["allowed"])
    monkeypatch.setattr(mcp_tools, "get", lambda name: TOOL if name == "echo" else None)
    monkeypatch.setattr(mcp_tools, "run", fake_run)
    monkeypatch.setattr(mcp_tools, "precheck", fake_precheck)
    monkeypatch.setattr(mcp_tools, "is_risky", lambda name, args: state["risky"])
    monkeypatch.setattr(mcp_tools, "approval_cost", lambda name, args: None)
    monkeypatch.setattr(agents, "window_tool", lambda name: None)
    monkeypatch.setattr(agents, "touch_client", lambda name: None)
    monkeypatch.setattr(agents, "policy_for", lambda client: state["policy"])
    monkeypatch.setattr(agents, "remembered", lambda client, key: state["remembered"])
    monkeypatch.setattr(agents, "approval_key", lambda tool, args: tool)
    monkeypatch.setattr(agents, "ask", fake_ask)
    monkeypatch.setattr(agents.activity, "items", deque(maxlen=10))
    return state


def test_a_non_object_message_is_an_invalid_request():
    out = run([1, 2])
    assert out["id"] is None
    assert out["error"]["code"] == mp.INVALID_REQUEST


def test_a_message_without_jsonrpc_2_is_refused_but_stray_responses_are_ignored():
    assert run({"id": 1, "method": "ping"})["error"]["code"] == mp.INVALID_REQUEST
    assert run({"jsonrpc": "1.0", "id": 4, "method": "ping"})["id"] == 4
    assert run({"jsonrpc": "2.0", "id": 1, "result": {}}) is None
    assert run({"jsonrpc": "2.0", "id": 1, "error": {"code": 1}}) is None


def test_notifications_get_no_reply():
    assert run({"jsonrpc": "2.0", "method": "notifications/initialized"}) is None


@pytest.mark.parametrize("rid", [True, 1.5, None, [1], {"a": 1}])
def test_ids_must_be_strings_or_integers(rid):
    out = run(req("ping", rid=rid))
    assert out["error"]["code"] == mp.INVALID_REQUEST
    assert out["id"] is None


def test_string_and_integer_ids_are_echoed():
    assert run(req("ping", rid="abc")) == {"jsonrpc": "2.0", "id": "abc", "result": {}}
    assert run(req("ping", rid=0))["id"] == 0


def test_params_must_be_an_object():
    out = run(req("ping", params=[1]))
    assert out["error"]["code"] == mp.INVALID_PARAMS


def test_initialize_answers_the_legacy_version_and_names_the_client():
    ctx = mp.Ctx()
    out = run(req("initialize", {"protocolVersion": "1999-01-01", "clientInfo": {"name": "  " + "c" * 150 + " "}}), ctx)
    result = out["result"]
    assert result["protocolVersion"] == mp.LEGACY
    assert result["serverInfo"] == {"name": "formcraft", "title": "FormCraft", "version": config.VERSION}
    assert ctx.client == "c" * 100


def test_initialize_ignores_a_blank_client_name():
    ctx = mp.Ctx()
    run(req("initialize", {"clientInfo": {"name": "   "}}), ctx)
    assert ctx.client == mp.UNKNOWN_CLIENT


def test_discover_lists_both_versions_and_server_info():
    result = run(req("server/discover"))["result"]
    assert result["supportedVersions"] == [mp.MODERN, mp.LEGACY]
    assert result["_meta"][mp.SI]["version"] == config.VERSION
    assert result["resultType"] == "complete"


def test_an_unsupported_protocol_version_is_refused_with_the_supported_list():
    out = run(req("ping", {"_meta": {mp.PV: "2001-01-01"}}))
    assert out["error"]["code"] == mp.UNSUPPORTED_VERSION
    assert out["error"]["data"] == {"supported": [mp.MODERN, mp.LEGACY], "requested": "2001-01-01"}


def test_the_modern_version_needs_client_capabilities():
    out = run(req("ping", {"_meta": {mp.PV: mp.MODERN}}))
    assert out["error"]["code"] == mp.INVALID_PARAMS
    assert run(req("ping", {"_meta": MODERN_META}))["result"] == {}


def test_client_info_in_meta_names_the_client():
    ctx = mp.Ctx()
    run(req("ping", {"_meta": {**MODERN_META, mp.CI: {"name": " agent-x "}}}), ctx)
    assert ctx.client == "agent-x"


def test_unknown_methods_are_reported_with_a_trimmed_name():
    out = run(req("x" * 200))
    assert out["error"]["code"] == mp.NO_METHOD
    assert len(out["error"]["message"]) < 120


def test_tools_list_is_wrapped_and_cached_only_for_the_modern_version(monkeypatch):
    monkeypatch.setattr(mp, "all_tools", lambda: [TOOL])
    legacy = run(req("tools/list"))["result"]
    modern = run(req("tools/list", {"_meta": MODERN_META}))["result"]
    assert legacy == {"tools": [TOOL]}
    assert modern == {"resultType": "complete", "tools": [TOOL], "ttlMs": 5000, "cacheScope": "private"}


def test_tool_listing_hides_the_internal_studio_flag():
    assert mp._listing([{"name": "a", "studio": True, "x": 1}]) == [{"name": "a", "x": 1}]


def test_tools_call_runs_the_tool_and_logs_activity(engine):
    out = run(req("tools/call", {"name": "echo", "arguments": {"a": 1}}), mp.Ctx(client="bot"))
    result = out["result"]
    assert result["isError"] is False
    assert result["content"] == [{"type": "text", "text": "ran echo"}]
    assert result["structuredContent"] == {"args": {"a": 1}}
    assert engine["prechecked"] == ["echo"]
    assert [(i["client"], i["tool"], i["status"]) for i in agents.activity.items] == [("bot", "echo", "ok")]


def test_tools_call_without_text_dumps_the_structured_result(engine):
    engine["run"] = lambda name, args: {"structured": {"k": "v"}}
    assert run(req("tools/call", {"name": "echo"}))["result"]["content"][0]["text"] == '{"k":"v"}'


def test_tools_call_validates_name_and_arguments(engine):
    assert run(req("tools/call", {"arguments": {}}))["error"]["code"] == mp.INVALID_PARAMS
    assert run(req("tools/call", {"name": "echo", "arguments": [1]}))["error"]["code"] == mp.INVALID_PARAMS
    assert run(req("tools/call", {"name": "missing"}))["error"]["code"] == mp.INVALID_PARAMS


def test_tools_call_refuses_while_agents_are_off(engine):
    engine["allowed"] = False
    result = run(req("tools/call", {"name": "echo"}))["result"]
    assert result["isError"] is True
    assert result["structuredContent"]["error"]["code"] == "agents_off"
    assert engine["prechecked"] == []
    assert agents.activity.items[-1]["status"] == "refused"


def test_tools_call_reports_schema_problems_as_tool_errors(engine, monkeypatch):
    monkeypatch.setattr(mcp_tools, "validate", lambda schema, args: "arguments.a must be a string")
    result = run(req("tools/call", {"name": "echo", "arguments": {"a": 1}}))["result"]
    assert result["structuredContent"]["error"] == {"code": "invalid_arguments", "message": "arguments.a must be a string"}


def test_a_denied_client_is_refused(engine):
    engine["policy"] = "deny"
    result = run(req("tools/call", {"name": "echo"}), mp.Ctx(client="evil"))["result"]
    assert result["structuredContent"]["error"]["code"] == "client_denied"
    assert agents.activity.items[-1]["status"] == "denied"


def test_risky_calls_ask_the_owner_unless_remembered(engine):
    engine["risky"] = True
    run(req("tools/call", {"name": "echo"}), mp.Ctx(client="bot"))
    assert engine["asked"] == [("bot", "echo")]
    engine["remembered"] = True
    run(req("tools/call", {"name": "echo"}), mp.Ctx(client="bot"))
    assert len(engine["asked"]) == 1


def test_ask_policy_skips_approval_for_read_only_tools(engine):
    engine["policy"] = "ask"
    run(req("tools/call", {"name": "echo"}))
    assert engine["asked"] == []


def test_tool_failures_become_error_results(engine):
    class Coded(Exception):
        code = "not_found"
        message = "No such item."

    def boom(name, args):
        raise Coded()

    engine["run"] = boom
    result = run(req("tools/call", {"name": "echo"}))["result"]
    assert result["structuredContent"]["error"] == {"code": "not_found", "message": "No such item."}

    def crash(name, args):
        raise RuntimeError("secret detail")

    engine["run"] = crash
    result = run(req("tools/call", {"name": "echo"}))["result"]
    assert result["structuredContent"]["error"]["code"] == "internal_error"
    assert "secret detail" not in result["content"][0]["text"]
    assert agents.activity.items[-1]["status"] == "error"


def test_long_tool_text_is_truncated():
    assert mp._cap("abc", 5) == "abc"
    assert mp._cap("abcdefgh", 5) == "abcde...[truncated]"


def test_text_result_carries_images_and_the_modern_marker():
    result = mp.text_result(True, "hi", images=[{"base64": "QQ==", "mime": "image/png"}])
    assert result["resultType"] == "complete"
    assert result["content"][1] == {"type": "image", "data": "QQ==", "mimeType": "image/png"}
    assert "structuredContent" not in result


def test_fail_includes_data_only_when_given():
    assert "data" not in mp.fail(1, -1, "m")["error"]
    assert mp.fail(1, -1, "m", {"x": 1})["error"]["data"] == {"x": 1}


def test_reading_resources_while_agents_are_off_is_refused(engine):
    engine["allowed"] = False
    out = run(req("resources/read", {"uri": "formcraft://x"}))
    assert out["error"]["code"] == mp.AGENTS_OFF_RPC


def test_reading_a_resource_needs_a_text_uri(engine):
    assert run(req("resources/read", {"uri": 5}))["error"]["code"] == mp.INVALID_PARAMS


def test_an_unknown_prompt_is_refused(monkeypatch):
    monkeypatch.setattr(mcp_tools, "prompt_get", lambda name, args: None)
    assert run(req("prompts/get", {"name": "nope"}))["error"]["code"] == mp.INVALID_PARAMS


def test_unexpected_method_errors_do_not_leak_details(monkeypatch):
    def broken():
        raise RuntimeError("secret detail")

    monkeypatch.setattr(mp, "all_tools", broken)
    out = run(req("tools/list"))
    assert out["error"]["code"] == mp.INTERNAL
    assert "secret" not in out["error"]["message"]


def test_progress_is_sent_only_with_a_token_and_an_emitter():
    sent = []

    async def emit(msg):
        sent.append(msg)

    async def main():
        ctx = mp.Ctx(emit=emit)
        await ctx.progress(1, 2, "half")
        ctx.token = "t1"
        await ctx.progress(1, 2, "half")
        await ctx.progress(3, None, "more")

    asyncio.run(main())
    assert [m["params"] for m in sent] == [
        {"progressToken": "t1", "progress": 1, "message": "half", "total": 2},
        {"progressToken": "t1", "progress": 3, "message": "more"},
    ]


def test_ctx_reports_cancellation_from_its_event():
    import threading

    flag = threading.Event()
    ctx = mp.Ctx(client="", cancel=flag)
    assert ctx.client == mp.UNKNOWN_CLIENT
    assert ctx.cancelled is False
    flag.set()
    assert ctx.cancelled is True
    assert mp.Ctx().cancelled is False


def test_tools_call_takes_the_progress_token_from_meta(engine):
    ctx = mp.Ctx()
    run(req("tools/call", {"name": "echo", "_meta": {"progressToken": 7}}), ctx)
    assert ctx.token == 7
