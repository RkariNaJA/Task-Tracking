# Web-Tracking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local web app where each team member records the tasks they have been given and keeps progress current, with a team-wide view and a summary dashboard for the lead.

**Architecture:** A FastAPI process serves both a JSON API and a no-build static frontend, so there is one process and no CORS setup. All SQL lives in `src/repository.py`, which is the single swap point for moving from local SQLite to the internal SQL Server later. Repository functions take an open connection as their first argument, which keeps them trivially testable and keeps connection policy out of the query layer.

**Tech Stack:** Python 3.13, FastAPI 0.138, Pydantic 2.13, SQLite (stdlib `sqlite3`), uvicorn 0.49, pytest 9.1, httpx 0.28. Frontend is plain HTML/CSS/JavaScript with no build step and no `node_modules`.

**Spec:** `docs/superpowers/specs/2026-09-16-web-tracking-design.md`

## Global Constraints

- **No new dependencies.** FastAPI, Pydantic, uvicorn, pytest and httpx are already installed on this machine. Do not add packages or introduce a frontend build step.
- **All SQL lives in `src/repository.py`.** No other module may contain a SQL string, a cursor, or a connection object. This boundary is the only reason the SQL Server migration is cheap.
- **All SQL is parameterized.** Never build a query by string concatenation or f-string interpolation of values. Column and table names are never taken from user input.
- **Keep files under 500 lines** (project rule, `CLAUDE.md`).
- **Never write working files or tests to the project root** — use `src/`, `tests/`, `docs/`, `config/`, `scripts/` (project rule, `CLAUDE.md`).
- **Status values** are exactly: `Not Started`, `In Progress`, `Done`, `On Hold`, `Cancelled`.
- **Priority values** are exactly: `High`, `Medium`, `Low`.
- **Active statuses** (used by every "active" and "overdue" calculation) are exactly: `Not Started`, `In Progress`, `On Hold`. `Done` and `Cancelled` are never active and never overdue.
- **`status` and `progress_pct` are independent.** Never force one to follow the other. A task may be `On Hold` at 40% or `Cancelled` at 80%.
- **Dates are ISO strings** (`YYYY-MM-DD`) everywhere: in SQLite, in JSON, and in the frontend. Never format dates for display in a way that changes what is stored.
- **`end_date` is never written automatically.** The form may pre-fill today's date as a suggestion when status becomes `Done`, but it is only persisted when the user saves.

### Before starting

This folder is not a git repository yet. Either run `git init` in `Web-Tracking/` so the per-task commit steps work, or skip the **Commit** step in every task. Do not commit to any parent repository.

Run all commands from the `Web-Tracking/` directory. Tests import from `src/`, which works because `tests/conftest.py` (Task 1) puts the project root on `sys.path`.

---

## File Structure

| File | Responsibility |
|---|---|
| `config/__init__.py` | Makes `config` importable as a package. Empty. |
| `config/settings.py` | Database path, host, port. Read from environment with defaults. |
| `src/__init__.py` | Makes `src` importable as a package. Empty. |
| `src/db.py` | Schema DDL, connection creation, connection context manager. No queries. |
| `src/repository.py` | Every SQL statement in the project. Task CRUD, filters, people, summary. |
| `src/schemas.py` | Pydantic request models. All boundary validation. |
| `src/app.py` | FastAPI app, route handlers, error handlers, static file mount. |
| `src/web/index.html` | Single page holding all four screens. |
| `src/web/css/variables.css` | Design tokens: color, spacing, radius, font. |
| `src/web/css/base.css` | Reset, typography, form controls, buttons. |
| `src/web/css/layout.css` | Header, tab bar, screen containers, name gate. |
| `src/web/css/table.css` | Task table, progress bars, status pills, overdue flag. |
| `src/web/css/dashboard.css` | Summary tiles and breakdown bars. |
| `src/web/css/modal.css` | Task form dialog. |
| `src/web/js/utils.js` | Shared helpers. Holds the project's only HTML escaper. |
| `src/web/js/api.js` | Every `fetch` call. The only module that knows the API exists. |
| `src/web/js/state.js` | Current user, cached people list, localStorage access. |
| `src/web/js/gate.js` | Name gate screen: populate dropdown, accept new name, sign in/out. |
| `src/web/js/render-tasks.js` | Task table rendering and inline status/progress editing. |
| `src/web/js/render-team.js` | Team view filter controls and sorting. |
| `src/web/js/render-dashboard.js` | Summary tiles and breakdown rendering. |
| `src/web/js/form.js` | Add/edit task modal: open, populate, validate, submit. |
| `src/web/js/init.js` | Boot sequence, tab navigation, error banner. |
| `tests/conftest.py` | pytest fixtures: temp database, connection, API test client. |
| `tests/test_repository.py` | Repository CRUD, filters, people. |
| `tests/test_summary.py` | Summary aggregation and derived date boundaries. |
| `tests/test_api.py` | Route behavior, validation rejections, error codes. |
| `tests/test_smoke_ui.py` | Playwright end-to-end smoke check (Task 14). |
| `scripts/run.bat` | Start the server on Windows. |
| `requirements.txt` | Pinned dependency list for the internal server later. |
| `README.md` | How to run it, how to migrate to SQL Server. |

---

## Task 1: Project skeleton, settings, and database schema

**Files:**
- Create: `config/__init__.py`, `config/settings.py`
- Create: `src/__init__.py`, `src/db.py`
- Create: `tests/conftest.py`, `tests/test_db.py`
- Create: `requirements.txt`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `config.settings.DB_PATH: str`, `config.settings.HOST: str`, `config.settings.PORT: int`
  - `src.db.SCHEMA: str`
  - `src.db.connect(db_path: str) -> sqlite3.Connection` — row factory set to `sqlite3.Row`
  - `src.db.init_schema(conn: sqlite3.Connection) -> None`
  - `src.db.get_conn(db_path: str)` — context manager yielding a connection, commits on clean exit, always closes
  - pytest fixtures `db_path` (str) and `conn` (an initialized `sqlite3.Connection`)

- [ ] **Step 1: Write the failing test**

Create `tests/conftest.py`:

```python
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from src import db  # noqa: E402


@pytest.fixture
def db_path(tmp_path):
    """A throwaway database file. Never touches real data."""
    return str(tmp_path / "test_tasks.db")


@pytest.fixture
def conn(db_path):
    connection = db.connect(db_path)
    db.init_schema(connection)
    yield connection
    connection.close()
```

Create `tests/test_db.py`:

```python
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
```

Add `import pytest` at the top of `tests/test_db.py`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `python -m pytest tests/test_db.py -v`
Expected: collection error — `ModuleNotFoundError: No module named 'src'` or `cannot import name 'db'`.

- [ ] **Step 3: Write the minimal implementation**

Create `config/__init__.py` and `src/__init__.py` as empty files.

Create `config/settings.py`:

```python
"""Runtime configuration. Every value can be overridden by an environment
variable so the internal server can be configured without editing code."""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

# Local development uses a SQLite file. When this moves to the internal
# server, point DB_BACKEND at "sqlserver" and supply DB_CONNECTION_STRING;
# only src/db.py and src/repository.py need to change.
DB_BACKEND = os.getenv("WT_DB_BACKEND", "sqlite")
DB_PATH = os.getenv("WT_DB_PATH", str(BASE_DIR / "tasks.db"))
DB_CONNECTION_STRING = os.getenv("WT_DB_CONNECTION_STRING", "")

HOST = os.getenv("WT_HOST", "127.0.0.1")
PORT = int(os.getenv("WT_PORT", "8000"))
```

Create `src/db.py`:

```python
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
    """Open a connection with dict-like rows."""
    conn = sqlite3.connect(db_path)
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
```

Create `requirements.txt`:

```
fastapi==0.138.2
pydantic==2.13.4
uvicorn==0.49.0
httpx==0.28.1
pytest==9.1.1
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `python -m pytest tests/test_db.py -v`
Expected: 5 passed.

- [ ] **Step 5: Commit**

```bash
git add config src/__init__.py src/db.py tests requirements.txt
git commit -m "feat: project skeleton, settings, and database schema"
```

---

## Task 2: Repository — task create, read, update, delete

**Files:**
- Create: `src/repository.py`
- Create: `tests/test_repository.py`

**Interfaces:**
- Consumes: `src.db.connect`, `src.db.init_schema`, the `conn` fixture from Task 1.
- Produces:
  - `src.repository._INACTIVE_CLAUSE: str` — `"status NOT IN ('Done', 'Cancelled')"`, the single definition of "not active", reused by every overdue and summary query
  - `src.repository.create_task(conn, data: dict) -> dict` — returns the stored row including `id` and `is_overdue`
  - `src.repository.get_task(conn, task_id: int) -> dict | None`
  - `src.repository.update_task(conn, task_id: int, changes: dict) -> dict | None` — partial; returns `None` if the id does not exist; refreshes `updated_at` whenever it actually writes. An empty `changes` dict writes nothing and leaves `updated_at` alone — a no-op is not an edit.
  - `src.repository.delete_task(conn, task_id: int) -> bool`

Every returned dict carries `is_overdue: bool`, computed in SQL, never stored.

- [ ] **Step 1: Write the failing test**

Create `tests/test_repository.py`:

```python
import pytest

from src import repository as repo


def make_task(**overrides):
    data = {
        "owner_name": "Ann",
        "title": "Write the BOM report",
        "description": "Pull from AX and reconcile",
        "given_by": "Chayodom",
        "project": "BOM Query",
        "priority": "High",
        "status": "In Progress",
        "progress_pct": 40,
        "start_date": "2026-09-01",
        "due_date": "2026-12-31",
        "end_date": None,
    }
    data.update(overrides)
    return data


def test_create_task_returns_row_with_id(conn):
    created = repo.create_task(conn, make_task())
    assert isinstance(created["id"], int)
    assert created["title"] == "Write the BOM report"
    assert created["progress_pct"] == 40
    assert created["is_overdue"] is False


def test_create_task_applies_defaults(conn):
    created = repo.create_task(
        conn, {"owner_name": "Bee", "title": "Tidy the shared drive"}
    )
    assert created["priority"] == "Medium"
    assert created["status"] == "Not Started"
    assert created["progress_pct"] == 0
    assert created["description"] is None


def test_get_task_round_trips(conn):
    created = repo.create_task(conn, make_task())
    fetched = repo.get_task(conn, created["id"])
    assert fetched == created


def test_get_task_returns_none_for_missing_id(conn):
    assert repo.get_task(conn, 9999) is None


def test_update_task_changes_only_named_fields(conn):
    created = repo.create_task(conn, make_task())
    updated = repo.update_task(conn, created["id"], {"progress_pct": 75})
    assert updated["progress_pct"] == 75
    assert updated["title"] == created["title"]
    assert updated["priority"] == created["priority"]
    assert updated["status"] == created["status"]


def test_update_task_allows_status_and_progress_to_disagree(conn):
    created = repo.create_task(conn, make_task())
    updated = repo.update_task(
        conn, created["id"], {"status": "Cancelled", "progress_pct": 80}
    )
    assert updated["status"] == "Cancelled"
    assert updated["progress_pct"] == 80


def test_update_task_returns_none_for_missing_id(conn):
    assert repo.update_task(conn, 9999, {"progress_pct": 10}) is None


def test_update_task_with_no_changes_returns_unchanged_row(conn):
    created = repo.create_task(conn, make_task())
    assert repo.update_task(conn, created["id"], {}) == created


def test_update_task_rejects_unknown_column(conn):
    created = repo.create_task(conn, make_task())
    with pytest.raises(ValueError):
        repo.update_task(conn, created["id"], {"owner_name; DROP TABLE": "x"})


def test_delete_task(conn):
    created = repo.create_task(conn, make_task())
    assert repo.delete_task(conn, created["id"]) is True
    assert repo.get_task(conn, created["id"]) is None


def test_delete_task_returns_false_for_missing_id(conn):
    assert repo.delete_task(conn, 9999) is False


def test_overdue_is_true_for_past_due_active_task(conn):
    created = repo.create_task(
        conn, make_task(due_date="2020-01-01", status="In Progress")
    )
    assert created["is_overdue"] is True


def test_overdue_is_false_for_past_due_done_task(conn):
    created = repo.create_task(conn, make_task(due_date="2020-01-01", status="Done"))
    assert created["is_overdue"] is False


def test_overdue_is_false_when_no_due_date(conn):
    created = repo.create_task(conn, make_task(due_date=None))
    assert created["is_overdue"] is False
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `python -m pytest tests/test_repository.py -v`
Expected: collection error — `ModuleNotFoundError: No module named 'src.repository'`.

- [ ] **Step 3: Write the minimal implementation**

Create `src/repository.py`:

