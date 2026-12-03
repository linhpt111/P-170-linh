"""Folders of the file tree.

One slice of Repository; mixed into it in repository.py. Every workspace has a
default folder ("General", shown as Draft) that cannot be renamed or deleted;
deleting another folder moves what it held back to the default.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from src.models.sources import Folder

DEFAULT_WORKSPACE_ID = "ws-unclassified"
FOLDERED_TABLES = ("data_datasets", "data_notebooks", "data_saved_queries")


class FolderNameTakenError(ValueError):
    pass


def default_folder_id(workspace_id: str) -> str:
    """Deterministic, so the default folder is never created twice."""
    return f"fld-{workspace_id}"


class FoldersMixin:
    def ensure_default_folder(self, workspace_id: str) -> None:
        now = datetime.now(UTC).isoformat()
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO workspaces (id, name, description, color, is_default, created_at, updated_at)
                VALUES (?, 'Workspace', '', 'slate', 0, ?, ?)
                ON CONFLICT(id) DO NOTHING
                """,
                (workspace_id, now, now),
            )
            connection.execute(
                """
                INSERT INTO workspace_folders (id, workspace_id, name, is_default, created_at, updated_at)
                VALUES (?, ?, 'General', 1, ?, ?)
                ON CONFLICT(id) DO NOTHING
                """,
                (default_folder_id(workspace_id), workspace_id, now, now),
            )

    def list_folders(self, workspace_id: str) -> list[Folder]:
        self.ensure_default_folder(workspace_id)
        with self._read() as connection:
            rows = connection.execute(
                "SELECT * FROM workspace_folders WHERE workspace_id = ? ORDER BY is_default DESC, created_at ASC",
                (workspace_id,),
            ).fetchall()
        return [_folder_from_row(row) for row in rows]

    def get_folder(self, folder_id: str) -> Folder | None:
        with self._read() as connection:
            row = connection.execute("SELECT * FROM workspace_folders WHERE id = ?", (folder_id,)).fetchone()
        return _folder_from_row(row) if row else None

    def create_folder(self, workspace_id: str, name: str) -> Folder:
        self._check_name_free(workspace_id, name)
        now = datetime.now(UTC).isoformat()
        folder = Folder(id=f"fld_{uuid4().hex[:12]}", workspace_id=workspace_id, name=name, created_at=now, updated_at=now)
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO workspace_folders (id, workspace_id, name, is_default, created_at, updated_at)
                VALUES (?, ?, ?, 0, ?, ?)
                """,
                (folder.id, folder.workspace_id, folder.name, folder.created_at, folder.updated_at),
            )
        return folder

    def rename_folder(self, folder: Folder, name: str) -> Folder:
        if name.casefold() != folder.name.casefold():
            self._check_name_free(folder.workspace_id, name)
        updated = folder.model_copy(update={"name": name, "updated_at": datetime.now(UTC).isoformat()})
        with self._write() as connection:
            connection.execute(
                "UPDATE workspace_folders SET name = ?, updated_at = ? WHERE id = ?",
                (updated.name, updated.updated_at, updated.id),
            )
        return updated

    def delete_folder(self, folder: Folder) -> None:
        """Delete a folder; its tables, notebooks and queries go back to the default."""
        with self._write() as connection:
            for table in FOLDERED_TABLES:
                connection.execute(f"UPDATE {table} SET folder_id = NULL WHERE folder_id = ?", (folder.id,))
            connection.execute("DELETE FROM workspace_folders WHERE id = ?", (folder.id,))

    def _check_name_free(self, workspace_id: str, name: str) -> None:
        if any(item.name.casefold() == name.casefold() for item in self.list_folders(workspace_id)):
            raise FolderNameTakenError(f'A folder named "{name}" already exists.')


def _folder_from_row(row: Any) -> Folder:
    return Folder(
        id=row["id"],
        workspace_id=row["workspace_id"],
        name=row["name"],
        is_default=bool(row["is_default"]),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )
