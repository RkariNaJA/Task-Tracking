# Web-Tracking

**Who on the team is working on what, how far along it is, and what is already late — on one page the lead can open instead of asking.**

<p>
  <img alt="Python 3.13" src="https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white">
  <img alt="FastAPI 0.138" src="https://img.shields.io/badge/FastAPI-0.138-009688?logo=fastapi&logoColor=white">
  <img alt="Pydantic 2.13" src="https://img.shields.io/badge/Pydantic-2.13-E92063?logo=pydantic&logoColor=white">
  <img alt="SQLite, single file" src="https://img.shields.io/badge/SQLite-single%20file-003B57?logo=sqlite&logoColor=white">
  <img alt="JavaScript, no build step" src="https://img.shields.io/badge/JavaScript-no%20build%20step-F7DF1E?logo=javascript&logoColor=black">
  <img alt="pytest: 107 passing" src="https://img.shields.io/badge/pytest-107%20passing-0A9EDC?logo=pytest&logoColor=white">
  <img alt="Status: internal pilot" src="https://img.shields.io/badge/status-internal%20pilot-success">
</p>

An internal task tracker for a small team. Each person keeps their own tasks current; the lead gets
the team-wide view. It runs from one folder on one machine — a FastAPI process and a SQLite file —
with **no account to create, no cloud service, and no data leaving the machine it runs on.**

```
you pick your name  →  record your tasks  →  SQLite  →  the lead's dashboard
```

![The Dashboard: four KPI cards, tasks per person, a status donut and a per-project bar chart](docs/images/dashboard-desktop.png)

<sub>The **Dashboard** on demo data with made-up names. What it shows: the four team-wide totals,
who is carrying what, and the status donut, over the planet that sits behind every screen. Note
**Active tasks 7** against **11 tasks** in the donut — "active" excludes Done and Cancelled, the donut counts every
task. Both numbers are correct; they answer different questions.</sub>

---

## The problem it solves

Work gets handed out one conversation at a time — which is why the data model has a `given_by`
column at all. Nothing is wrong with that until someone has to answer *"where is everything?"*.
Then the lead asks each person, each of them reconstructs their own list from memory, and the answer
is already out of date by the time it is assembled. Nobody is tracking anything badly; there is just
no single place where the answer exists.

So the tool is deliberately small: it is that single place, and nothing else. But three details in it
are the ones a shared spreadsheet gets wrong.

- **One person cannot become two.** Names are matched **case-insensitively on the server**, so `ann`
  and `Ann` resolve to one stored spelling before anything is written. Without that, a second
  spelling would show that person an *empty* task list while their work sat under the first — and
  the dashboard would quietly split their totals across two rows, with nothing visibly broken.
- **People are archived, never deleted.** When someone leaves they vanish from the pickers that
  assign *new* work, but stay in the Team View filter marked `(archived)`, and every task and every
  dashboard number is untouched. Finding a departed colleague's unfinished work to reassign is the
  whole reason you go looking — a delete would destroy exactly that, and because `tasks.owner_name`
  is plain text rather than a foreign key it would not even remove their tasks. It would only make
  them unfindable.
- **The totals are computed in SQL, never in the browser.** One `/api/summary` call returns the
  aggregates already reduced, so every client shows the same numbers and the dashboard cannot drift
  from the table it sits above.

---

## The screens

| Screen | What it is for |
|---|---|
| **Sign-in gate** | Pick your name, or type a new one. Remembered in the browser — there is no password. |
| **My Tasks** | Your own tasks. Status and progress are editable inline. |
| **Team View** | Everyone's tasks, filtered by person, status, project, or overdue-only. |
| **Dashboard** | Team-wide: active, overdue, due this week, average progress, a per-person breakdown, a status donut and a project bar chart. |

The Dashboard is deliberately **team-wide rather than per-person** — it is the lead's view of who is
loaded and who is stalled. My Tasks is the personal one. Screenshots of all four, desktop and phone,
are in [`docs/images/`](docs/images/).

