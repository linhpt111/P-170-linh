"""User workspace, knowledge documents, plans and rules.

One slice of AgentRepository; mixed into it in persistence.py.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from src.agents.db.rows import (
    _json,
    _knowledge_document_from_row,
    _profiling_plan_from_row,
    _user_rule_from_row,
    _user_workspace_from_row,
)
from src.models.schemas import (
    KnowledgeDocument,
    ProfilingPlan,
    UserRule,
    UserWorkspace,
)


class CatalogMixin:
    def get_or_create_user_workspace(
        self,
        user_id: str,
        display_name: str = "Analyst",
        role: str = "data_analyst",
        metadata: dict[str, object] | None = None,
    ) -> UserWorkspace:
        existing = self.get_user_workspace(user_id)
        if existing:
            return existing
        now = datetime.now(UTC).isoformat()
        workspace = UserWorkspace(
            user_id=user_id,
            display_name=display_name,
            role=role,
            created_at=now,
            updated_at=now,
            metadata=metadata or {},
        )
        return self.save_user_workspace(workspace)

    def get_user_workspace(self, user_id: str) -> UserWorkspace | None:
        with self._read() as connection:
            row = connection.execute(
                "SELECT * FROM user_workspaces WHERE user_id = ?",
                (user_id,),
            ).fetchone()
        return _user_workspace_from_row(row) if row else None

    def save_user_workspace(self, workspace: UserWorkspace) -> UserWorkspace:
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO user_workspaces (
                    user_id, display_name, role, created_at, updated_at, metadata_json
                ) VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    display_name = excluded.display_name,
                    role = excluded.role,
                    updated_at = excluded.updated_at,
                    metadata_json = excluded.metadata_json
                """,
                (
                    workspace.user_id,
                    workspace.display_name,
                    workspace.role,
                    workspace.created_at,
                    workspace.updated_at,
                    _json(workspace.metadata),
                ),
            )
        return workspace

    def save_knowledge_document(self, document: KnowledgeDocument) -> KnowledgeDocument:
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO knowledge_documents (
                    id, user_id, name, content_type, size, status, extracted_text, summary, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    document.id,
                    document.user_id,
                    document.name,
                    document.content_type,
                    document.size,
                    document.status,
                    document.extracted_text,
                    document.summary,
                    document.created_at,
                ),
            )
        return document

    def list_knowledge_documents(self, user_id: str, limit: int = 100, offset: int = 0) -> list[KnowledgeDocument]:
        with self._read() as connection:
            rows = connection.execute(
                """
                SELECT * FROM knowledge_documents
                WHERE user_id = ?
                ORDER BY created_at DESC
                LIMIT ? OFFSET ?
                """,
                (user_id, limit, offset),
            ).fetchall()
        return [_knowledge_document_from_row(row) for row in rows]

    def get_knowledge_documents(self, user_id: str, document_ids: list[str]) -> list[KnowledgeDocument]:
        if not document_ids:
            return self.list_knowledge_documents(user_id, limit=20)
        placeholders = ",".join("?" for _ in document_ids)
        with self._read() as connection:
            rows = connection.execute(
                f"SELECT * FROM knowledge_documents WHERE user_id = ? AND id IN ({placeholders})",
                [user_id, *document_ids],
            ).fetchall()
        return [_knowledge_document_from_row(row) for row in rows]

    def save_profiling_plan(self, plan: ProfilingPlan) -> ProfilingPlan:
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO profiling_plans (
                    id, user_id, source_name, selected_sections_json, custom_requirements,
                    items_json, clarification_questions_json, confirmed, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    selected_sections_json = excluded.selected_sections_json,
                    items_json = excluded.items_json,
                    clarification_questions_json = excluded.clarification_questions_json,
                    confirmed = excluded.confirmed,
                    updated_at = excluded.updated_at
                """,
                (
                    plan.id,
                    plan.user_id,
                    plan.source_name,
                    _json(plan.selected_sections),
                    plan.custom_requirements,
                    _json([item.model_dump(mode="json") for item in plan.items]),
                    _json(plan.clarification_questions),
                    1 if plan.confirmed else 0,
                    plan.created_at,
                    plan.updated_at,
                ),
            )
        return plan

    def get_profiling_plan(self, plan_id: str, user_id: str | None = None) -> ProfilingPlan | None:
        query = "SELECT * FROM profiling_plans WHERE id = ?"
        parameters: list[Any] = [plan_id]
        if user_id:
            query += " AND user_id = ?"
            parameters.append(user_id)
        with self._read() as connection:
            row = connection.execute(query, parameters).fetchone()
        return _profiling_plan_from_row(row) if row else None

    def list_user_rules(self, user_id: str, limit: int = 100, offset: int = 0) -> list[UserRule]:
        with self._read() as connection:
            rows = connection.execute(
                """
                SELECT * FROM user_rules
                WHERE user_id = ?
                ORDER BY created_at DESC
                LIMIT ? OFFSET ?
                """,
                (user_id, limit, offset),
            ).fetchall()
        return [_user_rule_from_row(row) for row in rows]

    def save_user_rule(self, rule: UserRule) -> UserRule:
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO user_rules (
                    id, user_id, source_name, column_name, rule_type, description, evidence, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    rule.id,
                    rule.user_id,
                    rule.source_name,
                    rule.column,
                    rule.rule_type,
                    rule.description,
                    rule.evidence,
                    rule.created_at,
                ),
            )
        return rule
