"""Request validation at the system boundary.

Nothing reaches the repository without passing through these models.
"""

from datetime import date
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

Priority = Literal["High", "Medium", "Low"]
# Paired with STATUSES in src/web/js/utils.js -- changing the list here
# without updating that copy leaves the <select> without a matching
# <option>, which silently corrupts data (see the comment on STATUSES).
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


class PersonActiveUpdate(BaseModel):
    """Body of PATCH /api/people/{name}: archive (false) or restore (true)."""

    active: bool
