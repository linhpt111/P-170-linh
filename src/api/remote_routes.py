"""Remote files (/api/v1/remote/fetch): the server downloads, the browser loads.

The analyst's tables live in the browser, but fetching a public dataset from
there runs into CORS and gives no size guard. So the server downloads it with
the checks in `src.sources.remote` (public addresses only, size cap, timeout)
and streams the bytes back; nothing is kept on the server.
"""

import asyncio
import json
import tempfile
from pathlib import Path
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask

from src.sources import remote

router = APIRouter(tags=["remote"])

SUPPORTED = (".csv", ".tsv", ".txt", ".csv.gz", ".tsv.gz", ".json", ".jsonl", ".ndjson", ".json.gz", ".jsonl.gz", ".parquet", ".xlsx")


class RemoteFetchRequest(BaseModel):
    provider: Literal["url", "s3", "gcs", "huggingface", "google_sheets"]
    url: str = Field(default="", max_length=2048)
    dataset: str = Field(default="", max_length=256, description="HuggingFace dataset id, e.g. org/name")
    config: str | None = Field(default=None, max_length=128)
    split: str | None = Field(default=None, max_length=128)
    name: str | None = Field(default=None, max_length=128)


@router.post("/remote/fetch")
async def fetch_remote(request: RemoteFetchRequest) -> FileResponse:
    try:
        resolved = await asyncio.to_thread(
            remote.resolve, request.provider, url=request.url, dataset=request.dataset, config=request.config, split=request.split
        )
    except remote.RemoteImportError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    extension = remote.infer_extension(resolved)
    display = request.name.strip() if request.name and request.name.strip() else resolved.filename
    if not display.lower().endswith(SUPPORTED):
        display = f"{display}{extension}"

    directory = Path(tempfile.mkdtemp(prefix="vdagent-fetch-"))
    target = directory / f"download{extension}"

    def cleanup() -> None:
        target.unlink(missing_ok=True)
        directory.rmdir()

    try:
        await asyncio.to_thread(remote.download, resolved, target)
    except remote.RemoteImportError as error:
        cleanup()
        raise HTTPException(status_code=400, detail=str(error)) from error
    except Exception:
        cleanup()
        raise
    headers = {
        "X-File-Name": quote(display),
        "X-Source-Label": quote(resolved.label),
        "X-Source-Meta": quote(json.dumps(resolved.meta)),
        "Access-Control-Expose-Headers": "X-File-Name, X-Source-Label, X-Source-Meta",
    }
    return FileResponse(target, media_type="application/octet-stream", headers=headers, background=BackgroundTask(cleanup))
