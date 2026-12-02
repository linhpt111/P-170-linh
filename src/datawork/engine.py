"""One sandboxed DuckDB database per user workspace.

Every table an analyst imports lands in their workspace's DuckDB file, so SQL,
the assistant and notebooks can join anything they loaded. The analyst also
writes SQL against it directly, which is why each connection is locked down
before it is handed out:

* external access is off, so SQL cannot read or write files, reach the network,
  ATTACH another database or install extensions;
* the one exception is the workspace's own staging directory, where uploads and
  downloads are parked for ingestion and exports are written before streaming;
* the configuration is locked, so SQL cannot switch any of that back on.

DuckDB allows one read-write handle per file per process, so each workspace has
one connection and a lock; requests take a fresh cursor under the lock.
"""

from __future__ import annotations

import hashlib
import math
import re
import shutil
import threading
import unicodedata
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from pathlib import Path
from typing import Any

import duckdb

from src.config import get_settings

QUERY_TIMEOUT_SECONDS = 120
MAX_JS_SAFE_INTEGER = 2**53 - 1
INTERNAL_TABLE_PREFIX = "__"

NUMERIC_TYPES = re.compile(
    r"^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|UHUGEINT|"
    r"FLOAT|DOUBLE|REAL|DECIMAL|NUMERIC|INT\d*)",
    re.IGNORECASE,
)
DATE_TYPES = re.compile(r"^(DATE|TIMESTAMP|TIME|DATETIME)", re.IGNORECASE)
TEXT_TYPES = re.compile(r"^(VARCHAR|TEXT|STRING|CHAR|BPCHAR|UUID|ENUM)", re.IGNORECASE)


def column_kind(type_name: str) -> str:
    """Bucket a DuckDB type into the families the UI renders differently."""
    value = str(type_name).strip()
    if value.upper().startswith("BOOL"):
        return "boolean"
    if NUMERIC_TYPES.match(value):
        return "numeric"
    if DATE_TYPES.match(value):
        return "date"
    if TEXT_TYPES.match(value):
        return "text"
    return "other"


def quote_ident(name: str) -> str:
    return '"' + str(name).replace('"', '""') + '"'


def sql_literal(value: str) -> str:
    return "'" + str(value).replace("'", "''") + "'"


