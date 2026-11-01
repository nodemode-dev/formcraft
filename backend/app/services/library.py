from __future__ import annotations

import json
import re
import unicodedata
import uuid

from app.core import db
from app.core.errors import ApiError
from app.services import events, media

MAX_FOLDER_NAME = 120
MAX_TAG = 40
MAX_TAGS_PER_ITEM = 50
MAX_IDS = 20000
RECENT = 4
HEX_COLOR = re.compile(r"#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})")
SLUG_COLOR = re.compile(r"[a-z][a-z0-9-]{0,23}")
HISTORY_MAX = 200


def _new_id(prefix: str) -> str:
    return prefix + uuid.uuid4().hex[:16]


def _marks(count: int) -> str:
    return ", ".join("?" for _ in range(count))


def _clean_text(raw: str) -> str:
    return " ".join("".join(ch for ch in raw if unicodedata.category(ch) != "Cc" or ch.isspace()).split())


def folder_row(folder_id: str):
    row = db.one("SELECT * FROM folders WHERE id = ?", (folder_id,))
    if row is None:
        raise ApiError(404, "folder_not_found", "No folder with that id.")
    return row


def folder_exists(folder_id: str) -> bool:
    return db.one("SELECT 1 FROM folders WHERE id = ?", (folder_id,)) is not None


def _folder_name(raw: str) -> str:
    name = _clean_text(raw)
    if not name:
        raise ApiError(400, "invalid_name", "A folder needs a name.")
    if len(name) > MAX_FOLDER_NAME:
        raise ApiError(400, "invalid_name", f"Folder names can be up to {MAX_FOLDER_NAME} characters.")
    return name


def _folder_color(raw: str | None) -> str | None:
    if raw is None:
        return None
    color = raw.strip().lower()
    if not (HEX_COLOR.fullmatch(color) or SLUG_COLOR.fullmatch(color)):
        raise ApiError(400, "invalid_color", "A folder colour is a hex code such as #3a86ff or a short colour name.")
    return color


def _next_sort(parent_id: str | None) -> int:
    row = db.one("SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM folders WHERE parent_id IS ?", (parent_id,))
    return row["n"]


def _present_folders(rows) -> list[dict]:
    ids = [row["id"] for row in rows]
    counts: dict[str, int] = {}
    recent: dict[str, list[str]] = {}
    for start in range(0, len(ids), media.IN_CHUNK):
        chunk = tuple(ids[start : start + media.IN_CHUNK])
        marks = _marks(len(chunk))
        for found in db.many(f"SELECT folder_id, COUNT(*) AS n FROM media_folders WHERE folder_id IN ({marks}) GROUP BY folder_id", chunk):
            counts[found["folder_id"]] = found["n"]
        for found in db.many(
            f"SELECT mf.folder_id, COUNT(*) AS n FROM media m CROSS JOIN media_folders mf ON mf.media_id = m.id WHERE m.hidden = 1 AND mf.folder_id IN ({marks}) GROUP BY mf.folder_id",
            chunk,
        ):
            counts[found["folder_id"]] -= found["n"]
        for folder_id in chunk:
            if counts.get(folder_id):
                recent[folder_id] = [
                    found["media_id"]
                    for found in db.many(
                        "SELECT mf.media_id FROM media_folders mf JOIN media m ON m.id = mf.media_id "
                        "WHERE mf.folder_id = ? AND m.hidden = 0 ORDER BY mf.added_at DESC, m.rowid DESC LIMIT ?",
                        (folder_id, RECENT),
                    )
                ]
    return [
        {
            "id": row["id"],
            "parentId": row["parent_id"],
            "name": row["name"],
            "color": row["color"],
            "starred": bool(row["starred"]),
            "coverId": row["cover_media_id"],
            "count": counts.get(row["id"], 0),
            "recent": recent.get(row["id"], []),
            "createdAt": row["created_at"],
            "updatedAt": row["updated_at"],
        }
        for row in rows
    ]


def list_folders() -> list[dict]:
    return _present_folders(db.many("SELECT * FROM folders ORDER BY sort, created_at, rowid"))


def get_folder(folder_id: str) -> dict:
    return _present_folders([folder_row(folder_id)])[0]


def create_folder(name: str, parent_id: str | None, color: str | None) -> dict:
    clean, tint = _folder_name(name), _folder_color(color)
    if parent_id is not None:
        folder_row(parent_id)
    folder_id, now = _new_id("fld_"), db.now_iso()
    db.run(
        "INSERT INTO folders (id, parent_id, name, color, starred, cover_media_id, sort, created_at, updated_at) VALUES (?, ?, ?, ?, 0, NULL, ?, ?, ?)",
        (folder_id, parent_id, clean, tint, _next_sort(parent_id), now, now),
    )
    events.collection("folder", "added", folder_id)
    return get_folder(folder_id)


def _guard_parent(folder_id: str, parent_id: str) -> None:
    seen: set[str] = set()
    current: str | None = parent_id
    while current is not None and current not in seen:
        if current == folder_id:
            raise ApiError(400, "folder_cycle", "A folder cannot be placed inside itself or one of its own subfolders.")
        seen.add(current)
        step = folder_row(current)
        current = step["parent_id"]


def update_folder(folder_id: str, fields: dict) -> dict:
    row = folder_row(folder_id)
    sets: dict[str, object] = {}
    if "name" in fields:
        sets["name"] = _folder_name(fields["name"])
    if "color" in fields:
        sets["color"] = _folder_color(fields["color"])
    if "starred" in fields:
        sets["starred"] = int(fields["starred"])
    if "parentId" in fields:
        parent_id = fields["parentId"]
        if parent_id is not None:
            folder_row(parent_id)
            _guard_parent(folder_id, parent_id)
        if parent_id != row["parent_id"]:
            sets["parent_id"] = parent_id
            sets["sort"] = _next_sort(parent_id)
    if "coverId" in fields:
        cover_id = fields["coverId"]
        if cover_id is not None and media.live_row(cover_id) is None:
            raise ApiError(404, "media_not_found", "The cover item is not in the library.")
        sets["cover_media_id"] = cover_id
    sets = {column: value for column, value in sets.items() if row[column] != value}
    if sets:
        sets["updated_at"] = db.now_iso()
        db.run(f"UPDATE folders SET {', '.join(f'{column} = ?' for column in sets)} WHERE id = ?", (*sets.values(), folder_id))
        events.collection("folder", "changed", folder_id)
    return get_folder(folder_id)


def delete_folder(folder_id: str) -> None:
    folder_row(folder_id)
    now = db.now_iso()
    with db.tx() as c:
        members = [r["media_id"] for r in c.execute("SELECT media_id FROM media_folders WHERE folder_id = ?", (folder_id,))]
        children = [r["id"] for r in c.execute("SELECT id FROM folders WHERE parent_id = ?", (folder_id,))]
        c.execute("DELETE FROM media_folders WHERE folder_id = ?", (folder_id,))
        c.execute("UPDATE folders SET parent_id = NULL, updated_at = ? WHERE parent_id = ?", (now, folder_id))
        c.execute("DELETE FROM folders WHERE id = ?", (folder_id,))
    events.collection("folder", "removed", folder_id)
    for child in children:
        events.collection("folder", "changed", child)
    media.announce_changed(members)


def _live_ids(ids: list[str]) -> set[str]:
    found: set[str] = set()
    for start in range(0, len(ids), media.IN_CHUNK):
        chunk = tuple(ids[start : start + media.IN_CHUNK])
        found.update(r["id"] for r in db.many(f"SELECT id FROM media WHERE deleted_at IS NULL AND id IN ({_marks(len(chunk))})", chunk))
    return found


