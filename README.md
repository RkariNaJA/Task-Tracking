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
4. Rewrite the connection in `src/db.py`, then update the SQLite-specific SQL
   and driver assumptions, which live in three places:
   - `src/db.py`:
     - the `SCHEMA` constant — `AUTOINCREMENT` becomes `IDENTITY(1,1)`, the
       `DEFAULT (datetime('now'))` column defaults become `GETDATE()`, and
       `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` (lines
       12, 29-31, 33) are not valid T-SQL and need a real existence check
       (e.g. `IF NOT EXISTS (SELECT ...) CREATE ...`).
     - `connect()` — `conn.row_factory = sqlite3.Row` (line 43) has no
       pyodbc equivalent; pyodbc rows are positional, not dict-like, so
       every `dict(row)` in `repository.py` (line 47) needs a matching
       rewrite.
     - `init_schema()` — `conn.executescript()` (line 49) is sqlite3-only;
       pyodbc executes one statement per call.
   - `src/repository.py` — this is where most of the work is:
     - **Placeholder style, the largest single item.** Every query uses
       named `:name` placeholders; pyodbc only supports positional `?`.
       This is a rewrite of the binding logic in `create_task`,
       `update_task` and `list_tasks` (lines 64, 66, 86, 90, 120-137), not
       a search-and-replace.
     - `date('now')` in the overdue and summary queries becomes
       `CAST(GETDATE() AS DATE)`, and `datetime('now')` in the
       `updated_at` refresh becomes `GETDATE()`.
     - `INSERT OR IGNORE` (line 154) has no T-SQL equivalent; use
       `IF NOT EXISTS` or `MERGE`.
     - `cursor.lastrowid` (line 69) is not populated by pyodbc; use
       `OUTPUT INSERTED.id` on the `INSERT` instead.
     - `GROUP BY 1` (line 204) — SQL Server rejects ordinal positions in
       `GROUP BY`; spell out the column or expression.
   - `src/app.py:52-53` — `@app.exception_handler(sqlite3.Error)` only
     catches sqlite3's exception type. Under pyodbc this handler never
     fires, so database errors stop being logged-and-genericized and the
     error-handling guarantee in the spec silently lapses. Register the
     equivalent handler for pyodbc's exception type (e.g. `pyodbc.Error`)
     alongside or instead of this one.

The work stays confined to `db.py`, `repository.py` and that one exception
handler in `app.py` — `src/schemas.py` and the frontend genuinely don't
change. But "nothing else changes" overstates it: the placeholder rewrite in
`repository.py` and the row-shape change in `db.py` touch most of the
queries in the file, not just the handful of literal SQLite functions.

## Planned next

1. **AD login** replaces the name gate; `tasks` gains an `ad_username` column.
2. SQL Server migration as described above.

## Tests

```bash
python -m pytest tests/ -v
```