```python
"""Every SQL statement in this project.

This is the database swap point. Route handlers call these functions and
receive plain dictionaries; they never see a cursor or a connection.
Moving to SQL Server means rewriting the queries here and the connection in
db.py -- app.py, schemas.py and the frontend do not change.

All queries are parameterized. Column names used in dynamic SQL are always
checked against TASK_COLUMNS first, never taken from user input directly.
"""

import sqlite3

# The one definition of "not active". Every overdue and summary query
# derives from this rather than repeating the literal.
_INACTIVE_CLAUSE = "status NOT IN ('Done', 'Cancelled')"

TASK_COLUMNS = (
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
)

# Computed at read time so it can never go stale. A task is overdue when it
# has a deadline in the past and is still active.
_OVERDUE_SQL = f"""
    CASE WHEN due_date IS NOT NULL
          AND due_date < date('now')
          AND {_INACTIVE_CLAUSE}
         THEN 1 ELSE 0 END AS is_overdue
"""

_SELECT_TASK = f"SELECT *, {_OVERDUE_SQL} FROM tasks"


def _row_to_dict(row: sqlite3.Row | None) -> dict | None:
    if row is None:
        return None
    data = dict(row)
    data["is_overdue"] = bool(data["is_overdue"])
    return data


def _check_columns(names) -> None:
    unknown = set(names) - set(TASK_COLUMNS)
    if unknown:
        raise ValueError(f"unknown task column(s): {sorted(unknown)}")


def create_task(conn: sqlite3.Connection, data: dict) -> dict:
    """Insert a task and return the stored row."""
    values = {k: v for k, v in data.items() if k in TASK_COLUMNS}
    _check_columns(data.keys())

    columns = ", ".join(values)
    placeholders = ", ".join(f":{name}" for name in values)
    cursor = conn.execute(
        f"INSERT INTO tasks ({columns}) VALUES ({placeholders})", values
    )
    conn.commit()
    return get_task(conn, cursor.lastrowid)


def get_task(conn: sqlite3.Connection, task_id: int) -> dict | None:
    row = conn.execute(f"{_SELECT_TASK} WHERE id = ?", (task_id,)).fetchone()
    return _row_to_dict(row)


def update_task(conn: sqlite3.Connection, task_id: int, changes: dict) -> dict | None:
    """Apply a partial update. Returns None if the task does not exist."""
    if get_task(conn, task_id) is None:
        return None

    _check_columns(changes.keys())
    if not changes:
        return get_task(conn, task_id)

    assignments = ", ".join(f"{name} = :{name}" for name in changes)
    params = dict(changes)
    params["task_id"] = task_id
    conn.execute(
        f"UPDATE tasks SET {assignments}, updated_at = datetime('now') "
        "WHERE id = :task_id",
        params,
    )
    conn.commit()
    return get_task(conn, task_id)


def delete_task(conn: sqlite3.Connection, task_id: int) -> bool:
    cursor = conn.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
    conn.commit()
    return cursor.rowcount > 0
```

Note on the dynamic column names: `create_task` and `update_task` build column lists from `TASK_COLUMNS` after `_check_columns` has rejected anything unrecognized, so no caller-supplied string ever reaches the SQL text. Values always travel as bound parameters.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `python -m pytest tests/test_repository.py -v`
Expected: 14 passed.

- [ ] **Step 5: Commit**

```bash
git add src/repository.py tests/test_repository.py
git commit -m "feat: task CRUD in the repository layer"
```

---

## Task 3: Repository — task filters and the people list

**Files:**
- Modify: `src/repository.py` (append)
- Modify: `tests/test_repository.py` (append)

**Interfaces:**
- Consumes: everything from Task 2.
- Produces:
  - `src.repository.list_tasks(conn, owner=None, status=None, project=None, overdue=False) -> list[dict]` — filters combine with AND; results sorted by `due_date` ascending with NULLs last, then `id`
  - `src.repository.list_people(conn) -> list[str]` — sorted alphabetically
  - `src.repository.add_person(conn, name: str) -> str` — trims whitespace, no-op if the name already exists, returns the stored name

- [ ] **Step 1: Write the failing test**

Append to `tests/test_repository.py`:

```python
def test_list_tasks_returns_everything_by_default(conn):
    repo.create_task(conn, make_task(owner_name="Ann"))
    repo.create_task(conn, make_task(owner_name="Bee"))
    assert len(repo.list_tasks(conn)) == 2


def test_list_tasks_filters_by_owner(conn):
    repo.create_task(conn, make_task(owner_name="Ann"))
    repo.create_task(conn, make_task(owner_name="Bee"))
    result = repo.list_tasks(conn, owner="Ann")
    assert [t["owner_name"] for t in result] == ["Ann"]


def test_list_tasks_filters_by_status(conn):
    repo.create_task(conn, make_task(status="Done"))
    repo.create_task(conn, make_task(status="In Progress"))
    result = repo.list_tasks(conn, status="Done")
    assert [t["status"] for t in result] == ["Done"]


def test_list_tasks_filters_by_project(conn):
    repo.create_task(conn, make_task(project="BOM Query"))
    repo.create_task(conn, make_task(project="Ad-hoc"))
    result = repo.list_tasks(conn, project="Ad-hoc")
    assert [t["project"] for t in result] == ["Ad-hoc"]


def test_list_tasks_filters_by_overdue(conn):
    repo.create_task(conn, make_task(due_date="2020-01-01", status="In Progress"))
    repo.create_task(conn, make_task(due_date="2099-01-01", status="In Progress"))
    result = repo.list_tasks(conn, overdue=True)
    assert [t["due_date"] for t in result] == ["2020-01-01"]


def test_list_tasks_combines_filters_with_and(conn):
    repo.create_task(conn, make_task(owner_name="Ann", status="Done"))
    repo.create_task(conn, make_task(owner_name="Ann", status="In Progress"))
    repo.create_task(conn, make_task(owner_name="Bee", status="Done"))
    result = repo.list_tasks(conn, owner="Ann", status="Done")
    assert len(result) == 1
    assert result[0]["owner_name"] == "Ann"
    assert result[0]["status"] == "Done"


def test_list_tasks_sorts_by_due_date_with_undated_last(conn):
    repo.create_task(conn, make_task(title="no deadline", due_date=None))
    repo.create_task(conn, make_task(title="later", due_date="2027-01-01"))
    repo.create_task(conn, make_task(title="sooner", due_date="2026-10-01"))
    assert [t["title"] for t in repo.list_tasks(conn)] == [
        "sooner",
        "later",
        "no deadline",
    ]


def test_add_person_and_list_people(conn):
    repo.add_person(conn, "Ann")
    repo.add_person(conn, "Bee")
    assert repo.list_people(conn) == ["Ann", "Bee"]


def test_add_person_is_idempotent(conn):
    repo.add_person(conn, "Ann")
    repo.add_person(conn, "Ann")
    assert repo.list_people(conn) == ["Ann"]


def test_add_person_trims_whitespace(conn):
    repo.add_person(conn, "  Ann  ")
    assert repo.list_people(conn) == ["Ann"]


def test_add_person_rejects_blank_name(conn):
    with pytest.raises(ValueError):
        repo.add_person(conn, "   ")
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `python -m pytest tests/test_repository.py -v`
Expected: the 11 new tests fail with `AttributeError: module 'src.repository' has no attribute 'list_tasks'` (and `list_people`, `add_person`).

- [ ] **Step 3: Write the minimal implementation**

Append to `src/repository.py`:

```python
def list_tasks(
    conn: sqlite3.Connection,
    owner: str | None = None,
    status: str | None = None,
    project: str | None = None,
    overdue: bool = False,
) -> list[dict]:
    """List tasks, narrowed by any combination of filters.

    Undated tasks sort last: a task with no deadline is not more urgent than
    one with a deadline, which is what a plain ascending sort would imply.
    """
    clauses: list[str] = []
    params: dict = {}

    if owner:
        clauses.append("owner_name = :owner")
        params["owner"] = owner
    if status:
        clauses.append("status = :status")
        params["status"] = status
    if project:
        clauses.append("project = :project")
        params["project"] = project
    if overdue:
        clauses.append(
            f"due_date IS NOT NULL AND due_date < date('now') "
            f"AND {_INACTIVE_CLAUSE}"
        )

    where = f" WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(
        f"{_SELECT_TASK}{where} "
        "ORDER BY CASE WHEN due_date IS NULL THEN 1 ELSE 0 END, due_date, id",
        params,
    ).fetchall()
    return [_row_to_dict(row) for row in rows]


def list_people(conn: sqlite3.Connection) -> list[str]:
    rows = conn.execute("SELECT name FROM people ORDER BY name").fetchall()
    return [row["name"] for row in rows]


def add_person(conn: sqlite3.Connection, name: str) -> str:
    """Record a team member's name. Safe to call with a name already stored."""
    cleaned = (name or "").strip()
    if not cleaned:
        raise ValueError("name must not be empty")

    conn.execute("INSERT OR IGNORE INTO people (name) VALUES (?)", (cleaned,))
    conn.commit()
    return cleaned
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `python -m pytest tests/test_repository.py -v`
Expected: 25 passed.

- [ ] **Step 5: Commit**

```bash
git add src/repository.py tests/test_repository.py
git commit -m "feat: task filters and people list in the repository layer"
```

---

## Task 4: Repository — dashboard summary aggregation

**Files:**
- Modify: `src/repository.py` (append)
- Create: `tests/test_summary.py`

**Interfaces:**
- Consumes: everything from Tasks 2 and 3.
- Produces: `src.repository.summary(conn) -> dict` with exactly these keys:

```python
{
    "active_tasks": int,      # not Done and not Cancelled
    "overdue": int,           # active and past due
    "due_this_week": int,     # active, due between today and today+7 inclusive
    "avg_progress": float,    # mean progress_pct over active tasks, 1 decimal, 0.0 when none
    "per_person": [{"owner_name": str, "status": str, "count": int}],
    "by_status": [{"status": str, "count": int}],
    "by_project": [{"project": str, "count": int}],   # project None becomes "Unassigned"
}
```

- [ ] **Step 1: Write the failing test**

Create `tests/test_summary.py`:

```python
from datetime import date, timedelta

from src import repository as repo


def iso(days_from_today: int) -> str:
    return (date.today() + timedelta(days=days_from_today)).isoformat()


def add(conn, **overrides):
    data = {
        "owner_name": "Ann",
        "title": "A task",
        "project": "BOM Query",
        "priority": "Medium",
        "status": "In Progress",
        "progress_pct": 50,
        "due_date": iso(30),
    }
    data.update(overrides)
    return repo.create_task(conn, data)


def test_empty_database_gives_zeroes(conn):
    result = repo.summary(conn)
    assert result["active_tasks"] == 0
    assert result["overdue"] == 0
    assert result["due_this_week"] == 0
    assert result["avg_progress"] == 0.0
    assert result["per_person"] == []


def test_active_tasks_excludes_done_and_cancelled(conn):
    add(conn, status="In Progress")
    add(conn, status="Not Started")
    add(conn, status="On Hold")
    add(conn, status="Done")
    add(conn, status="Cancelled")
    assert repo.summary(conn)["active_tasks"] == 3


def test_overdue_counts_only_active_past_due(conn):
    add(conn, status="In Progress", due_date=iso(-1))
    add(conn, status="Done", due_date=iso(-1))
    add(conn, status="In Progress", due_date=iso(1))
    assert repo.summary(conn)["overdue"] == 1


def test_task_due_today_is_not_overdue(conn):
    add(conn, status="In Progress", due_date=iso(0))
    assert repo.summary(conn)["overdue"] == 0


def test_due_this_week_includes_today_and_day_seven(conn):
    add(conn, status="In Progress", due_date=iso(0))
    add(conn, status="In Progress", due_date=iso(7))
    add(conn, status="In Progress", due_date=iso(8))
    assert repo.summary(conn)["due_this_week"] == 2


def test_due_this_week_excludes_done(conn):
    add(conn, status="Done", due_date=iso(2))
    assert repo.summary(conn)["due_this_week"] == 0


def test_avg_progress_covers_active_tasks_only(conn):
    add(conn, status="In Progress", progress_pct=40)
    add(conn, status="Not Started", progress_pct=0)
    add(conn, status="Done", progress_pct=100)
    assert repo.summary(conn)["avg_progress"] == 20.0


def test_avg_progress_rounds_to_one_decimal(conn):
    add(conn, status="In Progress", progress_pct=10)
    add(conn, status="In Progress", progress_pct=10)
    add(conn, status="In Progress", progress_pct=11)
    assert repo.summary(conn)["avg_progress"] == 10.3


def test_per_person_breaks_down_by_status(conn):
    add(conn, owner_name="Ann", status="In Progress")
    add(conn, owner_name="Ann", status="In Progress")
    add(conn, owner_name="Ann", status="Done")
    add(conn, owner_name="Bee", status="Not Started")
    result = repo.summary(conn)["per_person"]
    assert {"owner_name": "Ann", "status": "In Progress", "count": 2} in result
    assert {"owner_name": "Ann", "status": "Done", "count": 1} in result
    assert {"owner_name": "Bee", "status": "Not Started", "count": 1} in result


def test_by_status_counts_every_status_present(conn):
    add(conn, status="Done")
    add(conn, status="Done")
    add(conn, status="On Hold")
    result = {row["status"]: row["count"] for row in repo.summary(conn)["by_status"]}
    assert result == {"Done": 2, "On Hold": 1}


def test_by_project_labels_missing_project_as_unassigned(conn):
    add(conn, project="BOM Query")
    add(conn, project=None)
    result = {row["project"]: row["count"] for row in repo.summary(conn)["by_project"]}
    assert result == {"BOM Query": 1, "Unassigned": 1}
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `python -m pytest tests/test_summary.py -v`
Expected: 11 failures with `AttributeError: module 'src.repository' has no attribute 'summary'`.

- [ ] **Step 3: Write the minimal implementation**

Append to `src/repository.py`:

```python
def summary(conn: sqlite3.Connection) -> dict:
    """Dashboard aggregates, computed in SQL. The browser never aggregates."""
    active_tasks = conn.execute(
        f"SELECT COUNT(*) AS c FROM tasks WHERE {_INACTIVE_CLAUSE}"
    ).fetchone()["c"]

    overdue = conn.execute(
        f"SELECT COUNT(*) AS c FROM tasks "
        f"WHERE due_date IS NOT NULL AND due_date < date('now') AND {_INACTIVE_CLAUSE}"
    ).fetchone()["c"]

    # Inclusive of both today and the seventh day: a deadline today is very
    # much "this week", and day seven is the edge the label promises.
    due_this_week = conn.execute(
        f"SELECT COUNT(*) AS c FROM tasks "
        f"WHERE due_date IS NOT NULL "
        f"AND due_date >= date('now') AND due_date <= date('now', '+7 days') "
        f"AND {_INACTIVE_CLAUSE}"
    ).fetchone()["c"]

    avg_row = conn.execute(
        f"SELECT AVG(progress_pct) AS a FROM tasks WHERE {_INACTIVE_CLAUSE}"
    ).fetchone()
    avg_progress = round(avg_row["a"], 1) if avg_row["a"] is not None else 0.0

    per_person = [
        {"owner_name": r["owner_name"], "status": r["status"], "count": r["count"]}
        for r in conn.execute(
            "SELECT owner_name, status, COUNT(*) AS count FROM tasks "
            "GROUP BY owner_name, status ORDER BY owner_name, status"
        )
    ]

    by_status = [
        {"status": r["status"], "count": r["count"]}
        for r in conn.execute(
            "SELECT status, COUNT(*) AS count FROM tasks "
            "GROUP BY status ORDER BY status"
        )
    ]

    by_project = [
        {"project": r["project"], "count": r["count"]}
        for r in conn.execute(
            "SELECT COALESCE(NULLIF(project, ''), 'Unassigned') AS project, "
            "COUNT(*) AS count FROM tasks GROUP BY 1 ORDER BY 1"
        )
    ]

    return {
        "active_tasks": active_tasks,
        "overdue": overdue,
        "due_this_week": due_this_week,
        "avg_progress": avg_progress,
        "per_person": per_person,
        "by_status": by_status,
        "by_project": by_project,
    }
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `python -m pytest tests/ -v`
Expected: 41 passed (5 + 25 + 11).

