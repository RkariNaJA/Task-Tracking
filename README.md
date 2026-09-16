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
4. Rewrite the connection in `src/db.py`, then update the SQLite-specific SQL,
   which lives in two places:
   - `src/db.py` — the `SCHEMA` constant: `AUTOINCREMENT` becomes
     `IDENTITY(1,1)`, and the `DEFAULT (datetime('now'))` column defaults
     become `GETDATE()`.
   - `src/repository.py` — `date('now')` in the overdue and summary queries
     becomes `CAST(GETDATE() AS DATE)`, and `datetime('now')` in the
     `updated_at` refresh becomes `GETDATE()`.

Nothing else changes. `src/app.py`, `src/schemas.py` and the whole frontend
are database-agnostic by design, which is why all SQL is confined to
`repository.py`.

## Planned next

1. **AD login** replaces the name gate; `tasks` gains an `ad_username` column.
2. SQL Server migration as described above.

## Tests

```bash
python -m pytest tests/ -v
```
