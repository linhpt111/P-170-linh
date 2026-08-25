"""Read-only lookups that answer questions about a workspace, not a single report.

The saved-report tools only see one frozen report snapshot, so questions like
"what is in this folder" or "have I saved a PDF yet" had no tool to serve them.
These helpers read the same tables the UI reads and return short, PII-safe text.
"""

from __future__ import annotations

import json

from src.agents.persistence import agent_repository


def _fmt(value: object) -> str:
    return f"{value:,}" if isinstance(value, int) else str(value)


def describe_workspace(workspace_id: str, user_id: str | None = None) -> str:
    summary = agent_repository.get_workspace_summary(workspace_id, user_id=user_id)
    if summary is None:
        return "That workspace no longer exists."
    folders = agent_repository.list_folders(workspace_id, user_id=user_id)
    lines = [
        f"Workspace '{summary.name}': {_fmt(summary.report_count)} reports, "
        f"{_fmt(summary.source_count)} sources, {_fmt(summary.warning_count)} warnings, "
        f"{_fmt(summary.critical_count)} critical, {_fmt(summary.hitl_pending_count)} pending reviews.",
        f"Folders ({len(folders)}):",
    ]
    for folder in folders:
        lines.append(
            f"- {folder.name}: {folder.report_count} report(s), {folder.artifact_count} saved item(s)"
        )
    return "\n".join(lines)


def describe_folder(workspace_id: str, folder_name: str | None = None, user_id: str | None = None) -> str:
    folders = agent_repository.list_folders(workspace_id, user_id=user_id)
    if not folders:
        return "This workspace has no folders."
    folder = None
    if folder_name:
        wanted = folder_name.strip().casefold()
        folder = next((item for item in folders if item.name.casefold() == wanted), None)
        if folder is None:
            names = ", ".join(item.name for item in folders)
            return f"No folder named '{folder_name}'. Folders here: {names}."
    folder = folder or folders[0]

    reports = agent_repository.list_profile_reports(
        limit=100, user_id=user_id, workspace_id=workspace_id, folder_id=folder.id
    )
    artifacts = agent_repository.list_artifacts(
        workspace_id=workspace_id, folder_id=folder.id, user_id=user_id, limit=100
    )
    lines = [f"Folder '{folder.name}': {len(reports)} profiling report(s), {len(artifacts)} saved item(s)."]
    for report in reports[:20]:
        lines.append(
            f"- report: {report.source_name} ({_fmt(report.row_count)} rows x {report.column_count} cols, "
            f"{report.warning_count} warning(s), saved {report.created_at[:16]})"
        )
    for artifact in artifacts[:20]:
        kind = "PDF export" if artifact.kind == "pdf_report" else "statistical test"
        lines.append(f"- {kind}: {artifact.name} (saved {artifact.created_at[:16]})")
    if not reports and not artifacts:
        lines.append("- the folder is empty")
    return "\n".join(lines)


def describe_saved_tests(workspace_id: str, user_id: str | None = None) -> str:
    artifacts = agent_repository.list_artifacts(
        workspace_id=workspace_id, user_id=user_id, kind="statistical_test", limit=50
    )
    if not artifacts:
        return "No statistical test results have been saved in this workspace yet."
    lines = [f"{len(artifacts)} saved statistical test(s):"]
    for artifact in artifacts:
        detail = agent_repository.get_artifact(artifact.id)
        payload = (detail.payload if detail else None) or {}
        bits = [payload.get("test_type", "test")]
        if payload.get("columns"):
            bits.append(" / ".join(str(column) for column in payload["columns"]))
        if payload.get("statistic") is not None:
            bits.append(f"statistic={payload['statistic']}")
        if payload.get("p_value") is not None:
            bits.append(f"p={payload['p_value']}")
        if payload.get("significant") is not None:
            bits.append("significant" if payload["significant"] else "not significant")
        lines.append(f"- {artifact.name}: {', '.join(str(bit) for bit in bits)}")
    return "\n".join(lines)


def describe_exports(workspace_id: str, user_id: str | None = None) -> str:
    artifacts = agent_repository.list_artifacts(
        workspace_id=workspace_id, user_id=user_id, kind="pdf_report", limit=50
    )
    if not artifacts:
        return "No PDF exports have been saved in this workspace yet."
    lines = [f"{len(artifacts)} saved PDF export(s):"]
    for artifact in artifacts:
        size_kb = round((artifact.size or 0) / 1024, 1)
        lines.append(
            f"- {artifact.name} from {artifact.source_name or 'unknown source'} "
            f"({size_kb} KB, saved {artifact.created_at[:16]})"
        )
    return "\n".join(lines)


def summarise_test_result(result: object) -> str:
    """Compact one StatisticalTestResult into a line the model can quote."""
    data = result if isinstance(result, dict) else json.loads(getattr(result, "model_dump_json")())
    parts = [
        f"{data.get('test_type')} on {' / '.join(data.get('columns') or [])}",
        f"statistic={data.get('statistic')}",
        f"p_value={data.get('p_value')}",
        f"alpha={data.get('alpha')}",
        "significant" if data.get("significant") else "not significant",
        f"n={data.get('sample_size')}",
    ]
    if data.get("groups"):
        parts.append("groups=" + ", ".join(f"{k}:{v}" for k, v in data["groups"].items()))
    line = "; ".join(str(part) for part in parts)
    interpretation = data.get("interpretation")
    return f"{line}\n{interpretation}" if interpretation else line