- [ ] **Step 5: Commit**

```bash
git add src/repository.py tests/test_summary.py
git commit -m "feat: dashboard summary aggregation"
```

---

## Task 5: Pydantic schemas — boundary validation

**Files:**
- Create: `src/schemas.py`
- Create: `tests/test_schemas.py`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `src.schemas.Priority` / `src.schemas.Status` — `Literal` types
  - `src.schemas.TaskCreate` — `owner_name` and `title` required and non-blank; `progress_pct` 0-100; `due_date` not before `start_date`
  - `src.schemas.TaskUpdate` — every field optional; same per-field rules
  - `src.schemas.PersonCreate` — `name` required and non-blank
  - `src.schemas.check_date_order(start, due) -> None` — raises `ValueError` if `due < start`; used by the PATCH route on the merged row

- [ ] **Step 1: Write the failing test**

Create `tests/test_schemas.py`:

```python
import pytest
from pydantic import ValidationError

from src import schemas


def test_minimal_task_gets_defaults():
    task = schemas.TaskCreate(owner_name="Ann", title="Do the thing")
    assert task.priority == "Medium"
    assert task.status == "Not Started"
    assert task.progress_pct == 0
    assert task.description is None


def test_blank_title_is_rejected():
    with pytest.raises(ValidationError) as err:
        schemas.TaskCreate(owner_name="Ann", title="   ")
    assert "title" in str(err.value)


def test_blank_owner_is_rejected():
    with pytest.raises(ValidationError):
        schemas.TaskCreate(owner_name="", title="Do the thing")


def test_title_and_owner_are_trimmed():
    task = schemas.TaskCreate(owner_name="  Ann  ", title="  Do the thing  ")
    assert task.owner_name == "Ann"
    assert task.title == "Do the thing"


@pytest.mark.parametrize("value", [-1, 101, 1000])
def test_progress_outside_range_is_rejected(value):
    with pytest.raises(ValidationError):
        schemas.TaskCreate(owner_name="Ann", title="T", progress_pct=value)


@pytest.mark.parametrize("value", [0, 50, 100])
def test_progress_inside_range_is_accepted(value):
    assert schemas.TaskCreate(
        owner_name="Ann", title="T", progress_pct=value
    ).progress_pct == value


def test_unknown_status_is_rejected():
    with pytest.raises(ValidationError):
        schemas.TaskCreate(owner_name="Ann", title="T", status="Finished")


def test_unknown_priority_is_rejected():
    with pytest.raises(ValidationError):
        schemas.TaskCreate(owner_name="Ann", title="T", priority="Urgent")


def test_due_date_before_start_date_is_rejected():
    with pytest.raises(ValidationError) as err:
        schemas.TaskCreate(
            owner_name="Ann",
            title="T",
            start_date="2026-05-01",
            due_date="2026-04-01",
        )
    assert "due_date" in str(err.value)


def test_due_date_equal_to_start_date_is_accepted():
    task = schemas.TaskCreate(
        owner_name="Ann", title="T", start_date="2026-05-01", due_date="2026-05-01"
    )
    assert task.due_date.isoformat() == "2026-05-01"


def test_malformed_date_is_rejected():
    with pytest.raises(ValidationError):
        schemas.TaskCreate(owner_name="Ann", title="T", due_date="31/12/2026")


def test_task_update_allows_a_single_field():
    update = schemas.TaskUpdate(progress_pct=60)
    assert update.model_dump(exclude_unset=True) == {"progress_pct": 60}


def test_task_update_rejects_bad_progress():
    with pytest.raises(ValidationError):
        schemas.TaskUpdate(progress_pct=150)


def test_task_update_allows_clearing_end_date():
    update = schemas.TaskUpdate(end_date=None)
    assert update.model_dump(exclude_unset=True) == {"end_date": None}


def test_person_name_must_not_be_blank():
    with pytest.raises(ValidationError):
        schemas.PersonCreate(name="  ")


def test_check_date_order_raises_when_due_precedes_start():
    from datetime import date

    with pytest.raises(ValueError):
        schemas.check_date_order(date(2026, 5, 1), date(2026, 4, 1))


def test_check_date_order_is_quiet_when_a_date_is_missing():
    schemas.check_date_order(None, None)
    schemas.check_date_order(None, "2026-04-01")
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `python -m pytest tests/test_schemas.py -v`
Expected: collection error — `ModuleNotFoundError: No module named 'src.schemas'`.

- [ ] **Step 3: Write the minimal implementation**

Create `src/schemas.py`:

```python
"""Request validation at the system boundary.

Nothing reaches the repository without passing through these models.
"""

from datetime import date
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

Priority = Literal["High", "Medium", "Low"]
Status = Literal["Not Started", "In Progress", "Done", "On Hold", "Cancelled"]


def check_date_order(start_date, due_date) -> None:
    """Raise if a deadline falls before the start. Quiet if either is absent."""
    if start_date and due_date and due_date < start_date:
        raise ValueError("due_date must not be earlier than start_date")


def _require_text(value: str) -> str:
    cleaned = (value or "").strip()
    if not cleaned:
        raise ValueError("must not be empty")
    return cleaned


class TaskCreate(BaseModel):
    owner_name: str
    title: str
    description: Optional[str] = None
    given_by: Optional[str] = None
    project: Optional[str] = None
    priority: Priority = "Medium"
    status: Status = "Not Started"
    progress_pct: int = Field(default=0, ge=0, le=100)
    start_date: Optional[date] = None
    due_date: Optional[date] = None
    end_date: Optional[date] = None

    @field_validator("owner_name", "title")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        return _require_text(value)

    @model_validator(mode="after")
    def _dates_in_order(self):
        check_date_order(self.start_date, self.due_date)
        return self


class TaskUpdate(BaseModel):
    """Partial update. Only the fields actually sent are applied."""

    owner_name: Optional[str] = None
    title: Optional[str] = None
    description: Optional[str] = None
    given_by: Optional[str] = None
    project: Optional[str] = None
    priority: Optional[Priority] = None
    status: Optional[Status] = None
    progress_pct: Optional[int] = Field(default=None, ge=0, le=100)
    start_date: Optional[date] = None
    due_date: Optional[date] = None
    end_date: Optional[date] = None

    @field_validator("owner_name", "title")
    @classmethod
    def _not_blank(cls, value):
        return value if value is None else _require_text(value)


class PersonCreate(BaseModel):
    name: str

    @field_validator("name")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        return _require_text(value)
```

`TaskUpdate` deliberately does not cross-check `start_date` against `due_date`: a PATCH may send only one of them, and the other lives in the stored row. The route merges the change onto the existing task and calls `check_date_order` on the result (Task 6).

- [ ] **Step 4: Run the tests to verify they pass**

Run: `python -m pytest tests/test_schemas.py -v`
Expected: 21 passed.

- [ ] **Step 5: Commit**

```bash
git add src/schemas.py tests/test_schemas.py
git commit -m "feat: request validation schemas"
```

---

## Task 6: FastAPI application and task routes

**Files:**
- Create: `src/app.py`
- Create: `tests/test_api.py`
- Modify: `tests/conftest.py` (append the `client` fixture)

**Interfaces:**
- Consumes: `src.db`, `src.repository`, `src.schemas`, `config.settings`.
- Produces:
  - `src.app.app` — the `FastAPI` instance
  - `src.app.get_db` — dependency yielding a connection; tests override it
  - Routes: `GET /api/tasks`, `POST /api/tasks`, `PATCH /api/tasks/{task_id}`, `DELETE /api/tasks/{task_id}`
  - Fixture `client` — a `TestClient` bound to a temp database

Date fields arrive as `datetime.date` from Pydantic and must be stored as ISO strings. `src.app._to_storage(values: dict) -> dict` converts them.

- [ ] **Step 1: Write the failing test**

Append to `tests/conftest.py`. It needs `import sqlite3` at the top of the
file if not already present:

```python
@pytest.fixture
def client(db_path):
    from fastapi.testclient import TestClient

    from src import app as app_module

    # check_same_thread=False: FastAPI dispatches sync routes onto an anyio
    # worker thread, so a connection this fixture creates on the test thread
    # would otherwise raise "SQLite objects created in a thread can only be
    # used in that same thread" the moment a route touched it. db.connect()
    # does not expose the flag, so open the connection directly here.
    #
    # This applies to the shared test connection only. Production is not
    # affected: get_db creates its connection inside the dependency, which
    # runs on the same worker thread as the route handler that uses it.
    connection = sqlite3.connect(db_path, check_same_thread=False)
    connection.row_factory = sqlite3.Row
    db.init_schema(connection)

    def override_get_db():
        yield connection

    app_module.app.dependency_overrides[app_module.get_db] = override_get_db
    with TestClient(app_module.app) as test_client:
        yield test_client
    app_module.app.dependency_overrides.clear()
    connection.close()
```

Create `tests/test_api.py`:

```python
def payload(**overrides):
    data = {
        "owner_name": "Ann",
        "title": "Write the BOM report",
        "given_by": "Chayodom",
        "project": "BOM Query",
        "priority": "High",
        "status": "In Progress",
        "progress_pct": 40,
        "start_date": "2026-09-01",
        "due_date": "2026-12-31",
    }
    data.update(overrides)
    return data


def test_create_task_returns_201_and_the_row(client):
    response = client.post("/api/tasks", json=payload())
    assert response.status_code == 201
    body = response.json()
    assert body["id"] > 0
    assert body["title"] == "Write the BOM report"
    assert body["due_date"] == "2026-12-31"
    assert body["is_overdue"] is False


def test_list_tasks_starts_empty(client):
    assert client.get("/api/tasks").json() == []


def test_list_tasks_returns_created_tasks(client):
    client.post("/api/tasks", json=payload())
    client.post("/api/tasks", json=payload(owner_name="Bee"))
    assert len(client.get("/api/tasks").json()) == 2


def test_list_tasks_filters_by_owner(client):
    client.post("/api/tasks", json=payload(owner_name="Ann"))
    client.post("/api/tasks", json=payload(owner_name="Bee"))
    result = client.get("/api/tasks", params={"owner": "Bee"}).json()
    assert [t["owner_name"] for t in result] == ["Bee"]


def test_list_tasks_filters_by_overdue(client):
    client.post("/api/tasks", json=payload(start_date=None, due_date="2020-01-01"))
    client.post("/api/tasks", json=payload())
    result = client.get("/api/tasks", params={"overdue": "true"}).json()
    assert len(result) == 1
    assert result[0]["is_overdue"] is True


def test_patch_updates_only_the_sent_field(client):
    created = client.post("/api/tasks", json=payload()).json()
    updated = client.patch(
        f"/api/tasks/{created['id']}", json={"progress_pct": 90}
    ).json()
    assert updated["progress_pct"] == 90
    assert updated["title"] == created["title"]
    assert updated["status"] == created["status"]


def test_patch_allows_status_and_progress_to_disagree(client):
    created = client.post("/api/tasks", json=payload()).json()
    updated = client.patch(
        f"/api/tasks/{created['id']}",
        json={"status": "On Hold", "progress_pct": 40},
    ).json()
    assert updated["status"] == "On Hold"
    assert updated["progress_pct"] == 40


