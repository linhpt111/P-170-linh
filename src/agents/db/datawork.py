"""Data workspace records: imported tables, saved queries, query history, notebooks.

One slice of AgentRepository; mixed into it in persistence.py. The rows of an
imported table live in the workspace's DuckDB file (src/datawork/engine.py); this
slice keeps what the sidebar needs to show and file them — name, folder, source.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from src.agents.db.rows import _json, _load_json
from src.models.datawork import (
    Dataset,
    DatasetColumn,
    Notebook,
    NotebookCell,
    NotebookSummary,
    QueryHistoryEntry,
    SavedQuery,
)

DATAWORK_SCHEMA = """
CREATE TABLE IF NOT EXISTS data_datasets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    folder_id TEXT,
    name TEXT NOT NULL,
    table_name TEXT NOT NULL,
    source_type TEXT NOT NULL,
    source_label TEXT NOT NULL DEFAULT '',
    source_meta_json TEXT,
    columns_json TEXT,
    row_count BIGINT NOT NULL DEFAULT 0,
    column_count INTEGER NOT NULL DEFAULT 0,
    size_bytes BIGINT NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_data_datasets_scope
    ON data_datasets(user_id, workspace_id, created_at);
CREATE TABLE IF NOT EXISTS data_saved_queries (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    folder_id TEXT,
    name TEXT NOT NULL,
    sql_text TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_data_saved_queries_scope
    ON data_saved_queries(user_id, workspace_id, updated_at);
CREATE TABLE IF NOT EXISTS data_query_history (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    sql_text TEXT NOT NULL,
    status TEXT NOT NULL,
    error TEXT,
    row_count BIGINT NOT NULL DEFAULT 0,
    elapsed_ms INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'editor',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_data_query_history_scope
    ON data_query_history(user_id, workspace_id, created_at);
CREATE TABLE IF NOT EXISTS data_notebooks (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    folder_id TEXT,
    name TEXT NOT NULL,
    cells_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_data_notebooks_scope
    ON data_notebooks(user_id, workspace_id, updated_at)
"""

HISTORY_LIMIT_PER_WORKSPACE = 200


def _now() -> str:
    return datetime.now(UTC).isoformat()


class DataworkMixin:
    def initialize_datawork_schema(self) -> None:
        with self._read() as connection:
            connection.executescript(DATAWORK_SCHEMA)

    # ---- datasets ---------------------------------------------------------

    def save_dataset(self, dataset: Dataset) -> Dataset:
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO data_datasets (
                    id, user_id, workspace_id, folder_id, name, table_name, source_type,
                    source_label, source_meta_json, columns_json, row_count, column_count,
                    size_bytes, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    folder_id = excluded.folder_id,
                    name = excluded.name,
                    table_name = excluded.table_name,
                    source_label = excluded.source_label,
                    source_meta_json = excluded.source_meta_json,
                    columns_json = excluded.columns_json,
                    row_count = excluded.row_count,
                    column_count = excluded.column_count,
                    size_bytes = excluded.size_bytes,
                    updated_at = excluded.updated_at
                """,
                (
                    dataset.id,
                    dataset.user_id,
                    dataset.workspace_id,
                    dataset.folder_id,
                    dataset.name,
                    dataset.table_name,
                    dataset.source_type,
                    dataset.source_label,
                    _json(dataset.source_meta),
                    _json([column.model_dump() for column in dataset.columns]),
                    dataset.row_count,
                    dataset.column_count,
                    dataset.size_bytes,
                    dataset.created_at,
                    dataset.updated_at,
                ),
            )
        return dataset

    def list_datasets(self, user_id: str, workspace_id: str) -> list[Dataset]:
        with self._read() as connection:
            rows = connection.execute(
                """
                SELECT * FROM data_datasets
                WHERE user_id = ? AND workspace_id = ?
                ORDER BY created_at ASC
                """,
                (user_id, workspace_id),
            ).fetchall()
        return [_dataset_from_row(row) for row in rows]

    def get_dataset(self, dataset_id: str, user_id: str) -> Dataset | None:
        with self._read() as connection:
            row = connection.execute(
                "SELECT * FROM data_datasets WHERE id = ? AND user_id = ?",
                (dataset_id, user_id),
            ).fetchone()
        return _dataset_from_row(row) if row else None

    def delete_dataset(self, dataset_id: str, user_id: str) -> bool:
        with self._write() as connection:
            cursor = connection.execute(
                "DELETE FROM data_datasets WHERE id = ? AND user_id = ?",
                (dataset_id, user_id),
            )
        return bool(getattr(cursor, "rowcount", 0))

    def delete_datasets_by_table(self, user_id: str, workspace_id: str, table_names: list[str]) -> None:
        if not table_names:
            return
        with self._write() as connection:
            for table_name in table_names:
                connection.execute(
                    "DELETE FROM data_datasets WHERE user_id = ? AND workspace_id = ? AND table_name = ?",
                    (user_id, workspace_id, table_name),
                )

    # ---- saved queries ----------------------------------------------------

    def save_saved_query(self, query: SavedQuery) -> SavedQuery:
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO data_saved_queries (id, user_id, workspace_id, folder_id, name, sql_text, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    folder_id = excluded.folder_id,
                    name = excluded.name,
                    sql_text = excluded.sql_text,
                    updated_at = excluded.updated_at
                """,
                (
                    query.id,
                    query.user_id,
                    query.workspace_id,
                    query.folder_id,
                    query.name,
                    query.sql,
                    query.created_at,
                    query.updated_at,
                ),
            )
        return query

    def list_saved_queries(self, user_id: str, workspace_id: str) -> list[SavedQuery]:
        with self._read() as connection:
            rows = connection.execute(
                """
                SELECT * FROM data_saved_queries
                WHERE user_id = ? AND workspace_id = ?
                ORDER BY updated_at DESC
                """,
                (user_id, workspace_id),
            ).fetchall()
        return [_saved_query_from_row(row) for row in rows]

    def get_saved_query(self, query_id: str, user_id: str) -> SavedQuery | None:
        with self._read() as connection:
            row = connection.execute(
                "SELECT * FROM data_saved_queries WHERE id = ? AND user_id = ?",
                (query_id, user_id),
            ).fetchone()
        return _saved_query_from_row(row) if row else None

    def delete_saved_query(self, query_id: str, user_id: str) -> bool:
        with self._write() as connection:
            cursor = connection.execute(
                "DELETE FROM data_saved_queries WHERE id = ? AND user_id = ?",
                (query_id, user_id),
            )
        return bool(getattr(cursor, "rowcount", 0))

    # ---- query history ----------------------------------------------------

    def add_query_history(
        self,
        *,
        user_id: str,
        workspace_id: str,
        sql: str,
        status: str,
        error: str | None,
        row_count: int,
        elapsed_ms: int,
        source: str,
    ) -> QueryHistoryEntry:
        entry = QueryHistoryEntry(
            id=f"qh-{uuid4().hex[:16]}",
            user_id=user_id,
            workspace_id=workspace_id,
            sql=sql,
            status=status,
            error=error,
            row_count=row_count,
            elapsed_ms=elapsed_ms,
            source=source,
            created_at=_now(),
        )
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO data_query_history
                    (id, user_id, workspace_id, sql_text, status, error, row_count, elapsed_ms, source, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    entry.id,
                    entry.user_id,
                    entry.workspace_id,
                    entry.sql,
                    entry.status,
                    entry.error,
                    entry.row_count,
                    entry.elapsed_ms,
                    entry.source,
                    entry.created_at,
                ),
            )
            # Keep the newest entries only, so the history stays a scrollback, not a log.
            stale = connection.execute(
                """
                SELECT id FROM data_query_history
                WHERE user_id = ? AND workspace_id = ?
                ORDER BY created_at DESC
                LIMIT -1 OFFSET ?
                """
                if not self.uses_postgres
                else """
                SELECT id FROM data_query_history
                WHERE user_id = ? AND workspace_id = ?
                ORDER BY created_at DESC
                OFFSET ?
                """,
                (user_id, workspace_id, HISTORY_LIMIT_PER_WORKSPACE),
            ).fetchall()
            for row in stale:
                connection.execute("DELETE FROM data_query_history WHERE id = ?", (row["id"],))
        return entry

    def list_query_history(self, user_id: str, workspace_id: str, limit: int = 100) -> list[QueryHistoryEntry]:
        with self._read() as connection:
            rows = connection.execute(
                """
                SELECT * FROM data_query_history
                WHERE user_id = ? AND workspace_id = ?
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (user_id, workspace_id, limit),
            ).fetchall()
        return [_history_from_row(row) for row in rows]

    def clear_query_history(self, user_id: str, workspace_id: str) -> None:
        with self._write() as connection:
            connection.execute(
                "DELETE FROM data_query_history WHERE user_id = ? AND workspace_id = ?",
                (user_id, workspace_id),
            )

    # ---- notebooks --------------------------------------------------------

    def save_notebook(self, notebook: Notebook) -> Notebook:
        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO data_notebooks (id, user_id, workspace_id, folder_id, name, cells_json, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    folder_id = excluded.folder_id,
                    name = excluded.name,
                    cells_json = excluded.cells_json,
                    updated_at = excluded.updated_at
                """,
                (
                    notebook.id,
                    notebook.user_id,
                    notebook.workspace_id,
                    notebook.folder_id,
                    notebook.name,
                    _json([cell.model_dump() for cell in notebook.cells]),
                    notebook.created_at,
                    notebook.updated_at,
                ),
            )
        return notebook

    def list_notebooks(self, user_id: str, workspace_id: str) -> list[NotebookSummary]:
        with self._read() as connection:
            rows = connection.execute(
                """
                SELECT * FROM data_notebooks
                WHERE user_id = ? AND workspace_id = ?
                ORDER BY updated_at DESC
                """,
                (user_id, workspace_id),
            ).fetchall()
        summaries = []
        for row in rows:
            cells = _load_json(row["cells_json"], [])
            summaries.append(
                NotebookSummary(
                    id=row["id"],
                    workspace_id=row["workspace_id"],
                    folder_id=row["folder_id"],
                    name=row["name"],
                    cell_count=len(cells),
                    updated_at=row["updated_at"],
                )
            )
        return summaries

    def get_notebook(self, notebook_id: str, user_id: str) -> Notebook | None:
        with self._read() as connection:
            row = connection.execute(
                "SELECT * FROM data_notebooks WHERE id = ? AND user_id = ?",
                (notebook_id, user_id),
            ).fetchone()
        return _notebook_from_row(row) if row else None

    def delete_notebook(self, notebook_id: str, user_id: str) -> bool:
        with self._write() as connection:
            cursor = connection.execute(
                "DELETE FROM data_notebooks WHERE id = ? AND user_id = ?",
                (notebook_id, user_id),
            )
        return bool(getattr(cursor, "rowcount", 0))


def _dataset_from_row(row: Any) -> Dataset:
    return Dataset(
        id=row["id"],
        user_id=row["user_id"],
        workspace_id=row["workspace_id"],
        folder_id=row["folder_id"],
        name=row["name"],
        table_name=row["table_name"],
        source_type=row["source_type"],
        source_label=row["source_label"] or "",
        source_meta=_load_json(row["source_meta_json"], {}),
        columns=[DatasetColumn(**column) for column in _load_json(row["columns_json"], [])],
        row_count=row["row_count"] or 0,
        column_count=row["column_count"] or 0,
        size_bytes=row["size_bytes"] or 0,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _saved_query_from_row(row: Any) -> SavedQuery:
    return SavedQuery(
        id=row["id"],
        user_id=row["user_id"],
        workspace_id=row["workspace_id"],
        folder_id=row["folder_id"],
        name=row["name"],
        sql=row["sql_text"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _history_from_row(row: Any) -> QueryHistoryEntry:
    return QueryHistoryEntry(
        id=row["id"],
        user_id=row["user_id"],
        workspace_id=row["workspace_id"],
        sql=row["sql_text"],
        status=row["status"],
        error=row["error"],
        row_count=row["row_count"] or 0,
        elapsed_ms=row["elapsed_ms"] or 0,
        source=row["source"] or "editor",
        created_at=row["created_at"],
    )


def _notebook_from_row(row: Any) -> Notebook:
    return Notebook(
        id=row["id"],
        user_id=row["user_id"],
        workspace_id=row["workspace_id"],
        folder_id=row["folder_id"],
        name=row["name"],
        cells=[NotebookCell(**cell) for cell in _load_json(row["cells_json"], [])],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )
