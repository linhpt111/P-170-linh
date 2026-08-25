"""Row mappers and small helpers shared by every repository mixin.

Split out of persistence.py, which had grown past 1,500 lines with the schema,
nine groups of queries and all the row mapping in one file.
"""

from __future__ import annotations

import json
import sqlite3
from typing import Any

from src.models.schemas import (
    AgentRun,
    AgentTraceEvent,
    ChatMessage,
    Conversation,
    HitlRecord,
    KnowledgeDocument,
    ProfileReportRecord,
    ProfileReportSummary,
    ProfileResult,
    ProfilingPlan,
    ProfilingPlanItem,
    ReportComment,
    UserRule,
    UserWorkspace,
    Workspace,
    WorkspaceArtifact,
    WorkspaceFolder,
)

DEFAULT_WORKSPACE_ID = "ws-unclassified"

def _json(value: object) -> str:
    return json.dumps(value, ensure_ascii=True, default=str)


def _load_json(value: str | None, fallback: Any) -> Any:
    if not value:
        return fallback
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        return fallback


def _default_folder_id(workspace_id: str) -> str:
    """Deterministic id so the default folder is never duplicated for a workspace."""
    return f"fld-{workspace_id}"


def _folder_from_row(row: sqlite3.Row) -> WorkspaceFolder:
    keys = row.keys()
    return WorkspaceFolder(
        id=row["id"],
        workspace_id=row["workspace_id"],
        name=row["name"],
        is_default=bool(row["is_default"]),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        report_count=row["report_count"] if "report_count" in keys else 0,
        artifact_count=row["artifact_count"] if "artifact_count" in keys else 0,
    )


def _artifact_from_row(row: sqlite3.Row) -> WorkspaceArtifact:
    return WorkspaceArtifact(
        id=row["id"],
        workspace_id=row["workspace_id"],
        folder_id=row["folder_id"],
        user_id=row["user_id"],
        kind=row["kind"],
        name=row["name"],
        source_name=row["source_name"],
        run_id=row["run_id"],
        mime_type=row["mime_type"],
        size=row["size"],
        file_path=row["file_path"],
        created_at=row["created_at"],
    )



def _metadata_user_id(metadata: dict[str, object] | None) -> str:
    value = (metadata or {}).get("user_id")
    return str(value or "anonymous")[:128]


def _metadata_workspace_id(metadata: dict[str, object] | None) -> str:
    value = (metadata or {}).get("workspace_id")
    return str(value or DEFAULT_WORKSPACE_ID)[:64]


