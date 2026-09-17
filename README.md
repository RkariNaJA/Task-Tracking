# Web-Tracking

Track the tasks assigned to each member of the team. Members record the work
they have been given and keep the progress current; the lead sees the whole
team's workload in one place.

![My Tasks](docs/images/my-tasks-desktop.png)

## Running it

```bash
scripts\run.bat
```

Then open <http://127.0.0.1:8000/>.

To load demo data:

```bash
python scripts/seed_demo.py
```

The seeder only ever inserts. Running it twice adds a second copy of every
demo task rather than replacing the first.

## The screens

| Screen | What it is for |
|---|---|
| Sign-in gate | Pick your name, or type a new one. Remembered in the browser. |
| My Tasks | Your own tasks. Status and progress are editable inline. |
| Team View | Everyone's tasks, filtered by person, status, project or overdue. |
| Dashboard | Team-wide totals: active, overdue, due this week, average progress, and a per-person breakdown. |

The Dashboard is deliberately team-wide rather than per-person — it is the
lead's view of who is loaded and who is stalled. My Tasks is the personal one.

Screenshots of all four live in [`docs/images/`](docs/images/).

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

There is no login yet. Each person picks their name from a dropdown of people
already known, or types a new one, and the choice is remembered in the browser.

Names are matched **case-insensitively on the server**: `add_person` looks for
an existing name under any casing and returns that stored spelling, and both
`POST /api/tasks` and `PATCH /api/tasks/{id}` resolve `owner_name` through it
before writing. So "ann" and "Ann" are one person no matter which path creates
them.

That matters more than it looks. `list_tasks` matches `owner_name` exactly, so
without this a second spelling would show that person an **empty** task list
while their work sat under the first spelling, and the dashboard would split
their totals across two rows with nothing visibly wrong.

## Moving to the internal server

1. Copy this folder to the server.
2. Install the dependencies: `pip install -r requirements.txt`.
3. Set the environment variables:
   - `WT_HOST=0.0.0.0`
   - `WT_PORT=8000`
   - `WT_DB_BACKEND=sqlserver`
   - `WT_DB_CONNECTION_STRING=<your ODBC connection string>`
4. Rewrite the connection in `src/db.py`, then update the SQLite-specific SQL
   and driver assumptions. They live in three files, listed below by symbol
   rather than line number — line numbers in this section have gone stale
   twice already.

   **`src/db.py`**
   - The `SCHEMA` constant — `AUTOINCREMENT` becomes `IDENTITY(1,1)`, the
     `DEFAULT (datetime('now'))` column defaults become `GETDATE()`, and
     `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` are not valid
     T-SQL; they need a real existence check
     (e.g. `IF NOT EXISTS (SELECT ...) CREATE ...`).
   - `connect()` — three sqlite3-only things:
     - `check_same_thread=False` has no pyodbc equivalent and should simply be
       dropped. It exists because FastAPI runs the sync `get_db` dependency and
       the sync route handler on *different* threadpool workers, and sqlite3
       refuses cross-thread use; pyodbc does not enforce that affinity. See the
       comment on that line for why it is safe here.
     - `conn.row_factory = sqlite3.Row` has no pyodbc equivalent either —
       pyodbc rows are positional, not dict-like, so every `dict(row)` in
       `repository.py` (`_row_to_dict`) needs a matching rewrite.
   - `init_schema()` — `conn.executescript()` is sqlite3-only; pyodbc executes
     one statement per call.

   **`src/repository.py`** — this is where most of the work is:
   - **Placeholder style, the largest single item.** Every query uses named
     `:name` placeholders; pyodbc only supports positional `?`. This is a
     rewrite of the binding logic in `create_task`, `update_task` and
     `list_tasks`, not a search-and-replace.
   - `date('now')` in the overdue and summary queries becomes
     `CAST(GETDATE() AS DATE)`, and `datetime('now')` in `update_task`'s
     `updated_at` refresh becomes `GETDATE()`.
   - `INSERT OR IGNORE` in `add_person` has no T-SQL equivalent; use
     `IF NOT EXISTS` or `MERGE`. Keep the case-insensitive lookup above it —
     that is application behaviour, not a dialect detail.
   - `cursor.lastrowid` in `create_task` is not populated by pyodbc; use
     `OUTPUT INSERTED.id` on the `INSERT` instead.
   - `GROUP BY 1` in `summary`'s project breakdown — SQL Server rejects ordinal
     positions in `GROUP BY`; spell out the column or expression.

   **`src/app.py`**
   - `@app.exception_handler(sqlite3.Error)` only catches sqlite3's exception
     type. Under pyodbc this handler never fires, so database errors stop being
     logged-and-genericized and the error-handling guarantee in the spec
     silently lapses. Register the equivalent handler for pyodbc's exception
     type (e.g. `pyodbc.Error`) alongside or instead of it.

The work stays confined to `db.py`, `repository.py` and that one exception
handler in `app.py` — `src/schemas.py` and the frontend genuinely don't change.
But "nothing else changes" would overstate it: the placeholder rewrite in
`repository.py` and the row-shape change in `db.py` touch most of the queries
in the file, not just the handful of literal SQLite functions.

## Planned next

1. **AD login** replaces the name gate; `tasks` gains an `ad_username` column.
2. SQL Server migration as described above.

## Tests

```bash
python -m pytest tests/ -v
```

92 tests pass. One is **skipped by design**: `tests/test_smoke_ui.py` drives
all four screens in a real browser and needs Playwright, which is not
installed here. To enable it:

```bash
pip install playwright
python -m playwright install chromium
```

`tests/test_concurrency.py` is worth knowing about: it fires overlapping
requests at the real app through the real `get_db` dependency. A single
sequential request cannot catch cross-thread connection bugs, because the
dependency and the handler usually land on the same worker — which is exactly
how one such bug reached production here. Do not replace it with a sequential
test.
