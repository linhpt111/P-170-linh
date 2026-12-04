"""A read-only handle on an external PostgreSQL database.

The browser either queries a source directly (the SQL editor's PostgreSQL
mode) or copies a table out of it into its own DuckDB; nothing is ever written
back. So a source is opened read-only and refuses credentials that could
write: the check runs on every new connection, and sessions are switched to
read-only transactions with a statement timeout. The account should still be
provisioned SELECT-only; this is a fail-closed check of that, not a substitute.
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

STATEMENT_TIMEOUT_MS = 60_000
MAX_JS_SAFE_INTEGER = 2**53 - 1

WRITE_ACCESS = """
SELECT
    has_database_privilege(current_user, current_database(), 'CREATE')
    OR EXISTS (
        SELECT 1 FROM pg_namespace AS namespace
        WHERE namespace.nspname NOT IN ('pg_catalog', 'information_schema')
          AND has_schema_privilege(current_user, namespace.oid, 'CREATE')
    )
    OR EXISTS (
        SELECT 1 FROM pg_class AS relation
        JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        WHERE relation.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND namespace.nspname NOT IN ('pg_catalog', 'information_schema')
          AND (
              has_table_privilege(current_user, relation.oid, 'INSERT')
              OR has_table_privilege(current_user, relation.oid, 'UPDATE')
              OR has_table_privilege(current_user, relation.oid, 'DELETE')
              OR has_table_privilege(current_user, relation.oid, 'TRUNCATE')
          )
    )
"""

LIST_TABLES = """
    SELECT table_schema, table_name FROM information_schema.tables
    WHERE table_type IN ('BASE TABLE', 'VIEW') AND table_schema NOT IN ('pg_catalog', 'information_schema')
    ORDER BY table_schema, table_name
"""

LIST_COLUMNS = """
    SELECT table_schema, table_name, column_name, data_type FROM information_schema.columns
    WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
    ORDER BY table_schema, table_name, ordinal_position
"""


class DatabaseSource:
    def __init__(self, config: DatabaseConnectionConfig) -> None:
        try:
            from sqlalchemy import create_engine, event, text
        except ImportError as exc:
            raise RuntimeError(
                'Database sources need SQLAlchemy and a driver: pip install -e ".[db]".'
            ) from exc
        self.config = config
        self.text = text
        details = build_connection_details(config)
        self.engine = create_engine(details.url, connect_args=details.connect_args, pool_pre_ping=True)
        event.listen(self.engine, "connect", self._enforce_read_only)

    def _enforce_read_only(self, dbapi_connection: Any, _record: Any) -> None:
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute(WRITE_ACCESS)
            if bool(cursor.fetchone()[0]):
                raise PermissionError(
                    "These credentials can write to the database. Use a SELECT-only account to connect a source."
                )
            cursor.execute("SET default_transaction_read_only = on")
            cursor.execute(f"SET statement_timeout = {STATEMENT_TIMEOUT_MS}")
            dbapi_connection.commit()
        finally:
            cursor.close()

    def test(self) -> dict[str, str]:
        with self.engine.connect() as connection:
            connection.execute(self.text("SELECT 1"))
        return {"status": "ok", "database_type": self.config.type, "database": self.config.database}

    def list_tables(self) -> list[dict[str, str]]:
        with self.engine.connect() as connection:
            rows = connection.execute(self.text(LIST_TABLES)).fetchall()
        return [{"schema": row[0], "table": row[1]} for row in rows]

    def schema(self) -> list[dict[str, Any]]:
        """Tables with their columns, for the SQL editor's schema browser."""
        with self.engine.connect() as connection:
            rows = connection.execute(self.text(LIST_COLUMNS)).fetchall()
        tables: dict[tuple[str, str], list[dict[str, str]]] = {}
        for schema, table, column, data_type in rows:
            tables.setdefault((schema, table), []).append({"name": column, "type": data_type})
        return [{"schema": schema, "table": table, "columns": columns} for (schema, table), columns in tables.items()]

    @staticmethod
    def quote(identifier: str) -> str:
        return '"' + identifier.replace('"', '""') + '"'

    def select_table(self, table: str, schema: str | None, limit: int) -> str:
        reference = f"{self.quote(schema)}.{self.quote(table)}" if schema else self.quote(table)
        return f"SELECT * FROM {reference} LIMIT {int(limit)}"

    def run_query(self, sql: str, limit: int) -> dict[str, Any]:
        """Run one read-only query; the first `limit` rows, and whether there were more."""
        with self.engine.connect() as connection:
            result = connection.execute(self.text(sql))
            if not result.returns_rows:
                return {"columns": [], "rows": [], "truncated": False}
            names = list(result.keys())
            fetched = result.fetchmany(limit + 1)
            types = [_type_name(item) for item in (result.cursor.description or [])]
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
            while batch := result.fetchmany(5000):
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


# psycopg2 type codes for the common PostgreSQL types, mapped to the names the browser's DuckDB uses.
_TYPE_CODES = {
    16: "BOOLEAN", 20: "BIGINT", 21: "SMALLINT", 23: "INTEGER", 700: "FLOAT", 701: "DOUBLE", 1700: "DECIMAL",
    25: "VARCHAR", 1043: "VARCHAR", 1042: "VARCHAR", 19: "VARCHAR", 2950: "UUID", 114: "JSON", 3802: "JSON",
    1082: "DATE", 1114: "TIMESTAMP", 1184: "TIMESTAMP WITH TIME ZONE", 1083: "TIME", 1186: "INTERVAL",
}


def _type_name(description: Any) -> str:
    code = getattr(description, "type_code", None)
    if code is None and isinstance(description, (tuple, list)) and len(description) > 1:
        code = description[1]
    return _TYPE_CODES.get(code, "VARCHAR")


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
    return " ".join(line.strip() for line in text.splitlines() if line.strip())[:400]
