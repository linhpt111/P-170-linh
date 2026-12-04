"""SQLAlchemy connection details for PostgreSQL sources."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any
from urllib.parse import quote_plus

from src.models.sources import DatabaseConnectionConfig
from src.sources.auth import build_auth_strategy


@dataclass(frozen=True)
class ConnectionDetails:
    url: str
    connect_args: dict[str, Any] = field(default_factory=dict)


def build_connection_details(config: DatabaseConnectionConfig) -> ConnectionDetails:
    auth_result = build_auth_strategy(config.auth_type).build(config)
    host = quote_plus(config.host)
    user = quote_plus(auth_result.username or "")
    password = quote_plus(auth_result.password or "")
    database = quote_plus(config.database)
    url = f"postgresql+psycopg2://{user}:{password}@{host}:{config.port}/{database}"
    return ConnectionDetails(url=url, connect_args=auth_result.connect_args)
