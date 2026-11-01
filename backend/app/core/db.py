from __future__ import annotations

import contextlib
import logging
import sqlite3
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from app.core import config

log = logging.getLogger("formcraft.db")

DB_NAME = "formcraft.sqlite3"


class SchemaTooNew(RuntimeError):
    pass


_lock = threading.RLock()
_conn: sqlite3.Connection | None = None


def now_iso() -> str:
    moment = datetime.now(timezone.utc)
    return moment.strftime("%Y-%m-%dT%H:%M:%S.") + f"{moment.microsecond // 1000:03d}Z"


def iso_after(seconds: float) -> str:
    moment = datetime.now(timezone.utc) + timedelta(seconds=seconds)
    return moment.strftime("%Y-%m-%dT%H:%M:%S.") + f"{moment.microsecond // 1000:03d}Z"


def parse_iso(text: str) -> datetime:
    return datetime.strptime(text, "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=timezone.utc)


def _migration_1(c: sqlite3.Connection) -> None:
    c.execute(
        """CREATE TABLE jobs (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            id TEXT NOT NULL UNIQUE,
            kind TEXT NOT NULL,
            title TEXT NOT NULL,
            status TEXT NOT NULL,
            provider TEXT,
            model TEXT,
            progress REAL,
            attempts INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            started_at TEXT,
            finished_at TEXT,
            timeout_at TEXT,
            timeout_sec INTEGER,
            retry_at TEXT,
            error_category TEXT,
            error_message TEXT,
            subscriber_id TEXT,
            payload TEXT NOT NULL DEFAULT '{}',
            results TEXT NOT NULL DEFAULT '[]',
            dismissed INTEGER NOT NULL DEFAULT 0
        )"""
    )
    c.execute("CREATE INDEX jobs_status ON jobs(status)")
    c.execute("CREATE INDEX jobs_created ON jobs(created_at)")
    c.execute(
        """CREATE TABLE media (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            name TEXT NOT NULL,
            mime TEXT NOT NULL,
            bytes INTEGER NOT NULL,
            width INTEGER,
            height INTEGER,
            duration_sec REAL,
            created_at TEXT NOT NULL,
            source TEXT NOT NULL,
            job_id TEXT,
            prompt TEXT,
            ext TEXT NOT NULL,
            rel_path TEXT NOT NULL,
            deleted_at TEXT
        )"""
    )
    c.execute("CREATE INDEX media_created ON media(created_at)")
    c.execute("CREATE INDEX media_kind ON media(kind)")


def _migration_2(c: sqlite3.Connection) -> None:
    c.execute(
        """CREATE TABLE upload_cache (
            provider TEXT NOT NULL,
            media_id TEXT NOT NULL,
            url TEXT NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY (provider, media_id)
        )"""
    )
    c.execute("CREATE INDEX media_job ON media(job_id)")


def _migration_3(c: sqlite3.Connection) -> None:
    c.execute(
        """CREATE TABLE folders (
            id TEXT PRIMARY KEY,
            parent_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
            name TEXT NOT NULL,
            color TEXT,
            starred INTEGER NOT NULL DEFAULT 0,
            cover_media_id TEXT,
            sort INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )"""
    )
    c.execute("CREATE INDEX folders_parent ON folders(parent_id)")
    c.execute(
        """CREATE TABLE media_folders (
            media_id TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
            folder_id TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
            added_at TEXT NOT NULL,
            PRIMARY KEY (media_id, folder_id)
        )"""
    )
    c.execute("CREATE INDEX media_folders_folder ON media_folders(folder_id, added_at)")
    c.execute(
        """CREATE TABLE tags (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL UNIQUE COLLATE NOCASE,
            created_at TEXT NOT NULL
        )"""
    )
    c.execute(
        """CREATE TABLE media_tags (
            media_id TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
            tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
            PRIMARY KEY (media_id, tag_id)
        )"""
    )
    c.execute("CREATE INDEX media_tags_tag ON media_tags(tag_id)")
    c.execute(
        """CREATE TABLE characters (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            image_media_id TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'processing',
            job_id TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )"""
    )
    c.execute(
        """CREATE TABLE projects (
            id TEXT PRIMARY KEY,
            kind TEXT NOT NULL,
            name TEXT NOT NULL,
            doc TEXT NOT NULL DEFAULT '{}',
            cover_media_id TEXT,
            file_path TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            opened_at TEXT
        )"""
    )
    c.execute("CREATE INDEX projects_kind ON projects(kind)")
    c.execute("CREATE INDEX projects_opened ON projects(opened_at)")
    c.execute("ALTER TABLE media ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0")
    c.execute("ALTER TABLE media ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0")
    c.execute("ALTER TABLE media ADD COLUMN cover_media_id TEXT")
    c.execute("CREATE INDEX media_favorite ON media(favorite) WHERE favorite = 1")
    c.execute("CREATE INDEX media_hidden ON media(id) WHERE hidden = 1")
    c.execute("CREATE INDEX media_cover ON media(cover_media_id) WHERE cover_media_id IS NOT NULL")


def _migration_4(c: sqlite3.Connection) -> None:
    c.execute("ALTER TABLE media ADD COLUMN role TEXT")
    c.execute("ALTER TABLE media ADD COLUMN meta TEXT")
    c.execute("CREATE INDEX media_role ON media(role) WHERE role IS NOT NULL")


MIGRATIONS = (_migration_1, _migration_2, _migration_3, _migration_4)


def _version(conn: sqlite3.Connection) -> int:
    row = conn.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_version'").fetchone()
    if row is None:
        return 0
    found = conn.execute("SELECT version FROM schema_version WHERE id = 1").fetchone()
    return int(found[0]) if found else 0


def _backup(conn: sqlite3.Connection, path: Path, version: int) -> None:
    folder = path.parent / "backups"
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / f"formcraft-v{version}-{time.strftime('%Y%m%d-%H%M%S')}.sqlite3"
    copy = sqlite3.connect(target)
    try:
        conn.backup(copy)
    finally:
        copy.close()
    log.info("database copied to %s before migrating", target.name)


def _migrate(conn: sqlite3.Connection, path: Path) -> None:
    current = _version(conn)
    if current > len(MIGRATIONS):
        raise SchemaTooNew(f"The library database was written by a newer formcraft (schema {current}, this build knows {len(MIGRATIONS)}). Update formcraft; nothing was changed.")
    if current == len(MIGRATIONS):
        return
    if current > 0:
        _backup(conn, path, current)
    if current == 0:
        conn.execute("CREATE TABLE IF NOT EXISTS schema_version (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL, updated_at TEXT NOT NULL)")
    for index in range(current, len(MIGRATIONS)):
        conn.execute("BEGIN IMMEDIATE")
        try:
            MIGRATIONS[index](conn)
            conn.execute(
                "INSERT INTO schema_version (id, version, updated_at) VALUES (1, ?, ?) "
                "ON CONFLICT(id) DO UPDATE SET version = excluded.version, updated_at = excluded.updated_at",
                (index + 1, now_iso()),
            )
            conn.execute("COMMIT")
        except BaseException:
            conn.execute("ROLLBACK")
            raise
        log.info("database migrated to schema %s", index + 1)


def _connect(path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(path, check_same_thread=False, isolation_level=None, timeout=10)
    try:
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA busy_timeout = 10000")
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("PRAGMA synchronous = NORMAL")
        conn.execute("PRAGMA foreign_keys = ON")
        _migrate(conn, path)
    except BaseException:
        conn.close()
        raise
    return conn


def _set_aside(path: Path) -> None:
    stamp = time.strftime("%Y%m%d-%H%M%S")
    for suffix in ("", "-wal", "-shm"):
        source = path.with_name(path.name + suffix)
        if source.exists():
            with contextlib.suppress(OSError):
                source.replace(path.with_name(f"{path.name}{suffix}.damaged-{stamp}"))
    log.error("%s could not be read; set aside as %s.damaged-%s and a new database started", path.name, path.name, stamp)


def open_db(path: Path | None = None) -> sqlite3.Connection:
    global _conn
    with _lock:
        if _conn is not None:
            return _conn
        target = path or config.subdir("db") / DB_NAME
        try:
            conn = _connect(target)
        except sqlite3.DatabaseError as exc:
            if type(exc) is not sqlite3.DatabaseError:
                raise
            _set_aside(target)
            conn = _connect(target)
        _conn = conn
        return conn


def close() -> None:
    global _conn
    with _lock:
        if _conn is not None:
            with contextlib.suppress(sqlite3.Error):
                _conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
            _conn.close()
            _conn = None


def conn() -> sqlite3.Connection:
    return _conn if _conn is not None else open_db()


@contextlib.contextmanager
def tx():
    with _lock:
        c = conn()
        c.execute("BEGIN IMMEDIATE")
        try:
            yield c
            c.execute("COMMIT")
        except BaseException:
            c.execute("ROLLBACK")
            raise


def one(sql: str, params: tuple = ()) -> sqlite3.Row | None:
    with _lock:
        return conn().execute(sql, params).fetchone()


def many(sql: str, params: tuple = ()) -> list[sqlite3.Row]:
    with _lock:
        return conn().execute(sql, params).fetchall()


def run(sql: str, params: tuple = ()) -> int:
    with _lock:
        return conn().execute(sql, params).rowcount
