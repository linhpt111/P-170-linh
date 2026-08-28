"""Submit .ai-log/session.jsonl to the configured Phoenix Agent log server."""

from __future__ import annotations

import argparse
import json
import socket
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any


def load_env(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for raw_line in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def read_jsonl(path: Path) -> tuple[list[dict[str, Any]], int]:
    records: list[dict[str, Any]] = []
    skipped = 0
    with path.open("r", encoding="utf-8") as handle:
        for line_number, line in enumerate(handle, start=1):
            line = line.strip()
            if not line:
                continue
            try:
                item = json.loads(line)
            except json.JSONDecodeError as exc:
                skipped += 1
                print(f"Skipping invalid JSONL line {line_number}: {exc}", file=sys.stderr)
                continue
            if not isinstance(item, dict):
                skipped += 1
                print(f"Skipping invalid JSONL line {line_number}: expected object", file=sys.stderr)
                continue
            records.append(item)
    return records, skipped


def post_json(server: str, api_key: str, payload: dict[str, Any], timeout: int) -> tuple[int, str]:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        server,
        data=body,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            text = response.read().decode("utf-8", errors="replace")
            return response.status, text
    except urllib.error.HTTPError as exc:
        text = exc.read().decode("utf-8", errors="replace")
        return exc.code, text
    except (TimeoutError, socket.timeout) as exc:
        raise SystemExit(f"Timed out calling {server}") from exc


def safe_preview(text: str, limit: int = 1000) -> str:
    return text[:limit].encode("ascii", errors="backslashreplace").decode("ascii")


def build_payload(records: list[dict[str, Any]], variant: str, log_path: Path) -> dict[str, Any]:
    first = records[0] if records else {}
    metadata = {
        "repo": first.get("repo"),
        "branch": first.get("branch"),
        "commit": first.get("commit"),
        "student": first.get("student"),
        "session_id": first.get("session_id"),
        "filename": log_path.name,
    }
    metadata = {key: value for key, value in metadata.items() if value}
    if variant == "records":
        return {**metadata, "records": records}
    if variant == "logs":
        return {**metadata, "logs": records}
    if variant == "events":
        return {**metadata, "events": records}
    if variant == "entries":
        return {**metadata, "entries": records}
    if variant == "jsonl":
        return {**metadata, "jsonl": "\n".join(json.dumps(r, ensure_ascii=False) for r in records)}
    if variant == "sessions":
        return {"sessions": [{"metadata": metadata, "events": records}]}
    raise ValueError(f"Unknown variant: {variant}")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--env", default=".env")
    parser.add_argument("--log", default=".ai-log/session.jsonl")
    parser.add_argument("--timeout", type=int, default=30)
    parser.add_argument("--batch-size", type=int, default=500)
    parser.add_argument("--limit", type=int, default=0, help="Send only the first N records for probing.")
    args = parser.parse_args()

    env = load_env(Path(args.env))
    server = env.get("AI_LOG_SERVER")
    api_key = env.get("AI_LOG_API_KEY")
    if not server or not api_key:
        raise SystemExit("Missing AI_LOG_SERVER or AI_LOG_API_KEY in .env")

    log_path = Path(args.log)
    records, skipped = read_jsonl(log_path)
    if args.limit:
        records = records[: args.limit]
    if not records:
        raise SystemExit(f"No records found in {log_path}")

    if len(records) > args.batch_size:
        accepted = 0
        duplicates = 0
        for start in range(0, len(records), args.batch_size):
            chunk = records[start : start + args.batch_size]
            payload = build_payload(chunk, "entries", log_path)
            status, text = post_json(server, api_key, payload, args.timeout)
            print(f"entries[{start + 1}:{start + len(chunk)}]: HTTP {status}")
            if text:
                print(safe_preview(text))
            if not 200 <= status < 300:
                return 1
            try:
                result = json.loads(text)
            except json.JSONDecodeError:
                result = {}
            accepted += int(result.get("accepted", 0) or 0)
            duplicates += int(result.get("duplicates", 0) or 0)
        print(f"Submitted {len(records)} records in batches.")
        print(f"Accepted: {accepted}; duplicates: {duplicates}.")
        if skipped:
            print(f"Skipped {skipped} invalid JSONL lines.")
        return 0

    for variant in ("entries", "records", "logs", "events", "jsonl", "sessions"):
        payload = build_payload(records, variant, log_path)
        status, text = post_json(server, api_key, payload, args.timeout)
        print(f"{variant}: HTTP {status}")
        if text:
            print(safe_preview(text))
        if 200 <= status < 300:
            print(f"Submitted {len(records)} records using variant '{variant}'.")
            if skipped:
                print(f"Skipped {skipped} invalid JSONL lines.")
            return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())
