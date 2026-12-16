"""The server's three jobs through HTTP: saved PostgreSQL connections, remote
file fetching and the streaming model proxy. The analyst's tables live in the
browser, so there is no data API to test here."""

import json
from urllib.parse import unquote

import httpx
import pytest

from src.api import ai_routes, source_routes
from src.sources import remote
from src.sources.database import friendly_error, to_json_value


@pytest.mark.asyncio
async def test_health_and_only_the_proxy_routes_are_served(client):
    assert (await client.get("/health")).json()["status"] == "ok"
    paths = set((await client.get("/openapi.json")).json()["paths"])
    assert {"/api/v1/ai/chat", "/api/v1/ai/providers", "/api/v1/remote/fetch", "/api/v1/connections"} <= paths
    assert not any(part in path for path in paths for part in ("/data/", "/folders", "/notebooks", "/profiling"))


# ---- model proxy ---------------------------------------------------------------------


@pytest.mark.asyncio
async def test_providers_list_the_hosted_models_without_server_keys(client):
    providers = (await client.get("/api/v1/ai/providers")).json()["providers"]
    assert [item["id"] for item in providers] == ["openai", "anthropic", "groq", "deepseek", "custom"]
    assert not any(item["configured"] for item in providers)


@pytest.mark.asyncio
async def test_chat_without_a_key_points_to_open_models(client):
    response = await client.post("/api/v1/ai/chat", json={"provider": "openai", "messages": [{"role": "user", "content": "hi"}]})
    assert response.status_code == 400
    assert "WebLLM or Ollama" in response.json()["detail"]


@pytest.mark.asyncio
async def test_custom_endpoints_are_off_by_default(client):
    response = await client.post(
        "/api/v1/ai/chat",
        json={"provider": "custom", "model": "m", "base_url": "http://10.0.0.5/v1", "messages": [{"role": "user", "content": "hi"}]},
    )
    assert response.status_code == 403


def _mock_upstream(monkeypatch, handler):
    """Make the proxy's outgoing client answer from `handler` instead of the network."""
    seen = {}

    def recording(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["auth"] = request.headers.get("Authorization")
        seen["body"] = json.loads(request.content)
        return handler(request)

    real = httpx.AsyncClient

    class Client(real):
        def __init__(self, *args, **kwargs):
            kwargs["transport"] = httpx.MockTransport(recording)
            super().__init__(*args, **kwargs)

    monkeypatch.setattr(ai_routes.httpx, "AsyncClient", Client)
    return seen


@pytest.mark.asyncio
async def test_chat_relays_the_stream_as_deltas(client, monkeypatch):
    chunks = [{"choices": [{"delta": {"content": piece}}]} for piece in ("SELECT", " 1")]
    body = "".join(f"data: {json.dumps(chunk)}\n\n" for chunk in chunks) + "data: [DONE]\n\n"
    seen = _mock_upstream(monkeypatch, lambda request: httpx.Response(200, text=body, headers={"Content-Type": "text/event-stream"}))

    response = await client.post(
        "/api/v1/ai/chat",
        json={"provider": "anthropic", "api_key": "k-test", "messages": [{"role": "user", "content": "count rows"}]},
    )
    assert response.status_code == 200
    events = [json.loads(line[5:]) for line in response.text.splitlines() if line.startswith("data:")]
    assert events == [{"delta": "SELECT"}, {"delta": " 1"}, {"done": True}]
    assert seen["url"] == "https://api.anthropic.com/v1/chat/completions"
    assert seen["auth"] == "Bearer k-test"
    assert seen["body"]["model"] == "claude-sonnet-5-5" and seen["body"]["stream"] is True
    # A model caught in a loop is cut off rather than left generating for minutes.
    assert seen["body"]["max_tokens"] == 1024
    # The answer itself is asked at temperature 0.
    assert seen["body"]["temperature"] == 0


@pytest.mark.asyncio
async def test_chat_passes_a_sampling_temperature_within_bounds(client, monkeypatch):
    body = 'data: {"choices":[{"delta":{"content":"SELECT 1"}}]}\n\ndata: [DONE]\n\n'
    seen = _mock_upstream(monkeypatch, lambda request: httpx.Response(200, text=body, headers={"Content-Type": "text/event-stream"}))
    message = [{"role": "user", "content": "count rows"}]
    sampled = await client.post("/api/v1/ai/chat", json={"provider": "deepseek", "api_key": "k", "messages": message, "temperature": 0.7})
    assert sampled.status_code == 200
    assert seen["body"]["temperature"] == 0.7
    too_hot = await client.post("/api/v1/ai/chat", json={"provider": "deepseek", "api_key": "k", "messages": message, "temperature": 3})
    assert too_hot.status_code == 422


@pytest.mark.asyncio
async def test_chat_reports_a_rejected_key(client, monkeypatch):
    _mock_upstream(monkeypatch, lambda request: httpx.Response(401, json={"error": {"message": "invalid x-api-key"}}))
    response = await client.post(
        "/api/v1/ai/chat",
        json={"provider": "groq", "api_key": "wrong", "messages": [{"role": "user", "content": "hi"}]},
    )
    assert response.status_code == 401
    assert "rejected the API key" in response.json()["detail"]


# ---- remote files ---------------------------------------------------------------------


@pytest.mark.asyncio
async def test_remote_fetch_streams_the_file_with_its_name(client, monkeypatch):
    resolved = remote.RemoteFile(url="https://example.com/data/orders.csv", filename="orders.csv", label="example.com", meta={"host": "example.com"})
    monkeypatch.setattr(remote, "resolve", lambda *args, **kwargs: resolved)
    monkeypatch.setattr(remote, "download", lambda _remote, target: target.write_bytes(b"id,amount\n1,10\n"))

    response = await client.post("/api/v1/remote/fetch", json={"provider": "url", "url": resolved.url})
    assert response.status_code == 200
    assert response.content == b"id,amount\n1,10\n"
    assert response.headers["x-file-name"] == "orders.csv"
    assert json.loads(httpx.QueryParams(f"m={response.headers['x-source-meta']}")["m"]) == {"host": "example.com"}


@pytest.mark.asyncio
async def test_remote_fetch_refuses_private_addresses(client):
    response = await client.post("/api/v1/remote/fetch", json={"provider": "url", "url": "http://127.0.0.1:9/data.csv"})
    assert response.status_code == 400


def test_bucket_urls_become_public_https_addresses():
    assert remote.resolve("s3", url="s3://my-bucket/path/file.csv").url == "https://my-bucket.s3.amazonaws.com/path/file.csv"
    assert remote.resolve("gcs", url="gs://my-bucket/file.parquet").url == "https://storage.googleapis.com/my-bucket/file.parquet"


# ---- saved PostgreSQL connections ---------------------------------------------------------


@pytest.mark.asyncio
async def test_connections_report_capabilities_and_refuse_unreachable_hosts(client):
    capabilities = (await client.get("/api/v1/connections/capabilities")).json()
    assert capabilities == {"can_store_secrets": False}

    response = await client.post(
        "/api/v1/connections",
        json={
            "user_id": "test-user",
            "name": "Nowhere",
            "connection": {"type": "postgresql", "host": "127.0.0.1", "port": 1, "database": "analytics", "username": "reader", "password": "secret"},
        },
    )
    assert response.status_code == 400
    detail = response.json()["detail"]
    assert detail.startswith("Connection test failed:")
    assert "secret" not in detail and "Background on this error" not in detail
    assert (await client.get("/api/v1/connections", params={"user_id": "test-user"})).json() == []


@pytest.mark.asyncio
async def test_unsupported_database_types_are_refused(client):
    response = await client.post(
        "/api/v1/connections",
        json={"user_id": "test-user", "name": "Old", "connection": {"type": "sql_server", "host": "db", "database": "x"}},
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_unknown_saved_connection_is_not_found(client):
    for path in ("tables", "schema", "query", "extract"):
        body = {"sql": "SELECT 1"} if path == "query" else {}
        response = await client.post(f"/api/v1/connections/missing/{path}", json=body)
        assert response.status_code == 404, path


class _FakeSource:
    """Stands in for a PostgreSQL source: no database is needed."""

    def __init__(self, config):
        self.config = config

    @staticmethod
    def quote(identifier):
        return '"' + identifier + '"'

    def count_rows(self, table, schema):
        return 250_000

    def select_table(self, table, schema, limit, total=None):
        return f'SELECT * FROM "{schema}"."{table}" ORDER BY random() LIMIT {limit}', "random"

    def run_query(self, sql, limit):
        return {"columns": [{"name": "n", "type": "BIGINT"}], "rows": [[1], [2]][:limit], "truncated": limit < 2}

    def stream_csv(self, select, limit, stop_at_limit):
        yield "id,name\n"
        yield "1,Ann\n"


@pytest.mark.asyncio
async def test_live_query_and_extract_use_the_saved_connection(client, monkeypatch):
    from src.models.sources import DatabaseConnectionConfig

    config = DatabaseConnectionConfig(host="db", database="shop", username="reader")
    monkeypatch.setattr(source_routes, "_resolve", lambda connection_id, user_id, request: config)
    monkeypatch.setattr(source_routes, "DatabaseSource", _FakeSource)

    queried = await client.post("/api/v1/connections/c1/query", json={"sql": "SELECT n FROM t", "limit": 1})
    assert queried.status_code == 200
    assert queried.json()["rows"] == [[1]] and queried.json()["truncated"] is True

    extracted = await client.post("/api/v1/connections/c1/extract", json={"schema_name": "public", "table_name": "customers"})
    assert extracted.status_code == 200
    assert extracted.text == "id,name\n1,Ann\n"
    assert extracted.headers["x-file-name"] == "customers.csv"
    # The browser learns how the rows were chosen, to say so beside the table and its profile.
    meta = json.loads(unquote(extracted.headers["x-source-meta"]))
    assert meta["total_rows"] == 250_000 and meta["sample"] == "random" and meta["row_limit"] == 100_000

    missing = await client.post("/api/v1/connections/c1/extract", json={})
    assert missing.status_code == 422


def test_friendly_error_drops_driver_noise():
    error = Exception("(psycopg2.OperationalError) connection refused\n(Background on this error at: https://sqlalche.me/e/20/e3q8)")
    assert friendly_error(error) == "connection refused"


def test_database_values_survive_the_trip_to_javascript():
    from datetime import date
    from decimal import Decimal

    assert to_json_value(2**60) == str(2**60)
    assert to_json_value(Decimal("1.50")) == 1.5
    assert to_json_value(float("nan")) is None
    assert to_json_value(date(2024, 1, 2)) == "2024-01-02"
