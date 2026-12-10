# Web-Tracking — Developer Guide

> The technical guide: how to run it, the layer-by-layer file map, the identity and archiving rules,
> the measured status palette, and the SQL Server migration symbol by symbol. For what this tool is
> and why, see the **[README](../README.md)**.

Track the tasks assigned to each member of the team. Members record the work they have been given
and keep the progress current; the lead sees the whole team's workload in one place.

![My Tasks](images/my-tasks-desktop.png)

## Running it

```bash
scripts\run.bat
```

Then open <http://127.0.0.1:9040/>.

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
| Dashboard | Team-wide totals: active, overdue, due this week, average progress, a per-person breakdown, a status donut and a project bar chart. |

The Dashboard is deliberately team-wide rather than per-person — it is the
lead's view of who is loaded and who is stalled. My Tasks is the personal one.

Screenshots of all four live in [`docs/images/`](images/).

Status is a donut because five fixed categories summing to a whole is the
at-a-glance part-to-whole case; projects stay a bar chart because they grow
unbounded and a pie of many projects is unreadable. Slice order is fixed and
semantic, not sorted by count, so a status keeps its colour and position
however big its slice is — and that order is what keeps adjacent colours
separable for colourblind readers.

Each status wears one hue everywhere, in `--status-*` tokens in
`src/web/css/variables.css`. Chart fills and pill text share the hue and
differ only in lightness for their role. Change them together or the table
and the chart will disagree.

Three tokens per status — `--status-<slug>-fill` (donut segment),
`--status-<slug>-text` and `--status-<slug>-soft` (the pill):

| Status | Fill | Pill text | Pill background |
|---|---|---|---|
| Not Started | `#b9c1c9` | `#cfd6dd` | `#2a3236` |
| In Progress | `#f6b74e` | `#ffd08a` | `#3b2d17` |
| Done | `#1d9a6c` | `#7fe3bd` | `#123629` |
| On Hold | `#5b9cf5` | `#a9cbff` | `#172b47` |
| Cancelled | `#e8455f` | `#ffb0bd` | `#3f1a22` |

**These are measured, not chosen for looks — check before you change them.**
The original palette had In Progress and On Hold both in dark amber, which is
fine on a pill (the word is right there, so colour is redundant) but fails in
the donut, where colour *is* the identity: they measured ΔE 8.5 apart for
normal colour vision against a floor of 15, and worse under red-green colour
blindness. Moving On Hold to indigo fixed it, and lifted that pill's contrast
from 4.38:1 to 8.06:1 as a side effect.

The panels are translucent glass over a moving WebGL planet, so the values
above were re-measured against the data surface, `--glass-data`
(`rgba(9,14,30,.84)`), in two cases: over the bare navy ground (composites to
`#080d1c`) and over a bright patch of planet (`#232a3c`, the worst case).
Every fill clears 3:1 in both (lowest: Cancelled 5.02:1 dark, 3.71:1 bright;
Done 5.43:1 and 4.01:1), and every pill clears WCAG AA 4.5:1 on its own
opaque background (lowest 8.59:1). The fifteen values themselves did not
change in the redesign; only the surface they sit on did.
Adjacent slices in the donut order, wrapping round, measure at least CIEDE2000
15 apart for normal vision (31.9), protanopia (19.1) and deuteranopia (27.7),
simulated with the Machado 2009 matrices. On Hold moved from indigo to blue so
its hue stays out of violet.

If you change one, re-check the adjacent pairs in the donut's slice order and
the pill's contrast — a warmer On Hold would look better and read worse.

## The look and the planet background

Deep-space styling: near-black navy (`--bg #04060f`), one mint accent
(`--accent #5df0a8`), the Inter font with tabular figures, and rounded glass
panels. All tokens are in `src/web/css/variables.css`.

**Anything that carries text sits on `--glass-data`, not the lighter
`--glass`/`--glass-2`.** The measurements above only hold on that surface: on
`--glass-2` (`.65` alpha) muted text over the bright planet drops to 3.21:1,
under AA. Tables, charts, stat tiles and the gate card use it; the modal's fill
is more opaque still.

**The planet** is `src/web/js/planet.js`, with its GLSL in
`src/web/js/planet/shaders.js`: a GLTF Earth with day/night shading, city
lights, three cloud shells, an atmosphere glow, stars, drifting motes and gold
markers on land, behind every screen on a fixed `<canvas class="planet-canvas">`.

- **It moves between poses, not with a long scroll.** `POSES` in `planet.js`
  sets a position, scale and turn per screen — huge and low behind the gate,
  bottom-right on My Tasks, bottom-left on Team View, a horizon on the
  Dashboard. A `MutationObserver` on the `hidden` attributes picks the pose,
  so the app's own modules know nothing about the planet. Scrolling within a
  screen lifts and turns it slightly.
