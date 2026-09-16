# Web-Tracking — Design Spec

**Date:** 2026-09-16
**Status:** Approved for planning

## Purpose

Track the tasks assigned to each member of the team. Members enter the tasks
they have been given and keep the progress current. The lead sees the whole
team's workload in one place.

Today the app runs locally. When it goes live it moves to the internal server.
The design makes that move a configuration change, not a rewrite.

## Scope

**In scope:** task CRUD, per-member task list, team-wide view with filters,
summary dashboard, temporary name-based identity.

**Out of scope (later phases):** Active Directory login, notifications,
file attachments, comment threads, task dependencies, time logging.

## Identity (temporary)

There is no authentication yet. On first visit the user picks their name from a
dropdown of known team members or types a new one, which is then added to the
list. The choice is remembered locally so returning users land directly in
their task list. A "Switch user" control clears it.

The dropdown exists to keep spelling consistent. Free-typed names would split
one person's tasks across two spellings, which would silently corrupt every
per-person total on the dashboard.

This screen is deliberately shaped like a login so the AD page replaces it in
place. When AD arrives, `owner_name` gains a companion `ad_username` column and
the gate is swapped; no other part of the schema or UI moves.

## Data model

### Table: `tasks`

| Field | Type | Constraints |
|---|---|---|
| `id` | INTEGER | Primary key, autoincrement |
| `owner_name` | TEXT | Required. The member the task belongs to |
| `title` | TEXT | Required, non-empty |
| `description` | TEXT | Optional free text |
| `given_by` | TEXT | Optional. Who assigned the task |
| `project` | TEXT | Optional category tag |
| `priority` | TEXT | One of: High, Medium, Low. Default Medium |
| `status` | TEXT | One of: Not Started, In Progress, Done, On Hold, Cancelled. Default Not Started |
| `progress_pct` | INTEGER | 0-100 inclusive. Default 0 |
| `start_date` | DATE | Optional |
| `due_date` | DATE | Optional. The deadline |
| `end_date` | DATE | Optional. When work actually finished |
| `created_at` | TIMESTAMP | Set on insert |
| `updated_at` | TIMESTAMP | Set on every update |

`status` and `progress_pct` are independent. A task may be On Hold at 40% or
Cancelled at 80%. The UI does not force them into agreement.

`due_date` is the deadline; `end_date` is the actual finish. Both are stored
because the difference between them is what tells you whether work landed on
time. When status changes to Done and `end_date` is empty, the form pre-fills
today's date as a suggestion the user can override. It is never written
without the user saving the form.

### Table: `people`

| Field | Type | Constraints |
|---|---|---|
| `id` | INTEGER | Primary key, autoincrement |
| `name` | TEXT | Required, unique |

Populated by the name gate. A new name is inserted the first time it is used.

### Derived values (never stored)

- **Overdue:** `due_date` is before today AND `status` is not Done or Cancelled.
- **Due this week:** `due_date` falls within the next 7 days AND not Done/Cancelled.

These are computed at read time so they can never go stale.

## Architecture

