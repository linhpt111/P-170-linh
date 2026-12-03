from functools import lru_cache
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # App
    app_name: str = "Data Workbench"
    app_env: Literal["development", "production", "test"] = "development"
    cors_origins: str = "http://localhost:3000,http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174"

    # LLM
    llm_provider: Literal["openai", "deepseek"] = "openai"
    openai_api_key: str = ""
    openai_base_url: str = ""
    model_name: str = "gpt-4o-mini"
    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com/v1"
    deepseek_model: str = "deepseek-chat"
    llm_temperature: float = Field(default=0.7, ge=0.0, le=2.0)

    # Database
    database_url: str = "sqlite:///./data/agent_state.db"
    app_data_path: str = "./data"

    # Encrypts saved source-database passwords. Without it the platform refuses to
    # store a password and asks for it on each use.
    connection_secret_key: str = ""

    # Data workspace (imported tables, SQL, notebooks, assistant).
    data_max_upload_mb: int = Field(default=200, ge=1, le=2048)
    data_memory_limit: str = "1GB"
    # Remote imports refuse hosts on private networks so a URL cannot reach the
    # server's own neighbours. Enable only on a single-user local install.
    data_allow_private_urls: bool = False
    # The assistant may call a local Ollama server or a custom OpenAI-compatible
    # address chosen in the UI. Off by default on shared deployments.
    data_allow_custom_llm_endpoints: bool = False
    ollama_base_url: str = "http://localhost:11434/v1"


@lru_cache
def get_settings() -> Settings:
    return Settings()
