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


def test_add_person_dedups_case_insensitively(conn):
    first = repo.add_person(conn, "Ann")
    second = repo.add_person(conn, "ann")
    assert first == "Ann"
    assert second == "Ann"
    assert repo.list_people(conn) == ["Ann"]


def test_list_people_excludes_archived_by_default(conn):
    repo.add_person(conn, "Ann")
    repo.add_person(conn, "Bee")
    repo.set_person_active(conn, "Bee", False)
    assert repo.list_people(conn) == ["Ann"]


def test_list_people_include_archived_returns_everyone(conn):
    repo.add_person(conn, "Ann")
    repo.add_person(conn, "Bee")
    repo.set_person_active(conn, "Bee", False)
    assert repo.list_people(conn, include_archived=True) == ["Ann", "Bee"]


def test_set_person_active_is_case_insensitive(conn):
    repo.add_person(conn, "Ann")
    canonical = repo.set_person_active(conn, "ann", False)
    assert canonical == "Ann"
    assert repo.list_people(conn) == []
    assert repo.list_people(conn, include_archived=True) == ["Ann"]


def test_set_person_active_returns_none_for_unknown_name(conn):
    assert repo.set_person_active(conn, "Nobody", False) is None


def test_set_person_active_restores(conn):
    repo.add_person(conn, "Ann")
    repo.set_person_active(conn, "Ann", False)
    canonical = repo.set_person_active(conn, "Ann", True)
    assert canonical == "Ann"
    assert repo.list_people(conn) == ["Ann"]


def test_add_person_on_archived_person_leaves_them_archived(conn):
    """The regression that would otherwise silently disable the feature:
    add_person must find an archived person too (not just active ones) so
    re-typing their name -- at the gate, or as a task owner -- returns their
    canonical spelling without reactivating them."""
    repo.add_person(conn, "Bee")
    repo.set_person_active(conn, "Bee", False)

    result = repo.add_person(conn, "bee")

    assert result == "Bee"
    assert repo.list_people(conn) == []
    assert repo.list_people(conn, include_archived=True) == ["Bee"]


def test_create_task_for_archived_owner_still_works(conn):
    """Archiving must not break task creation: an archived person can still
    be assigned work (e.g. while their existing tasks are being
    reassigned). Mirrors app.py's create_task flow -- resolve owner_name
    through add_person first, then create the task -- since canonicalizing
    is app.py's job, not create_task's (see test_api.py for the true
    end-to-end version through the HTTP layer)."""
    repo.add_person(conn, "Bee")
    repo.set_person_active(conn, "Bee", False)

    canonical = repo.add_person(conn, "bee")
    created = repo.create_task(conn, make_task(owner_name=canonical))

    assert created["owner_name"] == "Bee"
    assert repo.list_people(conn, include_archived=True) == ["Bee"]
    assert repo.list_people(conn) == []
