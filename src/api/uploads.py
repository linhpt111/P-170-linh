"""Bounded and archive-safe upload helpers used by HTTP routes."""

from __future__ import annotations

from pathlib import Path
from zipfile import BadZipFile, ZipFile

from fastapi import HTTPException, UploadFile

UPLOAD_CHUNK_BYTES = 1024 * 1024
MAX_CSV_BYTES = 25 * 1024 * 1024
MAX_EXCEL_BYTES = 25 * 1024 * 1024
MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
MAX_ARCHIVE_ENTRIES = 5_000
MAX_ARCHIVE_UNCOMPRESSED_BYTES = 100 * 1024 * 1024
MAX_ARCHIVE_COMPRESSION_RATIO = 100


async def save_upload_limited(upload: UploadFile, target: Path, max_bytes: int) -> int:
    """Stream an upload to disk and stop before exceeding the endpoint limit."""
    declared_size = getattr(upload, "size", None)
    if declared_size is not None and declared_size > max_bytes:
        raise HTTPException(status_code=413, detail=_size_message(max_bytes))

    written = 0
    try:
        with target.open("wb") as destination:
            while chunk := await upload.read(UPLOAD_CHUNK_BYTES):
                written += len(chunk)
                if written > max_bytes:
                    raise HTTPException(status_code=413, detail=_size_message(max_bytes))
                destination.write(chunk)
    except Exception:
        target.unlink(missing_ok=True)
        raise
    finally:
        await upload.close()
    return written


def validate_zip_archive(path: Path, *, kind: str) -> None:
    """Reject malformed archives and common ZIP bomb shapes before parsing them."""
    try:
        with ZipFile(path) as archive:
            entries = archive.infolist()
    except BadZipFile as exc:
        raise HTTPException(status_code=400, detail=f"The uploaded {kind} file is not a valid ZIP archive.") from exc

    if len(entries) > MAX_ARCHIVE_ENTRIES:
        raise HTTPException(status_code=413, detail=f"The uploaded {kind} archive contains too many files.")

    uncompressed_size = sum(entry.file_size for entry in entries)
    if uncompressed_size > MAX_ARCHIVE_UNCOMPRESSED_BYTES:
        raise HTTPException(status_code=413, detail=f"The uploaded {kind} archive expands beyond the allowed size.")

    for entry in entries:
        if entry.file_size and entry.compress_size == 0:
            raise HTTPException(status_code=413, detail=f"The uploaded {kind} archive has an unsafe compression ratio.")
        if entry.compress_size and entry.file_size / entry.compress_size > MAX_ARCHIVE_COMPRESSION_RATIO:
            raise HTTPException(status_code=413, detail=f"The uploaded {kind} archive has an unsafe compression ratio.")


def _size_message(max_bytes: int) -> str:
    return f"Upload exceeds the {max_bytes // (1024 * 1024)} MB limit."