def _ids(raw: list[str]) -> list[str]:
    ids = list(dict.fromkeys(item.strip() for item in raw if isinstance(item, str) and item.strip()))
    if len(ids) > MAX_IDS:
        raise ApiError(400, "invalid_request", f"Send at most {MAX_IDS} items at a time.")
    return ids


def change_folder_items(folder_id: str, add: list[str], remove: list[str], move_from: str | None) -> dict:
    folder_row(folder_id)
    if move_from:
        folder_row(move_from)
    adding, removing = _ids(add), _ids(remove)
    if len(_live_ids(adding)) != len(adding):
        raise ApiError(404, "media_not_found", "Some of those items are no longer in the library.")
    now = db.now_iso()
    with db.tx() as c:
        if move_from and move_from != folder_id:
            c.executemany("DELETE FROM media_folders WHERE media_id = ? AND folder_id = ?", [(media_id, move_from) for media_id in adding])
        c.executemany("DELETE FROM media_folders WHERE media_id = ? AND folder_id = ?", [(media_id, folder_id) for media_id in removing])
        c.executemany(
            "INSERT OR IGNORE INTO media_folders (media_id, folder_id, added_at) SELECT id, ?, ? FROM media WHERE id = ? AND deleted_at IS NULL",
            [(folder_id, now, media_id) for media_id in adding],
        )
        c.execute("UPDATE folders SET updated_at = ? WHERE id = ?", (now, folder_id))
    events.collection("folder", "changed", folder_id)
    if move_from and move_from != folder_id:
        events.collection("folder", "changed", move_from)
    media.announce_changed(list(dict.fromkeys([*adding, *removing])))
    return get_folder(folder_id)


def tag_key(name: str) -> str:
    return unicodedata.normalize("NFC", name).casefold()


def clean_tag(raw: str) -> str:
    return _clean_text(unicodedata.normalize("NFC", raw))


def _split_tags(raw: list[str]) -> list[str]:
    seen: set[str] = set()
    names: list[str] = []
    for entry in raw:
        for piece in str(entry).split(","):
            name = clean_tag(piece)
            if not name:
                continue
            if len(name) > MAX_TAG:
                raise ApiError(400, "invalid_tag", f"A tag can be up to {MAX_TAG} characters.")
            key = tag_key(name)
            if key not in seen:
                seen.add(key)
                names.append(name)
    return names


def _known_tags(c=None) -> dict[str, dict]:
    rows = c.execute("SELECT id, name FROM tags").fetchall() if c is not None else db.many("SELECT id, name FROM tags")
    return {tag_key(row["name"]): {"id": row["id"], "name": row["name"]} for row in rows}


def tag_id(name: str) -> str | None:
    found = _known_tags().get(tag_key(clean_tag(name)))
    return found["id"] if found else None


def _tag_events(names) -> None:
    for name in dict.fromkeys(names):
        events.collection("tag", "changed", name)


def _prune_tags(c) -> None:
    c.execute("DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM media_tags)")


def set_tags(media_id: str, names: list[str]) -> dict:
    if media.live_row(media_id) is None:
        raise ApiError(404, "media_not_found", "No library item with that id.")
    wanted = _split_tags(names)
    if len(wanted) > MAX_TAGS_PER_ITEM:
        raise ApiError(400, "too_many_tags", f"An item can have up to {MAX_TAGS_PER_ITEM} tags.")
    now = db.now_iso()
    with db.tx() as c:
        known = _known_tags(c)
        before = [r["name"] for r in c.execute("SELECT t.name FROM media_tags mt JOIN tags t ON t.id = mt.tag_id WHERE mt.media_id = ?", (media_id,))]
        chosen: list[dict] = []
        for name in wanted:
            found = known.get(tag_key(name))
            if found is None:
                found = {"id": _new_id("tag_"), "name": name}
                c.execute("INSERT INTO tags (id, name, created_at) VALUES (?, ?, ?)", (found["id"], name, now))
                known[tag_key(name)] = found
            chosen.append(found)
        c.execute("DELETE FROM media_tags WHERE media_id = ?", (media_id,))
        c.executemany("INSERT INTO media_tags (media_id, tag_id) SELECT id, ? FROM media WHERE id = ? AND deleted_at IS NULL", [(found["id"], media_id) for found in chosen])
        _prune_tags(c)
    after = [found["name"] for found in chosen]
    before_keys, after_keys = {tag_key(n) for n in before}, {tag_key(n) for n in after}
    _tag_events([n for n in before if tag_key(n) not in after_keys] + [n for n in after if tag_key(n) not in before_keys])
    media.announce_changed([media_id])
    return media.fresh(media_id)


