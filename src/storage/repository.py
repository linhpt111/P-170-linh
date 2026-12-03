"""Platform state: folders, saved connections, and the data workspace's records.

SQLite locally, PostgreSQL in production, through the same qmark SQL (see
postgres.py). Each operation opens a short-lived connection, so FastAPI worker
threads share the repository without sharing connection objects. The rows of
imported tables are not here; they live in each workspace's DuckDB file.
"""

from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from pathlib import Path
from threading import RLock

from src.config import get_settings
from src.storage.connections import ConnectionsMixin
from src.storage.datawork import DataworkMixin
from src.storage.folders import DEFAULT_WORKSPACE_ID, FoldersMixin
from src.storage.postgres import PostgresConnection

SCHEMA = """
CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT 'blue',
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspace_folders (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    name TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_workspace_folders_workspace
    ON workspace_folders(workspace_id, is_default DESC, created_at ASC);
CREATE TABLE IF NOT EXISTS saved_connections (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    connector_id TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL DEFAULT 0,
    database_name TEXT NOT NULL DEFAULT '',
    username TEXT,
    auth_type TEXT NOT NULL DEFAULT 'username_password',
    driver TEXT,
    ssl_mode TEXT,
    aws_region TEXT,
    secret_cipher TEXT,
    last_tested_at TEXT,
    last_test_status TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_saved_connections_user_updated
    ON saved_connections(user_id, updated_at DESC)
"""


class Repository(FoldersMixin, ConnectionsMixin, DataworkMixin):
    def __init__(self, database_url: str | Path | None = None) -> None:
        configured = str(database_url or get_settings().database_url)
        self.database_url = configured
        self.uses_postgres = configured.startswith(("postgresql://", "postgres://", "postgresql+psycopg2://"))
        self.database_path = Path(_sqlite_path(configured))
        self.storage_path = Path(get_settings().app_data_path) if self.uses_postgres else self.database_path.parent
        self.storage_path.mkdir(parents=True, exist_ok=True)
        self._lock = RLock()
        self.initialize_schema()

    def initialize_schema(self) -> None:
        with self._read() as connection:
            connection.executescript(SCHEMA)
        self.initialize_datawork_schema()
        self.ensure_default_folder(DEFAULT_WORKSPACE_ID)

    def _connect(self) -> sqlite3.Connection | PostgresConnection:
        if self.uses_postgres:
            return PostgresConnection(self.database_url)
        connection = sqlite3.connect(self.database_path, timeout=30)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("PRAGMA journal_mode = WAL")
        return connection

    @contextmanager
    def _read(self):
        connection = self._connect()
        try:
            yield connection
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.close()

    def _write(self) -> _LockedConnection:
        return _LockedConnection(self._lock, self._connect())


class _LockedConnection:
    def __init__(self, lock: RLock, connection: sqlite3.Connection) -> None:
        self.lock = lock
        self.connection = connection

    def __enter__(self) -> sqlite3.Connection:
        self.lock.acquire()
        return self.connection

    def __exit__(self, exc_type, exc, traceback) -> None:
        try:
            if exc_type is None:
                self.connection.commit()
            else:
                self.connection.rollback()
        finally:
            self.connection.close()
            self.lock.release()


def _sqlite_path(url: str) -> str:
    prefix = "sqlite:///"
    return url[len(prefix):] if url.startswith(prefix) else "./data/agent_state.db"


repository = Repository()