![My Tasks: one person's tasks with inline status and progress, dates, who gave it, project and priority](docs/images/my-tasks-desktop.png)

<sub>**My Tasks** for Ann: each row's status and progress can be changed right in the table, with no
form to open. Each status keeps the colour it has in the Dashboard donut.</sub>

---

## The status colours are measured, not chosen

Five statuses, each wearing one hue everywhere — donut segment, pill background, pill text — from
`--status-*` tokens in [`src/web/css/variables.css`](src/web/css/variables.css).

That sounds like a styling note. It is the one piece of visual design here that was **failed and
re-done against a measurement**, which is why it earns a section rather than a line in the guide.

The original palette had *In Progress* and *On Hold* both in dark amber. On a pill that is fine —
the word is right there, so the colour is redundant. In the donut it is not, because there the
colour **is** the identity: the two measured **ΔE 8.5 apart against a floor of 15**, and worse under
red-green colour blindness. Two adjacent slices, indistinguishable, labelled only by a legend.

Moving *On Hold* to indigo fixed it, and lifted that pill's contrast from **4.38:1 to 8.06:1** as a
side effect. Every fill clears 3:1 on the dark panels, even where the bright planet shows through
behind them, and every pill clears WCAG AA 4.5:1 on its own background.

Slice order is fixed and semantic rather than sorted by count, so a status keeps its colour *and* its
position however big its slice is — and that fixed order is what keeps adjacent colours separable.

> ⚠️ **Check before you change one.** A warmer *On Hold* would look better and read worse. The exact
> fifteen values, and what to re-measure if you touch them, are in the
> [guide](docs/DEVELOPER-GUIDE.md).

---

## Running it

```bash
scripts\run.bat
```

Then open <http://127.0.0.1:9040/>. To load some demo data to try it with:

```bash
python scripts/seed_demo.py
```

> ⚠️ **The background planet needs internet access.** The page fetches Three.js, a smooth-scroll
> library and the planet's 3D models from CDNs (unpkg, gstatic and the asset bucket at
> `api.getlayers.ai`). Only those files come in; no task data goes out. Without access the planet
> simply doesn't appear and the app works as normal over a plain navy background.
>
> ⚠️ **There is no login.** Anyone who can reach the port can type any name and edit any task. That
> is a deliberate choice, not an oversight — AD login is the next thing planned, and until it lands a
> permission system would only *look* like it restricts something. Run this on an internal network.
>
> ⚠️ **The seeder only ever inserts.** Running it twice gives you a second copy of every demo task,
> not a reset.
>
> ⚠️ **SQLite is the pilot backend, not the destination.** The migration to SQL Server is written up
> symbol by symbol in the guide — the placeholder style alone (`:name` → `?`) is a rewrite of the
> binding logic, not a search-and-replace.

---

## Under the hood

| | |
|---|---|
| **Routes** | [`src/app.py`](src/app.py) — the JSON API and the static mount: `/api/tasks`, `/api/people`, `/api/summary` |
| **Data** | [`src/repository.py`](src/repository.py) — **every SQL statement in the project**, including the dashboard aggregates |
| **Validation** | [`src/schemas.py`](src/schemas.py) — Pydantic; rejects bad input at the boundary, so the repository never has to guard for it |
| **Connection** | [`src/db.py`](src/db.py) — schema and connections, no queries |
| **Config** | [`config/settings.py`](config/settings.py) — database path, host and port, all overridable by environment variable |
| **Frontend** | [`src/web/`](src/web) — plain HTML, 6 stylesheets and **native ES modules**: [`js/init.js`](src/web/js/init.js) imports the ten other app modules. No bundler, no framework, no build step |
| **Background** | [`src/web/js/planet.js`](src/web/js/planet.js) — the WebGL planet behind every screen (Three.js r143 from a CDN), with its shaders in [`js/planet/shaders.js`](src/web/js/planet/shaders.js). Loaded as its own script, so if the CDN is unreachable only the planet is missing |
| **The donut** | [`src/web/js/donut.js`](src/web/js/donut.js) — one `<circle>` per segment sharing a radius, cut into arcs with `stroke-dasharray`. No charting library |

---

## Tests

```bash
python -m pytest tests/ -v
```

**107 pass, 1 skipped by design** — the skipped one is
[`tests/test_smoke_ui.py`](tests/test_smoke_ui.py), which drives all four screens in a real browser
and needs Playwright installed.

[`tests/test_concurrency.py`](tests/test_concurrency.py) is the one worth knowing about: it fires
overlapping requests at the real app through the real dependency, because a sequential test cannot
catch cross-thread connection bugs — the dependency and the handler usually land on the same worker.
That is exactly how one such bug got through here. Don't replace it with a sequential test.

---

## Documentation

**[docs/DEVELOPER-GUIDE.md](docs/DEVELOPER-GUIDE.md)** — the full guide: the layer-by-layer file
map, the identity and archiving rules with their edge cases, the complete fifteen-value status
palette with its contrast figures, and the SQL Server migration written up symbol by symbol — every
SQLite-ism in `db.py`, `repository.py` and `app.py` that has to change, including the exception
handler that is the easy one to miss.

---

<sub>Internal tool · `.gitignore` keeps the database local — `tasks.db` is **not** in this repo, so a
fresh clone starts empty. Run `scripts/seed_demo.py` for something to look at. The screenshots show
demo data with made-up names (*Ann–Dee*, given by *Lead A–D*).</sub>
