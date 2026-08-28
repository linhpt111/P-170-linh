"""Small DB-API adapter that lets the persistence repository use PostgreSQL.

The repository was originally written against SQLite's ``connection.execute``
API and qmark parameters.  This adapter deliberately keeps that narrow API so
the domain repository can run on either SQLite (local development) or managed
PostgreSQL (production) without maintaining two persistence implementations.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any


class PostgresConnection:
    """Expose the SQLite-like methods used by ``AgentRepository``."""

    def __init__(self, database_url: str) -> None:
        try:
            import psycopg2
            from psycopg2.extras import DictCursor
        except ImportError as exc:  # pragma: no cover - dependency is required in production
            raise RuntimeError("PostgreSQL persistence requires psycopg2-binary.") from exc

        self._connection = psycopg2.connect(_normalize_database_url(database_url), connect_timeout=15)
        self._cursor_factory = DictCursor

    def execute(self, query: str, parameters: Iterable[Any] | None = None):
        cursor = self._connection.cursor(cursor_factory=self._cursor_factory)
        cursor.execute(_translate_qmark_parameters(query), tuple(parameters or ()))
        return cursor

    def executescript(self, script: str) -> None:
        # Repository DDL does not contain procedural bodies or string literals
        # with semicolons. Keeping this intentionally narrow avoids adding an ORM
        # just for schema bootstrap.
        for statement in script.split(";"):
            if statement.strip():
                self.execute(statement)

    def commit(self) -> None:
        self._connection.commit()

    def rollback(self) -> None:
        self._connection.rollback()

    def close(self) -> None:
        self._connection.close()


def _normalize_database_url(value: str) -> str:
    if value.startswith("postgresql+psycopg2://"):
        return "postgresql://" + value.removeprefix("postgresql+psycopg2://")
    return value


def _translate_qmark_parameters(query: str) -> str:
    """Translate repository qmark placeholders to psycopg's ``%s`` style."""
    return query.replace("?", "%s")
