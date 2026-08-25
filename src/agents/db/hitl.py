"""Human-in-the-loop review records.

One slice of AgentRepository; mixed into it in persistence.py.
"""

from __future__ import annotations

from typing import Any

from src.agents.db.rows import (
    _hitl_from_row,
    _json,
    _metadata_user_id,
)
from src.models.schemas import (
    HitlRecord,
)


class HitlMixin:
    def save_hitl_record(self, record: HitlRecord) -> HitlRecord:
        run = self.get_run(record.run_id)
        user_id = _metadata_user_id(run.metrics if run else {})
        with self._write() as connection:
            connection.execute(
                """
                INSERT OR REPLACE INTO hitl_records (
                    id, user_id, run_id, type, severity, source, table_name, columns_json, evidence,
                    proposed_action, status, reviewer, reviewed_at, comment
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record.id,
                    user_id,
                    record.run_id,
                    record.type,
                    record.severity,
                    record.source,
                    record.table,
                    _json(record.columns),
                    record.evidence,
                    record.proposed_action,
                    record.status,
                    record.reviewer,
                    record.reviewed_at,
                    record.comment,
                ),
            )
        return record

    def get_hitl_record(self, record_id: str) -> HitlRecord | None:
        with self._read() as connection:
            row = connection.execute(
                "SELECT * FROM hitl_records WHERE id = ?", (record_id,)
            ).fetchone()
        return _hitl_from_row(row) if row else None

    def list_hitl_records(
        self,
        status: str | None = None,
        run_id: str | None = None,
        user_id: str | None = None,
        workspace_id: str | None = None,
        limit: int = 200,
        offset: int = 0,
    ) -> list[HitlRecord]:
        clauses: list[str] = []
        parameters: list[Any] = []
        if status:
            clauses.append("h.status = ?")
            parameters.append(status)
        if run_id:
            clauses.append("h.run_id = ?")
            parameters.append(run_id)
        if user_id:
            clauses.append("h.user_id = ?")
            parameters.append(user_id)
        if workspace_id:
            clauses.append("r.workspace_id = ?")
            parameters.append(workspace_id)
        query = "SELECT h.* FROM hitl_records h JOIN agent_runs r ON r.run_id = h.run_id"
        if clauses:
            query += " WHERE " + " AND ".join(clauses)
        query += " ORDER BY h.rowid DESC LIMIT ? OFFSET ?"
        parameters.extend([limit, offset])
        with self._read() as connection:
            rows = connection.execute(query, parameters).fetchall()
        return [_hitl_from_row(row) for row in rows]
