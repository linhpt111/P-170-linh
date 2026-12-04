"""SQLAlchemy connection details for database sources (PostgreSQL, MySQL, MariaDB)."""

from __future__ import annotations

import ssl
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import quote_plus

from src.models.sources import DatabaseConnectionConfig
from src.sources.auth import build_auth_strategy

URL_SCHEMES = {
    "postgresql": "postgresql+psycopg2",
    "mysql": "mysql+pymysql",
    # The mariadb dialect refuses a server that is not MariaDB, which catches a
    # connection saved under the wrong type.
    "mariadb": "mariadb+pymysql",
}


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
    url = f"{URL_SCHEMES[config.type]}://{user}:{password}@{host}:{config.port}/{database}"
    connect_args = dict(auth_result.connect_args)
    if config.type == "postgresql":
        if config.ssl_mode and "sslmode" not in connect_args:
            connect_args["sslmode"] = config.ssl_mode
    else:
        url += "?charset=utf8mb4"
        tls = _mysql_tls(config)
        if tls is not None:
            connect_args["ssl"] = tls
    return ConnectionDetails(url=url, connect_args=connect_args)


def _mysql_tls(config: DatabaseConnectionConfig) -> dict[str, Any] | ssl.SSLContext | None:
    """PyMySQL's `ssl` argument for the PostgreSQL-style modes the form offers.

    require: encrypted, certificate not checked; verify-ca: checked against the
    given CA (or the system's); verify-full: also checks the host name.
    """
    mode = (config.ssl_mode or "").lower()
    ca = config.ssl_root_cert_path
    if mode in {"", "disable", "prefer", "allow"} and not ca:
        return None
    if mode == "require" and not ca:
        return {"verify_mode": "none"}
    if ca:
        return {"ca": ca, "check_hostname": mode == "verify-full"}
    context = ssl.create_default_context()
    context.check_hostname = mode == "verify-full"
    return context
