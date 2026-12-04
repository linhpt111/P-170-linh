from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # App
    app_name: str = "VDAgent"
    app_env: Literal["development", "production", "test"] = "development"
    cors_origins: str = "http://localhost:3000,http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174"

    # Hosted models the assistant can reach through /ai/chat. A key here is used
    # when the browser sends none; open models (WebLLM, Ollama) need no key.
    openai_api_key: str = ""
    openai_base_url: str = ""
    anthropic_api_key: str = ""
    groq_api_key: str = ""
    deepseek_api_key: str = ""
    deepseek_base_url: str = "https://api.deepseek.com/v1"
    # Lets the browser name its own OpenAI-compatible endpoint. Off by default on
    # shared deployments, since the server would call any address it is given.
    allow_custom_llm_endpoints: bool = False

    # Database
    database_url: str = "sqlite:///./data/agent_state.db"
    app_data_path: str = "./data"

    # Encrypts saved source-database passwords. Without it the platform refuses to
    # store a password and asks for it on each use.
    connection_secret_key: str = ""

    # Remote files are fetched for the browser only from public addresses, so a
    # URL cannot reach the server's own neighbours. Enable only on a single-user
    # local install.
    data_allow_private_urls: bool = False


@lru_cache
def get_settings() -> Settings:
    return Settings()
