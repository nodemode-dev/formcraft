import asyncio
import time

from app.services import agents

RENAME = {"id": "p", "name": "New"}
REPLACE = {"id": "p", "doc": {}}


def test_replacing_a_document_has_its_own_approval_key():
    assert agents.approval_key("projects_update", RENAME) != agents.approval_key("projects_update", REPLACE)
    assert agents.approval_key("projects_update", {"id": "p", "coverId": None}) == agents.approval_key("projects_update", RENAME)


def test_a_remembered_rename_does_not_cover_replacing_the_document(data_dir):
    agents.remember("client", agents.approval_key("projects_update", RENAME))
    assert agents.remembered("client", agents.approval_key("projects_update", RENAME))
    assert not agents.remembered("client", agents.approval_key("projects_update", REPLACE))


def test_approval_to_replace_a_document_is_never_remembered(data_dir):
    key = agents.approval_key("projects_update", REPLACE)
    agents.remember("client", key)
    assert not agents.remembered("client", key)
    assert all(key not in c["remembered"] for c in agents.public_state()["clients"])


def test_a_stored_replace_entry_is_not_honoured(data_dir):
    key = agents.approval_key("projects_update", REPLACE)
    state = agents._load()
    agents._save({**state, "remembered": {"client": [key]}})
    assert not agents.remembered("client", key)


def _asked(args: dict) -> tuple[dict, bool]:
    async def run():
        bridge = agents.Bridge()
        bridge.until = time.monotonic() + 60
        task = asyncio.create_task(bridge.ask("client", "projects_update", args, None))
        while not bridge.queue:
            await asyncio.sleep(0)
        item = bridge.queue.popleft()
        bridge.decide(item["id"], True, True)
        await task
        return item

    item = asyncio.run(run())
    return item, agents.remembered("client", agents.approval_key("projects_update", args))


def test_the_window_is_told_a_document_replacement_cannot_be_remembered(data_dir):
    item, kept = _asked(REPLACE)
    assert item["rememberable"] is False
    assert not kept


def test_an_ordinary_update_can_still_be_remembered(data_dir):
    item, kept = _asked(RENAME)
    assert item["rememberable"] is True
    assert kept
