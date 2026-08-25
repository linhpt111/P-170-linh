"""Agent runs and their trace events.

One slice of AgentRepository; mixed into it in persistence.py.
"""

from __future__ import annotations

from typing import Any

from src.agents.db.rows import (
    _json,
    _metadata_user_id,
    _metadata_workspace_id,
    _run_from_row,
    _trace_from_row,
)
from src.models.schemas import (
    AgentRun,
    AgentTraceEvent,
)


class RunsMixin:
    def save_run(self, run: AgentRun) -> AgentRun:
        user_id = _metadata_user_id(run.metrics)
        workspace_id = _metadata_workspace_id(run.metrics)
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO agent_runs (
                    run_id, user_id, workspace_id, source_name, source_type, status,
                    started_at, updated_at, metrics_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(run_id) DO UPDATE SET
                    user_id = excluded.user_id,
                    workspace_id = excluded.workspace_id,
                    source_name = excluded.source_name,
                    source_type = excluded.source_type,
                    status = excluded.status,
                    updated_at = excluded.updated_at,
                    metrics_json = excluded.metrics_json
                """,
                (
                    run.run_id,
                    user_id,
                    workspace_id,
                    run.source_name,
                    run.source_type,
                    run.status,
                    run.started_at,
                    run.updated_at,
                    _json(run.metrics),
                ),
            )
        return run

    def get_run(self, run_id: str) -> AgentRun | None:
        with self._read() as connection:
            row = connection.execute(
                "SELECT * FROM agent_runs WHERE run_id = ?", (run_id,)
            ).fetchone()
        return _run_from_row(row) if row else None

    def list_runs(
        self,
        limit: int = 100,
        offset: int = 0,
        user_id: str | None = None,
        workspace_id: str | None = None,
    ) -> list[AgentRun]:
        clauses: list[str] = []
        parameters: list[Any] = []
        if user_id:
            clauses.append("user_id = ?")
            parameters.append(user_id)
        if workspace_id:
            clauses.append("workspace_id = ?")
            parameters.append(workspace_id)
        query = "SELECT * FROM agent_runs"
        if clauses:
            query += " WHERE " + " AND ".join(clauses)
        query += " ORDER BY started_at DESC LIMIT ? OFFSET ?"
        parameters.extend([limit, offset])
        with self._read() as connection:
            rows = connection.execute(query, parameters).fetchall()
        return [_run_from_row(row) for row in rows]

    def save_trace_event(self, event: AgentTraceEvent) -> AgentTraceEvent:
        with self._write() as connection:
            connection.execute(
                """
                INSERT OR REPLACE INTO trace_events (
                    span_id, run_id, trace_id, parent_span_id, event_type, component,
                    tool_name, input_summary, output_summary, status, started_at, ended_at,
                    duration_ms, error_message, metadata_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    event.span_id,
                    event.run_id,
                    event.trace_id,
                    event.parent_span_id,
                    event.event_type,
                    event.component,
                    event.tool_name,
                    event.input_summary,
                    event.output_summary,
                    event.status,
                    event.started_at,
                    event.ended_at,
                    event.duration_ms,
                    event.error_message,
                    _json(event.metadata),
                ),
            )
        return event

    def list_trace_events(
        self,
        run_id: str | None = None,
        limit: int = 500,
        offset: int = 0,
    ) -> list[AgentTraceEvent]:
        query = "SELECT * FROM trace_events"
        parameters: list[Any] = []
        if run_id:
            query += " WHERE run_id = ?"
            parameters.append(run_id)
        query += " ORDER BY started_at ASC LIMIT ? OFFSET ?"
        parameters.extend([limit, offset])
        with self._read() as connection:
            rows = connection.execute(query, parameters).fetchall()
        return [_trace_from_row(row) for row in rows]