def to_json_value(value: Any) -> Any:
    """Turn a DuckDB value into something JSON (and JavaScript) can carry intact."""
    if value is None or isinstance(value, (bool, str)):
        return value
    if isinstance(value, int):
        return value if abs(value) <= MAX_JS_SAFE_INTEGER else str(value)
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, Decimal):
        if not value.is_finite():
            return None
        as_float = float(value)
        return as_float if abs(as_float) <= MAX_JS_SAFE_INTEGER else str(value)
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    if isinstance(value, timedelta):
        return str(value)
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, (bytes, bytearray, memoryview)):
        raw = bytes(value)
        return f"<{len(raw)} bytes>"
    if isinstance(value, dict):
        return {str(key): to_json_value(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [to_json_value(item) for item in value]
    return str(value)


def to_json_rows(rows: list[tuple]) -> list[list[Any]]:
    return [[to_json_value(value) for value in row] for row in rows]


def safe_table_name(display_name: str, existing: set[str]) -> str:
    """A readable DuckDB identifier for a file or dataset name, unique in the workspace.

    Accents are folded rather than dropped (``Dữ liệu`` becomes ``Du_lieu``), and
    names are compared case-insensitively because DuckDB identifiers are.
    """
    stem = re.sub(r"\.(csv|tsv|txt|json|jsonl|ndjson|parquet|xlsx|gz|zst)$", "", display_name.strip(), flags=re.I)
    stem = re.sub(r"\.(csv|tsv|txt|json|jsonl|ndjson|parquet)$", "", stem, flags=re.I)
    folded = unicodedata.normalize("NFKD", stem.replace("đ", "d").replace("Đ", "D"))
    ascii_name = "".join(char for char in folded if not unicodedata.combining(char))
    base = re.sub(r"[^0-9A-Za-z_]+", "_", ascii_name).strip("_") or "table"
    if base[0].isdigit():
        base = f"t_{base}"
    base = base[:60]
    taken = {name.lower() for name in existing}
    candidate = base
    counter = 2
    while candidate.lower() in taken or candidate.startswith(INTERNAL_TABLE_PREFIX):
        candidate = f"{base}_{counter}"
        counter += 1
    return candidate


def _scope_dirname(value: str) -> str:
    slug = re.sub(r"[^0-9A-Za-z_-]+", "-", value)[:40].strip("-") or "x"
    digest = hashlib.sha1(value.encode("utf-8")).hexdigest()[:10]
    return f"{slug}-{digest}"


@dataclass
class WorkspaceDatabase:
    path: Path
    stage_dir: Path
    connection: duckdb.DuckDBPyConnection
    lock: threading.RLock = field(default_factory=threading.RLock)


class DataworkEngine:
    def __init__(self, root: Path | None = None, memory_limit: str = "1GB", threads: int = 4) -> None:
        self.root = Path(root) if root else Path(get_settings().app_data_path) / "datawork"
        self.memory_limit = memory_limit
        self.threads = threads
        self._databases: dict[Path, WorkspaceDatabase] = {}
        self._registry_lock = threading.Lock()

    def workspace_dir(self, user_id: str, workspace_id: str) -> Path:
        return self.root / _scope_dirname(user_id) / _scope_dirname(workspace_id)

    def database(self, user_id: str, workspace_id: str) -> WorkspaceDatabase:
        directory = self.workspace_dir(user_id, workspace_id)
        path = (directory / "workspace.duckdb").resolve()
        with self._registry_lock:
            existing = self._databases.get(path)
            if existing is not None:
                return existing
            stage_dir = (directory / "stage").resolve()
            stage_dir.mkdir(parents=True, exist_ok=True)
            database = WorkspaceDatabase(path=path, stage_dir=stage_dir, connection=self._open(path, stage_dir))
            self._databases[path] = database
            return database

    def _open(self, path: Path, stage_dir: Path) -> duckdb.DuckDBPyConnection:
        connection = duckdb.connect(
            str(path),
            config={"autoinstall_known_extensions": False, "autoload_known_extensions": False},
        )
        stage = stage_dir.as_posix().rstrip("/") + "/"
        connection.execute(f"SET allowed_directories = [{sql_literal(stage)}]")
        connection.execute(f"SET temp_directory = {sql_literal(stage + '.tmp')}")
        connection.execute("SET enable_external_access = false")
        connection.execute(f"SET memory_limit = {sql_literal(self.memory_limit)}")
        connection.execute(f"SET threads = {int(self.threads)}")
        connection.execute("SET lock_configuration = true")
        return connection

    @contextmanager
    def session(self, user_id: str, workspace_id: str, timeout: float = QUERY_TIMEOUT_SECONDS) -> Iterator[duckdb.DuckDBPyConnection]:
        """A cursor on the workspace database, interrupted if it runs past `timeout`."""
        database = self.database(user_id, workspace_id)
        with database.lock:
            cursor = database.connection.cursor()
            timer = threading.Timer(timeout, cursor.interrupt)
            timer.daemon = True
            timer.start()
            try:
                yield cursor
            finally:
                timer.cancel()
                cursor.close()

    @contextmanager
    def staging_file(self, user_id: str, workspace_id: str, filename: str) -> Iterator[Path]:
        """A path inside the workspace's staging directory, removed afterwards."""
        database = self.database(user_id, workspace_id)
        safe_name = re.sub(r"[^0-9A-Za-z._-]+", "_", Path(filename).name)[-120:] or "upload"
        directory = database.stage_dir / uuid.uuid4().hex
        directory.mkdir(parents=True, exist_ok=True)
        try:
            yield directory / safe_name
        finally:
            shutil.rmtree(directory, ignore_errors=True)

    def list_tables(self, cursor: duckdb.DuckDBPyConnection) -> list[dict[str, Any]]:
        """User-visible tables and views in the workspace, with their columns."""
        rows = cursor.execute(
            """
            SELECT table_name, 'table' AS kind FROM duckdb_tables()
             WHERE schema_name = 'main' AND database_name = current_database() AND NOT internal AND NOT temporary
            UNION ALL
            SELECT view_name, 'view' FROM duckdb_views()
             WHERE schema_name = 'main' AND database_name = current_database() AND NOT internal AND NOT temporary
            """
        ).fetchall()
        tables = []
        for name, kind in rows:
            if name.startswith(INTERNAL_TABLE_PREFIX):
                continue
            tables.append({"name": name, "kind": kind, "columns": self.table_columns(cursor, name)})
        return tables

    def table_columns(self, cursor: duckdb.DuckDBPyConnection, table_name: str) -> list[dict[str, str]]:
        rows = cursor.execute(
            """
            SELECT column_name, data_type FROM duckdb_columns()
             WHERE schema_name = 'main' AND database_name = current_database() AND table_name = ?
             ORDER BY column_index
            """,
            [table_name],
        ).fetchall()
        return [{"name": name, "type": str(data_type), "kind": column_kind(data_type)} for name, data_type in rows]

    def table_exists(self, cursor: duckdb.DuckDBPyConnection, table_name: str) -> bool:
        return any(table["name"].lower() == table_name.lower() for table in self.list_tables(cursor))

    def row_count(self, cursor: duckdb.DuckDBPyConnection, table_name: str) -> int:
        return int(cursor.execute(f"SELECT count(*) FROM {quote_ident(table_name)}").fetchone()[0])

    def close_all(self) -> None:
        with self._registry_lock:
            for database in self._databases.values():
                with database.lock:
                    database.connection.close()
            self._databases.clear()


engine = DataworkEngine(memory_limit=get_settings().data_memory_limit)