def test_patch_missing_task_returns_404(client):
    response = client.patch("/api/tasks/9999", json={"progress_pct": 10})
    assert response.status_code == 404
    assert "not found" in response.json()["detail"].lower()


def test_patch_rejects_due_date_before_stored_start_date(client):
    created = client.post("/api/tasks", json=payload(start_date="2026-09-01")).json()
    response = client.patch(
        f"/api/tasks/{created['id']}", json={"due_date": "2026-08-01"}
    )
    assert response.status_code == 422
    assert "due_date" in response.text


def test_delete_task(client):
    created = client.post("/api/tasks", json=payload()).json()
    assert client.delete(f"/api/tasks/{created['id']}").status_code == 204
    assert client.get("/api/tasks").json() == []


def test_delete_missing_task_returns_404(client):
    assert client.delete("/api/tasks/9999").status_code == 404


def test_blank_title_returns_422(client):
    response = client.post("/api/tasks", json=payload(title="   "))
    assert response.status_code == 422
    assert "title" in response.text


def test_progress_over_100_returns_422(client):
    response = client.post("/api/tasks", json=payload(progress_pct=150))
    assert response.status_code == 422
    assert "progress_pct" in response.text


def test_unknown_status_returns_422(client):
    response = client.post("/api/tasks", json=payload(status="Finished"))
    assert response.status_code == 422


def test_due_before_start_returns_422_on_create(client):
    response = client.post(
        "/api/tasks", json=payload(start_date="2026-09-01", due_date="2026-08-01")
    )
    assert response.status_code == 422
    assert "due_date" in response.text


def test_creating_a_task_registers_the_owner_as_a_person(client):
    client.post("/api/tasks", json=payload(owner_name="Cee"))
    assert "Cee" in client.get("/api/people").json()
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `python -m pytest tests/test_api.py -v`
Expected: collection error — `ModuleNotFoundError: No module named 'src.app'`.

- [ ] **Step 3: Write the minimal implementation**

Create `src/app.py`:

```python
"""FastAPI application: JSON API plus the static frontend.

Route handlers validate input, call the repository, and shape responses.
They contain no SQL.
"""

import logging
import sqlite3
from datetime import date
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Response
from fastapi.responses import JSONResponse

from config import settings
from src import db, repository as repo, schemas

logger = logging.getLogger("web_tracking")

WEB_DIR = Path(__file__).resolve().parent / "web"

app = FastAPI(title="Web-Tracking", version="1.0.0")


_schema_ready = False


def get_db():
    """Yield a connection for the life of one request.

    The schema is created on the first real request rather than at startup.
    A startup hook would run even when tests override this dependency, which
    would create the production database file during a test run.
    """
    global _schema_ready
    with db.get_conn(settings.DB_PATH) as conn:
        if not _schema_ready:
            db.init_schema(conn)
            _schema_ready = True
        yield conn


def _to_storage(values: dict) -> dict:
    """Convert date objects to the ISO strings the database stores."""
    return {
        key: (value.isoformat() if isinstance(value, date) else value)
        for key, value in values.items()
    }


@app.exception_handler(sqlite3.Error)
def handle_database_error(request, exc: sqlite3.Error):
    """Log the detail, tell the browser nothing about our internals."""
    logger.exception("database error on %s", request.url.path)
    return JSONResponse(
        status_code=500, content={"detail": "A database error occurred."}
    )


@app.get("/api/tasks")
def list_tasks(
    owner: str | None = None,
    status: str | None = None,
    project: str | None = None,
    overdue: bool = False,
    conn: sqlite3.Connection = Depends(get_db),
):
    return repo.list_tasks(
        conn, owner=owner, status=status, project=project, overdue=overdue
    )


@app.post("/api/tasks", status_code=201)
def create_task(
    task: schemas.TaskCreate, conn: sqlite3.Connection = Depends(get_db)
):
    values = _to_storage(task.model_dump())
    created = repo.create_task(conn, values)
    # Keep the dropdown honest: anyone who owns a task is a known person.
    repo.add_person(conn, created["owner_name"])
    return created


@app.patch("/api/tasks/{task_id}")
def update_task(
    task_id: int,
    changes: schemas.TaskUpdate,
    conn: sqlite3.Connection = Depends(get_db),
):
    existing = repo.get_task(conn, task_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Task not found")

    sent = changes.model_dump(exclude_unset=True)

    # A PATCH may send only one of the two dates; the other is already
    # stored, so the ordering rule can only be checked after merging.
    merged_start = sent.get("start_date", existing["start_date"])
    merged_due = sent.get("due_date", existing["due_date"])
    try:
        schemas.check_date_order(
            _as_date(merged_start), _as_date(merged_due)
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return repo.update_task(conn, task_id, _to_storage(sent))


def _as_date(value):
    if value is None or isinstance(value, date):
        return value
    return date.fromisoformat(value)


@app.delete("/api/tasks/{task_id}", status_code=204)
def delete_task(task_id: int, conn: sqlite3.Connection = Depends(get_db)):
    if not repo.delete_task(conn, task_id):
        raise HTTPException(status_code=404, detail="Task not found")
    return Response(status_code=204)
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `python -m pytest tests/test_api.py -v`
Expected: 15 pass and `test_creating_a_task_registers_the_owner_as_a_person` fails — `GET /api/people` does not exist yet. That route arrives in Task 7; leave the test failing and move on.

- [ ] **Step 5: Commit**

```bash
git add src/app.py tests/test_api.py tests/conftest.py
git commit -m "feat: task API routes"
```

---

## Task 7: People route, summary route, and the static mount

**Files:**
- Modify: `src/app.py` (append routes; the static mount must be last in the file)
- Modify: `tests/test_api.py` (append)
- Create: `src/web/index.html` (placeholder so the mount has a directory)

**Interfaces:**
- Consumes: everything from Task 6.
- Produces: `GET /api/people`, `POST /api/people`, `GET /api/summary`, and the static mount serving `src/web/` at `/`.

- [ ] **Step 1: Write the failing test**

Append to `tests/test_api.py`:

```python
def test_people_starts_empty(client):
    assert client.get("/api/people").json() == []


def test_post_person_then_list(client):
    assert client.post("/api/people", json={"name": "Ann"}).status_code == 201
    assert client.get("/api/people").json() == ["Ann"]


def test_post_person_is_idempotent(client):
    client.post("/api/people", json={"name": "Ann"})
    client.post("/api/people", json={"name": "Ann"})
    assert client.get("/api/people").json() == ["Ann"]


def test_post_blank_person_returns_422(client):
    assert client.post("/api/people", json={"name": "   "}).status_code == 422


def test_summary_shape_on_empty_database(client):
    body = client.get("/api/summary").json()
    assert set(body) == {
        "active_tasks",
        "overdue",
        "due_this_week",
        "avg_progress",
        "per_person",
        "by_status",
        "by_project",
    }
    assert body["active_tasks"] == 0


def test_summary_counts_active_tasks(client):
    client.post("/api/tasks", json=payload(status="In Progress"))
    client.post("/api/tasks", json=payload(status="Done"))
    assert client.get("/api/summary").json()["active_tasks"] == 1


def test_index_page_is_served_at_root(client):
    response = client.get("/")
    assert response.status_code == 200
    assert "text/html" in response.headers["content-type"]
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `python -m pytest tests/test_api.py -v`
Expected: the 7 new tests fail with 404s, and `test_creating_a_task_registers_the_owner_as_a_person` from Task 6 still fails.

- [ ] **Step 3: Write the minimal implementation**

Append to `src/app.py`, keeping the static mount as the final statement in the file:

```python
@app.get("/api/people")
def list_people(conn: sqlite3.Connection = Depends(get_db)):
    return repo.list_people(conn)


@app.post("/api/people", status_code=201)
def add_person(
    person: schemas.PersonCreate, conn: sqlite3.Connection = Depends(get_db)
):
    return {"name": repo.add_person(conn, person.name)}


@app.get("/api/summary")
def get_summary(conn: sqlite3.Connection = Depends(get_db)):
    return repo.summary(conn)


# Must stay last: this mount claims "/" and would otherwise shadow the API.
app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")
```

Add the import at the top of `src/app.py`, beside the other FastAPI imports:

```python
from fastapi.staticfiles import StaticFiles
```

Create `src/web/index.html` as a placeholder so the mount has a directory to serve. Task 8 replaces it:

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Web-Tracking</title>
  </head>
  <body>
    <p>Placeholder. Replaced in Task 8.</p>
  </body>
</html>
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `python -m pytest tests/ -v`
Expected: all tests pass, including `test_creating_a_task_registers_the_owner_as_a_person` from Task 6. Total 85.

- [ ] **Step 5: Verify the server actually starts**

Run: `python -m uvicorn src.app:app --port 8000`
Open `http://127.0.0.1:8000/docs` and confirm all seven endpoints are listed. Open `http://127.0.0.1:8000/` and confirm the placeholder page loads. Stop the server with Ctrl+C.

- [ ] **Step 6: Commit**

```bash
git add src/app.py src/web/index.html tests/test_api.py
git commit -m "feat: people and summary routes, static frontend mount"
```

---

## Task 8: Frontend shell — page structure, API client, state, and the name gate

**Files:**
- Modify: `src/web/index.html` (replace the placeholder)
- Create: `src/web/css/variables.css`, `base.css`, `layout.css`
- Create: `src/web/js/api.js`, `state.js`, `gate.js`, `init.js`

**Interfaces:**
- Consumes: the API from Tasks 6 and 7.
- Produces (all ES modules):
  - `api.js`: `listTasks(filters)`, `createTask(data)`, `updateTask(id, changes)`, `deleteTask(id)`, `listPeople()`, `addPerson(name)`, `getSummary()`. Each returns parsed JSON and throws an `Error` whose `message` is a readable server message on a non-OK response.
  - `state.js`: `getCurrentUser()`, `setCurrentUser(name)`, `clearCurrentUser()`, `getPeople()`, `setPeople(list)`
  - `gate.js`: `showGate()`, `hideGate()`, `initGate(onSignIn)`
  - `init.js`: boot sequence, tab switching, `showError(message)`, `clearError()`

**Verification:** frontend tasks are checked in the browser, not by pytest. Task 14 adds an automated smoke test once all screens exist.

- [ ] **Step 1: Write the page structure**

Replace `src/web/index.html`:

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Web-Tracking</title>
    <link rel="stylesheet" href="css/variables.css" />
    <link rel="stylesheet" href="css/base.css" />
    <link rel="stylesheet" href="css/layout.css" />
    <link rel="stylesheet" href="css/table.css" />
    <link rel="stylesheet" href="css/dashboard.css" />
    <link rel="stylesheet" href="css/modal.css" />
  </head>
  <body>
    <div id="error-banner" class="error-banner" hidden></div>

    <!-- Name gate: shown until a user is chosen -->
    <section id="gate" class="gate" hidden>
      <div class="gate-card">
        <h1>Web-Tracking</h1>
        <p>Choose your name to continue.</p>
        <label for="gate-select">Team member</label>
        <select id="gate-select"></select>
        <label for="gate-new">Or add a new name</label>
        <input id="gate-new" type="text" placeholder="Type your name" />
        <button id="gate-submit" type="button">Continue</button>
        <p id="gate-error" class="field-error" hidden></p>
      </div>
    </section>

    <!-- Main app: shown once a user is chosen -->
    <div id="app" hidden>
      <header class="app-header">
        <h1>Web-Tracking</h1>
        <div class="app-header-user">
          <span id="current-user"></span>
          <button id="switch-user" type="button">Switch user</button>
        </div>
      </header>

      <nav class="tabs" role="tablist">
        <button class="tab is-active" data-screen="my-tasks" role="tab">
          My Tasks
        </button>
        <button class="tab" data-screen="team" role="tab">Team View</button>
        <button class="tab" data-screen="dashboard" role="tab">Dashboard</button>
      </nav>

      <main>
        <section id="screen-my-tasks" class="screen">
          <div class="screen-bar">
            <h2>My Tasks</h2>
            <button id="add-task" type="button" class="primary">+ Add Task</button>
          </div>
          <div id="my-tasks-table"></div>
        </section>

        <section id="screen-team" class="screen" hidden>
          <div class="screen-bar">
            <h2>Team View</h2>
          </div>
          <div id="team-filters" class="filters"></div>
          <div id="team-table"></div>
        </section>

        <section id="screen-dashboard" class="screen" hidden>
          <div class="screen-bar">
            <h2>Dashboard</h2>
          </div>
          <div id="dashboard"></div>
        </section>
      </main>
    </div>

    <div id="modal-root"></div>

    <script type="module" src="js/init.js"></script>
  </body>
</html>
```

- [ ] **Step 2: Write the API client**

Create `src/web/js/api.js`:

```javascript
// Every fetch in the application lives here. Nothing else calls the network.

const BASE = "/api";

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(BASE + path, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
  } catch (cause) {
    // A network-level failure means the server is not answering at all.
    throw new Error("The server is not responding. Is it running?");
  }

  if (response.status === 204) return null;

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(readableError(body, response.status));
  }
  return body;
}

// FastAPI returns 422 detail as a list of per-field objects. Turn that into
// one sentence a person can act on.
function readableError(body, status) {
  if (!body) return `Request failed (${status}).`;
  const detail = body.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) => {
        const field = (item.loc || []).filter((p) => p !== "body").join(".");
        return field ? `${field}: ${item.msg}` : item.msg;
      })
      .join("; ");
  }
  return `Request failed (${status}).`;
}

