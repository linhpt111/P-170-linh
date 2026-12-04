"""Saved database connections (/api/v1/connections): PostgreSQL, MySQL and MariaDB, the Remote Sources of the tree.

A connection is tested before it is saved, then reused by name. Passwords are
stored only when encryption is configured and the analyst opts in; otherwise
the connection is remembered without its secret and asks for it on use.
"""

import asyncio
import json
import time
from collections.abc import Iterator
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse

from src.models.sources import (
    DatabaseConnectionStatus,
    DatabaseExtractRequest,
    DatabaseQueryRequest,
    DatabaseTablesResult,
    SavedConnection,
    SavedConnectionCreateRequest,
    SavedConnectionUseRequest,
)
from src.services.secrets import SecretUnavailableError, secrets_available
from src.sources.database import DatabaseSource, friendly_error
from src.storage.repository import repository

router = APIRouter(tags=["sources"])
UserQuery = Query(default="anonymous", min_length=1, max_length=128)


def _test(config) -> DatabaseConnectionStatus:
    return DatabaseConnectionStatus(**DatabaseSource(config).test())


def _tables(config) -> DatabaseTablesResult:
    source = DatabaseSource(config)
    return DatabaseTablesResult(source_type=config.type, database=config.database, tables=source.list_tables())


@router.get("/connections", response_model=list[SavedConnection])
async def list_connections(user_id: str = UserQuery) -> list[SavedConnection]:
    """Connections this user saved, most recently updated first."""
    return repository.list_saved_connections(user_id)


@router.get("/connections/capabilities")
async def connection_capabilities() -> dict[str, bool]:
    """Whether this deployment can store a password at all."""
    return {"can_store_secrets": secrets_available()}


@router.post("/connections", response_model=SavedConnection)
async def save_connection(request: SavedConnectionCreateRequest) -> SavedConnection:
    """Save a connection for reuse. It is tested first, so a broken one is never stored."""
    try:
        await asyncio.to_thread(_test, request.connection)
    except Exception as error:
        raise HTTPException(status_code=400, detail=f"Connection test failed: {friendly_error(error)}") from error
    try:
        saved = repository.save_connection(
            user_id=request.user_id,
            name=request.name,
            connector_id=request.connector_id,
            config=request.connection,
            save_password=request.save_password,
        )
    except SecretUnavailableError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    repository.record_connection_test(saved.id, "ok")
    return repository.get_saved_connection(saved.id) or saved


def _resolve(connection_id: str, user_id: str, request: SavedConnectionUseRequest):
    config = repository.resolve_connection_config(
        connection_id, user_id, password=request.password, access_token=request.access_token
    )
    if config is None:
        raise HTTPException(status_code=404, detail="Saved connection not found.")
    return config


@router.post("/connections/{connection_id}/test", response_model=DatabaseConnectionStatus)
async def test_saved_connection(
    connection_id: str, request: SavedConnectionUseRequest, user_id: str = UserQuery
) -> DatabaseConnectionStatus:
    """Re-test a saved connection, supplying the secret when it was not stored."""
    config = _resolve(connection_id, user_id, request)
    try:
        status = await asyncio.to_thread(_test, config)
    except Exception as error:
        repository.record_connection_test(connection_id, f"failed: {friendly_error(error)}")
        raise HTTPException(status_code=400, detail=friendly_error(error)) from error
    repository.record_connection_test(connection_id, "ok")
    return status


@router.post("/connections/{connection_id}/tables", response_model=DatabaseTablesResult)
async def list_saved_connection_tables(
    connection_id: str, request: SavedConnectionUseRequest, user_id: str = UserQuery
) -> DatabaseTablesResult:
    """The tables a saved connection can read."""
    config = _resolve(connection_id, user_id, request)
    try:
        return await asyncio.to_thread(_tables, config)
    except Exception as error:
        raise HTTPException(status_code=400, detail=friendly_error(error)) from error


