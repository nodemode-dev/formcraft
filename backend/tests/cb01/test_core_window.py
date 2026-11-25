import base64
import hashlib
import os

from fastapi.testclient import TestClient
from starlette.applications import Starlette

from app.core import window


def sha(text: str) -> str:
    return "'sha256-" + base64.b64encode(hashlib.sha256(text.encode()).digest()).decode() + "'"


def directive(policy: str, name: str) -> str:
    return next(part for part in policy.split("; ") if part.split(" ")[0] == name)


def test_an_inline_script_is_allowed_by_its_hash():
    policy = window.policy("<html><script>run()</script></html>")
    assert sha("run()") in directive(policy, "script-src")


def test_a_script_loaded_from_a_file_adds_no_hash():
    policy = window.policy('<script type="module" src="/app.js">ignored()</script>')
    assert directive(policy, "script-src") == "script-src 'self' 'wasm-unsafe-eval'"


def test_an_attribute_merely_ending_in_src_does_not_count_as_a_source():
    policy = window.policy('<script data-xsrc="a">go()</script>')
    assert sha("go()") in directive(policy, "script-src")


def test_empty_scripts_and_styles_add_no_hash():
    policy = window.policy("<script>  </script><style>\n</style>")
    assert directive(policy, "script-src") == "script-src 'self' 'wasm-unsafe-eval'"
    assert directive(policy, "style-src") == "style-src 'self' 'unsafe-inline'"


def test_the_same_inline_script_twice_is_listed_once():
    policy = window.policy("<script>a()</script><SCRIPT>a()</SCRIPT >")
    assert directive(policy, "script-src").count(sha("a()")) == 1


def test_the_terminal_style_elements_are_allowed_while_inline_scripts_still_need_their_hash():
    policy = window.policy("<style>a{}</style><script>boot()</script>")
    assert "'unsafe-inline'" in directive(policy, "style-src")
    assert "'unsafe-inline'" not in directive(policy, "script-src")
    assert sha("boot()") in directive(policy, "script-src")
    assert "'unsafe-eval'" not in policy


def test_windows_line_endings_hash_like_unix_ones():
    assert window.policy("<script>a()\r\nb()</script>") == window.policy("<script>a()\nb()</script>")


def test_style_elements_added_at_run_time_are_allowed_and_nothing_is_framed_or_posted():
    policy = window.policy("<style>body{color:red}</style>")
    assert directive(policy, "style-src") == "style-src 'self' 'unsafe-inline'"
    assert sha("body{color:red}") not in policy
    assert "frame-ancestors 'none'" in policy
    assert "object-src 'none'" in policy
    assert "form-action 'none'" in policy


def test_policy_for_rereads_a_file_after_it_changes(tmp_path):
    page = tmp_path / "index.html"
    page.write_text("<script>one()</script>", encoding="utf-8")
    first = window.policy_for(str(page))
    assert sha("one()") in first
    page.write_text("<script>second()</script>", encoding="utf-8")
    stat = os.stat(page)
    os.utime(page, ns=(stat.st_atime_ns, stat.st_mtime_ns + 5_000_000_000))
    second = window.policy_for(str(page))
    assert sha("second()") in second
    assert sha("one()") not in second


def test_served_pages_carry_the_policy_and_other_files_do_not(tmp_path):
    (tmp_path / "index.html").write_text("<script>boot()</script>", encoding="utf-8")
    (tmp_path / "app.css").write_text("body{}", encoding="utf-8")
    app = Starlette()
    app.mount("/", window.WindowFiles(directory=str(tmp_path), html=True), name="frontend")
    client = TestClient(app)
    page = client.get("/")
    assert page.status_code == 200
    assert sha("boot()") in page.headers["content-security-policy"]
    sheet = client.get("/app.css")
    assert sheet.status_code == 200
    assert "content-security-policy" not in sheet.headers