function query(filters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== null && value !== undefined && value !== "" && value !== false) {
      params.set(key, value);
    }
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

export const listTasks = (filters) => request(`/tasks${query(filters)}`);

export const createTask = (data) =>
  request("/tasks", { method: "POST", body: JSON.stringify(data) });

export const updateTask = (id, changes) =>
  request(`/tasks/${id}`, { method: "PATCH", body: JSON.stringify(changes) });

export const deleteTask = (id) => request(`/tasks/${id}`, { method: "DELETE" });

export const listPeople = () => request("/people");

export const addPerson = (name) =>
  request("/people", { method: "POST", body: JSON.stringify({ name }) });

export const getSummary = () => request("/summary");
```

- [ ] **Step 3: Write state and the name gate**

Create `src/web/js/state.js`:

```javascript
// Who is using the app, and the names we know about.
// localStorage is a convenience only: losing it costs one dropdown click,
// never any task data.

const USER_KEY = "webTracking.currentUser";

let people = [];

export function getCurrentUser() {
  try {
    return localStorage.getItem(USER_KEY);
  } catch {
    return null;
  }
}

export function setCurrentUser(name) {
  try {
    localStorage.setItem(USER_KEY, name);
  } catch {
    // Private browsing or blocked storage. The session still works; the
    // user just re-picks their name next visit.
  }
}

export function clearCurrentUser() {
  try {
    localStorage.removeItem(USER_KEY);
  } catch {
    // Nothing to do.
  }
}

export const getPeople = () => people;
export const setPeople = (list) => {
  people = list;
};
```

Create `src/web/js/gate.js`:

```javascript
import * as api from "./api.js";
import { setCurrentUser, setPeople } from "./state.js";

const gate = () => document.getElementById("gate");
const select = () => document.getElementById("gate-select");
const newName = () => document.getElementById("gate-new");
const error = () => document.getElementById("gate-error");

export function showGate() {
  gate().hidden = false;
  document.getElementById("app").hidden = true;
}

export function hideGate() {
  gate().hidden = true;
  document.getElementById("app").hidden = false;
}

function showFieldError(message) {
  const node = error();
  node.textContent = message;
  node.hidden = false;
}

export async function populatePeople() {
  const names = await api.listPeople();
  setPeople(names);

  // Built with the DOM API, not an HTML string. Names are user-supplied and
  // stored server-side, so a name like `"><img src=x onerror=...>` rendered
  // through innerHTML would be stored XSS firing for every later visitor.
  // new Option() sets text and value as data; markup never gets parsed.
  const node = select();
  node.replaceChildren(new Option("-- select --", ""));
  for (const name of names) node.add(new Option(name, name));
}

export function initGate(onSignIn) {
  document.getElementById("gate-submit").addEventListener("click", async () => {
    error().hidden = true;
    const typed = newName().value.trim();
    const picked = select().value;
    const name = typed || picked;

    if (!name) {
      showFieldError("Pick a name or type a new one.");
      return;
    }

    try {
      if (typed) await api.addPerson(typed);
      setCurrentUser(name);
      newName().value = "";
      hideGate();
      await onSignIn(name);
    } catch (err) {
      showFieldError(err.message);
    }
  });
}
```

- [ ] **Step 4: Write the boot sequence**

Create `src/web/js/init.js`. The three `render*` imports are stubbed for now and filled in by Tasks 9, 11 and 12:

```javascript
import * as api from "./api.js";
import { getCurrentUser, clearCurrentUser } from "./state.js";
import { showGate, hideGate, initGate, populatePeople } from "./gate.js";

export function showError(message) {
  const banner = document.getElementById("error-banner");
  banner.textContent = message;
  banner.hidden = false;
}

export function clearError() {
  document.getElementById("error-banner").hidden = true;
}

// Replaced with the real renderers in Tasks 9, 11 and 12.
export async function refreshAll() {
  clearError();
}

// Each screen re-renders when its tab is shown. Without this, an inline edit
// in My Tasks would leave the Dashboard tiles and the Team View rows stale
// until a reload -- and a stale number is worse than no number, because
// someone acts on it. Refreshing on show also keeps a one-field edit to a
// single request, which calling refreshAll() from every edit would not.
const RENDERERS = {
  "my-tasks": renderMyTasks,
  team: renderTeam,
  dashboard: renderDashboard,
};

function initTabs() {
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      document
        .querySelectorAll(".tab")
        .forEach((other) => other.classList.remove("is-active"));
      tab.classList.add("is-active");

      const target = tab.dataset.screen;
      document.querySelectorAll(".screen").forEach((screen) => {
        screen.hidden = screen.id !== `screen-${target}`;
      });

      const render = RENDERERS[target];
      if (render) render();
    });
  });
}

async function boot() {
  initTabs();
  initGate(async (name) => {
    document.getElementById("current-user").textContent = name;
    await refreshAll();
  });

  document.getElementById("switch-user").addEventListener("click", async () => {
    clearCurrentUser();
    try {
      await populatePeople();
    } catch (err) {
      // Surface the failure, but still return to the gate: an unguarded
      // rejection here would strand the user in the app with no gate and
      // no error, and no way back.
      showError(err.message);
    }
    showGate();
  });

  try {
    await populatePeople();
  } catch (err) {
    showError(err.message);
    showGate();
    return;
  }

  const user = getCurrentUser();
  if (user) {
    document.getElementById("current-user").textContent = user;
    hideGate();
    await refreshAll();
  } else {
    showGate();
  }
}

boot();
```

- [ ] **Step 5: Write the structural CSS**

These three files carry layout only. `/superdesign` replaces the visual layer in Task 15, so keep the styling plain and the class names stable.

Create `src/web/css/variables.css`:

```css
:root {
  --color-bg: #f6f7f9;
  --color-surface: #ffffff;
  --color-border: #d9dde3;
  --color-text: #1c2430;
  --color-muted: #66707d;
  --color-accent: #2563eb;
  --color-danger: #c0392b;
  --color-warning: #b7791f;
  --color-success: #1e7f4f;

  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 24px;
  --space-6: 32px;

  --radius: 6px;
  --font: -apple-system, "Segoe UI", Roboto, "Noto Sans Thai", sans-serif;
}
```

Create `src/web/css/base.css`:

```css
* {
  box-sizing: border-box;
}

/* An author `display` rule outranks the browser's own [hidden] rule, so any
   element given a display value would silently ignore the hidden attribute.
   The app hides the gate, the app shell, every screen and both error slots
   this way, so enforce it once, globally. */
[hidden] {
  display: none !important;
}

body {
  margin: 0;
  font-family: var(--font);
  background: var(--color-bg);
  color: var(--color-text);
  font-size: 14px;
}

h1 {
  font-size: 20px;
  margin: 0;
}
h2 {
  font-size: 16px;
  margin: 0;
}

button {
  font: inherit;
  padding: var(--space-2) var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  background: var(--color-surface);
  cursor: pointer;
}

button.primary {
  background: var(--color-accent);
  border-color: var(--color-accent);
  color: #fff;
}

input,
select,
textarea {
  font: inherit;
  padding: var(--space-2);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  background: var(--color-surface);
  color: inherit;
  width: 100%;
}

label {
  display: block;
  margin-top: var(--space-3);
  margin-bottom: var(--space-1);
  color: var(--color-muted);
  font-size: 12px;
}

.field-error {
  color: var(--color-danger);
  font-size: 12px;
  margin: var(--space-1) 0 0;
}
```

Create `src/web/css/layout.css`:

```css
.error-banner {
  background: var(--color-danger);
  color: #fff;
  padding: var(--space-3) var(--space-5);
}

.gate {
  display: grid;
  place-items: center;
  min-height: 100vh;
  padding: var(--space-4);
}

.gate-card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  padding: var(--space-6);
  width: min(380px, 100%);
}

.gate-card button {
  margin-top: var(--space-4);
  width: 100%;
}

.app-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: var(--space-4) var(--space-5);
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border);
}

.app-header-user {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.tabs {
  display: flex;
  gap: var(--space-1);
  padding: 0 var(--space-5);
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border);
}

.tab {
  border: none;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  background: none;
  color: var(--color-muted);
}

.tab.is-active {
  color: var(--color-accent);
  border-bottom-color: var(--color-accent);
}

main {
  padding: var(--space-5);
}

.screen-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: var(--space-4);
}

.filters {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
}

.filters label {
  margin: 0;
}

.filters > div {
  min-width: 160px;
}
```

Create empty placeholder files `src/web/css/table.css`, `src/web/css/dashboard.css` and `src/web/css/modal.css` so the stylesheet links in `index.html` do not 404. Tasks 9, 10 and 12 fill them.

- [ ] **Step 6: Verify in the browser**

Run: `python -m uvicorn src.app:app --port 8000`
Open `http://127.0.0.1:8000/`. Confirm:
1. The name gate appears with an empty dropdown and a text field.
2. Typing a name and clicking Continue hides the gate and shows the header with that name and three tabs.
3. Clicking each tab switches the visible section.
4. Reloading the page goes straight to the app, not the gate.
5. Clicking "Switch user" returns to the gate, and the dropdown now contains the name you typed.

Stop the server.

- [ ] **Step 7: Commit**

```bash
git add src/web
git commit -m "feat: frontend shell, API client, and name gate"
```

---

## Task 9: Task table rendering and inline editing

**Files:**
- Create: `src/web/js/utils.js`
- Create: `src/web/js/render-tasks.js`
- Modify: `src/web/css/table.css`
- Modify: `src/web/js/init.js` (wire `refreshAll` to render My Tasks)

**Interfaces:**
- Consumes: `api.js`, `state.js`, `init.js:showError`.
- Produces:
  - `utils.js`: `escapeHtml(value) -> string` — the project's only HTML escaper, shared by every renderer
  - `renderTasks(container, tasks, options)` — `options` is `{ showOwner: boolean, onChanged: function }`
  - `renderMyTasks()` — fetches the current user's tasks and renders them into `#my-tasks-table`

Inline editing sends a `PATCH` with only the changed field. Status and progress are independent, so changing one never touches the other.

- [ ] **Step 1: Write the shared escaper**

Every renderer injects task text into HTML strings, so all of them need the
same escaping. One definition, imported everywhere: a second copy would drift,
and drift in an escaper is an injection hole.

Create `src/web/js/utils.js`:

```javascript
// Shared helpers. Imported by every renderer.

export function escapeHtml(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
```

- [ ] **Step 2: Write the renderer**

Create `src/web/js/render-tasks.js`:

```javascript
import * as api from "./api.js";
import { getCurrentUser } from "./state.js";
import { showError, clearError } from "./init.js";
import { escapeHtml } from "./utils.js";

const STATUSES = [
  "Not Started",
  "In Progress",
  "Done",
  "On Hold",
  "Cancelled",
];

function statusPill(status) {
  const slug = status.toLowerCase().replaceAll(" ", "-");
  return `<span class="pill pill-${slug}">${escapeHtml(status)}</span>`;
}

function progressBar(pct) {
  return `
    <div class="progress" title="${pct}%">
      <div class="progress-fill" style="width:${pct}%"></div>
      <span class="progress-label">${pct}%</span>
    </div>`;
}

function row(task, showOwner) {
  const ownerCell = showOwner
    ? `<td>${escapeHtml(task.owner_name)}</td>`
    : "";
  return `
    <tr data-id="${task.id}" class="${task.is_overdue ? "is-overdue" : ""}">
      ${ownerCell}
      <td class="cell-title">
        ${escapeHtml(task.title)}
        ${task.is_overdue ? '<span class="flag-overdue">Overdue</span>' : ""}
        ${
          task.description
            ? `<div class="cell-note">${escapeHtml(task.description)}</div>`
            : ""
        }
      </td>
      <td>${escapeHtml(task.given_by)}</td>
      <td>${escapeHtml(task.project)}</td>
      <td>${escapeHtml(task.priority)}</td>
      <td>${escapeHtml(task.start_date)}</td>
      <td class="cell-due">${escapeHtml(task.due_date)}</td>
      <td>${escapeHtml(task.end_date)}</td>
      <td>
        <select class="edit-status" data-id="${task.id}">
          ${STATUSES.map(
            (s) =>
              `<option value="${s}"${
                s === task.status ? " selected" : ""
              }>${s}</option>`
          ).join("")}
        </select>
        ${statusPill(task.status)}
      </td>
      <td class="cell-progress">
        <input
          class="edit-progress"
          type="number"
          min="0"
          max="100"
          step="5"
          value="${task.progress_pct}"
          data-id="${task.id}"
        />
        ${progressBar(task.progress_pct)}
      </td>
      <td class="cell-actions">
        <button type="button" class="act-edit" data-id="${task.id}">Edit</button>
        <button type="button" class="act-delete" data-id="${task.id}">
          Delete
        </button>
      </td>
    </tr>`;
}

export function renderTasks(container, tasks, options = {}) {
  const { showOwner = false, onChanged = () => {} } = options;

  if (!tasks.length) {
    container.innerHTML = '<p class="empty">No tasks yet.</p>';
    return;
  }

  container.innerHTML = `
    <table class="task-table">
      <thead>
        <tr>
          ${showOwner ? "<th>Owner</th>" : ""}
          <th>Task</th>
          <th>Given by</th>
          <th>Project</th>
          <th>Priority</th>
          <th>Start</th>
          <th>Due</th>
          <th>End</th>
          <th>Status</th>
          <th>Progress</th>
          <th></th>
        </tr>
      </thead>
      <tbody>${tasks.map((task) => row(task, showOwner)).join("")}</tbody>
    </table>`;

  container.querySelectorAll(".edit-status").forEach((select) => {
    select.addEventListener("change", async (event) => {
      const id = Number(event.target.dataset.id);
      const task = tasks.find((candidate) => candidate.id === id);
      const restore = () => {
        event.target.value = task.status;
      };
      await patch(
        event.target.dataset.id,
        { status: event.target.value },
        onChanged,
        restore
      );
    });
  });

  container.querySelectorAll(".edit-progress").forEach((input) => {
    input.addEventListener("change", async (event) => {
      const id = Number(event.target.dataset.id);
      const task = tasks.find((candidate) => candidate.id === id);
      // Restore the persisted value on any rejection. A control left showing
      // a number the server never accepted reads as saved, and the user acts
      // on it.
      const restore = () => {
        event.target.value = task.progress_pct;
      };

      const value = Number(event.target.value);
      if (Number.isNaN(value) || value < 0 || value > 100) {
        showError("Progress must be between 0 and 100.");
        restore();
        return;
      }
      await patch(event.target.dataset.id, { progress_pct: value }, onChanged, restore);
    });
  });

  container.querySelectorAll(".act-delete").forEach((button) => {
    button.addEventListener("click", async (event) => {
      const id = event.target.dataset.id;
      if (!confirm("Delete this task?")) return;
      try {
        clearError();
        await api.deleteTask(id);
        await onChanged();
      } catch (err) {
        showError(err.message);
      }
    });
  });
}

async function patch(id, changes, onChanged, onFail) {
  clearError();
  try {
    await api.updateTask(id, changes);
  } catch (err) {
    // The write did not land — put the control back.
    showError(err.message);
    if (onFail) onFail();
    return;
  }
  try {
    await onChanged();
  } catch (err) {
    // The write DID land. Report the refresh failure, but never revert:
    // the server holds the new value and the control is already correct.
    // Reverting here would show a saved value as unsaved, and the user
    // would redo work the server already has.
    showError(err.message);
  }
}

export async function renderMyTasks() {
  const container = document.getElementById("my-tasks-table");
  try {
    clearError();
    const tasks = await api.listTasks({ owner: getCurrentUser() });
    renderTasks(container, tasks, { showOwner: false, onChanged: renderMyTasks });
  } catch (err) {
    showError(err.message);
    container.innerHTML = "";
  }
}
```

