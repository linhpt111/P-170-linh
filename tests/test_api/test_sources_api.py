"""Folders, saved connections and the upload guard through HTTP."""

import tempfile
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi import HTTPException

from src.api.uploads import save_upload_limited
from src.sources.database import friendly_error


@pytest.fixture
def workspace():
    return f"ws-test-{uuid4().hex[:8]}"


@pytest.mark.asyncio
async def test_health_and_only_workbench_routes_are_served(client):
    assert (await client.get("/health")).json()["status"] == "ok"
    paths = set((await client.get("/openapi.json")).json()["paths"])
    assert "/api/v1/data/query" in paths and "/api/v1/folders" in paths
    assert not any(part in path for path in paths for part in ("/chat", "/profiling", "/hitl", "/reports"))


@pytest.mark.asyncio
async def test_every_workspace_starts_with_a_default_folder(client, workspace):
    folders = (await client.get("/api/v1/folders", params={"workspace_id": workspace})).json()
    assert [(item["name"], item["is_default"]) for item in folders] == [("General", True)]


@pytest.mark.asyncio
async def test_folder_lifecycle_and_name_conflicts(client, workspace):
    params = {"workspace_id": workspace}
    created = await client.post("/api/v1/folders", params=params, json={"name": " Sales "})
    assert created.status_code == 200
    folder = created.json()
    assert folder["name"] == "Sales" and not folder["is_default"]

    duplicate = await client.post("/api/v1/folders", params=params, json={"name": "sales"})
    assert duplicate.status_code == 409

    renamed = await client.put(f"/api/v1/folders/{folder['id']}", json={"name": "Revenue"})
    assert renamed.json()["name"] == "Revenue"
    names = [item["name"] for item in (await client.get("/api/v1/folders", params=params)).json()]
    assert names == ["General", "Revenue"]

    assert (await client.delete(f"/api/v1/folders/{folder['id']}")).json() == {"deleted": True}
    assert (await client.delete(f"/api/v1/folders/{folder['id']}")).status_code == 404


@pytest.mark.asyncio
async def test_default_folder_cannot_be_renamed_or_deleted(client, workspace):
    [default] = (await client.get("/api/v1/folders", params={"workspace_id": workspace})).json()
    assert (await client.put(f"/api/v1/folders/{default['id']}", json={"name": "Mine"})).status_code == 400
    assert (await client.delete(f"/api/v1/folders/{default['id']}")).status_code == 400


@pytest.mark.asyncio
async def test_deleting_a_folder_moves_its_tables_to_the_default(client, workspace):
    user = f"test-src-{uuid4().hex[:8]}"
    folder = (await client.post("/api/v1/folders", params={"workspace_id": workspace}, json={"name": "Raw"})).json()
    imported = await client.post(
        "/api/v1/data/import/files",
        data={"user_id": user, "workspace_id": workspace, "folder_id": folder["id"]},
        files=[("files", ("orders.csv", b"id,amount\n1,10\n2,20\n"))],
    )
    assert imported.status_code == 200, imported.text
    assert imported.json()[0]["folder_id"] == folder["id"]

    await client.delete(f"/api/v1/folders/{folder['id']}")
    tree = (await client.get("/api/v1/data/tree", params={"user_id": user, "workspace_id": workspace})).json()
    assert [item["folder_id"] for item in tree["datasets"]] == [None]


@pytest.mark.asyncio
async def test_connections_report_capabilities_and_refuse_unreachable_hosts(client):
    capabilities = (await client.get("/api/v1/connections/capabilities")).json()
    assert capabilities == {"can_store_secrets": False}

    response = await client.post(
        "/api/v1/connections",
        json={
            "user_id": "test-user",
            "name": "Nowhere",
            "connection": {
                "type": "postgresql",
                "host": "127.0.0.1",
                "port": 1,
                "database": "analytics",
                "username": "reader",
                "password": "secret",
            },
        },
    )
    assert response.status_code == 400
    detail = response.json()["detail"]
    assert detail.startswith("Connection test failed:")
    assert "secret" not in detail and "Background on this error" not in detail
    assert (await client.get("/api/v1/connections", params={"user_id": "test-user"})).json() == []


@pytest.mark.asyncio
async def test_unknown_saved_connection_is_not_found(client):
    response = await client.post("/api/v1/connections/missing/tables", json={})
    assert response.status_code == 404


def test_friendly_error_drops_driver_noise():
    error = Exception(
        "(psycopg2.OperationalError) connection refused\n"
        "(Background on this error at: https://sqlalche.me/e/20/e3q8)"
    )
    assert friendly_error(error) == "connection refused"


class _ChunkedUpload:
    def __init__(self, chunks):
        self._chunks = iter(chunks)
        self.size = None
        self.closed = False

    async def read(self, _size):
        return next(self._chunks, b"")

    async def close(self):
        self.closed = True


@pytest.mark.asyncio
async def test_streaming_upload_limit_removes_partial_file():
    upload = _ChunkedUpload([b"123456", b"789012"])
    with tempfile.TemporaryDirectory() as directory:
        target = Path(directory) / "too-large.csv"
        with pytest.raises(HTTPException) as exc:
            await save_upload_limited(upload, target, max_bytes=10)
        assert exc.value.status_code == 413
        assert not target.exists()
    assert upload.closed
