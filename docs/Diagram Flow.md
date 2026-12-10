# Diagram Flow

How Web-Tracking is put together. Generated as plain text, so it reads the same in GitHub, VS Code or a terminal. See also the [Developer Guide](DEVELOPER-GUIDE.md).

## 1. Overview

What runs where, and what talks to what. All SQL stays in `repository.py`; the browser only talks to the server through `api.js`. Separately, the page fetches Three.js, Lenis and the planet's models from CDNs for the background (`js/planet.js`, `js/motion.js`); no task data goes there, and the app works without them.

```text
┌────────────────────────────────┐        ┌──────────────────────────────────────────┐
│ Browser                        │───────▶│ App server  src/app.py                   │
│ http://127.0.0.1:9040/         │  HTTP  │ uvicorn src.app:app · FastAPI · :9040    │
│                                │◀───────│                                          │
│ Page: src/web/index.html       │  JSON  │ Endpoints:                               │
│ JS:   src/web/js/*.js          │        │  GET    /api/tasks      (filters)        │
│ CSS:  src/web/css/*.css        │        │  POST   /api/tasks                       │
│                                │        │  PATCH  /api/tasks/{id}                  │
│ api.js = the only file that    │        │  DELETE /api/tasks/{id}                  │
│ calls fetch()                  │        │  GET    /api/people                      │
│                                │        │  POST   /api/people                      │
│ localStorage:                  │        │  PATCH  /api/people/{name}               │
│  webTracking.currentUser       │        │  GET    /api/summary                     │
└────────────────────────────────┘        │  /      static files from src/web/       │
                                          │         (Cache-Control: no-cache)        │
                                          └────────────────────┬─────────────────────┘
                                                               │ calls functions, gets dicts
                                                               ▼
                                        ┌──────────────────────────────────────────────┐
                                        │ src/repository.py                            │
                                        │ every SQL statement in the project           │
                                        │ parameterized · columns checked against      │
                                        │ TASK_COLUMNS · is_overdue computed at read   │
                                        └──────────────────────┬───────────────────────┘
                                                               │ get_conn() · init_schema()
                                                               ▼
                                        ┌──────────────────────────────────────────────┐
                                        │ src/db.py                                    │
                                        │ one connection per request                   │
                                        │ commit on clean exit, always close           │
                                        └──────────────────────┬───────────────────────┘
                                                               │ sqlite3
                                                               ▼
                                        ┌──────────────────────────────────────────────┐
                                        │ tasks.db   (WT_DB_PATH)                      │
                                        │                                              │
                                        │ tables: tasks, people                        │
                                        │ indexes: owner_name, status, due_date        │
                                        └──────────────────────────────────────────────┘
```

## 2. Server startup

From `scripts\run.bat` to the first request. The schema is created on the first request, not at startup, so tests never create the real database.

```text
 ┌──────────────────────────────────────────────┐
 │ scripts\run.bat [host]                       │
 │                                              │
 │ 1. cd to the project root                    │
 │ 2. host = first argument, else 127.0.0.1     │
 │ 3. py -m uvicorn src.app:app                 │
 │      --host <host> --port 9040 --reload      │
 └──────────────────────┬───────────────────────┘
                        │ imports src.app
                        ▼
 ┌──────────────────────────────────────────────┐
 │ src/app.py  (module load)                    │
 │                                              │
 │ 1. config/settings.py reads WT_* env vars    │
 │ 2. register /api/* routes                    │
 │ 3. mount / -> src/web (must stay last)       │
 │ 4. no DB work yet: schema waits for          │
 │    the first request                         │
 └──────────────────────┬───────────────────────┘
                        │ first /api/* request
                        ▼
 ┌──────────────────────────────────────────────┐
 │ get_db()  dependency                         │
 │                                              │
 │ 1. db.get_conn(DB_PATH)                      │
 │ 2. _schema_ready? yes -> yield conn          │
 │ 3. no -> db.init_schema(conn):               │
 │    CREATE TABLE/INDEX IF NOT EXISTS,         │
 │    add people.active if missing              │
 │ 4. _schema_ready = True, yield conn          │
 └──────────────────────────────────────────────┘
```

## 3. Opening the page and signing in

What `init.js` does when the page loads. There is no password: the gate only records who is using this browser.

