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
