"""Agent-authored profiling configuration.

The analyst describes what they want — in a sentence, or by uploading a
requirement document — and gets back a configuration draft to review. Nothing
runs until they confirm it on the review step.
"""

from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import APIRouter, HTTPException, Request

from src.agents.config_agent import config_agent
from src.api.uploads import MAX_CSV_BYTES, save_upload_limited
from src.models.schemas import (
    ProfileSchemaColumn,
    ProfilingConfigDraft,
    ProfilingConfigRequest,
    ProfilingRunConfig,
)
from src.profiling.service import ProfilingService

router = APIRouter()


@router.post("/agent/profiling-config", response_model=ProfilingConfigDraft)
async def draft_profiling_config(request: ProfilingConfigRequest) -> ProfilingConfigDraft:
    """Write or edit a profiling configuration from an instruction and any attached docs."""
    try:
        return await config_agent.build(request)
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@router.post("/agent/profiling-config/from-file", response_model=ProfilingConfigDraft)
async def draft_profiling_config_from_file(request: Request) -> ProfilingConfigDraft:
    """Same, but the columns, cardinality and PII detections come from the uploaded CSV.

    Form fields: `file` (CSV), `instruction`, `user_id`, `document_ids` (comma separated),
    `current_config` (JSON).
    """
    try:
        form = await request.form()
        upload = form.get("file")
        if upload is None or not hasattr(upload, "filename") or not hasattr(upload, "read"):
            raise HTTPException(status_code=422, detail="Form field 'file' is required.")
        filename = Path(upload.filename).name
        if not filename.lower().endswith(".csv"):
            raise HTTPException(status_code=400, detail="Only CSV upload is supported.")

        with TemporaryDirectory() as temp_dir:
            file_path = Path(temp_dir) / filename
            await save_upload_limited(upload, file_path, MAX_CSV_BYTES)

            service = ProfilingService()
            from src.profiling.executors.duckdb import DuckDBProfileExecutor

            executor = DuckDBProfileExecutor()
            inspection = executor.inspect_file(file_path)
            column_names = [column["name"] for column in inspection["schema"]]
            detection = service.detect_csv_pii(file_path, filename)

            config_request = ProfilingConfigRequest(
                instruction=_text(form, "instruction") or "",
                user_id=_text(form, "user_id") or "anonymous",
                source_name=filename,
                columns=[
                    ProfileSchemaColumn(name=column["name"], data_type=column["data_type"])
                    for column in inspection["schema"]
                ],
                distinct_counts=executor.distinct_counts(file_path, column_names),
                current_config=_config(form.get("current_config")),
                document_ids=_id_list(_text(form, "document_ids")),
                pii_columns=detection.columns,
            )
            return await config_agent.build(config_request)
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


def _text(form, key: str) -> str | None:
    value = form.get(key)
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _id_list(value: str | None) -> list[str]:
    if not value:
        return []
    return [item.strip() for item in value.split(",") if item.strip()]


def _config(raw: object) -> ProfilingRunConfig | None:
    if not raw:
        return None
    import json

    try:
        return ProfilingRunConfig.model_validate(json.loads(str(raw)))
    except Exception:
        return None
