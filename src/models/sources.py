"""Schemas for saved database connections (PostgreSQL, MySQL, MariaDB)."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field, model_validator

DATABASE_TYPES = ("postgresql", "mysql", "mariadb")
DEFAULT_PORTS = {"postgresql": 5432, "mysql": 3306, "mariadb": 3306}


class DatabaseConnectionConfig(BaseModel):
    type: str = Field(
        default="postgresql",
        pattern="^(postgresql|mysql|mariadb)$",
        description="Database type: postgresql, mysql or mariadb",
    )
    host: str = Field(..., description="Database host or server")
    database: str = Field(
        default="",
        description="Database name; leave blank to use the login default database when supported",
    )
    username: str | None = Field(default=None, description="Database username")
    password: str | None = Field(default=None, description="Database password")
    port: int = Field(default=5432, ge=1, le=65535, description="Database port")
    auth_type: str = Field(
        default="username_password",
        pattern="^(username_password|azure_ad_token|aws_iam|gcp_service_account|client_certificate)$",
        description="Database authentication strategy",
    )
    access_token: str | None = Field(default=None, description="Pre-generated cloud access token")
    aws_region: str | None = Field(default=None, description="AWS region for IAM database auth")
    gcp_service_account_file: str | None = Field(
        default=None,
        description="Path to GCP service account JSON for Cloud SQL IAM auth",
    )
    ssl_mode: str | None = Field(
        default=None,
        description="TLS mode: disable, require, verify-ca or verify-full (PostgreSQL also takes its other sslmode values)",
    )
    ssl_cert_path: str | None = Field(default=None, description="Client certificate path")
    ssl_key_path: str | None = Field(default=None, description="Client private key path")
    ssl_root_cert_path: str | None = Field(default=None, description="Root CA certificate path")

    @model_validator(mode="after")
    def _per_type_defaults(self) -> DatabaseConnectionConfig:
        # The port follows the type unless one was given.
        if "port" not in self.model_fields_set:
            self.port = DEFAULT_PORTS[self.type]
        # Cloud token and certificate sign-in are wired for PostgreSQL only.
        if self.type != "postgresql" and self.auth_type != "username_password":
            raise ValueError("MySQL and MariaDB connections sign in with a username and password.")
        return self


class DatabaseConnectionStatus(BaseModel):
    status: str
    database_type: str
    database: str


class DatabaseTableInfo(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    schema_name: str = Field(..., alias="schema", description="Schema name")
    table: str = Field(..., description="Table name")


class DatabaseTablesResult(BaseModel):
    source_type: str
    database: str
    tables: list[DatabaseTableInfo] = Field(default_factory=list)


class SavedConnectionCreateRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)
    connector_id: str = Field(default="", max_length=64)
    connection: DatabaseConnectionConfig
    save_password: bool = Field(default=False, description="Store the secret encrypted at rest")
    user_id: str = Field(default="anonymous", max_length=128)


class SavedConnection(BaseModel):
    id: str
    user_id: str
    name: str
    connector_id: str = ""
    type: str
    host: str
    port: int
    database: str = ""
    username: str | None = None
    auth_type: str = "username_password"
    driver: str | None = None
    ssl_mode: str | None = None
    aws_region: str | None = None
    has_secret: bool = Field(default=False, description="Whether a password is stored for reuse")
    last_tested_at: str | None = None
    last_test_status: str | None = None
    created_at: str
    updated_at: str


class SavedConnectionUseRequest(BaseModel):
    password: str | None = Field(default=None, description="Supply when the secret was not stored")
    access_token: str | None = None


class DatabaseExtractRequest(SavedConnectionUseRequest):
    """Copy a table (or a query's result) out of a source, as CSV for the browser."""

    schema_name: str | None = None
    table_name: str | None = None
    query: str | None = Field(default=None, max_length=50_000)
    limit: int = Field(default=100_000, ge=1, le=1_000_000)
    name: str | None = Field(default=None, max_length=128)


class DatabaseQueryRequest(SavedConnectionUseRequest):
    """Run one read-only query on a source and return its first rows."""

    sql: str = Field(..., min_length=1, max_length=100_000)
    limit: int = Field(default=1000, ge=1, le=10_000)