```text
              ┌──────────────────────────────────────────┐
              │ boot()  src/web/js/init.js               │
              │                                          │
              │ 1. wire tabs, Add task, Switch user      │
              │ 2. populatePeople()                      │
              │    -> GET /api/people (active names)     │
              │    fails? -> error banner + gate, stop   │
              │ 3. read localStorage currentUser         │
              └────────────────────┬─────────────────────┘
                                   │
                  ┌────────────────┴──────────────────────────────────┐
                  │ no user saved                                     │ user saved
                  ▼                                                   ▼
┌────────────────────────────────────┐                ┌────────────────────────────────┐
│ Gate  src/web/js/gate.js           │                │ Skip the gate                  │
│                                    │                │                                │
│ 1. pick a name or type a new one   │                │ show the name in the header    │
│ 2. typed? -> POST /api/people      │                │ hide the gate                  │
│    server returns the stored       │                │                                │
│    spelling (case-insensitive)     │                │                                │
│ 3. save name to localStorage       │                │                                │
└─────────────────┬──────────────────┘                └───────────────┬────────────────┘
                  └─────────────────────────┬─────────────────────────┘
                                            ▼
                    ┌────────────────────────────────────────────────┐
                    │ refreshAll()                                   │
                    │                                                │
                    │ renderMyTasks()  GET /api/tasks?owner=<me>     │
                    │ renderTeam()     GET /api/tasks                │
                    │                  GET /api/people (+archived)   │
                    │ renderDashboard() GET /api/summary             │
                    └────────────────────────────────────────────────┘
```

## 4. One API request: editing a task

`PATCH /api/tasks/{id}` from the browser to the database and back. Other write endpoints follow the same path.

```text
  ┌────────────────────────────────────────────────┐
  │ Browser  form.js / render-tasks.js             │
  │                                                │
  │ api.updateTask(id, changes)                    │
  │ -> PATCH /api/tasks/{id}  JSON body            │
  └───────────────────────┬────────────────────────┘
                          │ HTTP
                          ▼
  ┌────────────────────────────────────────────────┐
  │ FastAPI + src/schemas.py                       │
  │                                                │
  │ TaskUpdate: status / priority from fixed       │
  │ lists, text not blank, dates in order          │
  │ invalid? -> 422 with per-field detail          │
  └───────────────────────┬────────────────────────┘
                          │ Depends(get_db)
                          ▼
  ┌────────────────────────────────────────────────┐
  │ update_task()  src/app.py                      │
  │                                                │
  │ 1. repo.get_task(id)  missing? -> 404          │
  │ 2. owner_name sent? -> repo.add_person()       │
  │    (canonical spelling)                        │
  │ 3. merge dates with stored ones,               │
  │    start > due? -> 422                         │
  │ 4. repo.update_task(id, changes)               │
  └───────────────────────┬────────────────────────┘
                          │ dict of changes
                          ▼
  ┌────────────────────────────────────────────────┐
  │ repo.update_task()  src/repository.py          │
  │                                                │
  │ 1. column names checked (TASK_COLUMNS)         │
  │ 2. UPDATE tasks SET ..., updated_at = now      │
  │ 3. re-read the row with is_overdue             │
  └───────────────────────┬────────────────────────┘
                          │ task dict
                          ▼
  ┌────────────────────────────────────────────────┐
  │ get_db() / get_conn() exit                     │
  │                                                │
  │ clean exit -> commit, close                    │
  │ sqlite3.Error -> handler logs it,              │
  │ returns 500 "A database error occurred."       │
  └───────────────────────┬────────────────────────┘
                          │ JSON (updated task)
                          ▼
  ┌────────────────────────────────────────────────┐
  │ Browser  api.js request()                      │
  │                                                │
  │ error? -> readableError() -> one sentence      │
  │ ok     -> refreshAll() redraws the screens     │
  └────────────────────────────────────────────────┘
```

## 5. Dashboard numbers

Every number on the Dashboard is computed in SQL by `repo.summary()`.

```text
┌────────────────────────────────┐        ┌──────────────────────────────────────────────┐
│ renderDashboard()              │───────▶│ GET /api/summary -> repo.summary()           │
│ src/web/js/render-dashboard.js │  GET   │                                              │
│ api.getSummary()               │◀───────│ src/repository.py                            │
│                                │  JSON  │ active = status not Done/Cancelled           │
│ stat tiles, status donut       │        │                                              │
│ (donut.js), per-person and     │        │ active_tasks   COUNT active                  │
│ per-project counts             │        │ overdue        due < today, active           │
│                                │        │ due_this_week  today..today+7, active        │
│ the browser never aggregates   │        │ avg_progress   AVG progress_pct, active      │
│                                │        │ per_person     GROUP BY owner, status        │
│                                │        │ by_status      GROUP BY status               │
│                                │        │ by_project     GROUP BY project              │
└────────────────────────────────┘        │                ('' -> Unassigned)            │
                                          └──────────────────────────────────────────────┘
```
