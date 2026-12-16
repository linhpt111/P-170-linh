"""The assistant's hosted models (/api/v1/ai): a streaming proxy.

The assistant runs in the browser. Open models run there too (WebLLM) or on
the analyst's machine (Ollama); hosted models are reached through this proxy so
API keys can live on the server and the browser needs no CORS exceptions. Every
provider here speaks the OpenAI chat-completions protocol, so one relay serves
them all. The proxy forwards messages as they are: the browser sends table
structure, never table rows.

The browser receives Server-Sent Events: `{"delta": "..."}` per piece of text,
then `{"done": true}`, or `{"error": "..."}` if the model fails mid-answer.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Literal

import httpx
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from src.config import get_settings

router = APIRouter(tags=["ai"])

# The longest answer a model may give; the browser uses the same limit for open models.
MAX_ANSWER_TOKENS = 1024

PROVIDERS = {
    "openai": {"label": "OpenAI", "base_url": "https://api.openai.com/v1", "models": ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"]},
    "anthropic": {"label": "Anthropic", "base_url": "https://api.anthropic.com/v1", "models": ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5"]},
    "groq": {"label": "Groq", "base_url": "https://api.groq.com/openai/v1", "models": ["llama-3.3-70b-versatile", "qwen/qwen3-32b"]},
    "deepseek": {"label": "DeepSeek", "base_url": "https://api.deepseek.com/v1", "models": ["deepseek-chat"]},
    "custom": {"label": "OpenAI-compatible", "base_url": "", "models": []},
}


class ChatMessage(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str = Field(..., max_length=60_000)


class ChatRequest(BaseModel):
    provider: Literal["openai", "anthropic", "groq", "deepseek", "custom"]
    model: str | None = Field(default=None, max_length=128)
    api_key: str | None = Field(default=None, max_length=512)
    base_url: str | None = Field(default=None, max_length=512)
    messages: list[ChatMessage] = Field(..., min_length=1, max_length=60)
    # 0 for the answer itself; the assistant asks for a few more answers above 0 when it
    # chooses among several by their results (self-consistency).
    temperature: float = Field(default=0, ge=0, le=1.5)


def _server_key(provider: str) -> str:
    settings = get_settings()
    return {
        "openai": settings.openai_api_key,
        "anthropic": settings.anthropic_api_key,
        "groq": settings.groq_api_key,
        "deepseek": settings.deepseek_api_key,
    }.get(provider, "")


def _base_url(provider: str, requested: str | None) -> str:
    settings = get_settings()
    if provider == "custom":
        if not settings.allow_custom_llm_endpoints:
            raise HTTPException(
                status_code=403,
                detail="Custom model endpoints are turned off on this server (ALLOW_CUSTOM_LLM_ENDPOINTS).",
            )
        if not requested or not requested.startswith(("http://", "https://")):
            raise HTTPException(status_code=422, detail="Give the custom endpoint's base URL, e.g. https://host/v1.")
        return requested.rstrip("/")
    if provider == "openai" and settings.openai_base_url:
        return settings.openai_base_url.rstrip("/")
    if provider == "deepseek" and settings.deepseek_base_url:
        return settings.deepseek_base_url.rstrip("/")
    return PROVIDERS[provider]["base_url"]


@router.get("/ai/providers")
async def providers() -> dict:
    """The hosted providers, whether the server holds a key for each, and their usual models."""
    return {
        "providers": [
            {
                "id": provider_id,
                "label": info["label"],
                "configured": bool(_server_key(provider_id)),
                "default_model": info["models"][0] if info["models"] else "",
                "models": info["models"],
            }
            for provider_id, info in PROVIDERS.items()
        ]
    }


def _event(payload: dict) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _upstream_error(status: int, body: bytes) -> str:
    try:
        data = json.loads(body)
        error = data.get("error", data)
        message = error.get("message") if isinstance(error, dict) else str(error)
    except (ValueError, AttributeError):
        message = body.decode("utf-8", "replace")[:300]
    if status == 401:
        return f"The model provider rejected the API key ({message or 'unauthorised'})."
    return f"The model provider answered {status}: {message or 'no detail'}"


@router.post("/ai/chat")
async def chat(request: ChatRequest) -> StreamingResponse:
    key = request.api_key or _server_key(request.provider)
    if not key and request.provider != "custom":
        label = PROVIDERS[request.provider]["label"]
        raise HTTPException(
            status_code=400,
            detail=f"No API key for {label}. Add one in Settings → AI, or pick an open model (WebLLM or Ollama).",
        )
    model = request.model or (PROVIDERS[request.provider]["models"] or [""])[0]
    if not model:
        raise HTTPException(status_code=422, detail="Name the model to use.")
    url = f"{_base_url(request.provider, request.base_url)}/chat/completions"
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = f"Bearer {key}"
    payload = {
        "model": model,
        "messages": [message.model_dump() for message in request.messages],
        "stream": True,
        "temperature": request.temperature,
        # An answer is a few short queries; a model caught in a loop stops here
        # instead of generating for minutes.
        "max_tokens": MAX_ANSWER_TOKENS,
    }

    client = httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=15.0))
    try:
        upstream = await client.send(client.build_request("POST", url, headers=headers, json=payload), stream=True)
    except httpx.HTTPError as error:
        await client.aclose()
        raise HTTPException(status_code=502, detail=f"Could not reach the model provider: {error}") from error
    if upstream.status_code >= 400:
        body = await upstream.aread()
        await upstream.aclose()
        await client.aclose()
        raise HTTPException(status_code=400 if upstream.status_code != 401 else 401, detail=_upstream_error(upstream.status_code, body))

    async def relay() -> AsyncIterator[str]:
        try:
            async for line in upstream.aiter_lines():
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    break
                try:
                    chunk = json.loads(data)
                except ValueError:
                    continue
                if chunk.get("error"):
                    yield _event({"error": str(chunk["error"].get("message", chunk["error"]))})
                    return
                for choice in chunk.get("choices") or []:
                    piece = (choice.get("delta") or {}).get("content")
                    if piece:
                        yield _event({"delta": piece})
            yield _event({"done": True})
        except httpx.HTTPError as error:
            yield _event({"error": f"The model stopped answering: {error}"})
        finally:
            await upstream.aclose()
            await client.aclose()

    return StreamingResponse(relay(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})