@router.delete("/connections/{connection_id}")
async def delete_connection(connection_id: str, user_id: str = UserQuery) -> dict[str, bool]:
    if not repository.delete_saved_connection(connection_id, user_id):
        raise HTTPException(status_code=404, detail="Saved connection not found.")
    return {"deleted": True}


@router.post("/connections/{connection_id}/schema")
async def saved_connection_schema(
    connection_id: str, request: SavedConnectionUseRequest, user_id: str = UserQuery
) -> list[dict]:
    """Tables and columns of a source, for the SQL editor's schema browser."""
    config = _resolve(connection_id, user_id, request)
    try:
        return await asyncio.to_thread(lambda: DatabaseSource(config).schema())
    except Exception as error:
        raise HTTPException(status_code=400, detail=friendly_error(error)) from error


@router.post("/connections/{connection_id}/query")
async def query_saved_connection(
    connection_id: str, request: DatabaseQueryRequest, user_id: str = UserQuery
) -> dict:
    """Run a read-only query directly on the source; the rows are not copied anywhere."""
    config = _resolve(connection_id, user_id, request)
    started = time.perf_counter()
    try:
        result = await asyncio.to_thread(lambda: DatabaseSource(config).run_query(request.sql, request.limit))
    except Exception as error:
        raise HTTPException(status_code=400, detail=friendly_error(error)) from error
    return {**result, "elapsed_ms": int((time.perf_counter() - started) * 1000)}


@router.post("/connections/{connection_id}/extract")
async def extract_from_connection(
    connection_id: str, request: DatabaseExtractRequest, user_id: str = UserQuery
) -> StreamingResponse:
    """A table or a query's result as CSV, which the browser loads into its own DuckDB."""
    config = _resolve(connection_id, user_id, request)
    if not request.table_name and not (request.query and request.query.strip()):
        raise HTTPException(status_code=422, detail="Choose a table or write a query to import.")
    saved = next((item for item in repository.list_saved_connections(user_id) if item.id == connection_id), None)
    source = DatabaseSource(config)
    total_rows = None
    sample = None
    if request.table_name:
        total_rows = await asyncio.to_thread(source.count_rows, request.table_name, request.schema_name)
        select, sample = source.select_table(request.table_name, request.schema_name, request.limit, total_rows)
        label = f"{request.schema_name}.{request.table_name}" if request.schema_name else request.table_name
    else:
        select = request.query.strip().rstrip(";")
        label = "SQL query"
    chunks = source.stream_csv(select, request.limit, stop_at_limit=not request.table_name)
    try:
        # Read the first chunk here, so a bad query is a 400 rather than a broken download.
        first = await asyncio.to_thread(next, chunks, "")
    except Exception as error:
        raise HTTPException(status_code=400, detail=f"Could not read from the database: {friendly_error(error)}") from error

    def body() -> Iterator[bytes]:
        yield first.encode("utf-8")
        for chunk in chunks:
            yield chunk.encode("utf-8")

    display = (request.name or "").strip() or (request.table_name or "query_result")
    meta = {
        "connection_id": connection_id,
        "database_type": config.type,
        "schema_name": request.schema_name,
        "table_name": request.table_name,
        "query": None if request.table_name else select,
        "row_limit": request.limit,
        # How the rows were chosen: None (all of them), "random" (a random sample of
        # row_limit out of total_rows) or "first" (the first row_limit; size unknown).
        "total_rows": total_rows,
        "sample": sample,
    }
    headers = {
        "X-File-Name": quote(f"{display}.csv"),
        "X-Source-Label": quote(f"{saved.name if saved else config.type} · {label}"),
        "X-Source-Meta": quote(json.dumps(meta)),
        "Access-Control-Expose-Headers": "X-File-Name, X-Source-Label, X-Source-Meta",
    }
    return StreamingResponse(body(), media_type="text/csv", headers=headers)
