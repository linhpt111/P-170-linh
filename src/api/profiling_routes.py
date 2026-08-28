"""Profiling endpoints for uploaded files.

Split out of the 1,400-line routes.py; mounted there by include_router.
"""

from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import APIRouter, HTTPException, Request

from src.agents.persistence import DEFAULT_WORKSPACE_ID
from src.api.deps import (
    _optional_form_text,
    _run_uploaded_csv_profile,
)
from src.api.uploads import MAX_CSV_BYTES, MAX_EXCEL_BYTES, save_upload_limited, validate_zip_archive
from src.models.schemas import (
    FilePreviewResult,
    ProfileCollectionResult,
    ProfileColumnsResult,
    ProfileCorrelationsResult,
    ProfileFindingsResult,
    ProfileResult,
    ProfileSchemaResult,
    ProfileSectionsResult,
)
from src.profiling.service import ProfilingService

router = APIRouter()


@router.post("/profile/file", response_model=ProfileResult)
async def profile_file(request: Request) -> ProfileResult:
    """Upload a CSV file and run DuckDB profiling end-to-end."""
    return await _run_uploaded_csv_profile(request, "full")


@router.post("/profile/file/schema", response_model=ProfileSchemaResult)
async def profile_file_schema(request: Request) -> ProfileSchemaResult:
    """Upload a CSV file and return schema-level profiling."""
    return await _run_uploaded_csv_profile(request, "schema")


@router.post("/profile/file/preview", response_model=FilePreviewResult)
async def preview_file_rows(request: Request) -> FilePreviewResult:
    """Upload a CSV file and return preview rows."""
    return await _run_uploaded_csv_profile(request, "preview")


@router.post("/profile/file/columns", response_model=ProfileColumnsResult)
async def profile_file_columns(request: Request) -> ProfileColumnsResult:
    """Upload a CSV file and return per-column metrics."""
    return await _run_uploaded_csv_profile(request, "columns")


@router.post("/profile/file/correlations", response_model=ProfileCorrelationsResult)
async def profile_file_correlations(request: Request) -> ProfileCorrelationsResult:
    """Upload a CSV file and return numeric correlations."""
    return await _run_uploaded_csv_profile(request, "correlations")


@router.post("/profile/file/findings", response_model=ProfileFindingsResult)
async def profile_file_findings(request: Request) -> ProfileFindingsResult:
    """Upload a CSV file and return automatic findings."""
    return await _run_uploaded_csv_profile(request, "findings")


@router.post("/profile/file/sections", response_model=ProfileSectionsResult)
async def profile_file_sections(request: Request) -> ProfileSectionsResult:
    """Upload a CSV file and return selected profiling sections."""
    return await _run_uploaded_csv_profile(request, "sections")


@router.post("/profile/files", response_model=ProfileCollectionResult)
async def profile_multiple_csv_files(request: Request) -> ProfileCollectionResult:
    """Upload multiple CSV files and infer cross-file relationships."""
    try:
        form = await request.form()
        uploads = form.getlist("files")
        if not uploads:
            raise HTTPException(status_code=422, detail="Form field 'files' is required.")

        with TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            saved_files = []
            for upload in uploads:
                if not hasattr(upload, "filename") or not hasattr(upload, "read"):
                    continue
                filename = Path(upload.filename).name
                if not filename.lower().endswith(".csv"):
                    raise HTTPException(status_code=400, detail="Only CSV files are supported.")
                file_path = temp_path / filename
                await save_upload_limited(upload, file_path, MAX_CSV_BYTES)
                saved_files.append((file_path, filename))

            if not saved_files:
                raise HTTPException(status_code=422, detail="At least one CSV file is required.")
            user_id = _optional_form_text(form, "user_id") or "anonymous"
            workspace_id = _optional_form_text(form, "workspace_id") or DEFAULT_WORKSPACE_ID
            return ProfilingService().profile_csv_files(
                saved_files, user_id=user_id, workspace_id=workspace_id
            )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/profile/excel", response_model=ProfileCollectionResult)
async def profile_excel_workbook(request: Request) -> ProfileCollectionResult:
    """Upload an Excel workbook and profile each sheet."""
    try:
        form = await request.form()
        upload = form.get("file")
        if upload is None or not hasattr(upload, "filename") or not hasattr(upload, "read"):
            raise HTTPException(status_code=422, detail="Form field 'file' is required.")

        filename = Path(upload.filename).name
        if not filename.lower().endswith(".xlsx"):
            raise HTTPException(status_code=400, detail="Only .xlsx upload is supported.")

        with TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            workbook_path = temp_path / filename
            await save_upload_limited(upload, workbook_path, MAX_EXCEL_BYTES)
            validate_zip_archive(workbook_path, kind="Excel")
            user_id = _optional_form_text(form, "user_id") or "anonymous"
            workspace_id = _optional_form_text(form, "workspace_id") or DEFAULT_WORKSPACE_ID
            return ProfilingService().profile_excel_workbook(
                workbook_path, filename, temp_path, user_id=user_id, workspace_id=workspace_id
            )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