- [ ] **Step 3: Write the table CSS**

Replace `src/web/css/table.css`:

```css
.task-table {
  width: 100%;
  border-collapse: collapse;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  overflow: hidden;
}

.task-table th,
.task-table td {
  padding: var(--space-3);
  text-align: left;
  border-bottom: 1px solid var(--color-border);
  vertical-align: top;
}

.task-table th {
  font-size: 12px;
  color: var(--color-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.task-table tr.is-overdue .cell-due {
  color: var(--color-danger);
  font-weight: 600;
}

.flag-overdue {
  display: inline-block;
  margin-left: var(--space-2);
  padding: 0 var(--space-2);
  border-radius: 999px;
  background: var(--color-danger);
  color: #fff;
  font-size: 11px;
}

.cell-note {
  color: var(--color-muted);
  font-size: 12px;
  margin-top: var(--space-1);
  max-width: 320px;
}

.cell-actions {
  white-space: nowrap;
}

.cell-progress {
  min-width: 140px;
}

.pill {
  display: inline-block;
  margin-top: var(--space-1);
  padding: 2px var(--space-2);
  border-radius: 999px;
  font-size: 11px;
  background: var(--color-bg);
  color: var(--color-muted);
}

.pill-in-progress {
  background: #e8f0fe;
  color: var(--color-accent);
}
.pill-done {
  background: #e6f4ec;
  color: var(--color-success);
}
.pill-on-hold {
  background: #fdf3e2;
  color: var(--color-warning);
}
.pill-cancelled {
  background: #f3e6e4;
  color: var(--color-danger);
}

.progress {
  position: relative;
  height: 18px;
  margin-top: var(--space-2);
  background: var(--color-bg);
  border-radius: 999px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: var(--color-accent);
}

.progress-label {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 11px;
  color: var(--color-text);
}

.empty {
  color: var(--color-muted);
  padding: var(--space-5);
  text-align: center;
  background: var(--color-surface);
  border: 1px dashed var(--color-border);
  border-radius: var(--radius);
}

.edit-status,
.edit-progress {
  max-width: 130px;
}
```

- [ ] **Step 4: Wire it into the boot sequence**

In `src/web/js/init.js`, replace the stub `refreshAll` and add the import. Keep the import at the bottom of the import block to avoid a circular-import surprise — `render-tasks.js` imports `showError` from this module, and ES modules resolve that cycle correctly only because both are function declarations, not top-level calls.

```javascript
import { renderMyTasks } from "./render-tasks.js";
```

```javascript
export async function refreshAll() {
  clearError();
  await renderMyTasks();
}
```

- [ ] **Step 5: Verify in the browser**

Run: `python -m uvicorn src.app:app --port 8000`

There is no Add Task form yet, so seed one task from another terminal. Both
dates are in the past so the row is overdue, and the deadline is after the
start date so the API accepts it:

```bash
curl -X POST http://127.0.0.1:8000/api/tasks -H "Content-Type: application/json" -d "{\"owner_name\":\"Ann\",\"title\":\"Seed task\",\"given_by\":\"Chayodom\",\"project\":\"BOM Query\",\"priority\":\"High\",\"status\":\"In Progress\",\"progress_pct\":40,\"start_date\":\"2020-01-01\",\"due_date\":\"2020-06-01\"}"
```

Sign in as `Ann` and confirm:
1. The table shows the task with a 40% progress bar.
2. The row is flagged overdue (the due date is in the past).
3. Changing the status dropdown to `On Hold` persists across a reload, and the progress stays 40%.
4. Changing progress to 70 persists, and the status stays `On Hold` — the two are independent.
5. Delete removes the row after the confirmation.

Stop the server.

- [ ] **Step 6: Commit**

```bash
git add src/web/js/utils.js src/web/js/render-tasks.js src/web/css/table.css src/web/js/init.js
git commit -m "feat: task table with inline status and progress editing"
```

---

## Task 10: Add and edit task form

**Files:**
- Create: `src/web/js/form.js`
- Modify: `src/web/css/modal.css`
- Modify: `src/web/js/init.js` (wire the "+ Add Task" button)
- Modify: `src/web/js/render-tasks.js` (wire the per-row Edit button)

**Interfaces:**
- Consumes: `api.js`, `state.js`.
- Produces: `openTaskForm(task, onSaved)` — `task` is `null` for a new task or an existing task object for an edit; `onSaved` is called after a successful save.

- [ ] **Step 1: Write the form module**

Create `src/web/js/form.js`:

```javascript
import * as api from "./api.js";
import { getCurrentUser, getPeople } from "./state.js";
import { escapeHtml } from "./utils.js";

const STATUSES = ["Not Started", "In Progress", "Done", "On Hold", "Cancelled"];
const PRIORITIES = ["High", "Medium", "Low"];

// Every user-supplied value in this form is injected into an HTML string,
// most of them inside a double-quoted attribute. Escaping lives in this one
// helper so no field can be added later that forgets it: an unescaped title
// like `" onfocus=alert(1) autofocus="` breaks out of the value attribute,
// and a description containing `</textarea>` breaks out of the textarea.
const value = (v) => (v === null || v === undefined ? "" : escapeHtml(v));

function options(list, selected) {
  return list
    .map(
      (item) =>
        `<option value="${item}"${item === selected ? " selected" : ""}>${item}</option>`
    )
    .join("");
}

export function openTaskForm(task, onSaved) {
  const isEdit = Boolean(task);
  const data = task || {
    owner_name: getCurrentUser(),
    title: "",
    description: "",
    given_by: "",
    project: "",
    priority: "Medium",
    status: "Not Started",
    progress_pct: 0,
    start_date: "",
    due_date: "",
    end_date: "",
  };

  const root = document.getElementById("modal-root");
  root.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal" role="dialog" aria-modal="true">
        <h2>${isEdit ? "Edit task" : "Add task"}</h2>
        <form id="task-form">
          <label for="f-title">Task *</label>
          <input id="f-title" name="title" required value="${value(data.title)}" />

          <label for="f-owner">Owner *</label>
          <input
            id="f-owner"
            name="owner_name"
            list="people-list"
            required
            value="${value(data.owner_name)}"
          />
          <datalist id="people-list">
            ${getPeople()
              .map((n) => `<option value="${escapeHtml(n)}"></option>`)
              .join("")}
          </datalist>

          <label for="f-given">Given by</label>
          <input id="f-given" name="given_by" value="${value(data.given_by)}" />

          <label for="f-project">Project</label>
          <input id="f-project" name="project" value="${value(data.project)}" />

          <div class="modal-row">
            <div>
              <label for="f-priority">Priority</label>
              <select id="f-priority" name="priority">
                ${options(PRIORITIES, data.priority)}
              </select>
            </div>
            <div>
              <label for="f-status">Status</label>
              <select id="f-status" name="status">
                ${options(STATUSES, data.status)}
              </select>
            </div>
            <div>
              <label for="f-progress">Progress %</label>
              <input
                id="f-progress"
                name="progress_pct"
                type="number"
                min="0"
                max="100"
                step="5"
                value="${data.progress_pct}"
              />
            </div>
          </div>

          <div class="modal-row">
            <div>
              <label for="f-start">Start date</label>
              <input id="f-start" name="start_date" type="date" value="${value(
                data.start_date
              )}" />
            </div>
            <div>
              <label for="f-due">Deadline</label>
              <input id="f-due" name="due_date" type="date" value="${value(
                data.due_date
              )}" />
            </div>
            <div>
              <label for="f-end">End date</label>
              <input id="f-end" name="end_date" type="date" value="${value(
                data.end_date
              )}" />
            </div>
          </div>

          <label for="f-description">Notes</label>
          <textarea id="f-description" name="description" rows="3">${value(
            data.description
          )}</textarea>

          <p id="form-error" class="field-error" hidden></p>

          <div class="modal-actions">
            <button type="button" id="form-cancel">Cancel</button>
            <button type="submit" class="primary">
              ${isEdit ? "Save changes" : "Add task"}
            </button>
          </div>
        </form>
      </div>
    </div>`;

  const close = () => {
    root.innerHTML = "";
  };

  document.getElementById("form-cancel").addEventListener("click", close);
  root
    .querySelector(".modal-backdrop")
    .addEventListener("click", (event) => {
      if (event.target.classList.contains("modal-backdrop")) close();
    });

  // Suggest today's end date when the user marks a task done. This only
  // fills the field -- nothing is stored until they save.
  document.getElementById("f-status").addEventListener("change", (event) => {
    const endField = document.getElementById("f-end");
    if (event.target.value === "Done" && !endField.value) {
      endField.value = new Date().toISOString().slice(0, 10);
    }
  });

  document.getElementById("task-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorNode = document.getElementById("form-error");
    errorNode.hidden = true;

    const form = new FormData(event.target);
    const body = {};
    for (const [key, raw] of form.entries()) {
      const trimmed = typeof raw === "string" ? raw.trim() : raw;
      body[key] = trimmed === "" ? null : trimmed;
    }
    body.progress_pct = Number(body.progress_pct ?? 0);

    try {
      if (isEdit) {
        await api.updateTask(task.id, body);
      } else {
        await api.createTask(body);
      }
      close();
      await onSaved();
    } catch (err) {
      errorNode.textContent = err.message;
      errorNode.hidden = false;
    }
  });
}
```

- [ ] **Step 2: Write the modal CSS**

Replace `src/web/css/modal.css`:

```css
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(20, 26, 35, 0.45);
  display: grid;
  place-items: center;
  padding: var(--space-4);
  overflow-y: auto;
}

.modal {
  background: var(--color-surface);
  border-radius: var(--radius);
  padding: var(--space-5);
  width: min(620px, 100%);
  max-height: 90vh;
  overflow-y: auto;
}

.modal-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--space-3);
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-3);
  margin-top: var(--space-5);
}

@media (max-width: 640px) {
  .modal-row {
    grid-template-columns: 1fr;
  }
}
```

- [ ] **Step 3: Wire the buttons**

In `src/web/js/init.js`, add the import and the click handler inside `boot()`:

```javascript
import { openTaskForm } from "./form.js";
```

```javascript
  document.getElementById("add-task").addEventListener("click", () => {
    openTaskForm(null, refreshAll);
  });
```

In `src/web/js/render-tasks.js`, add the import and wire the per-row Edit button inside `renderTasks`, next to the delete handler:

```javascript
import { openTaskForm } from "./form.js";
```

```javascript
  container.querySelectorAll(".act-edit").forEach((button) => {
    button.addEventListener("click", (event) => {
      const id = Number(event.target.dataset.id);
      const task = tasks.find((candidate) => candidate.id === id);
      openTaskForm(task, onChanged);
    });
  });
