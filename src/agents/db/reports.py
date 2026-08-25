"""Persisted profile reports and their comments.

One slice of AgentRepository; mixed into it in persistence.py.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from src.agents.db.rows import (
    DEFAULT_WORKSPACE_ID,
    _json,
    _profile_report_from_row,
    _profile_report_summary_from_row,
    _report_comment_from_row,
)
from src.models.schemas import (
    ProfileReportRecord,
    ProfileReportSummary,
    ProfileResult,
    ReportComment,
)


class ReportsMixin:
    def save_profile_report(
        self,
        profile: ProfileResult,
        user_id: str = "anonymous",
        workspace_id: str = DEFAULT_WORKSPACE_ID,
    ) -> ProfileReportRecord | None:
        run_id = profile.agent_run.run_id if profile.agent_run else None
        if not run_id:
            return None
        created_at = profile.profile_metadata.generated_at
        summary = profile.dataset_summary
        quality = profile.quality_summary
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO profile_reports (
                    run_id, user_id, workspace_id, source_name, source_type, row_count,
                    column_count, warning_count, critical_count, created_at, report_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(run_id) DO UPDATE SET
                    user_id = excluded.user_id,
                    workspace_id = excluded.workspace_id,
                    source_name = excluded.source_name,
                    source_type = excluded.source_type,
                    row_count = excluded.row_count,
                    column_count = excluded.column_count,
                    warning_count = excluded.warning_count,
                    critical_count = excluded.critical_count,
                    created_at = excluded.created_at,
                    report_json = excluded.report_json
                """,
                (
                    run_id,
                    user_id,
                    workspace_id,
                    profile.source.name,
                    profile.source.type,
                    summary.row_count,
                    summary.column_count,
                    quality.warning_count,
                    quality.critical_count,
                    created_at,
                    _json(profile.model_dump(mode="json")),
                ),
            )
        return ProfileReportRecord(
            run_id=run_id,
            user_id=user_id,
            workspace_id=workspace_id,
            source_name=profile.source.name,
            source_type=profile.source.type,
            row_count=summary.row_count,
            column_count=summary.column_count,
            warning_count=quality.warning_count,
            critical_count=quality.critical_count,
            created_at=created_at,
            report=profile,
        )

    def get_profile_report(self, run_id: str, user_id: str | None = None) -> ProfileReportRecord | None:
        query = "SELECT * FROM profile_reports WHERE run_id = ?"
        parameters: list[Any] = [run_id]
        if user_id:
            query += " AND user_id = ?"
            parameters.append(user_id)
        with self._read() as connection:
            row = connection.execute(query, parameters).fetchone()
        return _profile_report_from_row(row) if row else None

    def list_profile_reports(
        self,
        limit: int = 100,
        offset: int = 0,
        user_id: str | None = None,
        workspace_id: str | None = None,
        folder_id: str | None = None,
    ) -> list[ProfileReportSummary]:
        query = """
            SELECT run_id, user_id, workspace_id, folder_id, source_name, source_type, row_count,
                   column_count, warning_count, critical_count, created_at
            FROM profile_reports
        """
        clauses: list[str] = []
        parameters: list[Any] = []
        if user_id:
            clauses.append("user_id = ?")
            parameters.append(user_id)
        if workspace_id:
            clauses.append("workspace_id = ?")
            parameters.append(workspace_id)
        if folder_id:
            clauses.append("folder_id = ?")
            parameters.append(folder_id)
        if clauses:
            query += " WHERE " + " AND ".join(clauses)
        query += " ORDER BY created_at DESC LIMIT ? OFFSET ?"
        parameters.extend([limit, offset])
        with self._read() as connection:
            rows = connection.execute(query, parameters).fetchall()
        return [_profile_report_summary_from_row(row) for row in rows]

    def add_report_comment(
        self,
        run_id: str,
        user_id: str,
        author_name: str,
        comment: str,
        column: str | None = None,
    ) -> ReportComment:
        saved = ReportComment(
            id=f"comment_{uuid4().hex}",
            run_id=run_id,
            user_id=user_id,
            author_name=author_name,
            comment=comment,
            column=column,
            created_at=datetime.now(UTC).isoformat(),
        )
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO report_comments (
                    id, run_id, user_id, author_name, comment, column_name, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    saved.id,
                    saved.run_id,
                    saved.user_id,
                    saved.author_name,
                    saved.comment,
                    saved.column,
                    saved.created_at,
                ),
            )
        return saved

    def list_report_comments(
        self,
        run_id: str,
        user_id: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> list[ReportComment]:
        query = "SELECT * FROM report_comments WHERE run_id = ?"
        parameters: list[Any] = [run_id]
        if user_id:
            query += " AND user_id = ?"
            parameters.append(user_id)
        query += " ORDER BY created_at DESC LIMIT ? OFFSET ?"
        parameters.extend([limit, offset])
        with self._read() as connection:
            rows = connection.execute(query, parameters).fetchall()
        return [_report_comment_from_row(row) for row in rows]