def apply_tags(ids: list[str], add: list[str], remove: list[str]) -> dict:
    targets = _ids(ids)
    if not targets:
        raise ApiError(400, "invalid_request", "Send at least one item id.")
    if len(_live_ids(targets)) != len(targets):
        raise ApiError(404, "media_not_found", "Some of those items are no longer in the library.")
    adding, removing = _split_tags(add), _split_tags(remove)
    now = db.now_iso()
    with db.tx() as c:
        known = _known_tags(c)
        for name in adding:
            if known.get(tag_key(name)) is None:
                found = {"id": _new_id("tag_"), "name": name}
                c.execute("INSERT INTO tags (id, name, created_at) VALUES (?, ?, ?)", (found["id"], name, now))
                known[tag_key(name)] = found
        add_ids = [known[tag_key(name)]["id"] for name in adding]
        drop_ids = [known[tag_key(name)]["id"] for name in removing if tag_key(name) in known]
        c.executemany(
            "INSERT OR IGNORE INTO media_tags (media_id, tag_id) SELECT id, ? FROM media WHERE id = ? AND deleted_at IS NULL",
            [(tid, media_id) for media_id in targets for tid in add_ids],
        )
        c.executemany("DELETE FROM media_tags WHERE media_id = ? AND tag_id = ?", [(media_id, tid) for media_id in targets for tid in drop_ids])
        _prune_tags(c)
    _tag_events([*adding, *removing])
    media.announce_changed(targets)
    return {"updated": len(targets)}


def list_tags() -> list[dict]:
    rows = db.many("SELECT t.id, t.name, COUNT(*) AS n FROM tags t JOIN media_tags mt ON mt.tag_id = t.id GROUP BY t.id")
    hidden = {
        row["tag_id"]: row["n"]
        for row in db.many("SELECT mt.tag_id, COUNT(*) AS n FROM media m CROSS JOIN media_tags mt ON mt.media_id = m.id WHERE m.hidden = 1 GROUP BY mt.tag_id")
    }
    counted = [{"name": row["name"], "count": row["n"] - hidden.get(row["id"], 0)} for row in rows]
    return sorted((tag for tag in counted if tag["count"] > 0), key=lambda tag: (-tag["count"], tag["name"].casefold()))


def _tag_or_404(name: str) -> dict:
    found = _known_tags().get(tag_key(clean_tag(name)))
    if found is None:
        raise ApiError(404, "tag_not_found", "No tag with that name.")
    return found


