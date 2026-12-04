"""Azure AD access-token authentication: for Azure Database for PostgreSQL,
the token is used as the password."""

from __future__ import annotations

import os

from src.models.sources import DatabaseConnectionConfig
from src.sources.auth.base import AuthResult, require_username


class AzureADTokenAuth:
    def build(self, config: DatabaseConnectionConfig) -> AuthResult:
        token = config.access_token or os.getenv("AZURE_DB_ACCESS_TOKEN")
        if not token:
            raise ValueError(
                "Azure AD token auth requires `access_token` or AZURE_DB_ACCESS_TOKEN."
            )

        return AuthResult(username=require_username(config), password=token)