- **It is fetched from outside.** Three.js r143 comes from unpkg through the
  import map in `index.html` (pinned: the shader injection depends on that
  release's chunk names), the DRACO decoder from gstatic, and the three model
  and texture files from the asset bucket at `api.getlayers.ai`. Lenis (smooth
  scroll, `src/web/js/motion.js`) also comes from unpkg.
- **It fails quietly.** `planet.js` and `motion.js` are separate module
  scripts, not imports of `init.js`, so an unreachable CDN stops only them.
  The body's CSS gradient is the fallback background.
- **It costs GPU the whole time a tab is open:** three composers, two with
  bloom, every frame. The pixel ratio is capped at 2. The canvas is
  `pointer-events: none` and never handles input.
- `prefers-reduced-motion` turns off the entrance animations, the smooth
  scroll and the planet's rise on load.

## How it works

| Layer | File | Responsibility |
|---|---|---|
| Config | `config/settings.py` | Database path, host, port. All overridable by environment variable. |
| Connection | `src/db.py` | Schema and connections. No queries. |
| Data | `src/repository.py` | Every SQL statement in the project. |
| Validation | `src/schemas.py` | Rejects bad input at the boundary. |
| Routes | `src/app.py` | JSON API plus the static frontend mount. |
| Frontend | `src/web/` | Plain HTML, 6 stylesheets, 11 app modules plus `motion.js`, `planet.js` and `planet/shaders.js`. No build step. |
| Docs | `README.md` · `docs/DEVELOPER-GUIDE.md` | The landing page is for anyone who finds the repo; this file is for whoever runs or edits it. Change logic and both may need updating. |

**The frontend is native ES modules, not classic scripts.** The app itself is one entry point,
`<script type="module" src="js/init.js">`; `init.js` imports the other ten app modules, and every
one of those eleven files uses `export`. So load order is resolved by the import graph, not by tag
order, and adding an app module means adding an `import` — not a `<script>` tag. `index.html` also
has two more module scripts, `js/motion.js` and `js/planet.js`, kept separate on purpose because
they fetch from CDNs (see [The look and the planet background](#the-look-and-the-planet-background));
the app's own code never does.

### A number that looks wrong and is not

`summary()` applies `_INACTIVE_CLAUSE` (`status NOT IN ('Done','Cancelled')`) to the four KPI
figures — active, overdue, due-this-week and average progress — but **not** to `per_person`,
`by_status` or `by_project`, which count every task.

That is deliberate and the Dashboard shows both at once: the *Active tasks* card and the donut's
centre total will disagree whenever anything is Done or Cancelled. They are different questions —
"what is still live" against "what exists". Before changing either, note that making them agree
would either hide completed work from the donut, which is most of what the donut is for, or count
finished tasks as outstanding load.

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

### When someone leaves

People are **archived, never deleted** — use the *Manage people* panel on Team
View. Archiving affects only where a name is *offered for assignment*:

| Where | Archived people |
|---|---|
| Sign-in gate dropdown | hidden |
| Task form's Owner field | hidden |
| Team View's person **filter** | **still listed**, marked `(archived)` |
| Their tasks, Team View rows, every Dashboard number | **unchanged** |

The filter keeps them deliberately: when someone leaves, finding their
unfinished tasks to reassign is the whole reason you went looking. Deleting
them would destroy exactly the record you need at that moment — and because
`tasks.owner_name` is plain text rather than a foreign key, a delete would not
even remove their tasks. It would only make them unfindable.

Re-entering an archived name — at the gate, or as a task owner — does **not**
reactivate them. Restoring is an explicit action, otherwise the archive would
quietly undo itself.

There are deliberately **no roles and no permission checks**. There is no
authentication yet, so anyone can type any name and a permission system would
only look like it restricts something. Once AD login lands, permission comes
from AD group membership, which IT already maintains.

## Moving to the internal server

1. Copy this folder to the server.
2. Install the dependencies: `pip install -r requirements.txt`.
3. Set the environment variables:
   - `WT_HOST=0.0.0.0`
   - `WT_PORT=9040`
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
   - `connect()` — two sqlite3-only things:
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
   - `_ensure_people_active_column()` — uses `PRAGMA table_info(people)` to
     decide whether the `active` column needs adding. `PRAGMA` is SQLite-only;
     on SQL Server query `INFORMATION_SCHEMA.COLUMNS` instead. The
     `ALTER TABLE ... ADD COLUMN active INTEGER NOT NULL DEFAULT 1` itself
     becomes `BIT NOT NULL DEFAULT 1`. Keep the check-then-add shape — it runs
     on the first request of every server start and must stay idempotent.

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

107 tests pass. One is **skipped by design**: `tests/test_smoke_ui.py` drives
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