```

- [ ] **Step 4: Verify in the browser**

Run: `python -m uvicorn src.app:app --port 8000`

Sign in and confirm:
1. "+ Add Task" opens the modal with your name pre-filled in Owner.
2. Submitting with an empty Task title is blocked by the browser's `required`.
3. Setting a deadline earlier than the start date and saving shows the server's `due_date` message inside the form, and the modal stays open.
4. A valid save closes the modal and the new row appears in the table.
5. Changing Status to `Done` auto-fills today into End date, and leaving the form without saving stores nothing.
6. Edit on an existing row opens the modal pre-filled, and saving updates the row.

Stop the server.

- [ ] **Step 5: Commit**

```bash
git add src/web/js/form.js src/web/css/modal.css src/web/js/init.js src/web/js/render-tasks.js
git commit -m "feat: add and edit task form"
```

---

## Task 11: Team view with filters

**Files:**
- Create: `src/web/js/render-team.js`
- Modify: `src/web/js/init.js` (render the team screen on tab switch and on refresh)

**Interfaces:**
- Consumes: `api.js`, `state.js`, `render-tasks.js:renderTasks`.
- Produces: `renderTeam()` — draws the filter bar once, then fetches and renders all tasks with the owner column shown.

Filters are applied server-side by passing them to `GET /api/tasks`, so the browser never holds a second copy of the filtering rules.

- [ ] **Step 1: Write the team view**

Create `src/web/js/render-team.js`:

```javascript
import * as api from "./api.js";
import { getPeople } from "./state.js";
import { renderTasks } from "./render-tasks.js";
import { showError, clearError } from "./init.js";
import { escapeHtml } from "./utils.js";

const STATUSES = ["Not Started", "In Progress", "Done", "On Hold", "Cancelled"];

let filters = { owner: "", status: "", project: "", overdue: false };
let filtersDrawn = false;

function projectsFrom(tasks) {
  return [...new Set(tasks.map((t) => t.project).filter(Boolean))].sort();
}

function drawFilters(projects) {
  const bar = document.getElementById("team-filters");
  bar.innerHTML = `
    <div>
      <label for="filter-owner">Person</label>
      <select id="filter-owner">
        <option value="">All</option>
        ${getPeople()
          .map(
            (n) =>
              `<option value="${escapeHtml(n)}"${
                filters.owner === n ? " selected" : ""
              }>${escapeHtml(n)}</option>`
          )
          .join("")}
      </select>
    </div>
    <div>
      <label for="filter-status">Status</label>
      <select id="filter-status">
        <option value="">All</option>
        ${STATUSES.map(
          (s) =>
            `<option value="${s}"${filters.status === s ? " selected" : ""}>${s}</option>`
        ).join("")}
      </select>
    </div>
    <div>
      <label for="filter-project">Project</label>
      <select id="filter-project">
        <option value="">All</option>
        ${projects
          .map(
            (p) =>
              `<option value="${escapeHtml(p)}"${
                filters.project === p ? " selected" : ""
              }>${escapeHtml(p)}</option>`
          )
          .join("")}
      </select>
    </div>
    <div>
      <label for="filter-overdue">Overdue only</label>
      <input id="filter-overdue" type="checkbox" ${filters.overdue ? "checked" : ""} />
    </div>
    <div>
      <label>&nbsp;</label>
      <button type="button" id="filter-clear">Clear filters</button>
    </div>`;

  const update = (key, value) => {
    filters[key] = value;
    renderTeam();
  };

  document
    .getElementById("filter-owner")
    .addEventListener("change", (e) => update("owner", e.target.value));
  document
    .getElementById("filter-status")
    .addEventListener("change", (e) => update("status", e.target.value));
  document
    .getElementById("filter-project")
    .addEventListener("change", (e) => update("project", e.target.value));
  document
    .getElementById("filter-overdue")
    .addEventListener("change", (e) => update("overdue", e.target.checked));
  document.getElementById("filter-clear").addEventListener("click", () => {
    filters = { owner: "", status: "", project: "", overdue: false };
    filtersDrawn = false;
    renderTeam();
  });
}

export async function renderTeam() {
  const container = document.getElementById("team-table");
  try {
    clearError();
    const tasks = await api.listTasks(filters);

    if (!filtersDrawn) {
      // Project options come from the unfiltered set so a filter can never
      // remove the option needed to undo it.
      const all = await api.listTasks({});
      drawFilters(projectsFrom(all));
      filtersDrawn = true;
    }

    renderTasks(container, tasks, { showOwner: true, onChanged: renderTeam });
  } catch (err) {
    showError(err.message);
    container.innerHTML = "";
  }
}
```

- [ ] **Step 2: Wire it into the boot sequence**

In `src/web/js/init.js`, add the import and extend `refreshAll`:

```javascript
import { renderTeam } from "./render-team.js";
```

```javascript
export async function refreshAll() {
  clearError();
  await renderMyTasks();
  await renderTeam();
}
```

- [ ] **Step 3: Verify in the browser**

Run: `python -m uvicorn src.app:app --port 8000`

Create tasks for at least two different owners, two projects, and one with a past deadline. Then confirm:
1. Team View shows every task with an Owner column.
2. Each filter narrows the list correctly, and two filters together narrow it further.
3. "Overdue only" shows exactly the past-deadline active tasks.
4. "Clear filters" restores the full list and resets every control.
5. Editing a status inline from Team View updates the row in place.

Stop the server.

- [ ] **Step 4: Commit**

```bash
git add src/web/js/render-team.js src/web/js/init.js
git commit -m "feat: team view with server-side filters"
```

---

## Task 12: Dashboard

**Files:**
- Create: `src/web/js/render-dashboard.js`
- Modify: `src/web/css/dashboard.css`
- Modify: `src/web/js/init.js` (add to `refreshAll`)

**Interfaces:**
- Consumes: `api.js:getSummary`, `init.js:showError`.
- Produces: `renderDashboard()` — draws four tiles and three breakdowns into `#dashboard`.

All numbers come from `/api/summary`. The browser does no aggregation.

- [ ] **Step 1: Write the dashboard renderer**

Create `src/web/js/render-dashboard.js`:

```javascript
import * as api from "./api.js";
import { showError, clearError } from "./init.js";
import { escapeHtml } from "./utils.js";

function tile(label, value, tone = "") {
  return `
    <div class="tile ${tone}">
      <div class="tile-value">${value}</div>
      <div class="tile-label">${label}</div>
    </div>`;
}

function barChart(rows, labelKey) {
  if (!rows.length) return '<p class="empty">No data yet.</p>';
  const max = Math.max(...rows.map((r) => r.count));
  return rows
    .map(
      (r) => `
      <div class="bar-row">
        <span class="bar-label">${escapeHtml(r[labelKey])}</span>
        <span class="bar-track">
          <span class="bar-fill" style="width:${(r.count / max) * 100}%"></span>
        </span>
        <span class="bar-count">${r.count}</span>
      </div>`
    )
    .join("");
}

// Group the flat per_person rows into one row per person so a reader sees
// each person's whole workload on one line.
function perPersonTable(rows) {
  if (!rows.length) return '<p class="empty">No data yet.</p>';

  const statuses = [...new Set(rows.map((r) => r.status))].sort();
  const people = [...new Set(rows.map((r) => r.owner_name))].sort();

  // Built in one place so the writer and the readers below cannot drift.
  // A plain `owner|status` string would let an owner name containing the
  // separator collide with another person's row and silently misattribute
  // a count; owner names are free text, so don't rely on them not doing that.
  const keyFor = (owner, status) => JSON.stringify([owner, status]);
  const lookup = new Map(
    rows.map((r) => [keyFor(r.owner_name, r.status), r.count])
  );

  const header = statuses.map((s) => `<th>${escapeHtml(s)}</th>`).join("");
  const body = people
    .map((person) => {
      const cells = statuses
        .map((s) => `<td>${lookup.get(keyFor(person, s)) || 0}</td>`)
        .join("");
      const total = statuses.reduce(
        (sum, s) => sum + (lookup.get(keyFor(person, s)) || 0),
        0
      );
      return `<tr><td>${escapeHtml(person)}</td>${cells}<td><strong>${total}</strong></td></tr>`;
    })
    .join("");

  return `
    <table class="task-table">
      <thead><tr><th>Person</th>${header}<th>Total</th></tr></thead>
      <tbody>${body}</tbody>
    </table>`;
}

export async function renderDashboard() {
  const container = document.getElementById("dashboard");
  try {
    clearError();
    const s = await api.getSummary();

    container.innerHTML = `
      <div class="tiles">
        ${tile("Active tasks", s.active_tasks)}
        ${tile("Overdue", s.overdue, s.overdue > 0 ? "tone-danger" : "")}
        ${tile("Due this week", s.due_this_week, s.due_this_week > 0 ? "tone-warning" : "")}
        ${tile("Average progress", `${s.avg_progress}%`)}
      </div>

      <section class="panel">
        <h3>Tasks per person</h3>
        ${perPersonTable(s.per_person)}
      </section>

      <div class="panel-pair">
        <section class="panel">
          <h3>By status</h3>
          ${barChart(s.by_status, "status")}
        </section>
        <section class="panel">
          <h3>By project</h3>
          ${barChart(s.by_project, "project")}
        </section>
      </div>`;
  } catch (err) {
    showError(err.message);
    container.innerHTML = "";
  }
}
```

- [ ] **Step 2: Write the dashboard CSS**

Replace `src/web/css/dashboard.css`:

```css
.tiles {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: var(--space-4);
  margin-bottom: var(--space-5);
}

.tile {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  padding: var(--space-5);
}

.tile-value {
  font-size: 28px;
  font-weight: 600;
}

.tile-label {
  color: var(--color-muted);
  font-size: 12px;
  margin-top: var(--space-1);
}

.tile.tone-danger .tile-value {
  color: var(--color-danger);
}
.tile.tone-warning .tile-value {
  color: var(--color-warning);
}

.panel {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius);
  padding: var(--space-5);
  margin-bottom: var(--space-5);
}

.panel h3 {
  margin: 0 0 var(--space-4);
  font-size: 14px;
}

.panel-pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-5);
}

.bar-row {
  display: grid;
  grid-template-columns: 140px 1fr 40px;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-2);
}

.bar-label {
  font-size: 12px;
  color: var(--color-muted);
}

.bar-track {
  background: var(--color-bg);
  border-radius: 999px;
  height: 14px;
  overflow: hidden;
}

.bar-fill {
  display: block;
  height: 100%;
  background: var(--color-accent);
}

.bar-count {
  text-align: right;
  font-size: 12px;
}

@media (max-width: 900px) {
  .tiles {
    grid-template-columns: repeat(2, 1fr);
  }
  .panel-pair {
    grid-template-columns: 1fr;
  }
}
```

- [ ] **Step 3: Wire it into the boot sequence**

In `src/web/js/init.js`, add the import and extend `refreshAll`:

```javascript
import { renderDashboard } from "./render-dashboard.js";
```

```javascript
export async function refreshAll() {
  clearError();
  await renderMyTasks();
  await renderTeam();
  await renderDashboard();
}
```

- [ ] **Step 4: Verify in the browser**

Run: `python -m uvicorn src.app:app --port 8000`

With tasks across at least two people, several statuses, one overdue and one due within seven days, confirm:
1. Active tasks excludes Done and Cancelled.
2. Overdue matches the count flagged red in Team View, and the tile turns red when it is above zero.
3. Due this week counts tasks due today through seven days out.
4. Average progress matches the mean over active tasks only.
5. The per-person table totals correctly across statuses.
6. Marking a task Done updates every tile after switching tabs.

Stop the server.

- [ ] **Step 5: Commit**

```bash
git add src/web/js/render-dashboard.js src/web/css/dashboard.css src/web/js/init.js
git commit -m "feat: summary dashboard"
```

---

## Task 13: Run script, seed data, and README

**Files:**
- Create: `scripts/run.bat`
- Create: `scripts/seed_demo.py`
- Create: `README.md`

**Interfaces:**
- Consumes: `config.settings`, `src.db`, `src.repository`.
- Produces: a one-double-click start, a demo data seeder, and the migration notes for the internal server.

- [ ] **Step 1: Write the run script**

Create `scripts/run.bat`:

```bat
@echo off
REM Start the Web-Tracking server. Run from anywhere; paths are resolved
REM relative to this script.
cd /d "%~dp0.."
python -m uvicorn src.app:app --host 127.0.0.1 --port 8000 --reload
```

To let teammates reach it over the LAN, change `--host 127.0.0.1` to `--host 0.0.0.0` and allow the port through Windows Firewall.

- [ ] **Step 2: Write the seeder**

Create `scripts/seed_demo.py`:

