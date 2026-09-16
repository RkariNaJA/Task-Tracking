"""Insert demo tasks so the dashboard has something to show.

Run:  python scripts/seed_demo.py
This only adds rows. It never deletes anything.
"""

import sys
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from config import settings  # noqa: E402
from src import db, repository as repo  # noqa: E402


def iso(offset_days: int) -> str:
    return (date.today() + timedelta(days=offset_days)).isoformat()


DEMO_TASKS = [
    {
        "owner_name": "Ann",
        "title": "Reconcile the BOM export against AX",
        "description": "Compare DMFPURCHLINEENTITY to PURCHLINE for August.",
        "given_by": "Chayodom",
        "project": "BOM Query",
        "priority": "High",
        "status": "In Progress",
        "progress_pct": 60,
        "start_date": iso(-10),
        "due_date": iso(3),
    },
    {
        "owner_name": "Ann",
        "title": "Document the refresh script",
        "given_by": "Chayodom",
        "project": "Refresh Excel",
        "priority": "Low",
        "status": "Not Started",
        "progress_pct": 0,
        "start_date": iso(-2),
        "due_date": iso(20),
    },
    {
        "owner_name": "Bee",
        "title": "Fix the barcode comparison mismatch",
        "description": "PDF and Excel disagree on three SKUs.",
        "given_by": "Chayodom",
        "project": "Compare PDF Barcode",
        "priority": "High",
        "status": "In Progress",
        "progress_pct": 30,
        "start_date": iso(-20),
        "due_date": iso(-4),
    },
    {
        "owner_name": "Bee",
        "title": "Ship the PO duplicate checker",
        "given_by": "Chayodom",
        "project": "Web PO Duplicate",
        "priority": "Medium",
        "status": "Done",
        "progress_pct": 100,
        "start_date": iso(-30),
        "due_date": iso(-6),
        "end_date": iso(-7),
    },
    {
        "owner_name": "Cee",
        "title": "Rewrite the Selenium ACS login flow",
        "given_by": "Ann",
        "project": "Selenium ACS",
        "priority": "Medium",
        "status": "On Hold",
        "progress_pct": 45,
        "start_date": iso(-15),
        "due_date": iso(10),
    },
]


def main() -> None:
    with db.get_conn(settings.DB_PATH) as conn:
        db.init_schema(conn)
        for task in DEMO_TASKS:
            created = repo.create_task(conn, task)
            repo.add_person(conn, created["owner_name"])
    print(f"Seeded {len(DEMO_TASKS)} demo tasks into {settings.DB_PATH}")


if __name__ == "__main__":
    main()