def _workspace_from_row(row: sqlite3.Row) -> Workspace:
    return Workspace(
        id=row["id"],
        name=row["name"],
        description=row["description"],
        color=row["color"],
        is_default=bool(row["is_default"]),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _run_from_row(row: sqlite3.Row) -> AgentRun:
    metrics = _load_json(row["metrics_json"], {})
    if "user_id" in row.keys() and "user_id" not in metrics:
        metrics["user_id"] = row["user_id"]
    return AgentRun(
        run_id=row["run_id"],
        source_name=row["source_name"],
        source_type=row["source_type"],
        status=row["status"],
        started_at=row["started_at"],
        updated_at=row["updated_at"],
        metrics=metrics,
    )


def _trace_from_row(row: sqlite3.Row) -> AgentTraceEvent:
    return AgentTraceEvent(
        run_id=row["run_id"],
        trace_id=row["trace_id"],
        span_id=row["span_id"],
        parent_span_id=row["parent_span_id"],
        event_type=row["event_type"],
        component=row["component"],
        tool_name=row["tool_name"],
        input_summary=row["input_summary"],
        output_summary=row["output_summary"],
        status=row["status"],
        started_at=row["started_at"],
        ended_at=row["ended_at"],
        duration_ms=row["duration_ms"],
        error_message=row["error_message"],
        metadata=_load_json(row["metadata_json"], {}),
    )


def _hitl_from_row(row: sqlite3.Row) -> HitlRecord:
    return HitlRecord(
        id=row["id"],
        run_id=row["run_id"],
        type=row["type"],
        severity=row["severity"],
        source=row["source"],
        table=row["table_name"],
        columns=_load_json(row["columns_json"], []),
        evidence=row["evidence"],
        proposed_action=row["proposed_action"],
        status=row["status"],
        reviewer=row["reviewer"],
        reviewed_at=row["reviewed_at"],
        comment=row["comment"],
    )


def _conversation_from_row(row: sqlite3.Row) -> Conversation:
    return Conversation(
        id=row["id"],
        user_id=row["user_id"],
        workspace_id=row["workspace_id"] if "workspace_id" in row.keys() else DEFAULT_WORKSPACE_ID,
        title=row["title"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        message_count=row["message_count"] if "message_count" in row.keys() else 0,
        metadata=_load_json(row["metadata_json"], {}),
    )


def _message_from_row(row: sqlite3.Row) -> ChatMessage:
    return ChatMessage(
        id=row["id"],
        conversation_id=row["conversation_id"],
        role=row["role"],
        content=row["content"],
        run_id=row["run_id"],
        created_at=row["created_at"],
        metadata=_load_json(row["metadata_json"], {}),
    )


def _profile_report_summary_from_row(row: sqlite3.Row) -> ProfileReportSummary:
    return ProfileReportSummary(
        run_id=row["run_id"],
        user_id=row["user_id"] if "user_id" in row.keys() else "anonymous",
        workspace_id=row["workspace_id"] if "workspace_id" in row.keys() else DEFAULT_WORKSPACE_ID,
        folder_id=row["folder_id"] if "folder_id" in row.keys() else None,
        source_name=row["source_name"],
        source_type=row["source_type"],
        row_count=row["row_count"],
        column_count=row["column_count"],
        warning_count=row["warning_count"],
        critical_count=row["critical_count"],
        created_at=row["created_at"],
    )


def _profile_report_from_row(row: sqlite3.Row) -> ProfileReportRecord:
    summary = _profile_report_summary_from_row(row)
    return ProfileReportRecord(
        **summary.model_dump(),
        report=ProfileResult.model_validate(_load_json(row["report_json"], {})),
    )


def _report_comment_from_row(row: sqlite3.Row) -> ReportComment:
    return ReportComment(
        id=row["id"],
        run_id=row["run_id"],
        user_id=row["user_id"],
        author_name=row["author_name"],
        comment=row["comment"],
        column=row["column_name"],
        created_at=row["created_at"],
    )


def _user_workspace_from_row(row: sqlite3.Row) -> UserWorkspace:
    return UserWorkspace(
        user_id=row["user_id"],
        display_name=row["display_name"],
        role=row["role"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        metadata=_load_json(row["metadata_json"], {}),
    )


def _knowledge_document_from_row(row: sqlite3.Row) -> KnowledgeDocument:
    return KnowledgeDocument(
        id=row["id"],
        user_id=row["user_id"],
        name=row["name"],
        content_type=row["content_type"],
        size=row["size"],
        status=row["status"],
        extracted_text=row["extracted_text"],
        summary=row["summary"],
        created_at=row["created_at"],
    )


def _profiling_plan_from_row(row: sqlite3.Row) -> ProfilingPlan:
    return ProfilingPlan(
        id=row["id"],
        user_id=row["user_id"],
        source_name=row["source_name"],
        selected_sections=_load_json(row["selected_sections_json"], []),
        custom_requirements=row["custom_requirements"],
        items=[
            ProfilingPlanItem.model_validate(item)
            for item in _load_json(row["items_json"], [])
        ],
        clarification_questions=_load_json(row["clarification_questions_json"], []),
        confirmed=bool(row["confirmed"]),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _user_rule_from_row(row: sqlite3.Row) -> UserRule:
    return UserRule(
        id=row["id"],
        user_id=row["user_id"],
        source_name=row["source_name"],
        column=row["column_name"],
        rule_type=row["rule_type"],
        description=row["description"],
        evidence=row["evidence"],
        created_at=row["created_at"],
    )
