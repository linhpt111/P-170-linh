from langchain_openai import ChatOpenAI

from src.config import get_settings


def get_llm() -> ChatOpenAI:
    settings = get_settings()
    if settings.llm_provider == "deepseek":
        api_key = settings.deepseek_api_key
        base_url = settings.deepseek_base_url
        model = settings.deepseek_model
    else:
        api_key = settings.openai_api_key
        base_url = settings.openai_base_url or None
        model = settings.model_name

    return ChatOpenAI(
        model=model,
        api_key=api_key,
        base_url=base_url,
        temperature=settings.llm_temperature,
        default_headers={
            "HTTP-Referer": "http://localhost:5173",
            "X-Title": "Profiling Agent Platform",
        },
    )
