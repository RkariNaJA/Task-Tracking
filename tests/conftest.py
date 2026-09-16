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
