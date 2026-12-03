"""Saved database connections (/api/v1/connections), the Remote Sources of the tree.

A connection is tested before it is saved, then reused by name. Passwords are
stored only when encryption is configured and the analyst opts in; otherwise
the connection is remembered without its secret and asks for it on use.
"""

import asyncio

from fastapi import APIRouter, HTTPException, Query

from src.models.sources import (
    DatabaseConnectionStatus,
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
