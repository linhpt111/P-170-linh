"""Fetch public datasets from the web into a workspace's staging directory.

Providers differ only in how a reference becomes an HTTPS address: an S3 or GCS
object URL, a Google Sheet's CSV export, the Parquet files HuggingFace publishes
for a dataset. After that every provider takes the same guarded download:

* only http(s), and only hosts that resolve to public addresses, so a URL cannot
  be used to reach services on the server's own network (re-checked on every
  redirect);
* a size cap and a timeout, enforced while streaming.
"""

from __future__ import annotations

import ipaddress
import json
import re
import socket
from dataclasses import dataclass
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, quote, urljoin, urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener

from src.config import get_settings

MAX_DOWNLOAD_BYTES = 300 * 1024 * 1024
DOWNLOAD_TIMEOUT_SECONDS = 60
MAX_REDIRECTS = 5
USER_AGENT = "profiling-agent-datawork/1.0"
SUPPORTED_EXTENSIONS = (".csv", ".tsv", ".txt", ".json", ".jsonl", ".ndjson", ".parquet", ".xlsx")


class RemoteImportError(ValueError):
    """A reference that cannot be fetched; the message is shown to the analyst."""


@dataclass
class RemoteFile:
    url: str
    filename: str
    label: str
    meta: dict


def resolve(provider: str, *, url: str = "", dataset: str = "", config: str | None = None, split: str | None = None) -> RemoteFile:
    if provider == "huggingface":
        return _resolve_huggingface(dataset or url, config, split)
    if provider == "google_sheets":
        return _resolve_google_sheet(url)
    if provider == "s3":
        return _resolve_object_url(_s3_to_https(url), "s3")
    if provider == "gcs":
        return _resolve_object_url(_gcs_to_https(url), "gcs")
    return _resolve_object_url(url, "url")


def _resolve_object_url(url: str, provider: str) -> RemoteFile:
    url = url.strip()
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise RemoteImportError("Enter a full http(s) address to a CSV, JSON, Parquet or Excel file.")
    filename = Path(parsed.path).name or "download.csv"
    return RemoteFile(url=url, filename=filename, label=url, meta={"provider": provider, "url": url})


def _s3_to_https(url: str) -> str:
    value = url.strip()
    if value.startswith("s3://"):
        bucket, _, key = value[5:].partition("/")
        if not bucket or not key:
            raise RemoteImportError("An S3 address looks like s3://bucket/path/file.csv.")
        return f"https://{bucket}.s3.amazonaws.com/{quote(key)}"
    return value


def _gcs_to_https(url: str) -> str:
    value = url.strip()
    if value.startswith("gs://"):
        bucket, _, key = value[5:].partition("/")
        if not bucket or not key:
            raise RemoteImportError("A Cloud Storage address looks like gs://bucket/path/file.csv.")
        return f"https://storage.googleapis.com/{bucket}/{quote(key)}"
    return value


SHEET_ID = re.compile(r"/spreadsheets/d/(e/)?([A-Za-z0-9_-]+)")


def _resolve_google_sheet(url: str) -> RemoteFile:
    value = url.strip()
    match = SHEET_ID.search(value)
    if not match:
        raise RemoteImportError("Paste the link of a Google Sheet shared as 'Anyone with the link' or published to the web.")
    published, sheet_id = match.group(1), match.group(2)
    parsed = urlparse(value)
    gid = parse_qs(parsed.query).get("gid", [None])[0] or parse_qs(parsed.fragment).get("gid", [None])[0]
    if published:
        export = f"https://docs.google.com/spreadsheets/d/e/{sheet_id}/pub?output=csv"
    else:
        export = f"https://docs.google.com/spreadsheets/d/{sheet_id}/export?format=csv"
    if gid:
        export += f"&gid={quote(gid)}"
    return RemoteFile(
        url=export,
        filename=f"sheet_{sheet_id[:12]}.csv",
        label=value,
        meta={"provider": "google_sheets", "sheet_id": sheet_id, "gid": gid},
    )


HF_DATASET_URL = re.compile(r"huggingface\.co/datasets/([^/?#]+/[^/?#]+|[^/?#]+)")


