import sqlite3
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from src import db  # noqa: E402


@pytest.fixture
def db_path(tmp_path):
    """A throwaway database file. Never touches real data."""
    return str(tmp_path / "test_tasks.db")


@pytest.fixture
def conn(db_path):
    connection = db.connect(db_path)
    db.init_schema(connection)
    yield connection
    connection.close()


@pytest.fixture
def client(db_path):
    from fastapi.testclient import TestClient

    from src import app as app_module

    # check_same_thread=False: TestClient dispatches sync routes onto a
    # worker thread distinct from this fixture's thread, so the connection
    # created here must be usable from that other thread. db.connect()
    # doesn't expose this flag, so we open the connection directly here
    # instead of routing through it.
    connection = sqlite3.connect(db_path, check_same_thread=False)
    connection.row_factory = sqlite3.Row
    db.init_schema(connection)

    def override_get_db():
        yield connection

    app_module.app.dependency_overrides[app_module.get_db] = override_get_db
    with TestClient(app_module.app) as test_client:
        yield test_client
    app_module.app.dependency_overrides.clear()
    connection.close()
