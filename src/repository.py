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


def list_people(conn: sqlite3.Connection, include_archived: bool = False) -> list[str]:
    """List known people, ordered by name.

    Active only by default -- pickers used to assign new work (the sign-in
    gate, the task form's owner field) must not offer someone who has left.
    Pass include_archived=True for a lens onto everyone, active or not, such
    as a filter that needs to find a departed person's existing tasks.
    """
    where = "" if include_archived else " WHERE active = 1"
    rows = conn.execute(f"SELECT name FROM people{where} ORDER BY name").fetchall()
    return [row["name"] for row in rows]


def add_person(conn: sqlite3.Connection, name: str) -> str:
    """Record a team member's name. Safe to call with a name already stored.

    Matching is case-insensitive so "ann" and "Ann" resolve to one person:
    if a name already exists under any casing, that stored spelling is
    returned unchanged rather than inserting a second row. This is done
    with a Python-side comparison (not `COLLATE NOCASE`) so the behavior
    doesn't depend on a SQLite-specific collation that would need
    reproducing during the SQL Server migration.

    Looks across archived people too (include_archived=True), and never
    touches `active`: an archived person re-entered here -- at the gate, or
    as a task owner -- must stay archived. Reactivation is only ever the
    explicit action in set_person_active; if this looked at active people
    only, re-typing an archived name would silently un-archive them just by
    slipping past a match, which would make the whole feature undo itself.
    """
    cleaned = (name or "").strip()
    if not cleaned:
        raise ValueError("name must not be empty")

    existing = list_people(conn, include_archived=True)
    for stored in existing:
        if stored.lower() == cleaned.lower():
            return stored

    conn.execute("INSERT OR IGNORE INTO people (name) VALUES (?)", (cleaned,))
    conn.commit()
    return cleaned


def set_person_active(conn: sqlite3.Connection, name: str, active: bool) -> str | None:
    """Archive or restore a person. Returns the stored canonical spelling.

    Matched case-insensitively, the same way as add_person, and for the
    same reason: the name typed to archive or restore someone need not
    match the casing it was originally stored under. Returns None if no
    such person exists at all.
    """
    cleaned = (name or "").strip()
    if not cleaned:
        return None

    for stored in list_people(conn, include_archived=True):
        if stored.lower() == cleaned.lower():
            conn.execute(
                "UPDATE people SET active = ? WHERE name = ?",
                (1 if active else 0, stored),
            )
            conn.commit()
            return stored

    return None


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
