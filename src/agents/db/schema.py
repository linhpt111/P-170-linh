"""Table creation and in-place migrations.

One slice of AgentRepository; mixed into it in persistence.py.
"""

from __future__ import annotations

from datetime import UTC, datetime

from src.agents.db.rows import (
    DEFAULT_WORKSPACE_ID,
    _default_folder_id,
)


class SchemaMixin:
    def initialize_schema(self) -> None:
        with self._read() as connection:
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS agent_runs (
                    run_id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL DEFAULT 'anonymous',
                    source_name TEXT NOT NULL,
                    source_type TEXT NOT NULL,
                    status TEXT NOT NULL,
                    started_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    metrics_json TEXT NOT NULL DEFAULT '{}'
                );

                CREATE TABLE IF NOT EXISTS trace_events (
                    span_id TEXT PRIMARY KEY,
                    run_id TEXT NOT NULL,
                    trace_id TEXT NOT NULL,
                    parent_span_id TEXT,
                    event_type TEXT NOT NULL,
                    component TEXT NOT NULL,
                    tool_name TEXT,
                    input_summary TEXT NOT NULL,
                    output_summary TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL,
                    started_at TEXT NOT NULL,
                    ended_at TEXT NOT NULL,
                    duration_ms INTEGER NOT NULL DEFAULT 0,
                    error_message TEXT,
                    metadata_json TEXT NOT NULL DEFAULT '{}',
                    FOREIGN KEY (run_id) REFERENCES agent_runs(run_id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS hitl_records (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL DEFAULT 'anonymous',
                    run_id TEXT NOT NULL,
                    type TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    source TEXT NOT NULL,
                    table_name TEXT,
                    columns_json TEXT NOT NULL DEFAULT '[]',
                    evidence TEXT NOT NULL,
                    proposed_action TEXT NOT NULL,
                    status TEXT NOT NULL,
                    reviewer TEXT,
                    reviewed_at TEXT,
                    comment TEXT,
                    FOREIGN KEY (run_id) REFERENCES agent_runs(run_id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS conversations (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    title TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    metadata_json TEXT NOT NULL DEFAULT '{}'
                );

                CREATE TABLE IF NOT EXISTS chat_messages (
                    id TEXT PRIMARY KEY,
                    conversation_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    run_id TEXT,
                    created_at TEXT NOT NULL,
                    metadata_json TEXT NOT NULL DEFAULT '{}',
                    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS profile_reports (
                    run_id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL DEFAULT 'anonymous',
                    source_name TEXT NOT NULL,
                    source_type TEXT NOT NULL,
                    row_count INTEGER NOT NULL DEFAULT 0,
                    column_count INTEGER NOT NULL DEFAULT 0,
                    warning_count INTEGER NOT NULL DEFAULT 0,
                    critical_count INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    report_json TEXT NOT NULL,
                    FOREIGN KEY (run_id) REFERENCES agent_runs(run_id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS report_comments (
                    id TEXT PRIMARY KEY,
                    run_id TEXT NOT NULL,
                    user_id TEXT NOT NULL,
                    author_name TEXT NOT NULL,
                    comment TEXT NOT NULL,
                    column_name TEXT,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (run_id) REFERENCES profile_reports(run_id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS user_workspaces (
                    user_id TEXT PRIMARY KEY,
                    display_name TEXT NOT NULL,
                    role TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    metadata_json TEXT NOT NULL DEFAULT '{}'
                );

                CREATE TABLE IF NOT EXISTS knowledge_documents (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    content_type TEXT NOT NULL,
                    size INTEGER NOT NULL DEFAULT 0,
                    status TEXT NOT NULL,
                    extracted_text TEXT NOT NULL DEFAULT '',
                    summary TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS profiling_plans (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    source_name TEXT,
                    selected_sections_json TEXT NOT NULL DEFAULT '[]',
                    custom_requirements TEXT NOT NULL DEFAULT '',
                    items_json TEXT NOT NULL DEFAULT '[]',
                    clarification_questions_json TEXT NOT NULL DEFAULT '[]',
                    confirmed INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS user_rules (
                    id TEXT PRIMARY KEY,
                    user_id TEXT NOT NULL,
                    source_name TEXT,
                    column_name TEXT,
                    rule_type TEXT NOT NULL,
                    description TEXT NOT NULL,
                    evidence TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS workspaces (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    color TEXT NOT NULL DEFAULT 'blue',
                    is_default INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_agent_runs_started_at
                    ON agent_runs(started_at DESC);
                CREATE INDEX IF NOT EXISTS idx_trace_events_run_started
                    ON trace_events(run_id, started_at);
                CREATE INDEX IF NOT EXISTS idx_hitl_records_status_run
                    ON hitl_records(status, run_id);
                CREATE INDEX IF NOT EXISTS idx_conversations_user_updated
                    ON conversations(user_id, updated_at DESC);
                CREATE INDEX IF NOT EXISTS idx_chat_messages_conversation_created
                    ON chat_messages(conversation_id, created_at);
                CREATE INDEX IF NOT EXISTS idx_profile_reports_created
                    ON profile_reports(created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_report_comments_run_created
                    ON report_comments(run_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_knowledge_documents_user_created
                    ON knowledge_documents(user_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_profiling_plans_user_created
                    ON profiling_plans(user_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_user_rules_user_created
                    ON user_rules(user_id, created_at DESC);
                """
            )
            self._ensure_column(connection, "agent_runs", "user_id", "TEXT NOT NULL DEFAULT 'anonymous'")
            self._ensure_column(connection, "hitl_records", "user_id", "TEXT NOT NULL DEFAULT 'anonymous'")
            self._ensure_column(connection, "profile_reports", "user_id", "TEXT NOT NULL DEFAULT 'anonymous'")
            connection.executescript(
                """
                CREATE INDEX IF NOT EXISTS idx_agent_runs_user_started
                    ON agent_runs(user_id, started_at DESC);
                CREATE INDEX IF NOT EXISTS idx_hitl_records_user_status
                    ON hitl_records(user_id, status, run_id);
                CREATE INDEX IF NOT EXISTS idx_profile_reports_user_created
                    ON profile_reports(user_id, created_at DESC);
                """
            )
            now = datetime.now(UTC).isoformat()
            connection.execute(
                """
                INSERT INTO workspaces (id, name, description, color, is_default, created_at, updated_at)
                VALUES (?, ?, ?, ?, 1, ?, ?)
                ON CONFLICT(id) DO NOTHING
                """,
                (
                    DEFAULT_WORKSPACE_ID,
                    "Unclassified",
                    "Sources and reports that have not been assigned to a project cluster yet.",
                    "slate",
                    now,
                    now,
                ),
            )
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS workspace_folders (
                    id TEXT PRIMARY KEY,
                    workspace_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    is_default INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS workspace_artifacts (
                    id TEXT PRIMARY KEY,
                    workspace_id TEXT NOT NULL,
                    folder_id TEXT,
                    user_id TEXT NOT NULL DEFAULT 'anonymous',
                    kind TEXT NOT NULL,
                    name TEXT NOT NULL,
                    source_name TEXT,
                    run_id TEXT,
                    mime_type TEXT NOT NULL DEFAULT 'application/json',
                    size INTEGER NOT NULL DEFAULT 0,
                    payload_json TEXT,
                    file_path TEXT,
                    created_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_workspace_folders_workspace
                    ON workspace_folders(workspace_id, is_default DESC, created_at ASC);
                CREATE INDEX IF NOT EXISTS idx_workspace_artifacts_folder
                    ON workspace_artifacts(workspace_id, folder_id, created_at DESC);
                """
            )
            for table in ("agent_runs", "profile_reports", "conversations"):
                self._ensure_column(
                    connection,
                    table,
                    "workspace_id",
                    f"TEXT NOT NULL DEFAULT '{DEFAULT_WORKSPACE_ID}'",
                )
                connection.execute(
                    f"UPDATE {table} SET workspace_id = ? WHERE workspace_id IS NULL OR workspace_id = ''",
                    (DEFAULT_WORKSPACE_ID,),
                )
            connection.executescript(
                """
                CREATE INDEX IF NOT EXISTS idx_agent_runs_workspace_started
                    ON agent_runs(workspace_id, started_at DESC);
                CREATE INDEX IF NOT EXISTS idx_profile_reports_workspace_created
                    ON profile_reports(workspace_id, created_at DESC);
                CREATE INDEX IF NOT EXISTS idx_conversations_workspace_updated
                    ON conversations(workspace_id, updated_at DESC);
                """
            )

            # Every workspace owns a default folder, and reports saved before folders
            # existed are filed into their workspace's default folder.
            self._ensure_column(connection, "profile_reports", "folder_id", "TEXT")
            workspace_ids = [row["id"] for row in connection.execute("SELECT id FROM workspaces").fetchall()]
            for workspace_id in workspace_ids:
                connection.execute(
                    """
                    INSERT INTO workspace_folders (id, workspace_id, name, is_default, created_at, updated_at)
                    VALUES (?, ?, ?, 1, ?, ?)
                    ON CONFLICT(id) DO NOTHING
                    """,
                    (_default_folder_id(workspace_id), workspace_id, "General", now, now),
                )
            connection.execute(
                """
                UPDATE profile_reports
                SET folder_id = 'fld-' || workspace_id
                WHERE folder_id IS NULL OR folder_id = ''
                """
            )
            connection.execute(
                "CREATE INDEX IF NOT EXISTS idx_profile_reports_folder ON profile_reports(folder_id, created_at DESC)"
            )
