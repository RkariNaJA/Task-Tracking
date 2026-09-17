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
