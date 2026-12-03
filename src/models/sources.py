"""Schemas for folders and saved database connections."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class Folder(BaseModel):
    id: str
    workspace_id: str
    name: str
    is_default: bool = False
    created_at: str
    updated_at: str


class FolderRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)


class DatabaseConnectionConfig(BaseModel):
    type: str = Field(..., pattern="^(sql_server|postgresql)$", description="Database type")
    host: str = Field(..., description="Database host or server")
    database: str = Field(
        default="",
        description="Database name; leave blank to use the login default database when supported",
    )
    username: str | None = Field(default=None, description="Database username")
    password: str | None = Field(default=None, description="Database password")
    port: int = Field(default=1433, ge=1, le=65535, description="Database port")
    driver: str | None = Field(default=None, description="Optional SQL Server ODBC driver")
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
    ssl_mode: str | None = Field(default=None, description="PostgreSQL SSL mode")
    ssl_cert_path: str | None = Field(default=None, description="Client certificate path")
    ssl_key_path: str | None = Field(default=None, description="Client private key path")
    ssl_root_cert_path: str | None = Field(default=None, description="Root CA certificate path")
    encrypt: bool = Field(default=True, description="SQL Server encryption flag")
    trust_server_certificate: bool = Field(default=False, description="SQL Server TrustServerCertificate flag")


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
