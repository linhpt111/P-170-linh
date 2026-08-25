"""SQLite connection handling for the agent repository.

Each operation opens a short-lived connection so FastAPI worker threads never
share a connection object; writes are serialised behind one lock.
"""

from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from pathlib import Path
from threading import RLock

from src.config import get_settings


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



def _sqlite_path_from_settings() -> str:
    url = get_settings().database_url
    prefix = "sqlite:///"
    if url.startswith(prefix):
        return url[len(prefix):]
    return "./data/agent_state.db"



class SqliteBase:
    """Owns the database file, the write lock and the cursor helpers."""

    def __init__(self, database_path: str | Path | None = None) -> None:
        self.database_path = Path(database_path or _sqlite_path_from_settings())
        self.database_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = RLock()

    def _connect(self) -> sqlite3.Connection:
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

    @staticmethod
    def _ensure_column(connection: sqlite3.Connection, table_name: str, column_name: str, definition: str) -> None:
        columns = {row["name"] for row in connection.execute(f"PRAGMA table_info({table_name})").fetchall()}
        if column_name not in columns:
            connection.execute(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {definition}")
