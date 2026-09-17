def payload(**overrides):
    data = {
        "owner_name": "Ann",
        "title": "Write the BOM report",
        "given_by": "Chayodom",
        "project": "BOM Query",
        "priority": "High",
        "status": "In Progress",
        "progress_pct": 40,
        "start_date": "2026-09-01",
        "due_date": "2026-12-31",
    }
    data.update(overrides)
    return data


def test_create_task_returns_201_and_the_row(client):
    response = client.post("/api/tasks", json=payload())
    assert response.status_code == 201
    body = response.json()
    assert body["id"] > 0
    assert body["title"] == "Write the BOM report"
    assert body["due_date"] == "2026-12-31"
    assert body["is_overdue"] is False


def test_list_tasks_starts_empty(client):
    assert client.get("/api/tasks").json() == []


def test_list_tasks_returns_created_tasks(client):
    client.post("/api/tasks", json=payload())
    client.post("/api/tasks", json=payload(owner_name="Bee"))
    assert len(client.get("/api/tasks").json()) == 2


def test_list_tasks_filters_by_owner(client):
    client.post("/api/tasks", json=payload(owner_name="Ann"))
    client.post("/api/tasks", json=payload(owner_name="Bee"))
    result = client.get("/api/tasks", params={"owner": "Bee"}).json()
    assert [t["owner_name"] for t in result] == ["Bee"]


def test_list_tasks_filters_by_overdue(client):
    client.post("/api/tasks", json=payload(start_date=None, due_date="2020-01-01"))
    client.post("/api/tasks", json=payload())
    result = client.get("/api/tasks", params={"overdue": "true"}).json()
    assert len(result) == 1
    assert result[0]["is_overdue"] is True


def test_patch_updates_only_the_sent_field(client):
    created = client.post("/api/tasks", json=payload()).json()
    updated = client.patch(
        f"/api/tasks/{created['id']}", json={"progress_pct": 90}
    ).json()
    assert updated["progress_pct"] == 90
    assert updated["title"] == created["title"]
    assert updated["status"] == created["status"]


def test_patch_allows_status_and_progress_to_disagree(client):
    created = client.post("/api/tasks", json=payload()).json()
    updated = client.patch(
        f"/api/tasks/{created['id']}",
        json={"status": "On Hold", "progress_pct": 40},
    ).json()
    assert updated["status"] == "On Hold"
    assert updated["progress_pct"] == 40


def test_patch_missing_task_returns_404(client):
    response = client.patch("/api/tasks/9999", json={"progress_pct": 10})
    assert response.status_code == 404
    assert "not found" in response.json()["detail"].lower()


def test_patch_rejects_due_date_before_stored_start_date(client):
    created = client.post("/api/tasks", json=payload(start_date="2026-09-01")).json()
    response = client.patch(
        f"/api/tasks/{created['id']}", json={"due_date": "2026-08-01"}
    )
    assert response.status_code == 422
    assert "due_date" in response.text


def test_delete_task(client):
    created = client.post("/api/tasks", json=payload()).json()
    assert client.delete(f"/api/tasks/{created['id']}").status_code == 204
    assert client.get("/api/tasks").json() == []


def test_delete_missing_task_returns_404(client):
    assert client.delete("/api/tasks/9999").status_code == 404


def test_blank_title_returns_422(client):
    response = client.post("/api/tasks", json=payload(title="   "))
    assert response.status_code == 422
    assert "title" in response.text


def test_progress_over_100_returns_422(client):
    response = client.post("/api/tasks", json=payload(progress_pct=150))
    assert response.status_code == 422
    assert "progress_pct" in response.text


def test_unknown_status_returns_422(client):
    response = client.post("/api/tasks", json=payload(status="Finished"))
    assert response.status_code == 422


def test_due_before_start_returns_422_on_create(client):
    response = client.post(
        "/api/tasks", json=payload(start_date="2026-09-01", due_date="2026-08-01")
    )
    assert response.status_code == 422
    assert "due_date" in response.text


def test_creating_a_task_registers_the_owner_as_a_person(client):
    client.post("/api/tasks", json=payload(owner_name="Cee"))
    assert "Cee" in client.get("/api/people").json()


def test_create_task_canonicalizes_owner_name_to_existing_spelling(client):
    client.post("/api/people", json={"name": "Ann"})
    created = client.post("/api/tasks", json=payload(owner_name="ann")).json()
    assert created["owner_name"] == "Ann"
    result = client.get("/api/tasks", params={"owner": "Ann"}).json()
    assert [t["id"] for t in result] == [created["id"]]


def test_create_task_with_differently_cased_owner_does_not_duplicate_person(client):
    client.post("/api/people", json={"name": "Ann"})
    client.post("/api/tasks", json=payload(owner_name="ann"))
    assert client.get("/api/people").json() == ["Ann"]


def test_patch_canonicalizes_owner_name_to_existing_spelling(client):
    client.post("/api/people", json={"name": "Ann"})
    created = client.post("/api/tasks", json=payload(owner_name="Bee")).json()
    updated = client.patch(
        f"/api/tasks/{created['id']}", json={"owner_name": "ann"}
    ).json()
    assert updated["owner_name"] == "Ann"


def test_patch_without_owner_name_leaves_owner_untouched(client):
    created = client.post("/api/tasks", json=payload(owner_name="Ann")).json()
    updated = client.patch(
        f"/api/tasks/{created['id']}", json={"progress_pct": 55}
    ).json()
    assert updated["owner_name"] == "Ann"


def test_people_starts_empty(client):
    assert client.get("/api/people").json() == []


def test_post_person_then_list(client):
    assert client.post("/api/people", json={"name": "Ann"}).status_code == 201
    assert client.get("/api/people").json() == ["Ann"]


def test_post_person_is_idempotent(client):
    client.post("/api/people", json={"name": "Ann"})
    client.post("/api/people", json={"name": "Ann"})
    assert client.get("/api/people").json() == ["Ann"]


def test_post_blank_person_returns_422(client):
    assert client.post("/api/people", json={"name": "   "}).status_code == 422


def test_post_person_returns_canonical_spelling_for_existing_name(client):
    client.post("/api/people", json={"name": "Ann"})
    response = client.post("/api/people", json={"name": "ann"})
    assert response.status_code == 201
    assert response.json() == {"name": "Ann"}
    assert client.get("/api/people").json() == ["Ann"]


def test_summary_shape_on_empty_database(client):
    body = client.get("/api/summary").json()
    assert set(body) == {
        "active_tasks",
        "overdue",
        "due_this_week",
        "avg_progress",
        "per_person",
        "by_status",
        "by_project",
    }
    assert body["active_tasks"] == 0


def test_summary_counts_active_tasks(client):
    client.post("/api/tasks", json=payload(status="In Progress"))
    client.post("/api/tasks", json=payload(status="Done"))
    assert client.get("/api/summary").json()["active_tasks"] == 1


def test_index_page_is_served_at_root(client):
    response = client.get("/")
    assert response.status_code == 200
    assert "text/html" in response.headers["content-type"]