```python
"""Insert demo tasks so the dashboard has something to show.

Run:  python scripts/seed_demo.py
This only adds rows. It never deletes anything.
"""

import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from config import settings  # noqa: E402
from src import db, repository as repo  # noqa: E402


def iso(offset_days: int) -> str:
    return (date.today() + timedelta(days=offset_days)).isoformat()


DEMO_TASKS = [
    {
        "owner_name": "Ann",
        "title": "Reconcile the BOM export against AX",
        "description": "Compare DMFPURCHLINEENTITY to PURCHLINE for August.",
        "given_by": "Chayodom",
        "project": "BOM Query",
        "priority": "High",
        "status": "In Progress",
        "progress_pct": 60,
        "start_date": iso(-10),
        "due_date": iso(3),
    },
    {
        "owner_name": "Ann",
        "title": "Document the refresh script",
        "given_by": "Chayodom",
        "project": "Refresh Excel",
        "priority": "Low",
        "status": "Not Started",
        "progress_pct": 0,
        "start_date": iso(-2),
        "due_date": iso(20),
    },
    {
        "owner_name": "Bee",
        "title": "Fix the barcode comparison mismatch",
        "description": "PDF and Excel disagree on three SKUs.",
        "given_by": "Chayodom",
        "project": "Compare PDF Barcode",
        "priority": "High",
        "status": "In Progress",
        "progress_pct": 30,
        "start_date": iso(-20),
        "due_date": iso(-4),
    },
    {
        "owner_name": "Bee",
        "title": "Ship the PO duplicate checker",
        "given_by": "Chayodom",
        "project": "Web PO Duplicate",
        "priority": "Medium",
        "status": "Done",
        "progress_pct": 100,
        "start_date": iso(-30),
        "due_date": iso(-6),
        "end_date": iso(-7),
    },
    {
        "owner_name": "Cee",
        "title": "Rewrite the Selenium ACS login flow",
        "given_by": "Ann",
        "project": "Selenium ACS",
        "priority": "Medium",
        "status": "On Hold",
        "progress_pct": 45,
        "start_date": iso(-15),
        "due_date": iso(10),
    },
]


def main() -> None:
    with db.get_conn(settings.DB_PATH) as conn:
        db.init_schema(conn)
        for task in DEMO_TASKS:
            created = repo.create_task(conn, task)
            repo.add_person(conn, created["owner_name"])
    print(f"Seeded {len(DEMO_TASKS)} demo tasks into {settings.DB_PATH}")


if __name__ == "__main__":
    main()
```

- [ ] **Step 3: Run the seeder and confirm it works**

Run: `python scripts/seed_demo.py`
Expected: `Seeded 5 demo tasks into ...tasks.db`

Run: `scripts\run.bat`, then open `http://127.0.0.1:8000/`, sign in as `Ann`, and confirm the dashboard shows 4 active tasks, 1 overdue and 1 due this week.

Those counts assume the database was empty before seeding. The dashboard is
team-wide by design, so any pre-existing tasks are counted too and the numbers
will legitimately be higher. If you are re-running this check, move the existing
`tasks.db` aside rather than deleting rows from it.

- [ ] **Step 4: Write the README**

Create `README.md`:

````markdown
# Web-Tracking

Track the tasks assigned to each member of the team. Members record the work
they have been given and keep the progress current; the lead sees the whole
team's workload in one place.

## Running it

```bash
scripts\run.bat
```

Then open <http://127.0.0.1:8000/>.

To load demo data:

```bash
python scripts/seed_demo.py
```

## How it works

| Layer | File | Responsibility |
|---|---|---|
| Config | `config/settings.py` | Database path, host, port. All overridable by environment variable. |
| Connection | `src/db.py` | Schema and connections. No queries. |
| Data | `src/repository.py` | Every SQL statement in the project. |
| Validation | `src/schemas.py` | Rejects bad input at the boundary. |
| Routes | `src/app.py` | JSON API plus the static frontend mount. |
| Frontend | `src/web/` | Plain HTML, CSS and JavaScript. No build step. |

## Identity

There is no login yet. Each person picks their name from a dropdown or types a
new one, and the choice is remembered in the browser. The dropdown keeps
spelling consistent, which matters because two spellings of one name would
silently split that person's totals on the dashboard.

## Moving to the internal server

1. Copy this folder to the server.
2. Install the dependencies: `pip install -r requirements.txt`.
3. Set the environment variables:
   - `WT_HOST=0.0.0.0`
   - `WT_PORT=8000`
   - `WT_DB_BACKEND=sqlserver`
   - `WT_DB_CONNECTION_STRING=<your ODBC connection string>`
4. Rewrite the connection in `src/db.py`, then update the SQLite-specific SQL,
   which lives in two places:
   - `src/db.py` — the `SCHEMA` constant: `AUTOINCREMENT` becomes
     `IDENTITY(1,1)`, and the `DEFAULT (datetime('now'))` column defaults
     become `GETDATE()`.
   - `src/repository.py` — `date('now')` in the overdue and summary queries
     becomes `CAST(GETDATE() AS DATE)`, and `datetime('now')` in the
     `updated_at` refresh becomes `GETDATE()`.

Nothing else changes. `src/app.py`, `src/schemas.py` and the whole frontend
are database-agnostic by design, which is why all SQL is confined to
`repository.py`.

## Planned next

1. **AD login** replaces the name gate; `tasks` gains an `ad_username` column.
2. SQL Server migration as described above.

## Tests

```bash
python -m pytest tests/ -v
```
````

- [ ] **Step 5: Run the full suite**

Run: `python -m pytest tests/ -v`
Expected: all tests pass.

- [ ] **Step 6: Commit**

```bash
git add scripts README.md
git commit -m "docs: run script, demo seeder, and README"
```

---

## Task 14: End-to-end smoke test

**Files:**
- Create: `tests/test_smoke_ui.py`

**Interfaces:**
- Consumes: the running application.
- Produces: an automated check that the four screens work together in a real browser.

This is the only test that exercises the frontend. It is skipped automatically when Playwright is not installed, so it never blocks the suite on a machine without it.

- [ ] **Step 1: Write the smoke test**

Create `tests/test_smoke_ui.py`:

```python
"""End-to-end smoke test.

Skipped when playwright is not installed. To enable:
    pip install playwright && python -m playwright install chromium
"""

import socket
import threading
import time

import pytest

playwright_api = pytest.importorskip("playwright.sync_api")


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@pytest.fixture
def live_server(db_path):
    import uvicorn

    import sqlite3

    from src import app as app_module, db

    # check_same_thread=False for the same reason conftest.py's client fixture
    # needs it: uvicorn dispatches sync routes onto a worker thread, so a
    # connection created here would raise "SQLite objects created in a thread
    # can only be used in that same thread" as soon as a route touched it.
    connection = sqlite3.connect(db_path, check_same_thread=False)
    connection.row_factory = sqlite3.Row
    db.init_schema(connection)

    def override_get_db():
        yield connection

    app_module.app.dependency_overrides[app_module.get_db] = override_get_db

    port = free_port()
    config = uvicorn.Config(
        app_module.app, host="127.0.0.1", port=port, log_level="error"
    )
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    deadline = time.time() + 10
    while not server.started and time.time() < deadline:
        time.sleep(0.05)
    if not server.started:
        pytest.fail("the test server did not start within 10 seconds")

    yield f"http://127.0.0.1:{port}"

    server.should_exit = True
    thread.join(timeout=10)
    app_module.app.dependency_overrides.clear()
    connection.close()


def test_sign_in_add_task_and_see_it_on_every_screen(live_server):
    with playwright_api.sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        page = browser.new_page()
        page.goto(live_server)

        # Name gate
        page.fill("#gate-new", "Ann")
        page.click("#gate-submit")
        page.wait_for_selector("#app:not([hidden])")
        assert page.inner_text("#current-user") == "Ann"

        # Add a task
        page.click("#add-task")
        page.fill("#f-title", "Smoke test task")
        page.fill("#f-due", "2099-12-31")
        page.select_option("#f-status", "In Progress")
        page.fill("#f-progress", "35")
        page.click("#task-form button[type=submit]")

        page.wait_for_selector(".task-table")
        assert "Smoke test task" in page.inner_text("#my-tasks-table")
        assert "35%" in page.inner_text("#my-tasks-table")

        # Team view shows it with an owner column
        page.click("button[data-screen=team]")
        page.wait_for_selector("#team-table .task-table")
        assert "Ann" in page.inner_text("#team-table")

        # Dashboard counts it. Assert the tile VALUES, not the labels: the
        # labels render unconditionally, so asserting on them would pass
        # against a dashboard showing zeros or stale numbers -- a hollow
        # assertion in the only end-to-end test is worse than none.
        # The database is a fresh tmp file holding exactly this one task,
        # In Progress at 35%, so the numbers are deterministic.
        page.click("button[data-screen=dashboard]")
        page.wait_for_selector(".tiles")

        active_tile = page.locator(".tile", has_text="Active tasks")
        playwright_api.expect(active_tile.locator(".tile-value")).to_have_text("1")

        progress_tile = page.locator(".tile", has_text="Average progress")
        playwright_api.expect(progress_tile.locator(".tile-value")).to_have_text(
            "35%"
        )

        browser.close()
```

- [ ] **Step 2: Run it**

Run: `python -m pytest tests/test_smoke_ui.py -v`

If Playwright is not installed, the test reports as skipped — that is a pass for this step. To actually exercise it:

```bash
pip install playwright
python -m playwright install chromium
python -m pytest tests/test_smoke_ui.py -v
```

Expected when installed: 1 passed.

- [ ] **Step 3: Run the whole suite**

Run: `python -m pytest tests/ -v`
Expected: every test passes or skips. No failures.

- [ ] **Step 4: Commit**

```bash
git add tests/test_smoke_ui.py
git commit -m "test: end-to-end smoke check across all four screens"
```

---

## Task 15: Visual design pass with superdesign

**Files:**
- Modify: `src/web/css/*` (all six files)
- Possibly modify: `src/web/index.html` (class names only, never ids or `data-` attributes)

**Interfaces:**
- Consumes: the working application from Tasks 8-12.
- Produces: the finished visual layer.

Everything up to here is structure. This task is where the app is made to look like something worth using.

- [ ] **Step 1: Invoke the superdesign skill**

Use the `superdesign` skill. Create a project, then a design draft that faithfully reproduces the current UI, passing the real markup as context:

```
superdesign create-project --title "Web-Tracking"
superdesign create-design-draft --project-id <id> --title "Current UI" \
  -p "Faithfully reproduce this team task tracker UI" \
  --context-file src/web/index.html
```

- [ ] **Step 2: Generate variants and present them**

Generate two or three distinct directions with `iterate-design-draft --mode branch` and show them to the user. Do not pick the aesthetic unilaterally — the user asked to choose.

- [ ] **Step 3: Apply the chosen direction to the CSS**

Port the approved design into `src/web/css/`. Constraints that must survive the redesign:

- **Ids and `data-` attributes in `index.html` must not change.** Every JavaScript module selects by id or `data-screen`; renaming one silently breaks a screen.
- **Any class name that appears inside a `querySelectorAll` in `src/web/js/` is a behavioral hook, not decoration.** Dropping one silently kills a feature while every test still passes. Before changing a class name, grep for it under `src/web/js/`.
- The class names used by the renderers must keep working: `task-table`, `pill`, `pill-<status-slug>`, `progress`, `progress-fill`, `progress-label`, `is-overdue`, `flag-overdue`, `cell-title`, `cell-note`, `cell-due`, `cell-actions`, `cell-progress`, `edit-status`, `edit-progress`, `act-edit`, `act-delete`, `tile`, `tile-value`, `tile-label`, `tone-danger`, `tone-warning`, `bar-row`, `bar-label`, `bar-track`, `bar-fill`, `bar-count`, `panel`, `panel-pair`, `tiles`, `empty`, `modal-backdrop`, `modal`, `modal-row`, `modal-actions`, `screen`, `screen-bar`, `tab`, `tabs`, `is-active`, `filters`, `field-error`, `error-banner`, `gate`, `gate-card`, `app-header`, `app-header-user`, `primary`.
- **Keep `[hidden] { display: none !important; }` in `base.css`.** Every screen, the gate, the app shell and both error slots are hidden with the `hidden` attribute. Any author `display` rule outranks the browser's own `[hidden]` rule, so dropping this guard while adding `display:` to `.screen` would render all three tabs at once — with every test still green and nothing failing to point at.
- Overdue must stay legible without relying on color alone — keep the "Overdue" text flag, since a red date is invisible to a red-green colorblind reader.
- Progress percentages must stay readable as numbers, not only as bar lengths.
- Keep the layout usable at 1280px and at phone width.

- [ ] **Step 4: Re-run the smoke test**

Run: `python -m pytest tests/ -v`
Expected: all tests pass. If `test_smoke_ui.py` fails, the redesign broke an id or a class the renderers depend on — fix the CSS, do not weaken the test.

- [ ] **Step 5: Verify in the browser**

Run: `scripts\run.bat`, then walk all four screens and confirm the design holds with real data and with an empty database.

- [ ] **Step 6: Commit**

```bash
git add src/web
git commit -m "style: apply the superdesign visual layer"
```

---

## Self-review notes

**Spec coverage.** Every spec section maps to a task: data model → Task 1; identity → Task 8; task CRUD → Tasks 2, 6, 10; filters → Tasks 3, 6, 11; summary and derived values → Tasks 4, 7, 12; validation → Tasks 5, 6; error handling → Tasks 6, 8; the four screens → Tasks 8-12; testing → Tasks 1-7 and 14; the SQL Server migration path → Tasks 1, 13; the visual layer → Task 15.

**Known cross-task dependency.** `test_creating_a_task_registers_the_owner_as_a_person` is written in Task 6 and only passes once Task 7 adds `GET /api/people`. This is called out in both tasks so an executor working Task 6 alone does not treat it as a defect.

**Deliberately excluded (YAGNI).** No user accounts, no roles or permissions, no soft delete, no audit trail beyond `created_at`/`updated_at`, no pagination, no CSV export, no task dependencies, no attachments, no notifications. Each is easy to add against this schema once it is actually wanted.
