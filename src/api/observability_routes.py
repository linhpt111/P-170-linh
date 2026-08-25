"""Agent tools, runs, traces, HITL records and saved reports.

Split out of the 1,400-line routes.py; mounted there by include_router.
"""


from fastapi import APIRouter, HTTPException, Query

from src.agents.hitl import hitl_store
from src.agents.persistence import agent_repository
from src.agents.pii import mask_text
from src.agents.tools.registry import TOOL_REGISTRY
from src.agents.tracing import trace_store
from src.models.schemas import (
    AgentRun,
    AgentToolDefinition,
    AgentTraceEvent,
    HitlDecisionRequest,
    HitlRecord,
    ProfileReportRecord,
    ProfileReportSummary,
    ReportComment,
    ReportCommentCreateRequest,
    UserRule,
)

router = APIRouter()


@router.get("/agent/tools", response_model=list[AgentToolDefinition])
async def list_agent_tools() -> list[AgentToolDefinition]:
    """List deterministic tools available to the profiling agent workflow."""
    return TOOL_REGISTRY


@router.get("/agent/runs", response_model=list[AgentRun])
async def list_agent_runs(
    workspace_id: str | None = Query(default=None, min_length=1, max_length=64),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    user_id: str | None = Query(default=None, min_length=1, max_length=128),
) -> list[AgentRun]:
    """List recent agent runs for the observability dashboard."""
    return trace_store.list_runs(limit=limit, offset=offset, user_id=user_id, workspace_id=workspace_id)


@router.get("/agent/runs/{run_id}", response_model=AgentRun)
async def get_agent_run(run_id: str) -> AgentRun:
    """Return one agent run."""
    run = trace_store.get_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="Agent run not found.")
    return run


@router.get("/agent/runs/{run_id}/trace", response_model=list[AgentTraceEvent])
async def list_agent_run_trace(
    run_id: str,
    limit: int = Query(default=500, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> list[AgentTraceEvent]:
    """Return trace events for one agent run."""
    return trace_store.list_events(run_id, limit=limit, offset=offset)


@router.get("/agent/traces", response_model=list[AgentTraceEvent])
async def list_agent_traces(
    limit: int = Query(default=500, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> list[AgentTraceEvent]:
    """Return persisted trace events for the observability dashboard."""
    return trace_store.list_events(limit=limit, offset=offset)


@router.get("/hitl", response_model=list[HitlRecord])
async def list_hitl_records(
    status: str | None = None,
    run_id: str | None = None,
    user_id: str | None = Query(default=None, min_length=1, max_length=128),
    workspace_id: str | None = Query(default=None, min_length=1, max_length=64),
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> list[HitlRecord]:
    """List HITL governance records."""
    return hitl_store.list_records(status=status, run_id=run_id, user_id=user_id, workspace_id=workspace_id, limit=limit, offset=offset)


@router.get("/profile/reports", response_model=list[ProfileReportSummary])
async def list_profile_reports(
    user_id: str | None = Query(default=None, min_length=1, max_length=128),
    workspace_id: str | None = Query(default=None, min_length=1, max_length=64),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> list[ProfileReportSummary]:
    """List persisted profile reports for the report history page."""
    return agent_repository.list_profile_reports(limit=limit, offset=offset, user_id=user_id, workspace_id=workspace_id)


@router.get("/profile/reports/{run_id}", response_model=ProfileReportRecord)
async def get_profile_report(
    run_id: str,
    user_id: str | None = Query(default=None, min_length=1, max_length=128),
) -> ProfileReportRecord:
    """Return one persisted profile report by agent run identifier."""
    report = agent_repository.get_profile_report(run_id, user_id=user_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Profile report not found.")
    return report


@router.get("/profile/reports/{run_id}/comments", response_model=list[ReportComment])
async def list_profile_report_comments(
    run_id: str,
    user_id: str | None = Query(default=None, min_length=1, max_length=128),
    limit: int = Query(default=100, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> list[ReportComment]:
    """List comments attached to one profile report."""
    return agent_repository.list_report_comments(run_id, user_id=user_id, limit=limit, offset=offset)


@router.post("/profile/reports/{run_id}/comments", response_model=ReportComment)
async def add_profile_report_comment(
    run_id: str,
    request: ReportCommentCreateRequest,
) -> ReportComment:
    """Attach one analyst comment to a profile report."""
    report = agent_repository.get_profile_report(run_id, user_id=request.user_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Profile report not found.")
    return agent_repository.add_report_comment(
        run_id=run_id,
        user_id=request.user_id,
        author_name=mask_text(request.author_name),
        comment=mask_text(request.comment),
        column=request.column,
    )


@router.post("/hitl/{record_id}/approve", response_model=HitlRecord)
async def approve_hitl_record(record_id: str, request: HitlDecisionRequest) -> HitlRecord:
    """Approve one HITL governance record. Safe to call again to change an earlier decision."""
    previous = agent_repository.get_hitl_record(record_id)
    record = hitl_store.decide(record_id, "approved", request)
    if record is None:
        raise HTTPException(status_code=404, detail="HITL record not found.")
    if previous is not None and previous.status == "approved":
        return record
    from datetime import UTC, datetime
    from uuid import uuid4

    run = agent_repository.get_run(record.run_id)
    user_id = str((run.metrics if run else {}).get("user_id") or request.reviewer or "anonymous")
    agent_repository.save_user_rule(UserRule(
        id=f"rule_{uuid4().hex}",
        user_id=user_id,
        source_name=record.source,
        column=record.columns[0] if record.columns else record.table,
        rule_type=record.type,
        description=record.proposed_action,
        evidence=record.comment or record.evidence,
        created_at=datetime.now(UTC).isoformat(),
    ))
    return record


@router.post("/hitl/{record_id}/reject", response_model=HitlRecord)
async def reject_hitl_record(record_id: str, request: HitlDecisionRequest) -> HitlRecord:
    """Reject one HITL governance record."""
    record = hitl_store.decide(record_id, "rejected", request)
    if record is None:
        raise HTTPException(status_code=404, detail="HITL record not found.")
    return record