def rename_tag(name: str, new_name: str) -> dict:
    old = _tag_or_404(name)
    cleaned = _split_tags([new_name.replace(",", " ")])
    if len(cleaned) != 1:
        raise ApiError(400, "invalid_tag", "A tag needs a name.")
    fresh = cleaned[0]
    target = _known_tags().get(tag_key(fresh))
    with db.tx() as c:
        affected = [r["media_id"] for r in c.execute("SELECT media_id FROM media_tags WHERE tag_id = ?", (old["id"],))]
        if target is None or target["id"] == old["id"]:
            c.execute("UPDATE tags SET name = ? WHERE id = ?", (fresh, old["id"]))
            final = fresh
        else:
            c.execute("INSERT OR IGNORE INTO media_tags (media_id, tag_id) SELECT media_id, ? FROM media_tags WHERE tag_id = ?", (target["id"], old["id"]))
            c.execute("DELETE FROM media_tags WHERE tag_id = ?", (old["id"],))
            c.execute("DELETE FROM tags WHERE id = ?", (old["id"],))
            final = target["name"]
        count = c.execute(
            "SELECT COUNT(*) AS n FROM media_tags mt JOIN media m ON m.id = mt.media_id JOIN tags t ON t.id = mt.tag_id "
            "WHERE t.name = ? COLLATE NOCASE AND m.deleted_at IS NULL AND m.hidden = 0",
            (final,),
        ).fetchone()["n"]
    events.collection("tag", "changed", final)
    if old["name"] != final:
        events.collection("tag", "removed", old["name"])
    media.announce_changed(affected)
    return {"name": final, "count": count}


def delete_tag(name: str) -> None:
    old = _tag_or_404(name)
    with db.tx() as c:
        affected = [r["media_id"] for r in c.execute("SELECT media_id FROM media_tags WHERE tag_id = ?", (old["id"],))]
        c.execute("DELETE FROM media_tags WHERE tag_id = ?", (old["id"],))
        c.execute("DELETE FROM tags WHERE id = ?", (old["id"],))
    events.collection("tag", "removed", old["name"])
    media.announce_changed(affected)


def _json(text: str | None, default):
    try:
        return json.loads(text) if text else default
    except ValueError:
        return default


def prompt_history(q: str | None, page: str | None, limit: int, offset: int) -> dict:
    where, params = ["prompt IS NOT NULL", "prompt <> ''"], []
    if page:
        where.append("page = ?")
        params.append(page)
    if q and q.strip():
        like = "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        where.append("(prompt LIKE ? ESCAPE '\\' OR COALESCE(label, '') LIKE ? ESCAPE '\\' OR COALESCE(model, '') LIKE ? ESCAPE '\\')")
        params.extend([like, like, like])
    base = (
        "WITH hist AS (SELECT seq, id, model, provider, status, created_at, results, "
        "TRIM(json_extract(payload, '$.request.prompt'), ' ' || char(9, 10, 13)) AS prompt, json_extract(payload, '$.page') AS page, "
        "json_extract(payload, '$.label') AS label, json_extract(payload, '$.request.options') AS options, "
        "COALESCE((SELECT group_concat(key || char(31) || json_quote(value), char(30)) FROM (SELECT key, value FROM json_each(json_extract(payload, '$.request.options')) ORDER BY key)), '') AS same_options, "
        "json_extract(payload, '$.request.media') AS media FROM jobs WHERE kind LIKE 'gen.%' AND json_valid(payload)), "
        f"ranked AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY COALESCE(model, ''), prompt, same_options ORDER BY created_at DESC, seq DESC) AS place FROM hist WHERE {' AND '.join(where)}) "
    )
    total = db.one(base + "SELECT COUNT(*) AS n FROM ranked WHERE place = 1", tuple(params))["n"]
    rows = db.many(base + "SELECT * FROM ranked WHERE place = 1 ORDER BY created_at DESC, seq DESC LIMIT ? OFFSET ?", (*params, limit, offset))
    wanted = [_json(row["results"], []) for row in rows]
    live = _live_ids([media_id for ids in wanted for media_id in ids if isinstance(media_id, str)])
    items = [
        {
            "jobId": row["id"],
            "page": row["page"],
            "model": row["model"],
            "label": row["label"],
            "provider": row["provider"],
            "prompt": row["prompt"],
            "options": _json(row["options"], {}),
            "media": _json(row["media"], {}),
            "createdAt": row["created_at"],
            "status": row["status"],
            "results": [media_id for media_id in ids if media_id in live],
        }
        for row, ids in zip(rows, wanted)
    ]
    return {"items": items, "total": total}
