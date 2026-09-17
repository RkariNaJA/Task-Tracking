"""Runtime configuration. Every value can be overridden by an environment
variable so the internal server can be configured without editing code."""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

# Local development uses a SQLite file. When this moves to the internal
# server, point DB_BACKEND at "sqlserver" and supply DB_CONNECTION_STRING;
# only src/db.py and src/repository.py need to change.
DB_BACKEND = os.getenv("WT_DB_BACKEND", "sqlite")
DB_PATH = os.getenv("WT_DB_PATH", str(BASE_DIR / "tasks.db"))
DB_CONNECTION_STRING = os.getenv("WT_DB_CONNECTION_STRING", "")

HOST = os.getenv("WT_HOST", "127.0.0.1")
PORT = int(os.getenv("WT_PORT", "8000"))
