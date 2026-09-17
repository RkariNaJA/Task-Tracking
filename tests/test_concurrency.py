"""Regression test for cross-thread SQLite connection reuse.

FastAPI runs sync route handlers and sync generator dependencies (like
get_db in src/app.py) on an anyio worker thread pool -- and a single
request's dependency and handler are not guaranteed to land on the *same*
worker thread. sqlite3 connections opened with the default
check_same_thread=True reject use from any thread but the one that created
them, so the connection get_db() opens can be handed to a different thread
than the one running the route body, and sqlite3 raises. That reaches the
generic `sqlite3.Error` handler in app.py, which turns it into a 500
"A database error occurred." -- so this shows up as a flaky 500, not a
crash, and only when requests actually overlap.

A single in-flight request almost always has its dependency and handler
run on the same worker thread, which is why a sequential smoke test can't
catch this: it has to be genuinely concurrent to surface.

This test does NOT override get_db (unlike conftest.client and
test_smoke_ui.live_server, which each install one shared
check_same_thread=False connection via dependency_overrides -- that
sidesteps src/db.py entirely and would hide this exact bug). It runs the
real app through its real dependency path.
"""

import socket
import threading
import time

import httpx
import pytest

from config import settings

ENDPOINTS = ("/api/tasks", "/api/people", "/api/summary")
ROUNDS = 15
REQUESTS_PER_ENDPOINT_PER_ROUND = 2


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@pytest.fixture
def live_server_real_db(db_path, monkeypatch):
    """Run the real app -- real get_db, no dependency_overrides -- against a
    throwaway database, so requests actually flow through src/db.py."""
    import uvicorn

    from src import app as app_module

    monkeypatch.setattr(settings, "DB_PATH", db_path)

    port = free_port()
    config = uvicorn.Config(
        app_module.app, host="127.0.0.1", port=port, log_level="error"
    )
    server = uvicorn.Server(config)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()

    deadline = time.time() + 10
    while not server.started and time.time() < deadline:
        time.sleep(0.05)
    if not server.started:
        pytest.fail("the test server did not start within 10 seconds")

    yield f"http://127.0.0.1:{port}"

    server.should_exit = True
    thread.join(timeout=10)


def test_concurrent_requests_never_500(live_server_real_db):
    """GET /api/tasks, /api/people and /api/summary fired concurrently,
    repeated for several rounds, must all come back 200.

    Reproducing the intermittent thread-affinity error needs real overlap
    and more than one attempt: a single round can land its dependency and
    handler on the same worker thread by chance. 15 rounds of 6 overlapping
    requests each (2 per endpoint) gave a reliably failing run against the
    unfixed src/db.py connect() and a reliably clean run after the fix.
    """
    failures = []
    lock = threading.Lock()

    def hit(path):
        try:
            response = httpx.get(f"{live_server_real_db}{path}", timeout=5)
        except Exception as exc:  # pragma: no cover - defensive
            with lock:
                failures.append((path, "exception", repr(exc)))
            return
        if response.status_code != 200:
            with lock:
                failures.append((path, response.status_code, response.text))

    for _ in range(ROUNDS):
        threads = [
            threading.Thread(target=hit, args=(path,))
            for path in ENDPOINTS
            for _ in range(REQUESTS_PER_ENDPOINT_PER_ROUND)
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

    assert failures == [], f"{len(failures)} concurrent request(s) failed: {failures[:5]}"
