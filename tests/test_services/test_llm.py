from types import SimpleNamespace

from src.services import llm


class _FakeChatOpenAI:
    def __init__(self, **kwargs):
        self.kwargs = kwargs


def test_get_llm_uses_deepseek_openai_compatible_settings(monkeypatch):
    settings = SimpleNamespace(
        llm_provider="deepseek",
        openai_api_key="unused",
        openai_base_url="",
        model_name="gpt-4o-mini",
        deepseek_api_key="deepseek-key",
        deepseek_base_url="https://api.deepseek.com/v1",
        deepseek_model="deepseek-chat",
        llm_temperature=0.2,
    )
    monkeypatch.setattr(llm, "ChatOpenAI", _FakeChatOpenAI)
    monkeypatch.setattr(llm, "get_settings", lambda: settings)

    client = llm.get_llm()

    assert client.kwargs["model"] == "deepseek-chat"
    assert client.kwargs["api_key"] == "deepseek-key"
    assert client.kwargs["base_url"] == "https://api.deepseek.com/v1"
