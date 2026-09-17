"""Connection management and schema creation.

This module knows how to open a database and what shape it has. It does not
know how to query it -- every SELECT, INSERT, UPDATE and DELETE in this
project lives in repository.py.
"""

import sqlite3
from contextlib import contextmanager

SCHEMA = """
CREATE TABLE IF NOT EXISTS tasks (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_name    TEXT    NOT NULL,
    title         TEXT    NOT NULL,
    description   TEXT,
    given_by      TEXT,
    project       TEXT,
    priority      TEXT    NOT NULL DEFAULT 'Medium',
    status        TEXT    NOT NULL DEFAULT 'Not Started',
    progress_pct  INTEGER NOT NULL DEFAULT 0,
    start_date    TEXT,
    due_date      TEXT,
    end_date      TEXT,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tasks_owner  ON tasks (owner_name);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks (status);
CREATE INDEX IF NOT EXISTS idx_tasks_due    ON tasks (due_date);

CREATE TABLE IF NOT EXISTS people (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE
);
"""


def connect(db_path: str) -> sqlite3.Connection:
    """Open a connection with dict-like rows.

    check_same_thread=False: FastAPI runs get_db (a sync generator
    dependency) and the sync route handler that consumes its connection on
    anyio's worker thread pool, and does not guarantee the two run on the
    same worker thread. Without this flag sqlite3 enforces thread
    affinity and raises ProgrammingError as soon as the handler's thread
    differs from the thread that opened the connection -- which happens
    intermittently, only once requests actually overlap.
    This is safe here, not a blanket "disable safety" switch: get_conn()
    below opens one connection per request and closes it before the
    response is sent, so the dependency thread and the handler thread
    touch that connection sequentially, one after the other, never
    concurrently. Nothing about this lets two threads use a connection at
    the same time -- it only stops sqlite3 enforcing an affinity that
    FastAPI's threadpool was already legitimately breaking.
    """
    conn = sqlite3.connect(db_path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_schema(conn: sqlite3.Connection) -> None:
    """Create tables and indexes if they are not already present."""
    conn.executescript(SCHEMA)
    conn.commit()


@contextmanager
def get_conn(db_path: str):
    """Yield a connection, commit on clean exit, always close."""
    conn = connect(db_path)
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()
