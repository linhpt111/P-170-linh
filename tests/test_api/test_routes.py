from uuid import uuid4

import pytest


class _FakeAgent:
    async def ainvoke(self, payload):
        return {"response": f"Reviewed: {payload['query']}", "analysis": ""}


@pytest.mark.asyncio
async def test_health(client):
    response = await client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"


@pytest.mark.asyncio
async def test_chat_empty_message(client):
    response = await client.post("/api/v1/chat", json={"message": ""})
    assert response.status_code == 422  # Validation error


@pytest.mark.asyncio
async def test_agent_status(client):
    response = await client.get("/api/v1/status")
    assert response.status_code == 200


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ["/api/v1/agent/runs", "/api/v1/hitl"])
async def test_observability_lists_accept_workspace_query(client, path):
    response = await client.get(
        path,
        params={"user_id": f"test-{uuid4()}", "workspace_id": "ws-test"},
    )
    assert response.status_code == 200
    assert response.json() == []


@pytest.mark.asyncio
async def test_chat_history_is_persisted_and_masked(client, monkeypatch):
    monkeypatch.setattr("src.api.chat_routes.agent", _FakeAgent())
    user_id = f"test-{uuid4()}"

    response = await client.post(
        "/api/v1/chat",
        json={"message": "Review john.doe@example.com", "user_id": user_id},
    )

    assert response.status_code == 200
    payload = response.json()
    assert "john.doe@example.com" not in payload["response"]
    history = await client.get(
        f"/api/v1/conversations/{payload['conversation_id']}/messages",
        params={"user_id": user_id},
    )
    assert history.status_code == 200
    messages = history.json()
    assert [message["role"] for message in messages] == ["user", "agent"]
    assert "john.doe@example.com" not in messages[0]["content"]
    assert "jo***@example.com" in messages[0]["content"]


@pytest.mark.asyncio
async def test_conversation_history_checks_user_ownership(client):
    owner_id = f"owner-{uuid4()}"
    response = await client.post(
        "/api/v1/conversations",
        json={"user_id": owner_id, "title": "Owned conversation"},
    )
    conversation_id = response.json()["id"]

    forbidden = await client.get(
        f"/api/v1/conversations/{conversation_id}/messages",
        params={"user_id": "different-user"},
    )
    assert forbidden.status_code == 403


@pytest.mark.asyncio
async def test_workspace_folder_and_saved_item_lifecycle(client):
    suffix = uuid4().hex[:8]
    workspace_id = None
    artifact_id = None

    try:
        created = await client.post(
            "/api/v1/workspaces",
            json={
                "name": f"Workspace test {suffix}",
                "description": "Temporary API lifecycle test",
                "color": "teal",
            },
        )
        assert created.status_code == 200
        workspace_id = created.json()["id"]

        folder = await client.post(
            f"/api/v1/workspaces/{workspace_id}/folders",
            json={"name": "Analysis outputs"},
        )
        assert folder.status_code == 200
        folder_id = folder.json()["id"]

        saved = await client.post(
            f"/api/v1/workspaces/{workspace_id}/artifacts/statistical-test",
            json={
                "workspace_id": workspace_id,
                "folder_id": folder_id,
                "user_id": "test-user",
                "name": "Saved Pearson result",
                "result": {
                    "source_name": "sample.csv",
                    "test_type": "pearson_correlation",
                    "columns": ["x", "y"],
                    "statistic": 0.75,
                    "p_value": 0.01,
                    "alpha": 0.05,
                    "significant": True,
                    "sample_size": 20,
                    "groups": {},
                    "effect_size": None,
                    "interpretation": "A significant positive relationship was found.",
                },
            },
        )
        assert saved.status_code == 200
        artifact_id = saved.json()["id"]

        detail = await client.get(
            f"/api/v1/workspaces/{workspace_id}",
            params={"user_id": "test-user"},
        )
        assert detail.status_code == 200
        payload = detail.json()
        assert {item["name"] for item in payload["folders"]} == {"General", "Analysis outputs"}
        assert [item["id"] for item in payload["artifacts"]] == [artifact_id]
        assert payload["artifacts"][0]["folder_id"] == folder_id
    finally:
        if artifact_id:
            deleted_artifact = await client.delete(f"/api/v1/artifacts/{artifact_id}")
            assert deleted_artifact.status_code == 200
        if workspace_id:
            deleted_workspace = await client.delete(f"/api/v1/workspaces/{workspace_id}")
            assert deleted_workspace.status_code == 200
