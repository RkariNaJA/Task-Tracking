"""End-to-end smoke test.

Skipped when playwright is not installed. To enable:
    pip install playwright && python -m playwright install chromium
"""

import socket
import sqlite3
import threading
import time

import pytest

playwright_api = pytest.importorskip("playwright.sync_api")


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@pytest.fixture
def live_server(db_path):
    import uvicorn

    from src import app as app_module, db

    # check_same_thread=False: uvicorn dispatches sync routes onto a worker
    # thread distinct from this fixture's thread, so the connection created
    # here must be usable from that other thread. db.connect() doesn't
    # expose this flag, so we open the connection directly here instead of
    # routing through it.
    connection = sqlite3.connect(db_path, check_same_thread=False)
    connection.row_factory = sqlite3.Row
    db.init_schema(connection)

    def override_get_db():
        yield connection

    app_module.app.dependency_overrides[app_module.get_db] = override_get_db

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
    app_module.app.dependency_overrides.clear()
    connection.close()


def test_sign_in_add_task_and_see_it_on_every_screen(live_server):
    with playwright_api.sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        page = browser.new_page()
        page.goto(live_server)

        # Name gate
        page.fill("#gate-new", "Ann")
        page.click("#gate-submit")
        page.wait_for_selector("#app:not([hidden])")
        assert page.inner_text("#current-user") == "Ann"

        # Add a task
        page.click("#add-task")
        page.fill("#f-title", "Smoke test task")
        page.fill("#f-due", "2099-12-31")
        page.select_option("#f-status", "In Progress")
        page.fill("#f-progress", "35")
        page.click("#task-form button[type=submit]")

        page.wait_for_selector(".task-table")
        assert "Smoke test task" in page.inner_text("#my-tasks-table")
        assert "35%" in page.inner_text("#my-tasks-table")

        # Team view shows it with an owner column
        page.click("button[data-screen=team]")
        page.wait_for_selector("#team-table .task-table")
        assert "Ann" in page.inner_text("#team-table")

        # Dashboard counts it
        page.click("button[data-screen=dashboard]")
        page.wait_for_selector(".tiles")

        # renderDashboard() builds the whole .tiles fragment - including
        # each .tile-value - in one synchronous innerHTML assignment after
        # its `await api.getSummary()` resolves (init.js's tab-click handler
        # awaits the renderer before returning). So by the time `.tiles`
        # attaches to the DOM there is no later mutation for this render
        # pass to race. We still assert with `expect(...).to_have_text()`,
        # which auto-retries, as cheap insurance rather than a one-shot
        # `inner_text()` read.
        active_tile = page.locator(".tile", has_text="Active tasks")
        playwright_api.expect(active_tile.locator(".tile-value")).to_have_text("1")

        progress_tile = page.locator(".tile", has_text="Average progress")
        playwright_api.expect(progress_tile.locator(".tile-value")).to_have_text(
            "35%"
        )

        browser.close()
