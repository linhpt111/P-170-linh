"""Shared upload, form-parsing and tracing helpers for the route modules.

Split out of the 1,400-line routes.py; mounted there by include_router.
"""

import json
from collections.abc import Callable
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import HTTPException, Request

from src.agents.persistence import DEFAULT_WORKSPACE_ID
from src.agents.planning_agent import ProfilingPlanToolCallingAgent
from src.agents.tracing import trace_store
from src.api.uploads import MAX_CSV_BYTES, save_upload_limited
from src.models.schemas import (
    StatisticalTestSpec,
)
from src.profiling.service import ProfilingService

planning_agent = ProfilingPlanToolCallingAgent()


async def _run_uploaded_csv_analysis(
    request: Request,
    runner: Callable[[object, Path, str], object],
):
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
            return runner(form, file_path, filename)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

async def _run_uploaded_csv_profile(request: Request, section: str):
    try:
        form = await request.form()
        upload = form.get("file")
        if upload is None or not hasattr(upload, "filename") or not hasattr(upload, "read"):
            raise HTTPException(status_code=422, detail="Form field 'file' is required.")

        filename = Path(upload.filename).name
        if not filename.lower().endswith(".csv"):
            raise HTTPException(status_code=400, detail="Only CSV upload is supported in the MVP.")

        with TemporaryDirectory() as temp_dir:
            file_path = Path(temp_dir) / filename
            await save_upload_limited(upload, file_path, MAX_CSV_BYTES)
            service = ProfilingService()
            if section == "schema":
                return service.inspect_csv_schema(file_path, filename)
            if section == "preview":
                limit_text = _optional_form_text(form, "limit")
                return service.preview_csv_file(file_path, filename, int(limit_text or 50))
            if section == "columns":
                return service.profile_csv_columns(file_path, filename, user_id=_optional_form_text(form, "user_id") or "anonymous",
                    workspace_id=_optional_form_text(form, "workspace_id") or DEFAULT_WORKSPACE_ID)
            if section == "correlations":
                return service.profile_csv_correlations(file_path, filename, user_id=_optional_form_text(form, "user_id") or "anonymous",
                    workspace_id=_optional_form_text(form, "workspace_id") or DEFAULT_WORKSPACE_ID)
            if section == "findings":
                return service.profile_csv_findings(file_path, filename, user_id=_optional_form_text(form, "user_id") or "anonymous",
                    workspace_id=_optional_form_text(form, "workspace_id") or DEFAULT_WORKSPACE_ID)
            if section == "sections":
                return service.profile_csv_sections(
                    file_path,
                    filename,
                    _parse_sections(_required_form_text(form, "sections")),
                    user_id=_optional_form_text(form, "user_id") or "anonymous",
                    workspace_id=_optional_form_text(form, "workspace_id") or DEFAULT_WORKSPACE_ID,
                )
            return service.profile_csv_file(file_path, filename, user_id=_optional_form_text(form, "user_id") or "anonymous",
                    workspace_id=_optional_form_text(form, "workspace_id") or DEFAULT_WORKSPACE_ID)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


def _optional_form_text(form, key: str) -> str | None:
    value = form.get(key)
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _required_form_text(form, key: str) -> str:
    value = _optional_form_text(form, key)
    if value is None:
        raise HTTPException(status_code=422, detail=f"Form field '{key}' is required.")
    return value


def _form_float(form, key: str, default: float) -> float:
    value = _optional_form_text(form, key)
    if value is None:
        return default
    return float(value)


def _parse_test_specs(raw_tests: str) -> list[StatisticalTestSpec]:
    parsed = json.loads(raw_tests)
    if not isinstance(parsed, list):
        raise ValueError("Form field 'tests' must be a JSON array.")
    return [StatisticalTestSpec(**item) for item in parsed]


def _parse_sections(raw_sections: str) -> list[str]:
    try:
        parsed = json.loads(raw_sections)
    except json.JSONDecodeError:
        return [section.strip() for section in raw_sections.split(",") if section.strip()]
    if not isinstance(parsed, list):
        raise ValueError("Form field 'sections' must be a JSON array or comma-separated string.")
    return [str(section) for section in parsed]

def _record_planning_tool_events(run_id: str, tool_events: list) -> None:
    for tool_event in tool_events:
        trace_store.add_event(
            run_id,
            event_type="tool_call",
            component="planning_agent",
            tool_name=tool_event.tool_name,
            input_summary=tool_event.input_summary,
            output_summary=tool_event.output_summary,
            duration_ms=tool_event.duration_ms,
            metadata=tool_event.metadata,
        )
