import pytest

from app.services import mcp_tools

ALWAYS_ASK = [
    ("projects_delete", {"id": "p"}),
    ("library_delete", {"ids": ["m"]}),
    ("characters_delete", {"id": "c"}),
    ("folders_delete", {"id": "f"}),
    ("tags_delete", {"name": "t"}),
    ("projects_update", {"id": "p", "doc": {}}),
]

NO_ASK = [
    ("projects_update", {"id": "p", "name": "New"}),
    ("projects_update", {"id": "p", "coverId": None}),
    ("characters_update", {"id": "c", "name": "New"}),
    ("folders_update", {"id": "f", "name": "New"}),
    ("tags_rename", {"name": "t", "newName": "u"}),
]


@pytest.mark.parametrize(("name", "args"), ALWAYS_ASK)
def test_calls_that_cannot_be_undone_ask_the_owner_whatever_the_policy(name, args):
    assert mcp_tools.is_risky(name, args)


@pytest.mark.parametrize(("name", "args"), NO_ASK)
def test_renames_and_covers_follow_the_client_policy(name, args):
    assert not mcp_tools.is_risky(name, args)


@pytest.mark.parametrize("name", sorted({n for n, _ in ALWAYS_ASK}))
def test_tools_that_ask_say_so_in_their_description(name):
    assert "approve" in mcp_tools.get(name)["description"]
