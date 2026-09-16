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
