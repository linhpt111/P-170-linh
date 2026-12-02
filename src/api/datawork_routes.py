"""HTTP surface of the data workspace (/api/v1/data/...).

Tables are imported here, browsed page by page, inspected, queried with SQL,
exported, and asked about through the assistant. Notebooks and saved queries are
stored here too; notebooks run in the browser (Pyodide) and reach the data
through the query and export endpoints.
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from src.agents.db.rows import DEFAULT_WORKSPACE_ID
from src.api.uploads import save_upload_limited, validate_zip_archive
from src.config import get_settings
from src.datawork.assistant import AssistantUnavailableError, DataAssistant
from src.datawork.service import QueryError, dataset_service
from src.models.datawork import (
    AssistantRequest,
    AssistantResponse,
    AssistantStatus,
    ColumnHeaderStats,
    DatabaseImportRequest,
    Dataset,
    DatasetInspection,
    DatasetRows,
    DatasetUpdateRequest,
    Notebook,
    NotebookSaveRequest,
    QueryExportRequest,
    QueryHistoryEntry,
    QueryRequest,
    QueryResult,
    RemoteImportRequest,
    SampleDataset,
    SampleImportRequest,
    SavedQuery,
    SavedQueryRequest,
    SaveQueryAsTableRequest,
    WorkspaceDataTree,
)

router = APIRouter(prefix="/data", tags=["data workspace"])
assistant = DataAssistant(dataset_service)

UserQuery = Query(default="anonymous", min_length=1, max_length=128)
WorkspaceQuery = Query(default=DEFAULT_WORKSPACE_ID, min_length=1, max_length=64)
MEDIA_TYPES = {
    "csv": "text/csv",
    "json": "application/json",
    "parquet": "application/vnd.apache.parquet",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}


def _now() -> str:
    return datetime.now(UTC).isoformat()


async def _in_thread(function, *args, **kwargs):
    """DuckDB and HTTP downloads block; keep them off the event loop."""
    return await asyncio.to_thread(function, *args, **kwargs)


# ---- workspace tree --------------------------------------------------------


@router.get("/tree", response_model=WorkspaceDataTree)
async def workspace_tree(user_id: str = UserQuery, workspace_id: str = WorkspaceQuery) -> WorkspaceDataTree:
    """Everything the sidebar lists for a workspace: tables, saved queries, notebooks."""
    return await _in_thread(dataset_service.tree, user_id, workspace_id)


@router.get("/datasets", response_model=list[Dataset])
async def list_datasets(user_id: str = UserQuery, workspace_id: str = WorkspaceQuery) -> list[Dataset]:
    return await _in_thread(dataset_service.sync_datasets, user_id, workspace_id)


@router.get("/datasets/{dataset_id}", response_model=Dataset)
async def get_dataset(dataset_id: str, user_id: str = UserQuery) -> Dataset:
    return dataset_service.get_dataset(user_id, dataset_id)


@router.patch("/datasets/{dataset_id}", response_model=Dataset)
async def update_dataset(dataset_id: str, request: DatasetUpdateRequest) -> Dataset:
    move = "folder_id" in request.model_fields_set
    return await _in_thread(
        dataset_service.update_dataset,
        request.user_id,
        dataset_id,
        name=request.name,
        folder_id=request.folder_id,
        move=move,
    )


@router.delete("/datasets/{dataset_id}")
async def delete_dataset(dataset_id: str, user_id: str = UserQuery) -> dict[str, bool]:
    await _in_thread(dataset_service.delete_dataset, user_id, dataset_id)
    return {"deleted": True}


# ---- importing -------------------------------------------------------------


@router.post("/import/files", response_model=list[Dataset])
async def import_files(request: Request) -> list[Dataset]:
    """Upload one or more files (CSV, TSV, JSON, Parquet, XLSX); one table each.

    Form fields: `files` (repeated), `user_id`, `workspace_id`, optional `folder_id`.
    """
    form = await request.form()
    uploads = [item for item in form.getlist("files") if hasattr(item, "filename") and hasattr(item, "read")]
    if not uploads:
        raise HTTPException(status_code=422, detail="Form field 'files' is required.")
    user_id = str(form.get("user_id") or "anonymous")[:128]
    workspace_id = str(form.get("workspace_id") or DEFAULT_WORKSPACE_ID)[:64]
    folder_id = str(form.get("folder_id") or "").strip() or None
    max_bytes = get_settings().data_max_upload_mb * 1024 * 1024

    created: list[Dataset] = []
    for upload in uploads:
        display_name = Path(upload.filename or "upload.csv").name
        with dataset_service.engine.staging_file(user_id, workspace_id, display_name) as target:
            await save_upload_limited(upload, target, max_bytes)
            if display_name.lower().endswith(".xlsx"):
                validate_zip_archive(target, kind="Excel")
            created.extend(
                await _in_thread(
                    dataset_service.import_file,
                    user_id=user_id,
                    workspace_id=workspace_id,
                    folder_id=folder_id,
                    path=target,
                    display_name=display_name,
                    source_meta={"file_name": display_name},
                )
            )
    return created


@router.post("/import/remote", response_model=list[Dataset])
async def import_remote(request: RemoteImportRequest) -> list[Dataset]:
    """Import a public file from a URL, S3, Cloud Storage, HuggingFace or Google Sheets."""
    return await _in_thread(
        dataset_service.import_remote,
        user_id=request.user_id,
        workspace_id=request.workspace_id,
        folder_id=request.folder_id,
        provider=request.provider,
        url=request.url,
        dataset=request.dataset,
        config=request.config,
        split=request.split,
        name=request.name,
    )


@router.post("/import/database", response_model=Dataset)
async def import_database(request: DatabaseImportRequest) -> Dataset:
    """Copy a table (or a query's result) from a saved connection into the workspace."""
    return await _in_thread(
        dataset_service.import_database,
        user_id=request.user_id,
        workspace_id=request.workspace_id,
        folder_id=request.folder_id,
        connection_id=request.connection_id,
        password=request.password,
        access_token=request.access_token,
        schema_name=request.schema_name,
        table_name=request.table_name,
        query=request.query,
        limit=request.limit,
        name=request.name,
    )


@router.get("/samples", response_model=list[SampleDataset])
async def list_samples() -> list[SampleDataset]:
    return dataset_service.samples()


@router.post("/import/sample", response_model=Dataset)
async def import_sample(request: SampleImportRequest) -> Dataset:
    return await _in_thread(
        dataset_service.import_sample,
        user_id=request.user_id,
        workspace_id=request.workspace_id,
        folder_id=request.folder_id,
        sample_id=request.sample_id,
    )


# ---- browsing --------------------------------------------------------------


@router.get("/datasets/{dataset_id}/rows", response_model=DatasetRows)
async def dataset_rows(
    dataset_id: str,
    user_id: str = UserQuery,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=1000, ge=1, le=10_000),
    sort: str | None = Query(default=None, max_length=256),
    direction: str = Query(default="asc", pattern="^(asc|desc)$"),
    search: str | None = Query(default=None, max_length=256),
) -> DatasetRows:
    return await _in_thread(
        dataset_service.rows,
        user_id,
        dataset_id,
        offset=offset,
        limit=limit,
        sort=sort,
        direction=direction,
        search=search,
    )


