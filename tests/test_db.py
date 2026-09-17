import sqlite3

import pytest

from src import db


def test_init_schema_creates_both_tables(conn):
    names = {
        row["name"]
        for row in conn.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table'"
        )
    }
    assert "tasks" in names
    assert "people" in names


def test_tasks_table_has_every_spec_column(conn):
    columns = {row["name"] for row in conn.execute("PRAGMA table_info(tasks)")}
    assert columns == {
        "id",
        "owner_name",
        "title",
        "description",
        "given_by",
        "project",
        "priority",
        "status",
        "progress_pct",
        "start_date",
        "due_date",
        "end_date",
        "created_at",
        "updated_at",
    }


def test_init_schema_is_idempotent(conn, db_path):
    db.init_schema(conn)  # second call must not raise
    assert conn.execute("SELECT COUNT(*) AS c FROM tasks").fetchone()["c"] == 0


def test_people_name_is_unique(conn):
    conn.execute("INSERT INTO people (name) VALUES ('Ann')")
    with pytest.raises(Exception):
        conn.execute("INSERT INTO people (name) VALUES ('Ann')")


def test_get_conn_commits_and_closes(db_path):
    with db.get_conn(db_path) as c:
        db.init_schema(c)
        c.execute("INSERT INTO people (name) VALUES ('Bee')")

    reopened = db.connect(db_path)
    assert reopened.execute("SELECT name FROM people").fetchone()["name"] == "Bee"
    reopened.close()


def test_people_gets_active_column_on_fresh_schema(conn):
    columns = {row["name"] for row in conn.execute("PRAGMA table_info(people)")}
    assert "active" in columns


def test_init_schema_adds_active_column_to_pre_existing_database(db_path):
    """The live database predates the `active` column: init_schema must
    detect and backfill it on a database that already has real rows,
    without needing a fresh table. CREATE TABLE IF NOT EXISTS alone would
    silently leave such a database on the old shape."""
    old_schema_conn = sqlite3.connect(db_path)
    old_schema_conn.execute(
        """
        CREATE TABLE people (
            id   INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE
        )
        """
    )
    old_schema_conn.execute("INSERT INTO people (name) VALUES ('Ann')")
    old_schema_conn.commit()
    old_schema_conn.close()

    migrated = db.connect(db_path)
    db.init_schema(migrated)

    columns = {row["name"] for row in migrated.execute("PRAGMA table_info(people)")}
    assert "active" in columns

    row = migrated.execute(
        "SELECT active FROM people WHERE name = 'Ann'"
    ).fetchone()
    assert row["active"] == 1

    # Idempotent: running init_schema again against the now-migrated
    # database must not raise (e.g. from re-adding the column) and must
    # leave the existing row untouched.
    db.init_schema(migrated)
    row_again = migrated.execute(
        "SELECT active FROM people WHERE name = 'Ann'"
    ).fetchone()
    assert row_again["active"] == 1

    migrated.close()
