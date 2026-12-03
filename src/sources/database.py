"""A read-only handle on an external SQL Server or PostgreSQL database.

Tables are copied out of a source into the workspace, never written back, so a
source is opened read-only and refuses credentials that could write: the check
runs on every new connection, and PostgreSQL sessions are also switched to
read-only transactions. The account should still be provisioned SELECT-only;
this is a fail-closed check of that, not a substitute for it.
"""

from __future__ import annotations

import re
import struct
from typing import Any

from src.models.sources import DatabaseConnectionConfig
from src.sources.connection import build_connection_details

POSTGRES_WRITE_ACCESS = """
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

SQL_SERVER_WRITE_ACCESS = """
SELECT CASE WHEN
    HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'CREATE TABLE') = 1
    OR HAS_PERMS_BY_NAME(DB_NAME(), 'DATABASE', 'ALTER') = 1
    OR EXISTS (
        SELECT 1 FROM sys.schemas AS schema_name
        WHERE HAS_PERMS_BY_NAME(schema_name.name, 'SCHEMA', 'ALTER') = 1
    )
    OR EXISTS (
        SELECT 1 FROM sys.tables AS object_table
        JOIN sys.schemas AS schema_name ON schema_name.schema_id = object_table.schema_id
        WHERE HAS_PERMS_BY_NAME(QUOTENAME(schema_name.name) + '.' + QUOTENAME(object_table.name), 'OBJECT', 'INSERT') = 1
           OR HAS_PERMS_BY_NAME(QUOTENAME(schema_name.name) + '.' + QUOTENAME(object_table.name), 'OBJECT', 'UPDATE') = 1
           OR HAS_PERMS_BY_NAME(QUOTENAME(schema_name.name) + '.' + QUOTENAME(object_table.name), 'OBJECT', 'DELETE') = 1
    )
THEN 1 ELSE 0 END
"""

LIST_TABLES = {
    "postgresql": """
        SELECT table_schema, table_name FROM information_schema.tables
        WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('pg_catalog', 'information_schema')
        ORDER BY table_schema, table_name
    """,
    "sql_server": """
        SELECT TABLE_SCHEMA, TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_TYPE = 'BASE TABLE'
        ORDER BY TABLE_SCHEMA, TABLE_NAME
    """,
}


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
        if config.type == "sql_server":
            event.listen(self.engine, "connect", _add_sql_server_converters)

    def _enforce_read_only(self, dbapi_connection: Any, _record: Any) -> None:
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute(POSTGRES_WRITE_ACCESS if self.config.type == "postgresql" else SQL_SERVER_WRITE_ACCESS)
            if bool(cursor.fetchone()[0]):
                raise PermissionError(
                    "These credentials can write to the database. Use a SELECT-only account to connect a source."
                )
            if self.config.type == "postgresql":
                cursor.execute("SET default_transaction_read_only = on")
            dbapi_connection.commit()
        finally:
            cursor.close()

    def test(self) -> dict[str, str]:
        with self.engine.connect() as connection:
            connection.execute(self.text("SELECT 1"))
        return {"status": "ok", "database_type": self.config.type, "database": self.config.database}

    def list_tables(self) -> list[dict[str, str]]:
        with self.engine.connect() as connection:
            rows = connection.execute(self.text(LIST_TABLES[self.config.type])).fetchall()
        return [{"schema": row[0], "table": row[1]} for row in rows]

    def quote(self, identifier: str) -> str:
        if self.config.type == "sql_server":
            return f"[{identifier.replace(']', ']]')}]"
        return '"' + identifier.replace('"', '""') + '"'

    def select_table(self, table: str, schema: str | None, limit: int) -> str:
        reference = f"{self.quote(schema)}.{self.quote(table)}" if schema else self.quote(table)
        if self.config.type == "sql_server":
            return f"SELECT TOP ({int(limit)}) * FROM {reference}"
        return f"SELECT * FROM {reference} LIMIT {int(limit)}"


def friendly_error(error: Exception) -> str:
    """The driver's own sentence, without the exception class and the link
    SQLAlchemy appends to every message."""
    text = str(getattr(error, "orig", None) or error).strip()
    text = re.sub(r"^\([\w.]+\)\s*", "", text)
    text = re.sub(r"\s*\(Background on this error at: [^)]*\)", "", text)
    return " ".join(line.strip() for line in text.splitlines() if line.strip())[:400]


def _add_sql_server_converters(dbapi_connection: Any, _record: Any) -> None:
    if hasattr(dbapi_connection, "add_output_converter"):
        dbapi_connection.add_output_converter(-151, _decode_datetimeoffset)


def _decode_datetimeoffset(raw_value: bytes) -> str:
    """SQL Server DATETIMEOFFSET (pyodbc type -151) as ISO text."""
    try:
        year, month, day, hour, minute, second, fraction, tz_hour, tz_minute = struct.unpack("<6hI2h", raw_value)
        sign = "+" if tz_hour >= 0 else "-"
        return (
            f"{year:04d}-{month:02d}-{day:02d}T{hour:02d}:{minute:02d}:{second:02d}.{fraction // 1000:06d}"
            f"{sign}{abs(tz_hour):02d}:{abs(tz_minute):02d}"
        )
    except Exception:
        return str(raw_value)
