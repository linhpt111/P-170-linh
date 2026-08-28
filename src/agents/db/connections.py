"""Saved source-database connections.

One slice of AgentRepository; mixed into it in persistence.py. Passwords are only
ever written as ciphertext produced by src.services.secrets, and the plaintext
never leaves this module except through `resolve_secret`.
"""

from __future__ import annotations

import sqlite3
from datetime import UTC, datetime
from uuid import uuid4

from src.models.schemas import DatabaseConnectionConfig, SavedConnection
from src.services.secrets import decrypt_secret, encrypt_secret, secrets_available


class ConnectionsMixin:
    def list_saved_connections(self, user_id: str, limit: int = 100) -> list[SavedConnection]:
        with self._read() as connection:
            rows = connection.execute(
                """
                SELECT * FROM saved_connections
                WHERE user_id = ?
                ORDER BY updated_at DESC
                LIMIT ?
                """,
                (user_id, limit),
            ).fetchall()
        return [_connection_from_row(row) for row in rows]

    def get_saved_connection(self, connection_id: str, user_id: str | None = None) -> SavedConnection | None:
        with self._read() as connection:
            row = connection.execute(
                "SELECT * FROM saved_connections WHERE id = ?",
                (connection_id,),
            ).fetchone()
        if row is None:
            return None
        if user_id is not None and row["user_id"] != user_id:
            return None
        return _connection_from_row(row)

    def save_connection(
        self,
        user_id: str,
        name: str,
        connector_id: str,
        config: DatabaseConnectionConfig,
        save_password: bool = False,
        connection_id: str | None = None,
    ) -> SavedConnection:
        now = datetime.now(UTC).isoformat()
        record_id = connection_id or f"conn_{uuid4().hex}"
        secret = None
        if save_password and config.password:
            # Refuses rather than storing plaintext when no key is configured.
            secret = encrypt_secret(config.password)
        elif save_password and config.access_token:
            secret = encrypt_secret(config.access_token)

        existing = self.get_saved_connection(record_id) if connection_id else None
        if existing is not None and secret is None and existing.has_secret:
            secret = self._read_secret(record_id)

        with self._write() as connection:
            connection.execute(
                """
                INSERT INTO saved_connections (
                    id, user_id, name, connector_id, type, host, port, database_name,
                    username, auth_type, driver, ssl_mode, aws_region, secret_cipher,
                    last_tested_at, last_test_status, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    connector_id = excluded.connector_id,
                    type = excluded.type,
                    host = excluded.host,
                    port = excluded.port,
                    database_name = excluded.database_name,
                    username = excluded.username,
                    auth_type = excluded.auth_type,
                    driver = excluded.driver,
                    ssl_mode = excluded.ssl_mode,
                    aws_region = excluded.aws_region,
                    secret_cipher = excluded.secret_cipher,
                    updated_at = excluded.updated_at
                """,
                (
                    record_id,
                    user_id,
                    name,
                    connector_id,
                    config.type,
                    config.host,
                    config.port,
                    config.database or "",
                    config.username,
                    config.auth_type,
                    config.driver,
                    config.ssl_mode,
                    config.aws_region,
                    secret,
                    existing.last_tested_at if existing else None,
                    existing.last_test_status if existing else None,
                    existing.created_at if existing else now,
                    now,
                ),
            )
        saved = self.get_saved_connection(record_id)
        assert saved is not None
        return saved

    def record_connection_test(self, connection_id: str, status: str) -> None:
        with self._write() as connection:
            connection.execute(
                "UPDATE saved_connections SET last_tested_at = ?, last_test_status = ? WHERE id = ?",
                (datetime.now(UTC).isoformat(), status[:200], connection_id),
            )

    def delete_saved_connection(self, connection_id: str, user_id: str) -> bool:
        with self._write() as connection:
            cursor = connection.execute(
                "DELETE FROM saved_connections WHERE id = ? AND user_id = ?",
                (connection_id, user_id),
            )
            return bool(cursor.rowcount)

    def resolve_connection_config(
        self,
        connection_id: str,
        user_id: str,
        password: str | None = None,
        access_token: str | None = None,
    ) -> DatabaseConnectionConfig | None:
        """Rebuild a usable config, filling the secret from storage or the caller."""
        saved = self.get_saved_connection(connection_id, user_id)
        if saved is None:
            return None
        stored_secret = self._read_secret(connection_id) if saved.has_secret else None
        uses_token = saved.auth_type in {"azure_ad_token", "gcp_service_account"}
        return DatabaseConnectionConfig(
            type=saved.type,
            host=saved.host,
            database=saved.database,
            username=saved.username,
            password=(password or (None if uses_token else stored_secret)),
            port=saved.port,
            driver=saved.driver,
            auth_type=saved.auth_type,
            access_token=(access_token or (stored_secret if uses_token else None)),
            aws_region=saved.aws_region,
            ssl_mode=saved.ssl_mode,
        )

    def _read_secret(self, connection_id: str) -> str | None:
        if not secrets_available():
            return None
        with self._read() as connection:
            row = connection.execute(
                "SELECT secret_cipher FROM saved_connections WHERE id = ?",
                (connection_id,),
            ).fetchone()
        return decrypt_secret(row["secret_cipher"]) if row else None


def _connection_from_row(row: sqlite3.Row) -> SavedConnection:
    return SavedConnection(
        id=row["id"],
        user_id=row["user_id"],
        name=row["name"],
        connector_id=row["connector_id"] or "",
        type=row["type"],
        host=row["host"],
        port=row["port"],
        database=row["database_name"] or "",
        username=row["username"],
        auth_type=row["auth_type"] or "username_password",
        driver=row["driver"],
        ssl_mode=row["ssl_mode"],
        aws_region=row["aws_region"],
        has_secret=bool(row["secret_cipher"]),
        last_tested_at=row["last_tested_at"],
        last_test_status=row["last_test_status"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )
