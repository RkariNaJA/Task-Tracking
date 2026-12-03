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
from fastapi.staticfiles import StaticFiles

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
    # Resolve the owner to its canonical spelling before storing, so "ann" and
    # "Ann" cannot split one person across two owner_name values -- list_tasks
    # matches owner_name exactly, so a split owner sees an empty task list.
    # Keep the dropdown honest: anyone who owns a task is a known person.
    values["owner_name"] = repo.add_person(conn, values["owner_name"])
    created = repo.create_task(conn, values)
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

    # Resolve the owner to its canonical spelling before storing -- same
    # reasoning as create_task. Only when owner_name was actually sent: the
    # exclude_unset distinction ("not sent" vs. "sent as null") must survive.
    if "owner_name" in sent:
        sent["owner_name"] = repo.add_person(conn, sent["owner_name"])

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


@app.get("/api/people")
def list_people(
    include_archived: bool = False, conn: sqlite3.Connection = Depends(get_db)
):
    """Active names only by default -- the shape pickers rely on.

    include_archived=true is a lens onto everyone instead: the management
    panel and the Team View person filter need to show who is archived, so
    a bare array of names would not carry enough information for them. The
    active set is fetched a second time (not derived from the archived
    flag on a joined query -- there isn't one at the SQL layer here) purely
    to mark each name; both calls stay inside repo.list_people, so no SQL
    leaks into this module.
    """
    if not include_archived:
        return repo.list_people(conn)

    all_people = repo.list_people(conn, include_archived=True)
    active = set(repo.list_people(conn))
    return [{"name": name, "active": name in active} for name in all_people]


@app.post("/api/people", status_code=201)
def add_person(
    person: schemas.PersonCreate, conn: sqlite3.Connection = Depends(get_db)
):
    return {"name": repo.add_person(conn, person.name)}


@app.patch("/api/people/{name}")
def set_person_active(
    name: str,
    changes: schemas.PersonActiveUpdate,
    conn: sqlite3.Connection = Depends(get_db),
):
    """Archive or restore a person. Adds no roles or permission checks --
    that is deliberately out of scope until AD login owns the permission
    question; this only changes whether the name is offered when assigning
    new work. Existing tasks are untouched."""
    canonical = repo.set_person_active(conn, name, changes.active)
    if canonical is None:
        raise HTTPException(status_code=404, detail="Person not found")
    return {"name": canonical, "active": changes.active}


@app.get("/api/summary")
def get_summary(conn: sqlite3.Connection = Depends(get_db)):
    return repo.summary(conn)


class RevalidatingStaticFiles(StaticFiles):
    """Static files that browsers must re-check on every load.

    Without a Cache-Control header, browsers guess a freshness lifetime and
    keep serving old CSS/JS after a deploy without asking the server.
    "no-cache" still allows caching, but forces a conditional request, which
    costs a 304 when nothing changed.
    """

    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = "no-cache"
        return response


# Must stay last: this mount claims "/" and would otherwise shadow the API.
app.mount("/", RevalidatingStaticFiles(directory=WEB_DIR, html=True), name="web")
