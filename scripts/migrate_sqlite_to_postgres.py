"""Copy the application metadata tables from a SQLite file into PostgreSQL.

Run this once before switching a deployed app's ``DATABASE_URL``. Dataset CSVs
and generated PDFs remain in ``APP_DATA_PATH`` and are intentionally not copied
by this metadata migration.
"""

from __future__ import annotations

import argparse
import sqlite3
from pathlib import Path

from src.agents.persistence import AgentRepository

TABLES = (
    "workspaces",
    "workspace_folders",
    "agent_runs",
    "trace_events",
    "hitl_records",
    "conversations",
    "chat_messages",
    "profile_reports",
    "report_comments",
    "user_workspaces",
    "knowledge_documents",
    "profiling_plans",
    "user_rules",
    "workspace_artifacts",
)


def migrate(source_path: Path, target_url: str) -> dict[str, int]:
    source = sqlite3.connect(source_path)
    source.row_factory = sqlite3.Row
    target = AgentRepository(target_url)
    copied: dict[str, int] = {}
    try:
        with target._write() as destination:  # noqa: SLF001 - controlled migration utility
            for table in TABLES:
                if not _table_exists(source, table):
                    continue
                rows = source.execute(f"SELECT * FROM {table}").fetchall()
                if not rows:
                    copied[table] = 0
                    continue
                columns = list(rows[0].keys())
                placeholders = ", ".join("?" for _ in columns)
                statement = f"INSERT INTO {table} ({', '.join(columns)}) VALUES ({placeholders}) ON CONFLICT DO NOTHING"
                for row in rows:
                    destination.execute(statement, tuple(row[column] for column in columns))
                copied[table] = len(rows)
    finally:
        source.close()
    return copied


def _table_exists(connection: sqlite3.Connection, table: str) -> bool:
    row = connection.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (table,)
    ).fetchone()
    return row is not None


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Path to the existing SQLite state file")
    parser.add_argument("target", help="PostgreSQL DATABASE_URL")
    args = parser.parse_args()
    if not args.source.is_file():
        parser.error(f"SQLite source not found: {args.source}")
    copied = migrate(args.source, args.target)
    print("Migrated rows:", copied)


if __name__ == "__main__":
    main()
