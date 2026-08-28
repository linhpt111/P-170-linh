"""The unified profiling run.

Upload and database profiling converge here: both take the same
`ProfilingRunConfig`, produce the same `ProfileResult`, and are saved as the same
kind of report. The only difference is where the rows are read from, which is the
executor's problem, not the flow's.
"""

import json
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import APIRouter, HTTPException, Request

from src.agents.persistence import DEFAULT_WORKSPACE_ID, agent_repository
from src.api.uploads import (
    MAX_CSV_BYTES,
    MAX_EXCEL_BYTES,
    save_upload_limited,
    validate_zip_archive,
)
from src.models.schemas import (
    DatabaseRunRequest,
    ProfileCollectionResult,
    ProfileResult,
    ProfilingRunConfig,
    ProfilingScopeTarget,
)
from src.profiling.service import ProfilingService

router = APIRouter()


@router.post("/profile/run/files", response_model=ProfileCollectionResult)
async def run_file_profiling(request: Request) -> ProfileCollectionResult:
    """Profile every uploaded file or sheet under one configuration.

    Form fields: `files` (one or more CSV/XLSX), `config` (JSON `ProfilingRunConfig`),
    `targets` (optional JSON list scoping columns per source), `user_id`, `workspace_id`.
    """
    try:
        form = await request.form()
        uploads = [
            upload
            for upload in form.getlist("files")
            if hasattr(upload, "filename") and hasattr(upload, "read")
        ]
        if not uploads:
            raise HTTPException(status_code=422, detail="Form field 'files' is required.")

        base_config = _parse_config(form.get("config"))
        targets = _parse_targets(form.get("targets"))
        user_id = _form_text(form, "user_id") or "anonymous"
        workspace_id = _form_text(form, "workspace_id") or DEFAULT_WORKSPACE_ID

        service = ProfilingService()
        profiles: list[ProfileResult] = []

        with TemporaryDirectory() as temp_dir:
            temp_path = Path(temp_dir)
            for upload in uploads:
                filename = Path(upload.filename).name
                suffix = filename.lower()
                file_path = temp_path / filename

                if suffix.endswith(".xlsx"):
                    await save_upload_limited(upload, file_path, MAX_EXCEL_BYTES)
                    validate_zip_archive(file_path, kind="Excel")
                    collection = service.profile_excel_workbook(
                        file_path,
                        filename,
                        temp_path,
                        user_id=user_id,
                        workspace_id=workspace_id,
                        config=_config_for(filename, base_config, targets),
                    )
                    profiles.extend(collection.sources)
                elif suffix.endswith(".csv"):
                    await save_upload_limited(upload, file_path, MAX_CSV_BYTES)
                    profiles.append(
                        service.profile_csv_file(
                            file_path,
                            filename,
                            user_id=user_id,
                            workspace_id=workspace_id,
                            config=_config_for(filename, base_config, targets),
                        )
                    )
                else:
                    raise HTTPException(
                        status_code=400,
                        detail=f"{filename}: only .csv and .xlsx uploads are supported.",
                    )

        return service.build_collection_result("multi_source", "uploaded_sources", profiles)
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@router.post("/profile/run/database", response_model=ProfileCollectionResult)
async def run_database_profiling(request: DatabaseRunRequest) -> ProfileCollectionResult:
    """Profile one or more database targets with query pushdown under one configuration."""
    config = _resolve_database_connection(request)
    service = ProfilingService()
    profiles: list[ProfileResult] = []

    targets = request.targets or []
    if not targets:
        raise HTTPException(status_code=422, detail="At least one target is required.")

    for target in targets:
        run_config = target.config or request.config
        try:
            if target.kind == "query":
                if not target.query:
                    raise ValueError("A query target needs a SELECT statement.")
                profiles.append(
                    service.profile_database_query_with_config(
                        config,
                        target.query,
                        user_id=request.user_id,
                        workspace_id=request.workspace_id,
                        run_config=run_config,
                    )
                )
            else:
                profiles.append(
                    service.profile_database_table(
                        config,
                        target.table_name or target.name,
                        target.schema_name,
                        user_id=request.user_id,
                        workspace_id=request.workspace_id,
                        run_config=run_config,
                    )
                )
        except Exception as error:
            raise HTTPException(status_code=400, detail=f"{target.name}: {error}")

    return service.build_collection_result("database", config.database or "database", profiles)


def _resolve_database_connection(request: DatabaseRunRequest):
    if request.connection is not None:
        return request.connection
    if not request.connection_id:
        raise HTTPException(
            status_code=422,
            detail="Provide either a connection or a saved connection_id.",
        )
    resolved = agent_repository.resolve_connection_config(
        request.connection_id,
        request.user_id,
        password=request.password,
    )
    if resolved is None:
        raise HTTPException(status_code=404, detail="Saved connection not found.")
    return resolved


def _config_for(
    source_name: str,
    base: ProfilingRunConfig,
    targets: list[ProfilingScopeTarget],
) -> ProfilingRunConfig:
    """A per-source override wins; otherwise every source runs the shared config."""
    for target in targets:
        if target.name == source_name and target.config is not None:
            return target.config
    return base


def _parse_config(raw: object) -> ProfilingRunConfig:
    if not raw:
        return ProfilingRunConfig()
    try:
        return ProfilingRunConfig.model_validate(json.loads(str(raw)))
    except Exception as error:
        raise HTTPException(status_code=422, detail=f"Invalid 'config' payload: {error}")


def _parse_targets(raw: object) -> list[ProfilingScopeTarget]:
    if not raw:
        return []
    try:
        parsed = json.loads(str(raw))
        if not isinstance(parsed, list):
            raise ValueError("'targets' must be a JSON array.")
        return [ProfilingScopeTarget.model_validate(item) for item in parsed]
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=422, detail=f"Invalid 'targets' payload: {error}")


def _form_text(form, key: str) -> str | None:
    value = form.get(key)
    if value is None:
        return None
    text = str(value).strip()
    return text or None