@router.get("/datasets/{dataset_id}/column-stats", response_model=list[ColumnHeaderStats])
async def dataset_column_stats(dataset_id: str, user_id: str = UserQuery) -> list[ColumnHeaderStats]:
    return await _in_thread(dataset_service.column_stats, user_id, dataset_id)


@router.get("/datasets/{dataset_id}/inspect", response_model=DatasetInspection)
async def inspect_dataset(dataset_id: str, user_id: str = UserQuery) -> DatasetInspection:
    return await _in_thread(dataset_service.inspect, user_id, dataset_id)


@router.get("/datasets/{dataset_id}/export")
async def export_dataset(
    dataset_id: str,
    user_id: str = UserQuery,
    format: str = Query(default="csv", pattern="^(csv|json|parquet|xlsx)$"),
    limit: int | None = Query(default=None, ge=1, le=10_000_000),
) -> FileResponse:
    """Download a table. `limit` returns its first rows only (used to profile a sample)."""
    dataset = dataset_service.get_dataset(user_id, dataset_id)
    return await _export_response(
        user_id,
        dataset.workspace_id,
        f"{dataset.table_name}.{format}",
        format,
        lambda target: dataset_service.export_table(user_id, dataset_id, format, target, limit),
    )


# ---- SQL -------------------------------------------------------------------


@router.post("/query", response_model=QueryResult)
async def run_query(request: QueryRequest) -> QueryResult:
    """Run SQL against the workspace. Scripts run in order; the last result is paged."""
    try:
        result = await _in_thread(
            dataset_service.run_query,
            request.user_id,
            request.workspace_id,
            request.sql,
            offset=request.offset,
            limit=request.limit,
        )
    except QueryError as error:
        if request.record_history:
            dataset_service.repository.add_query_history(
                user_id=request.user_id,
                workspace_id=request.workspace_id,
                sql=request.sql,
                status="error",
                error=str(error),
                row_count=0,
                elapsed_ms=0,
                source=request.source,
            )
        raise HTTPException(status_code=400, detail=str(error)) from error
    if request.record_history and request.offset == 0:
        dataset_service.repository.add_query_history(
            user_id=request.user_id,
            workspace_id=request.workspace_id,
            sql=request.sql,
            status="success",
            error=None,
            row_count=result.total_rows,
            elapsed_ms=result.elapsed_ms,
            source=request.source,
        )
    if result.tables_changed:
        await _in_thread(dataset_service.sync_datasets, request.user_id, request.workspace_id)
    return result


@router.post("/query/save-table", response_model=Dataset)
async def save_query_as_table(request: SaveQueryAsTableRequest) -> Dataset:
    return await _in_thread(
        dataset_service.save_query_as_table,
        request.user_id,
        request.workspace_id,
        request.folder_id,
        request.sql,
        request.name,
    )


@router.post("/query/export")
async def export_query(request: QueryExportRequest) -> FileResponse:
    """Download the full result of one read-only query."""
    try:
        await _in_thread(dataset_service.run_query, request.user_id, request.workspace_id, request.sql,
                         limit=1, read_only=True)
    except QueryError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    select = request.sql.strip().rstrip(";")
    return await _export_response(
        request.user_id,
        request.workspace_id,
        f"query_result.{request.format}",
        request.format,
        lambda target: dataset_service.export_select(
            request.user_id, request.workspace_id, select, request.format, target
        ),
    )


@router.get("/query/history", response_model=list[QueryHistoryEntry])
async def query_history(
    user_id: str = UserQuery,
    workspace_id: str = WorkspaceQuery,
    limit: int = Query(default=100, ge=1, le=200),
) -> list[QueryHistoryEntry]:
    return dataset_service.repository.list_query_history(user_id, workspace_id, limit)


@router.delete("/query/history")
async def clear_query_history(user_id: str = UserQuery, workspace_id: str = WorkspaceQuery) -> dict[str, bool]:
    dataset_service.repository.clear_query_history(user_id, workspace_id)
    return {"cleared": True}


@router.get("/saved-queries", response_model=list[SavedQuery])
async def list_saved_queries(user_id: str = UserQuery, workspace_id: str = WorkspaceQuery) -> list[SavedQuery]:
    return dataset_service.repository.list_saved_queries(user_id, workspace_id)


