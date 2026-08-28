"""Agent chat, conversation history and agent status.

Split out of the 1,400-line routes.py; mounted there by include_router.
"""

import re
import unicodedata
from time import perf_counter

from fastapi import APIRouter, HTTPException, Query

from src.agents.chat import chat_store
from src.agents.graph import agent
from src.agents.persistence import agent_repository
from src.agents.pii import mask_text
from src.agents.report_chat_agent import SavedReportToolCallingAgent
from src.agents.tracing import trace_store
from src.models.schemas import (
    ChatMessage,
    ChatRequest,
    ChatResponse,
    Conversation,
    ConversationCreateRequest,
    ProfileReportRecord,
)

router = APIRouter()
saved_report_agent = SavedReportToolCallingAgent()


@router.post("/chat", response_model=ChatResponse)
async def chat(request: ChatRequest) -> ChatResponse:
    """Chat with the agent and persist a PII-safe conversation audit copy."""
    started = perf_counter()
    try:
        conversation = chat_store.get_or_create_conversation(
            request.conversation_id,
            request.user_id,
            request.message,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc

    run = trace_store.start_run(conversation.id, "chat")
    report_record = None
    report_context = ""
    if request.run_id:
        report_record = agent_repository.get_profile_report(request.run_id, user_id=request.user_id)
        if report_record is None:
            raise HTTPException(status_code=404, detail="Saved report not found.")
        report_context = _build_report_chat_context(report_record)
    chat_store.add_message(
        conversation.id,
        "user",
        request.message,
        run_id=run.run_id,
        metadata={"profile_run_id": request.run_id} if request.run_id else {},
    )
    trace_store.add_event(
        run.run_id,
        event_type="chat_turn",
        component="agent_chat",
        tool_name="chat_request",
        input_summary=f"User message received ({len(request.message)} characters).",
        metadata={"conversation_id": conversation.id, "profile_run_id": request.run_id},
    )
    try:
        if report_record is not None:
            report_agent_result = await saved_report_agent.answer(request.message, report_record)
            response = report_agent_result.response
            analysis_summary = report_agent_result.analysis
            for tool_event in report_agent_result.used_tools:
                trace_store.add_event(
                    run.run_id,
                    event_type="tool_call",
                    component="agent_chat",
                    tool_name=tool_event.tool_name,
                    input_summary=tool_event.input_summary,
                    output_summary=tool_event.output_summary,
                    duration_ms=tool_event.duration_ms,
                    metadata={"profile_run_id": request.run_id, **tool_event.metadata},
                )
        else:
            general_answer = _answer_general_agent_question(request.message)
            if general_answer is not None:
                response = general_answer
                analysis_summary = "Response generated without saved-report context."
            else:
                result = await agent.ainvoke({"query": request.message, "context": report_context})
                response = mask_text(result.get("response", "") or "No response.")
                analysis_summary = mask_text(result.get("analysis", ""))
        chat_store.add_message(conversation.id, "agent", response, run_id=run.run_id)
        duration_ms = int((perf_counter() - started) * 1000)
        trace_store.add_event(
            run.run_id,
            event_type="chat_turn",
            component="agent_chat",
            tool_name="chat_response",
            input_summary="Agent response generation.",
            output_summary=f"Assistant response stored ({len(response)} characters).",
            duration_ms=duration_ms,
        )
        trace_store.finish_run(
            run.run_id,
            "completed",
            {
                "conversation_id": conversation.id,
                "response_time_ms": duration_ms,
                "input_characters": len(request.message),
                "output_characters": len(response),
                "tool_success_rate": 1.0,
                "tool_error_rate": 0.0,
            },
        )
        return ChatResponse(
            response=response,
            analysis=analysis_summary,
            conversation_id=conversation.id,
            run_id=run.run_id,
        )
    except Exception as e:
        duration_ms = int((perf_counter() - started) * 1000)
        trace_store.add_event(
            run.run_id,
            event_type="chat_turn",
            component="agent_chat",
            tool_name="chat_response",
            input_summary="Agent response generation.",
            output_summary="Assistant response failed.",
            status="error",
            error_message=type(e).__name__,
            duration_ms=duration_ms,
        )
        trace_store.finish_run(
            run.run_id,
            "failed",
            {"conversation_id": conversation.id, "response_time_ms": duration_ms, "tool_error_rate": 1.0},
        )
        raise HTTPException(status_code=500, detail="Agent response failed. Check the run trace for details.") from e


def _build_report_chat_context(record: ProfileReportRecord) -> str:
    report = record.report
    summary = report.dataset_summary
    quality = report.quality_summary
    column_lines = []
    for column in report.columns[:80]:
        column_lines.append(
            ", ".join(
                [
                    f"name={column.name}",
                    f"type={column.data_type}",
                    f"null_count={column.null_count}",
                    f"null_ratio={column.null_ratio:.4f}",
                    f"distinct_count={column.distinct_count}",
                    f"distinct_ratio={column.distinct_ratio:.4f}",
                ]
            )
        )
    finding_lines = [
        f"{finding.severity}: {finding.column or 'dataset'} - {finding.message}"
        for finding in report.findings[:40]
    ]
    # Masking status travels with the context so the agent knows which columns it
    # must not try to reconstruct. The values it can see are already masked.
    pii_lines = [
        f"{policy.column}: {policy.pii_type or 'sensitive'}, masking={policy.masking}, "
        f"decided_by={policy.decided_by}"
        for policy in report.pii_summary.policies[:30]
    ]
    validation_lines = [
        f"{item.rule_type} on {item.column or 'source'}: {item.status} - {item.message}"
        for item in report.validations[:30]
    ]
    test_lines = [
        f"{test.test_type} on {', '.join(test.columns)}: p={test.p_value}, significant={test.significant}"
        for test in report.hypothesis_tests[:20]
    ]
    cleaning_lines = [
        f"[{item.severity}] {item.column or 'dataset'}: {item.issue} -> {item.action}"
        for item in report.cleaning_recommendations[:20]
    ]
    return "\n".join(
        [
            f"Report: {record.source_name}",
            f"Run ID: {record.run_id}",
            f"Source type: {record.source_type}",
            f"Rows: {summary.row_count}",
            f"Columns: {summary.column_count}",
            f"Warnings: {quality.warning_count}",
            f"Critical: {quality.critical_count}",
            "Column metrics:",
            "\n".join(column_lines) or "No column metrics.",
            "Findings:",
            "\n".join(finding_lines) or "No findings.",
            "PII classification and masking (values shown are already masked):",
            "\n".join(pii_lines) or "No sensitive columns.",
            "Validation results:",
            "\n".join(validation_lines) or "No validation rules configured.",
            "Hypothesis tests:",
            "\n".join(test_lines) or "No hypothesis tests.",
            "Cleaning recommendations (proposals only, nothing was applied):",
            "\n".join(cleaning_lines) or "No cleaning recommendations.",
            f"HITL review status: {report.hitl_summary or 'none recorded'}",
        ]
    )


def _answer_general_agent_question(question: str) -> str | None:
    normalized_question = _normalize_question(question)
    if normalized_question in {"hi", "hello", "hey", "chao", "xin chao"}:
        return (
            "Hi. Select a saved report to ask evidence-backed questions about schema, nulls, "
            "categorical distributions, findings, PII, or correlations. I can also tell you what "
            "each workspace folder holds, which PDF exports and statistical tests you have saved, "
            "and run a correlation or group comparison on the profiled rows."
        )
    if _has_any(
        normalized_question,
        [
            "ban co the lam gi",
            "co the lam gi",
            "lam duoc gi",
            "giup gi",
            "help",
            "what can you do",
            "capabilities",
        ],
    ):
        return "\n".join(
            [
                "I can help with the profiling workflow.",
                "- Preview uploaded CSV schema and rows.",
                "- Answer questions from a selected saved report.",
                "- Summarize rows, columns, nulls, data types, findings, PII signals, and correlations when the report contains them.",
                "- List the folders in a workspace and what each one holds, including saved PDF exports and statistical test results.",
                "- Run a Pearson or Spearman correlation, an independent t-test, or a one-way ANOVA on the rows behind a saved report.",
                "- Explain what evidence is missing instead of inventing answers.",
            ]
        )
    return None


def _normalize_question(value: str) -> str:
    decomposed = unicodedata.normalize("NFKD", value or "")
    without_marks = "".join(char for char in decomposed if not unicodedata.combining(char))
    return " ".join(without_marks.lower().strip(" .!?:;").split())


def _has_any(text: str, keywords: list[str]) -> bool:
    tokens = set(re.findall(r"[a-z0-9_]+", text))
    for keyword in keywords:
        normalized_keyword = _normalize_question(keyword)
        if " " in normalized_keyword:
            if normalized_keyword in text:
                return True
            continue
        if normalized_keyword in tokens:
            return True
    return False

@router.post("/conversations", response_model=Conversation)
async def create_conversation(request: ConversationCreateRequest) -> Conversation:
    """Create a server-side conversation before the first chat turn."""
    return chat_store.create_conversation(request.user_id, request.title)


@router.get("/conversations", response_model=list[Conversation])
async def list_conversations(
    user_id: str = Query(default="anonymous", min_length=1, max_length=128),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> list[Conversation]:
    """List conversation summaries for one user, newest first."""
    return chat_store.list_conversations(user_id, limit=limit, offset=offset)


@router.get("/conversations/{conversation_id}/messages", response_model=list[ChatMessage])
async def list_conversation_messages(
    conversation_id: str,
    user_id: str = Query(default="anonymous", min_length=1, max_length=128),
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> list[ChatMessage]:
    """Return PII-safe messages for one conversation."""
    try:
        return chat_store.list_messages(
            conversation_id,
            user_id,
            limit=limit,
            offset=offset,
        )
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc


@router.get("/status")
async def agent_status():
    """Check agent readiness."""
    return {"status": "ready", "agent": "LangGraph Agent v1.0"}
