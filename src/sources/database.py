"""A read-only handle on an external database: PostgreSQL, MySQL or MariaDB.

The browser either queries a source directly (the SQL editor's live mode) or
copies a table out of it into its own DuckDB; nothing is ever written back. So
a source is opened read-only and refuses credentials that could write: the
check runs on every new connection, and sessions are switched to read-only
transactions with a statement timeout. The account should still be
provisioned SELECT-only; this is a fail-closed check of that, not a substitute.
What differs between the databases lives in `dialects`.
"""

from __future__ import annotations

import csv
import io
import math
import re
from collections.abc import Iterator
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from src.models.sources import DatabaseConnectionConfig
from src.sources.connection import build_connection_details
from src.sources.dialects import STATEMENT_TIMEOUT_MS, WriteAccessError, dialect_for, type_name

__all__ = ["STATEMENT_TIMEOUT_MS", "DatabaseSource", "WriteAccessError", "friendly_error", "to_json_value"]

MAX_JS_SAFE_INTEGER = 2**53 - 1
CSV_BATCH_ROWS = 5000


class DatabaseSource:
    def __init__(self, config: DatabaseConnectionConfig) -> None:
        try:
            from sqlalchemy import create_engine, event, text
        except ImportError as exc:
            raise RuntimeError(
                'Database sources need SQLAlchemy and a driver: pip install -e ".[db]".'
            ) from exc
        self.config = config
        self.dialect = dialect_for(config.type)
        self.text = text
        details = build_connection_details(config)
        self.engine = create_engine(details.url, connect_args=details.connect_args, pool_pre_ping=True)
        event.listen(self.engine, "connect", self._enforce_read_only)

    def _enforce_read_only(self, dbapi_connection: Any, _record: Any) -> None:
        self.dialect.enforce_read_only(dbapi_connection)

    def test(self) -> dict[str, str]:
        with self.engine.connect() as connection:
            connection.execute(self.text("SELECT 1"))
        return {"status": "ok", "database_type": self.config.type, "database": self.config.database}

    def list_tables(self) -> list[dict[str, str]]:
        with self.engine.connect() as connection:
            rows = connection.execute(self.text(self.dialect.list_tables)).fetchall()
        return [{"schema": row[0], "table": row[1]} for row in rows]

    def schema(self) -> list[dict[str, Any]]:
        """Tables with their columns, for the SQL editor's schema browser."""
        with self.engine.connect() as connection:
            rows = connection.execute(self.text(self.dialect.list_columns)).fetchall()
        tables: dict[tuple[str, str], list[dict[str, str]]] = {}
        for schema, table, column, data_type in rows:
            tables.setdefault((schema, table), []).append({"name": column, "type": data_type})
        return [{"schema": schema, "table": table, "columns": columns} for (schema, table), columns in tables.items()]

    def quote(self, identifier: str) -> str:
        return self.dialect.quote(identifier)

    def _reference(self, table: str, schema: str | None) -> str:
        return f"{self.quote(schema)}.{self.quote(table)}" if schema else self.quote(table)

    def count_rows(self, table: str, schema: str | None) -> int | None:
        """The table's row count, or None when counting fails (too slow for the time limit, say)."""
        try:
            with self.engine.connect() as connection:
                return int(connection.execute(self.text(f"SELECT count(*) FROM {self._reference(table, schema)}")).scalar())
        except Exception:  # noqa: BLE001 - an unknown count only changes how the rows are chosen
            return None

    def select_table(self, table: str, schema: str | None, limit: int, total: int | None = None) -> tuple[str, str | None]:
        """The SELECT that imports a table, and how its rows were chosen.

        The whole table when it fits under `limit`; a random sample of `limit` rows
        when it does not, so a profile of the import describes the table rather
        than whichever rows the server returns first; the first `limit` rows only
        when the size is unknown."""
        reference = self._reference(table, schema)
        limit = int(limit)
        if total is not None and total <= limit:
            return f"SELECT * FROM {reference} LIMIT {limit}", None
        if total is not None:
            return f"SELECT * FROM {reference} ORDER BY {self.dialect.random_order} LIMIT {limit}", "random"
        return f"SELECT * FROM {reference} LIMIT {limit}", "first"

    def run_query(self, sql: str, limit: int) -> dict[str, Any]:
        """Run one read-only query; the first `limit` rows, and whether there were more."""
        with self.engine.connect() as connection:
            result = connection.execute(self.text(sql))
            if not result.returns_rows:
                return {"columns": [], "rows": [], "truncated": False}
            names = list(result.keys())
            fetched = result.fetchmany(limit + 1)
            types = [type_name(self.dialect, item) for item in (result.cursor.description or [])]
        rows = [[to_json_value(value) for value in row] for row in fetched[:limit]]
        columns = [{"name": name, "type": types[index] if index < len(types) else "VARCHAR"} for index, name in enumerate(names)]
        return {"columns": columns, "rows": rows, "truncated": len(fetched) > limit}

    def stream_csv(self, select: str, limit: int, stop_at_limit: bool) -> Iterator[str]:
        """The rows of a SELECT as CSV text, header first, in chunks."""
        with self.engine.connect() as connection:
            result = connection.execution_options(stream_results=True).execute(self.text(select))
            buffer = io.StringIO()
            writer = csv.writer(buffer)
            writer.writerow(list(result.keys()))
            written = 0
            while batch := result.fetchmany(CSV_BATCH_ROWS):
                for row in batch:
                    writer.writerow([_csv_cell(value) for value in row])
                written += len(batch)
                yield buffer.getvalue()
                buffer.seek(0)
                buffer.truncate()
                if stop_at_limit and written >= limit:
                    break
            if buffer.getvalue():
                yield buffer.getvalue()


def to_json_value(value: Any) -> Any:
    """A database value as something JSON (and JavaScript) can carry intact."""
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
    if isinstance(value, (timedelta, UUID)):
        return str(value)
    if isinstance(value, (bytes, bytearray, memoryview)):
        return f"<{len(bytes(value))} bytes>"
    if isinstance(value, dict):
        return {str(key): to_json_value(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [to_json_value(item) for item in value]
    return str(value)


def _csv_cell(value: Any) -> Any:
    if value is None:
        return ""
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, (bytes, bytearray, memoryview)):
        return bytes(value).hex()
    return value


def friendly_error(error: Exception) -> str:
    """The driver's own sentence, without the exception class and the link
    SQLAlchemy appends to every message."""
    text = str(getattr(error, "orig", None) or error).strip()
    text = re.sub(r"^\([\w.]+\)\s*", "", text)
    text = re.sub(r"\s*\(Background on this error at: [^)]*\)", "", text)
    # PyMySQL errors read as a tuple: (1142, "SELECT command denied …").
    text = re.sub(r"^\((\d+), ['\"](.*)['\"]\)$", r"\2", text, flags=re.DOTALL)
    return " ".join(line.strip() for line in text.splitlines() if line.strip())[:400]