```
Web-Tracking/
|-- src/
|   |-- app.py            FastAPI app and route handlers
|   |-- schemas.py        Pydantic models, boundary validation
|   |-- repository.py     All SQL. The database swap point
|   |-- db.py             Connection management and schema creation
|   `-- web/              Static frontend, no build step
|       |-- index.html
|       |-- css/
|       `-- js/
|-- tests/                pytest suite
|-- config/settings.py    DB target and port, read from environment
|-- scripts/run.bat       Start the server
|-- docs/
`-- requirements.txt
```

**Backend:** FastAPI (Python), serving both the JSON API and the static
frontend, so there is one process and no CORS configuration.

**Database:** SQLite file locally. SQL Server when deployed internally.

**Frontend:** plain HTML, CSS and JavaScript. No build step, no node_modules.
This matches the existing Web-To-Query project, which the same team already
uses.

### The swap point

`repository.py` is the only module that contains SQL. Route handlers call
functions such as `repo.list_tasks(owner=...)` and receive plain dictionaries;
they never see a cursor or a connection.

Moving to SQL Server means changing the connection in `db.py` and any dialect
specifics in `repository.py`. `app.py`, `schemas.py` and the entire frontend
are untouched. This boundary is the single reason the local-to-server move is
cheap, so no SQL may leak outside `repository.py`.

### API

All endpoints return JSON.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/tasks?owner=&status=&project=&overdue=` | List tasks, filtered |
| POST | `/api/tasks` | Create a task |
| PATCH | `/api/tasks/{id}` | Partial update |
| DELETE | `/api/tasks/{id}` | Delete a task |
| GET | `/api/people` | List known names |
| POST | `/api/people` | Add a name |
| GET | `/api/summary` | Dashboard aggregates |

`PATCH` is partial by design: changing only `progress_pct` is one small call,
which is what inline editing in the table needs.

`/api/summary` returns counts and breakdowns computed in SQL. The browser does
not aggregate.

### Validation

Pydantic validates every request body at the boundary and rejects:

- `title` empty or whitespace only
- `progress_pct` outside 0-100
- `priority` or `status` not in its allowed set
- `due_date` earlier than `start_date`
- dates that are not valid ISO dates

Rejections return HTTP 422 with a message naming the offending field. The
frontend displays that message beside the field rather than failing silently.

All SQL is parameterized. Queries are never assembled by string concatenation.

## Screens

Navigation is a tab bar, matching the existing Web-To-Query app.

### 1. Name gate

Shown on first visit only. Dropdown of known members plus a field for a new
name. Remembered locally. "Switch user" in the header returns here.

### 2. My Tasks

The signed-in member's tasks. Columns: Title, Given by, Project, Priority,
Start, Due, End, Status, Progress.

- Progress renders as a bar with the number on it, so the table is readable at
  a glance instead of requiring the reader to parse digits.
- Status and progress are editable inline. Nudging a task from 40% to 60% is
  the most frequent action in the app and must not require opening a dialog.
- Overdue rows carry a visual flag.
- "+ Add Task" opens a modal form covering every field.

### 3. Team View

Every task, using the same table component. Filters: person, status, project,
and an overdue-only toggle. Sortable by due date and priority.

### 4. Dashboard

Four summary tiles: Active tasks, Overdue, Due this week, Average progress.

Below them:
- Tasks per person broken down by status, showing who is loaded and who is
  stalled
- Status breakdown across all tasks
- Project breakdown

### Visual design

The sections above define structure: what information appears and where. The
visual layer (color system, typography, spacing, dashboard visual language) is
produced with the `superdesign` skill after this spec is approved, presented as
variants to choose from.

## Error handling

- Validation failures return 422 with a field-specific message, shown inline.
- A missing task id returns 404; the frontend shows "task not found" and
  refreshes the list.
- If the API is unreachable, the frontend shows a banner stating the server is
  not responding, rather than rendering an empty table that looks like "no
  tasks".
- Database errors are logged server-side and surfaced as a generic 500 message.
  Internal details are not sent to the browser.

## Testing

pytest, each test running against a throwaway SQLite file so tests never touch
real data.

**Repository:** create-read-update-delete round trips, each filter, the summary
aggregation with known fixture data, unique-name behavior in `people`.

**API:** each validation rejection listed above, partial `PATCH` leaving other
fields untouched, 404 on a missing id, `/api/summary` shape.

**Derived values:** overdue and due-this-week boundaries, including a task due
today and one due exactly seven days out.

## Future phases

1. **AD login** — replace the name gate; add `ad_username` to `tasks`.
2. **Internal server deployment** — SQLite to SQL Server via `repository.py`.
3. Notifications, attachments, comments, dependencies, time logging.