@router.post("/saved-queries", response_model=SavedQuery)
async def create_saved_query(request: SavedQueryRequest) -> SavedQuery:
    now = _now()
    return dataset_service.repository.save_saved_query(
        SavedQuery(
            id=f"sq-{uuid4().hex[:16]}",
            user_id=request.user_id,
            workspace_id=request.workspace_id,
            folder_id=request.folder_id,
            name=request.name.strip(),
            sql=request.sql,
            created_at=now,
            updated_at=now,
        )
    )


@router.put("/saved-queries/{query_id}", response_model=SavedQuery)
async def update_saved_query(query_id: str, request: SavedQueryRequest) -> SavedQuery:
    existing = dataset_service.repository.get_saved_query(query_id, request.user_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Saved query not found.")
    return dataset_service.repository.save_saved_query(
        existing.model_copy(
            update={"name": request.name.strip(), "sql": request.sql, "folder_id": request.folder_id, "updated_at": _now()}
        )
    )


@router.delete("/saved-queries/{query_id}")
async def delete_saved_query(query_id: str, user_id: str = UserQuery) -> dict[str, bool]:
    if not dataset_service.repository.delete_saved_query(query_id, user_id):
        raise HTTPException(status_code=404, detail="Saved query not found.")
    return {"deleted": True}


# ---- notebooks -------------------------------------------------------------


@router.get("/notebooks/{notebook_id}", response_model=Notebook)
async def get_notebook(notebook_id: str, user_id: str = UserQuery) -> Notebook:
    notebook = dataset_service.repository.get_notebook(notebook_id, user_id)
    if notebook is None:
        raise HTTPException(status_code=404, detail="Notebook not found.")
    return notebook


@router.post("/notebooks", response_model=Notebook)
async def create_notebook(request: NotebookSaveRequest) -> Notebook:
    now = _now()
    return dataset_service.repository.save_notebook(
        Notebook(
            id=f"nb-{uuid4().hex[:16]}",
            user_id=request.user_id,
            workspace_id=request.workspace_id,
            folder_id=request.folder_id,
            name=request.name.strip(),
            cells=request.cells,
            created_at=now,
            updated_at=now,
        )
    )


@router.put("/notebooks/{notebook_id}", response_model=Notebook)
async def update_notebook(notebook_id: str, request: NotebookSaveRequest) -> Notebook:
    existing = dataset_service.repository.get_notebook(notebook_id, request.user_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Notebook not found.")
    return dataset_service.repository.save_notebook(
        existing.model_copy(
            update={
                "name": request.name.strip(),
                "cells": request.cells,
                "folder_id": request.folder_id,
                "updated_at": _now(),
            }
        )
    )


@router.delete("/notebooks/{notebook_id}")
async def delete_notebook(notebook_id: str, user_id: str = UserQuery) -> dict[str, bool]:
    if not dataset_service.repository.delete_notebook(notebook_id, user_id):
        raise HTTPException(status_code=404, detail="Notebook not found.")
    return {"deleted": True}


# ---- assistant -------------------------------------------------------------


@router.get("/assistant/status", response_model=AssistantStatus)
async def assistant_status() -> AssistantStatus:
    return assistant.status()


@router.post("/assistant", response_model=AssistantResponse)
async def ask_assistant(request: AssistantRequest) -> AssistantResponse:
    """Answer a question about the workspace's tables with SQL that was actually run."""
    try:
        return await assistant.answer(request)
    except AssistantUnavailableError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


# ---- helpers ---------------------------------------------------------------


async def _export_response(user_id: str, workspace_id: str, filename: str, fmt: str, writer) -> FileResponse:
    """Write an export into the staging area, stream it, then delete it."""
    staging = dataset_service.staged_export(user_id, workspace_id, filename)
    target = staging.__enter__()
    try:
        await _in_thread(writer, target)
    except BaseException:
        staging.__exit__(None, None, None)
        raise
    return FileResponse(
        target,
        media_type=MEDIA_TYPES[fmt],
        filename=filename,
        background=BackgroundTask(staging.__exit__, None, None, None),
    )