def _resolve_huggingface(reference: str, config: str | None, split: str | None) -> RemoteFile:
    value = reference.strip()
    if value.startswith("http"):
        if "/resolve/" in value:
            return _resolve_object_url(value, "huggingface")
        match = HF_DATASET_URL.search(value)
        if not match:
            raise RemoteImportError("Use a dataset id such as 'org/name' or its huggingface.co/datasets link.")
        value = match.group(1)
    if not re.fullmatch(r"[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)?", value):
        raise RemoteImportError("Use a dataset id such as 'org/name'.")
    listing_url = f"https://datasets-server.huggingface.co/parquet?dataset={quote(value, safe='/')}"
    try:
        payload = json.loads(_fetch_bytes(listing_url, max_bytes=5 * 1024 * 1024))
    except HTTPError as error:
        raise RemoteImportError(f"HuggingFace has no Parquet export for '{value}' ({error.code}).") from error
    files = payload.get("parquet_files") or []
    if not files:
        raise RemoteImportError(f"HuggingFace lists no Parquet files for '{value}'. Private and gated datasets are not supported.")

    def score(item: dict) -> tuple:
        return (
            item.get("config") != config if config else item.get("config") != "default",
            item.get("split") != split if split else item.get("split") != "train",
        )

    chosen = sorted(files, key=score)[0]
    if config and chosen.get("config") != config:
        raise RemoteImportError(f"Config '{config}' was not found for '{value}'.")
    if split and chosen.get("split") != split:
        raise RemoteImportError(f"Split '{split}' was not found for '{value}'.")
    name = value.split("/")[-1]
    return RemoteFile(
        url=chosen["url"],
        filename=f"{name}_{chosen.get('split', 'data')}.parquet",
        label=f"{value} ({chosen.get('config')}/{chosen.get('split')})",
        meta={
            "provider": "huggingface",
            "dataset": value,
            "config": chosen.get("config"),
            "split": chosen.get("split"),
            "available": [{"config": item.get("config"), "split": item.get("split")} for item in files[:50]],
        },
    )


def download(remote: RemoteFile, target: Path, max_bytes: int = MAX_DOWNLOAD_BYTES) -> int:
    """Stream `remote` to `target`, enforcing the public-address and size rules."""
    response = _open(remote.url)
    written = 0
    try:
        declared = response.headers.get("Content-Length")
        if declared and declared.isdigit() and int(declared) > max_bytes:
            raise RemoteImportError(f"The file is larger than the {max_bytes // (1024 * 1024)} MB import limit.")
        with target.open("wb") as destination:
            while chunk := response.read(1024 * 1024):
                written += len(chunk)
                if written > max_bytes:
                    raise RemoteImportError(f"The file is larger than the {max_bytes // (1024 * 1024)} MB import limit.")
                destination.write(chunk)
    except Exception:
        target.unlink(missing_ok=True)
        raise
    finally:
        response.close()
    content_type = (response.headers.get("Content-Type") or "").lower()
    if "text/html" in content_type and target.suffix.lower() not in {".html"}:
        head = target.read_bytes()[:512].lower()
        if b"<html" in head or b"<!doctype" in head:
            target.unlink(missing_ok=True)
            raise RemoteImportError(
                "The address returned a web page, not a data file. Check that it is public and points at the file itself."
            )
    return written


def infer_extension(remote: RemoteFile, content_hint: str | None = None) -> str:
    name = remote.filename.lower()
    for suffix in (".csv.gz", ".tsv.gz", ".json.gz", ".jsonl.gz"):
        if name.endswith(suffix):
            return suffix
    for suffix in SUPPORTED_EXTENSIONS:
        if name.endswith(suffix):
            return suffix
    if content_hint:
        if "parquet" in content_hint:
            return ".parquet"
        if "json" in content_hint:
            return ".json"
    return ".csv"


def _fetch_bytes(url: str, max_bytes: int) -> bytes:
    response = _open(url)
    try:
        data = response.read(max_bytes + 1)
    finally:
        response.close()
    if len(data) > max_bytes:
        raise RemoteImportError("The response was larger than expected.")
    return data


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: D102
        return None


def _open(url: str):
    """Open `url`, following redirects by hand so every hop is address-checked."""
    opener = build_opener(_NoRedirect)
    current = url
    for _ in range(MAX_REDIRECTS + 1):
        _check_public(current)
        request = Request(current, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
        try:
            return opener.open(request, timeout=DOWNLOAD_TIMEOUT_SECONDS)
        except HTTPError as error:
            if error.code in {301, 302, 303, 307, 308} and error.headers.get("Location"):
                current = urljoin(current, error.headers["Location"])
                continue
            if error.code in {401, 403}:
                raise RemoteImportError(
                    f"Access denied ({error.code}). Only public files can be imported; check the sharing settings."
                ) from error
            if error.code == 404:
                raise RemoteImportError("Nothing was found at that address (404).") from error
            raise
        except URLError as error:
            raise RemoteImportError(f"Could not reach {urlparse(current).netloc}: {error.reason}") from error
    raise RemoteImportError("The address redirected too many times.")


def _check_public(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise RemoteImportError("Only http(s) addresses can be imported.")
    if get_settings().data_allow_private_urls:
        return
    try:
        infos = socket.getaddrinfo(parsed.hostname, parsed.port or (443 if parsed.scheme == "https" else 80))
    except socket.gaierror as error:
        raise RemoteImportError(f"Could not resolve {parsed.hostname}.") from error
    for info in infos:
        address = ipaddress.ip_address(info[4][0])
        if not address.is_global:
            raise RemoteImportError(
                f"{parsed.hostname} points at a private or local address, which cannot be imported from."
            )
