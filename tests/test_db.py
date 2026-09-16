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
