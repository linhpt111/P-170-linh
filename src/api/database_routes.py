"""Source-database connection, inspection and profiling endpoints.

Split out of the 1,400-line routes.py; mounted there by include_router.
"""


from fastapi import APIRouter, HTTPException, Query

from src.agents.persistence import DEFAULT_WORKSPACE_ID
from src.models.schemas import (
    DatabaseConnectionConfig,
    DatabaseConnectionStatus,
    DatabasePreviewRequest,
    DatabasePreviewResult,
    DatabaseProfileSectionsRequest,
    DatabaseQueryPreviewResult,
    DatabaseQueryRequest,
    DatabaseTableRequest,
    DatabaseTablesResult,
    ProfileResult,
    ProfileSchemaResult,
    ProfileSectionsResult,
)
from src.profiling.service import ProfilingService

router = APIRouter()


@router.post("/profile/database/test", response_model=DatabaseConnectionStatus)
async def test_database_connection(connection: DatabaseConnectionConfig) -> DatabaseConnectionStatus:
    """Test SQL Server or PostgreSQL connection."""
    try:
        return ProfilingService().test_database_connection(connection)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/profile/database/tables", response_model=DatabaseTablesResult)
async def list_database_tables(connection: DatabaseConnectionConfig) -> DatabaseTablesResult:
    """List available database tables."""
    try:
        return ProfilingService().list_database_tables(connection)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/profile/database/schema", response_model=ProfileSchemaResult)
async def inspect_database_table(request: DatabaseTableRequest) -> ProfileSchemaResult:
    """Inspect row count and schema for a database table."""
    try:
        return ProfilingService().inspect_database_table(
            request.connection,
            request.table_name,
            request.schema_name,
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/profile/database/preview", response_model=DatabasePreviewResult)
async def preview_database_table(request: DatabasePreviewRequest) -> DatabasePreviewResult:
    """Preview rows from a database table."""
    try:
        return ProfilingService().preview_database_table(
            request.connection,
            request.table_name,
            request.schema_name,
            request.limit,
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/profile/database/query/preview", response_model=DatabaseQueryPreviewResult)
async def preview_database_query(request: DatabaseQueryRequest) -> DatabaseQueryPreviewResult:
    """Preview rows and inferred schema from a read-only database query."""
    try:
        return ProfilingService().preview_database_query(request)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/profile/database/table", response_model=ProfileResult)
async def profile_database_table(
    request: DatabaseTableRequest,
    user_id: str = Query(default="anonymous", min_length=1, max_length=128),
    workspace_id: str = Query(default=DEFAULT_WORKSPACE_ID, min_length=1, max_length=64),
) -> ProfileResult:
    """Profile a database table with query pushdown."""
    try:
        return ProfilingService().profile_database_table(
            request.connection,
            request.table_name,
            request.schema_name,
            user_id=user_id,
            workspace_id=workspace_id,
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/profile/database/query", response_model=ProfileResult)
async def profile_database_query(
    request: DatabaseQueryRequest,
    user_id: str = Query(default="anonymous", min_length=1, max_length=128),
    workspace_id: str = Query(default=DEFAULT_WORKSPACE_ID, min_length=1, max_length=64),
) -> ProfileResult:
    """Profile the result of a read-only database query."""
    try:
        return ProfilingService().profile_database_query(request, user_id=user_id, workspace_id=workspace_id)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/profile/database/sections", response_model=ProfileSectionsResult)
async def profile_database_sections(
    request: DatabaseProfileSectionsRequest,
    user_id: str = Query(default="anonymous", min_length=1, max_length=128),
    workspace_id: str = Query(default=DEFAULT_WORKSPACE_ID, min_length=1, max_length=64),
) -> ProfileSectionsResult:
    """Profile a database table and return selected sections."""
    try:
        return ProfilingService().profile_database_sections(
            request.connection,
            request.table_name,
            request.schema_name,
            request.sections,
            user_id=user_id,
            workspace_id=workspace_id,
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
