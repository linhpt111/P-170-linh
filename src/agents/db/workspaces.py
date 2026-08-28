"""Workspaces, folders and saved artifacts.

One slice of AgentRepository; mixed into it in persistence.py.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from src.agents.db.rows import (
    DEFAULT_WORKSPACE_ID,
    _artifact_from_row,
    _default_folder_id,
    _folder_from_row,
    _json,
    _load_json,
    _workspace_from_row,
)
from src.models.schemas import (
    Workspace,
    WorkspaceArtifact,
    WorkspaceArtifactDetail,
    WorkspaceFolder,
    WorkspaceSummary,
)


class WorkspacesMixin:
    def list_workspaces(self, user_id: str | None = None) -> list[WorkspaceSummary]:
        """Workspaces with their counters. Counters honour the same user scope as the report lists."""
        with self._read() as connection:
            rows = connection.execute(
                """
                SELECT w.*,
                       COUNT(DISTINCT p.run_id) AS report_count,
                       COUNT(DISTINCT p.source_name) AS source_count,
                       COALESCE(SUM(p.warning_count), 0) AS warning_count,
                       COALESCE(SUM(p.critical_count), 0) AS critical_count,
                       MAX(p.created_at) AS last_activity_at
                FROM workspaces w
                LEFT JOIN profile_reports p
                    ON p.workspace_id = w.id AND (? IS NULL OR p.user_id = ?)
                GROUP BY w.id
                ORDER BY w.is_default DESC, w.created_at ASC
                """,
                (user_id, user_id),
            ).fetchall()
            pending = {
                row["workspace_id"]: row["pending_count"]
                for row in connection.execute(
                    """
                    SELECT r.workspace_id, COUNT(*) AS pending_count FROM hitl_records h
                    JOIN agent_runs r ON r.run_id = h.run_id
                    WHERE h.status = 'pending' AND (? IS NULL OR h.user_id = ?)
                    GROUP BY r.workspace_id
                    """,
                    (user_id, user_id),
                ).fetchall()
            }
        return [
            WorkspaceSummary(
                **_workspace_from_row(row).model_dump(),
                report_count=row["report_count"],
                source_count=row["source_count"],
                warning_count=row["warning_count"],
                critical_count=row["critical_count"],
                hitl_pending_count=pending.get(row["id"], 0),
                last_activity_at=row["last_activity_at"],
            )
            for row in rows
        ]

    def get_workspace(self, workspace_id: str) -> Workspace | None:
        with self._read() as connection:
            row = connection.execute("SELECT * FROM workspaces WHERE id = ?", (workspace_id,)).fetchone()
        return _workspace_from_row(row) if row else None

    def get_workspace_summary(self, workspace_id: str, user_id: str | None = None) -> WorkspaceSummary | None:
        """Counters for one workspace, computed by the same query that powers the list."""
        return next((item for item in self.list_workspaces(user_id=user_id) if item.id == workspace_id), None)

    def save_workspace(self, workspace: Workspace) -> Workspace:
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO workspaces (id, name, description, color, is_default, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    description = excluded.description,
                    color = excluded.color,
                    updated_at = excluded.updated_at
                """,
                (
                    workspace.id,
                    workspace.name,
                    workspace.description,
                    workspace.color,
                    1 if workspace.is_default else 0,
                    workspace.created_at,
                    workspace.updated_at,
                ),
            )
        return workspace

    def delete_workspace(self, workspace_id: str) -> bool:
        """Delete a workspace and move everything it held back to the default workspace."""
        if workspace_id == DEFAULT_WORKSPACE_ID:
            return False
        with self._write() as connection:
            for table in ("agent_runs", "profile_reports", "conversations"):
                connection.execute(
                    f"UPDATE {table} SET workspace_id = ? WHERE workspace_id = ?",
                    (DEFAULT_WORKSPACE_ID, workspace_id),
                )
            connection.execute(
                "UPDATE profile_reports SET folder_id = ? WHERE workspace_id = ?",
                (_default_folder_id(DEFAULT_WORKSPACE_ID), DEFAULT_WORKSPACE_ID),
            )
            connection.execute(
                "UPDATE workspace_artifacts SET workspace_id = ?, folder_id = ? WHERE workspace_id = ?",
                (DEFAULT_WORKSPACE_ID, _default_folder_id(DEFAULT_WORKSPACE_ID), workspace_id),
            )
            cursor = connection.execute("DELETE FROM workspaces WHERE id = ?", (workspace_id,))
        return cursor.rowcount > 0
    def assign_report_workspace(self, run_id: str, workspace_id: str) -> bool:
        """Move a report to another workspace, filing it into that workspace's default folder."""
        self.ensure_default_folder(workspace_id)
        with self._write() as connection:
            cursor = connection.execute(
                "UPDATE profile_reports SET workspace_id = ?, folder_id = ? WHERE run_id = ?",
                (workspace_id, _default_folder_id(workspace_id), run_id),
            )
            connection.execute(
                "UPDATE agent_runs SET workspace_id = ? WHERE run_id = ?",
                (workspace_id, run_id),
            )
            connection.execute(
                "UPDATE workspace_artifacts SET workspace_id = ?, folder_id = ? WHERE run_id = ?",
                (workspace_id, _default_folder_id(workspace_id), run_id),
            )
        return cursor.rowcount > 0

    def ensure_default_folder(self, workspace_id: str) -> WorkspaceFolder:
        """Create-if-missing the system folder that holds anything not filed elsewhere."""
        folder_id = _default_folder_id(workspace_id)
        now = datetime.now(UTC).isoformat()
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO workspace_folders (id, workspace_id, name, is_default, created_at, updated_at)
                VALUES (?, ?, ?, 1, ?, ?)
                ON CONFLICT(id) DO NOTHING
                """,
                (folder_id, workspace_id, "General", now, now),
            )
        folder = self.get_folder(folder_id)
        if folder is None:  # pragma: no cover - only if the workspace row is gone
            raise ValueError(f"Workspace {workspace_id} does not exist.")
        return folder

    def list_folders(self, workspace_id: str, user_id: str | None = None) -> list[WorkspaceFolder]:
        self.ensure_default_folder(workspace_id)
        with self._read() as connection:
            rows = connection.execute(
                """
                SELECT f.*,
                       (SELECT COUNT(*) FROM profile_reports p
                         WHERE p.folder_id = f.id AND (? IS NULL OR p.user_id = ?)) AS report_count,
                       (SELECT COUNT(*) FROM workspace_artifacts a
                         WHERE a.folder_id = f.id AND (? IS NULL OR a.user_id = ?)) AS artifact_count
                FROM workspace_folders f
                WHERE f.workspace_id = ?
                ORDER BY f.is_default DESC, f.created_at ASC
                """,
                (user_id, user_id, user_id, user_id, workspace_id),
            ).fetchall()
        return [_folder_from_row(row) for row in rows]

    def get_folder(self, folder_id: str) -> WorkspaceFolder | None:
        with self._read() as connection:
            row = connection.execute(
                "SELECT *, 0 AS report_count, 0 AS artifact_count FROM workspace_folders WHERE id = ?",
                (folder_id,),
            ).fetchone()
        return _folder_from_row(row) if row else None

    def save_folder(self, folder: WorkspaceFolder) -> WorkspaceFolder:
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO workspace_folders (id, workspace_id, name, is_default, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    updated_at = excluded.updated_at
                """,
                (
                    folder.id,
                    folder.workspace_id,
                    folder.name,
                    1 if folder.is_default else 0,
                    folder.created_at,
                    folder.updated_at,
                ),
            )
        return folder

    def delete_folder(self, folder_id: str) -> bool:
        """Delete a folder, moving its contents into the workspace's default folder."""
        folder = self.get_folder(folder_id)
        if folder is None or folder.is_default:
            return False
        fallback = _default_folder_id(folder.workspace_id)
        with self._write() as connection:
            connection.execute(
                "UPDATE profile_reports SET folder_id = ? WHERE folder_id = ?",
                (fallback, folder_id),
            )
            connection.execute(
                "UPDATE workspace_artifacts SET folder_id = ? WHERE folder_id = ?",
                (fallback, folder_id),
            )
            cursor = connection.execute("DELETE FROM workspace_folders WHERE id = ?", (folder_id,))
        return cursor.rowcount > 0

    def assign_report_folder(self, run_id: str, folder_id: str) -> bool:
        folder = self.get_folder(folder_id)
        if folder is None:
            return False
        with self._write() as connection:
            cursor = connection.execute(
                "UPDATE profile_reports SET workspace_id = ?, folder_id = ? WHERE run_id = ?",
                (folder.workspace_id, folder_id, run_id),
            )
            connection.execute(
                "UPDATE agent_runs SET workspace_id = ? WHERE run_id = ?",
                (folder.workspace_id, run_id),
            )
        return cursor.rowcount > 0

    def save_artifact(self, artifact: WorkspaceArtifact, payload: dict[str, object] | None = None) -> WorkspaceArtifact:
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO workspace_artifacts (
                    id, workspace_id, folder_id, user_id, kind, name, source_name,
                    run_id, mime_type, size, payload_json, file_path, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    folder_id = excluded.folder_id,
                    name = excluded.name,
                    size = excluded.size,
                    payload_json = excluded.payload_json,
                    file_path = excluded.file_path
                """,
                (
                    artifact.id,
                    artifact.workspace_id,
                    artifact.folder_id,
                    artifact.user_id,
                    artifact.kind,
                    artifact.name,
                    artifact.source_name,
                    artifact.run_id,
                    artifact.mime_type,
                    artifact.size,
                    _json(payload) if payload is not None else None,
                    artifact.file_path,
                    artifact.created_at,
                ),
            )
        return artifact

    def list_artifacts(
        self,
        workspace_id: str | None = None,
        folder_id: str | None = None,
        user_id: str | None = None,
        kind: str | None = None,
        limit: int = 200,
        offset: int = 0,
    ) -> list[WorkspaceArtifact]:
        clauses: list[str] = []
        parameters: list[Any] = []
        for column, value in (
            ("workspace_id", workspace_id),
            ("folder_id", folder_id),
            ("user_id", user_id),
            ("kind", kind),
        ):
            if value:
                clauses.append(f"{column} = ?")
                parameters.append(value)
        query = "SELECT * FROM workspace_artifacts"
        if clauses:
            query += " WHERE " + " AND ".join(clauses)
        query += " ORDER BY created_at DESC LIMIT ? OFFSET ?"
        parameters.extend([limit, offset])
        with self._read() as connection:
            rows = connection.execute(query, parameters).fetchall()
        return [_artifact_from_row(row) for row in rows]

    def get_artifact(self, artifact_id: str) -> WorkspaceArtifactDetail | None:
        with self._read() as connection:
            row = connection.execute(
                "SELECT * FROM workspace_artifacts WHERE id = ?", (artifact_id,)
            ).fetchone()
        if not row:
            return None
        return WorkspaceArtifactDetail(
            **_artifact_from_row(row).model_dump(),
            payload=_load_json(row["payload_json"], None),
        )

    def delete_artifact(self, artifact_id: str) -> bool:
        with self._write() as connection:
            cursor = connection.execute("DELETE FROM workspace_artifacts WHERE id = ?", (artifact_id,))
        return cursor.rowcount > 0
