"""Saved source-database connections.

A connection is configured and tested once, then reused by name. Passwords are
stored only when encryption is configured and the analyst opts in; otherwise the
connection is remembered without its secret and the password is asked for on use.
"""

from fastapi import APIRouter, HTTPException, Query

from src.agents.persistence import agent_repository
from src.models.schemas import (
    DatabaseConnectionStatus,
    DatabaseTablesResult,
    SavedConnection,
    SavedConnectionCreateRequest,
    SavedConnectionUseRequest,
)
from src.profiling.service import ProfilingService
from src.services.secrets import SecretUnavailableError, secrets_available

router = APIRouter()


@router.get("/connections", response_model=list[SavedConnection])
async def list_connections(
    user_id: str = Query(default="anonymous", min_length=1, max_length=128),
) -> list[SavedConnection]:
    """Connections this user saved, most recently updated first."""
    return agent_repository.list_saved_connections(user_id)


@router.get("/connections/capabilities")
async def connection_capabilities() -> dict[str, bool]:
    """Whether this deployment can store a password at all."""
    return {"can_store_secrets": secrets_available()}


@router.post("/connections", response_model=SavedConnection)
async def save_connection(request: SavedConnectionCreateRequest) -> SavedConnection:
    """Save a connection for reuse. Tests it first so a broken one is never stored."""
    try:
        ProfilingService().test_database_connection(request.connection)
    except Exception as error:
        raise HTTPException(status_code=400, detail=f"Connection test failed: {error}")

    try:
        saved = agent_repository.save_connection(
            user_id=request.user_id,
            name=request.name,
            connector_id=request.connector_id,
            config=request.connection,
            save_password=request.save_password,
        )
    except SecretUnavailableError as error:
        raise HTTPException(status_code=400, detail=str(error))
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))

    agent_repository.record_connection_test(saved.id, "ok")
    return agent_repository.get_saved_connection(saved.id) or saved


@router.post("/connections/{connection_id}/test", response_model=DatabaseConnectionStatus)
async def test_saved_connection(
    connection_id: str,
    request: SavedConnectionUseRequest,
    user_id: str = Query(default="anonymous", min_length=1, max_length=128),
) -> DatabaseConnectionStatus:
    """Re-test a saved connection, supplying the secret when it was not stored."""
    config = agent_repository.resolve_connection_config(
        connection_id,
        user_id,
        password=request.password,
        access_token=request.access_token,
    )
    if config is None:
        raise HTTPException(status_code=404, detail="Saved connection not found.")
    try:
        status = ProfilingService().test_database_connection(config)
    except Exception as error:
        agent_repository.record_connection_test(connection_id, f"failed: {error}")
        raise HTTPException(status_code=400, detail=str(error))
    agent_repository.record_connection_test(connection_id, "ok")
    return status


@router.post("/connections/{connection_id}/tables", response_model=DatabaseTablesResult)
async def list_saved_connection_tables(
    connection_id: str,
    request: SavedConnectionUseRequest,
    user_id: str = Query(default="anonymous", min_length=1, max_length=128),
) -> DatabaseTablesResult:
    """Browse the objects reachable through a saved connection."""
    config = agent_repository.resolve_connection_config(
        connection_id,
        user_id,
        password=request.password,
        access_token=request.access_token,
    )
    if config is None:
        raise HTTPException(status_code=404, detail="Saved connection not found.")
    try:
        return ProfilingService().list_database_tables(config)
    except Exception as error:
        raise HTTPException(status_code=400, detail=str(error))


@router.delete("/connections/{connection_id}")
async def delete_connection(
    connection_id: str,
    user_id: str = Query(default="anonymous", min_length=1, max_length=128),
) -> dict[str, str]:
    if not agent_repository.delete_saved_connection(connection_id, user_id):
        raise HTTPException(status_code=404, detail="Saved connection not found.")
    return {"status": "deleted", "id": connection_id}
