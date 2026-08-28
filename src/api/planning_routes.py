"""Knowledge documents, profiling plans and user rules.

Split out of the 1,400-line routes.py; mounted there by include_router.
"""

from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import APIRouter, HTTPException, Query, Request

from src.agents.persistence import agent_repository
from src.agents.pii import mask_text
from src.agents.planning import planning_store
from src.agents.tracing import trace_store
from src.api.deps import (
    _optional_form_text,
    _record_planning_tool_events,
    planning_agent,
)
from src.api.uploads import MAX_DOCUMENT_BYTES, save_upload_limited, validate_zip_archive
from src.models.schemas import (
    DatabasePlanGenerateRequest,
    DatabasePlanRecommendation,
    KnowledgeDocument,
    KnowledgeSearchResult,
    ProfilingPlan,
    ProfilingPlanConfirmRequest,
    ProfilingPlanGenerateRequest,
    UserRule,
    UserRuleCreateRequest,
)

router = APIRouter()


@router.post("/knowledge/documents", response_model=KnowledgeDocument)
async def upload_knowledge_document(request: Request) -> KnowledgeDocument:
    """Upload a requirement document for RAG-style profiling plan generation."""
    form = await request.form()
    user_id = _optional_form_text(form, "user_id") or "anonymous"
    upload = form.get("file")
    if upload is None or not hasattr(upload, "filename") or not hasattr(upload, "read"):
        raise HTTPException(status_code=422, detail="Form field 'file' is required.")
    filename = Path(upload.filename).name
    with TemporaryDirectory() as temp_dir:
        file_path = Path(temp_dir) / filename
        await save_upload_limited(upload, file_path, MAX_DOCUMENT_BYTES)
        if file_path.suffix.lower() == ".docx":
            validate_zip_archive(file_path, kind="Word")
        content = file_path.read_bytes()
    return planning_store.ingest_document(
        user_id=user_id,
        filename=filename,
        content_type=getattr(upload, "content_type", None) or "application/octet-stream",
        content=content,
    )


@router.get("/knowledge/documents", response_model=list[KnowledgeDocument])
async def list_knowledge_documents(
    user_id: str = Query(default="anonymous", min_length=1, max_length=128),
) -> list[KnowledgeDocument]:
    """List requirement documents for one user."""
    return planning_store.list_documents(user_id)


@router.get("/knowledge/search", response_model=list[KnowledgeSearchResult])
async def search_knowledge_documents(
    user_id: str = Query(default="anonymous", min_length=1, max_length=128),
    query: str = Query(default="", max_length=1000),
    limit: int = Query(default=5, ge=1, le=20),
) -> list[KnowledgeSearchResult]:
    """Search user-scoped requirement documents."""
    return planning_store.search_documents(user_id, query, limit)


@router.post("/profiling/plans", response_model=ProfilingPlan)
async def generate_profiling_plan(request: ProfilingPlanGenerateRequest) -> ProfilingPlan:
    """Generate a structured profiling plan from user requirements and documents."""
    run = trace_store.start_run(request.source_name or "profiling_plan", "planning")
    try:
        result = await planning_agent.generate_plan(request)
        _record_planning_tool_events(run.run_id, result.used_tools)
        trace_store.finish_run(
            run.run_id,
            "completed",
            {
                "user_id": request.user_id,
                "planning_mode": "llm_tool_calling" if result.used_llm else "deterministic_fallback",
                "tool_calls": len(result.used_tools),
                "plan_items": len(result.plan.items),
                "clarification_questions": len(result.plan.clarification_questions),
            },
        )
        return result.plan
    except Exception as exc:
        trace_store.finish_run(
            run.run_id,
            "failed",
            {"user_id": request.user_id, "error": type(exc).__name__},
        )
        raise


@router.post("/profiling/plans/{plan_id}/confirm", response_model=ProfilingPlan)
async def confirm_profiling_plan(plan_id: str, request: ProfilingPlanConfirmRequest) -> ProfilingPlan:
    """Confirm a generated plan and persist reusable rules for future runs."""
    plan = planning_store.confirm_plan(plan_id, request.user_id, request.confirmed_items, request.answers)
    if plan is None:
        raise HTTPException(status_code=404, detail="Profiling plan not found.")
    return plan


@router.post("/profiling/database-plan", response_model=DatabasePlanRecommendation)
async def recommend_database_plan(request: DatabasePlanGenerateRequest) -> DatabasePlanRecommendation:
    """Recommend database tables from user requirements and uploaded documents."""
    run = trace_store.start_run("database_plan", "planning")
    try:
        result = await planning_agent.recommend_database_plan(request)
        _record_planning_tool_events(run.run_id, result.used_tools)
        trace_store.finish_run(
            run.run_id,
            "completed",
            {
                "user_id": request.user_id,
                "planning_mode": "llm_tool_calling" if result.used_llm else "deterministic_fallback",
                "tool_calls": len(result.used_tools),
                "recommended_tables": len(result.recommendation.recommended_tables),
                "clarification_questions": len(result.recommendation.questions),
            },
        )
        return result.recommendation
    except Exception as exc:
        trace_store.finish_run(
            run.run_id,
            "failed",
            {"user_id": request.user_id, "error": type(exc).__name__},
        )
        raise


@router.get("/users/{user_id}/rules", response_model=list[UserRule])
async def list_user_rules(user_id: str) -> list[UserRule]:
    """List reusable confirmed user rules and metadata."""
    return agent_repository.list_user_rules(user_id)


@router.post("/users/{user_id}/rules", response_model=UserRule)
async def create_user_rule(user_id: str, request: UserRuleCreateRequest) -> UserRule:
    """Create one reusable user-defined profiling rule."""
    from datetime import UTC, datetime
    from uuid import uuid4

    rule = UserRule(
        id=f"rule_{uuid4().hex}",
        user_id=user_id,
        source_name=request.source_name,
        column=request.column,
        rule_type=request.rule_type,
        description=mask_text(request.description),
        evidence=mask_text(request.evidence),
        created_at=datetime.now(UTC).isoformat(),
    )
    return agent_repository.save_user_rule(rule)
