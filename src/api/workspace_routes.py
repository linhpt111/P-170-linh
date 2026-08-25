"""Workspaces, folders and saved artifacts.

Split out of the 1,400-line routes.py; mounted there by include_router.
"""

import json
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse

from src.agents.persistence import DEFAULT_WORKSPACE_ID, agent_repository
from src.agents.pii import mask_text
from src.models.schemas import (
    FolderAssignRequest,
    ProfileReportSummary,
    ReportPdfExportRequest,
    StatisticalTestSaveRequest,
    Workspace,
    WorkspaceArtifact,
    WorkspaceArtifactDetail,
    WorkspaceAssignRequest,
    WorkspaceCreateRequest,
    WorkspaceDetail,
    WorkspaceFolder,
    WorkspaceFolderCreateRequest,
    WorkspaceFolderUpdateRequest,
    WorkspaceSummary,
    WorkspaceUpdateRequest,
)
from src.reporting import build_report_pdf

router = APIRouter()


@router.get("/workspaces", response_model=list[WorkspaceSummary])
async def list_workspaces(
    user_id: str | None = Query(default=None, min_length=1, max_length=128),
) -> list[WorkspaceSummary]:
    """List project-cluster workspaces with their profiling activity counters."""
    return agent_repository.list_workspaces(user_id=user_id)


@router.get("/workspaces/{workspace_id}", response_model=WorkspaceDetail)
async def get_workspace_detail(
    workspace_id: str,
    user_id: str | None = Query(default=None, min_length=1, max_length=128),
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> WorkspaceDetail:
    """Return one workspace together with the profile reports it holds."""
    summary = agent_repository.get_workspace_summary(workspace_id, user_id=user_id)
    if summary is None:
        raise HTTPException(status_code=404, detail="Workspace not found.")
    reports = agent_repository.list_profile_reports(
        limit=limit,
        offset=offset,
        user_id=user_id,
        workspace_id=workspace_id,
    )
    return WorkspaceDetail(
        **summary.model_dump(),
        folders=agent_repository.list_folders(workspace_id, user_id=user_id),
        reports=reports,
        artifacts=agent_repository.list_artifacts(
            workspace_id=workspace_id,
            user_id=user_id,
            limit=limit,
        ),
    )


@router.post("/workspaces", response_model=Workspace)
async def create_workspace(request: WorkspaceCreateRequest) -> Workspace:
    """Create one project-cluster workspace with its default folder."""
    from datetime import UTC, datetime
    from uuid import uuid4

    now = datetime.now(UTC).isoformat()
    workspace = agent_repository.save_workspace(Workspace(
        id=f"ws_{uuid4().hex[:12]}",
        name=mask_text(request.name),
        description=mask_text(request.description),
        color=request.color,
        is_default=False,
        created_at=now,
        updated_at=now,
    ))
    agent_repository.ensure_default_folder(workspace.id)
    return workspace


@router.get("/workspaces/{workspace_id}/folders", response_model=list[WorkspaceFolder])
async def list_workspace_folders(
    workspace_id: str,
    user_id: str | None = Query(default=None, min_length=1, max_length=128),
) -> list[WorkspaceFolder]:
    """List the folders inside one workspace with their item counts."""
    if agent_repository.get_workspace(workspace_id) is None:
        raise HTTPException(status_code=404, detail="Workspace not found.")
    return agent_repository.list_folders(workspace_id, user_id=user_id)


@router.post("/workspaces/{workspace_id}/folders", response_model=WorkspaceFolder)
async def create_workspace_folder(
    workspace_id: str,
    request: WorkspaceFolderCreateRequest,
) -> WorkspaceFolder:
    """Create one folder inside a workspace."""
    from datetime import UTC, datetime
    from uuid import uuid4

    if agent_repository.get_workspace(workspace_id) is None:
        raise HTTPException(status_code=404, detail="Workspace not found.")
    name = mask_text(request.name)
    existing_names = {folder.name.casefold() for folder in agent_repository.list_folders(workspace_id)}
    if name.casefold() in existing_names:
        raise HTTPException(status_code=409, detail=f'A folder named "{name}" already exists in this workspace.')
    now = datetime.now(UTC).isoformat()
    return agent_repository.save_folder(WorkspaceFolder(
        id=f"fld_{uuid4().hex[:12]}",
        workspace_id=workspace_id,
        name=name,
        is_default=False,
        created_at=now,
        updated_at=now,
    ))


@router.put("/folders/{folder_id}", response_model=WorkspaceFolder)
async def update_workspace_folder(
    folder_id: str,
    request: WorkspaceFolderUpdateRequest,
) -> WorkspaceFolder:
    """Rename one folder. The default folder keeps its system name."""
    from datetime import UTC, datetime

    existing = agent_repository.get_folder(folder_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Folder not found.")
    if existing.is_default:
        raise HTTPException(status_code=400, detail="The default folder cannot be renamed.")
    existing.name = mask_text(request.name)
    existing.updated_at = datetime.now(UTC).isoformat()
    return agent_repository.save_folder(existing)


@router.delete("/folders/{folder_id}")
async def delete_workspace_folder(folder_id: str) -> dict[str, str]:
    """Delete one folder and move its contents into the workspace's default folder."""
    existing = agent_repository.get_folder(folder_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Folder not found.")
    if existing.is_default:
        raise HTTPException(status_code=400, detail="The default folder cannot be deleted.")
    agent_repository.delete_folder(folder_id)
    return {"status": "deleted", "folder_id": folder_id}


@router.put("/profile/reports/{run_id}/folder", response_model=ProfileReportSummary)
async def assign_report_folder(run_id: str, request: FolderAssignRequest) -> ProfileReportSummary:
    """File one profile report into a folder."""
    if agent_repository.get_folder(request.folder_id) is None:
        raise HTTPException(status_code=404, detail="Folder not found.")
    if not agent_repository.assign_report_folder(run_id, request.folder_id):
        raise HTTPException(status_code=404, detail="Profile report not found.")
    report = agent_repository.get_profile_report(run_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Profile report not found.")
    return ProfileReportSummary(**report.model_dump(exclude={"report"}))


@router.get("/workspaces/{workspace_id}/artifacts", response_model=list[WorkspaceArtifact])
async def list_workspace_artifacts(
    workspace_id: str,
    folder_id: str | None = Query(default=None, max_length=128),
    user_id: str | None = Query(default=None, min_length=1, max_length=128),
    kind: str | None = Query(default=None, max_length=32),
    limit: int = Query(default=200, ge=1, le=500),
) -> list[WorkspaceArtifact]:
    """List saved PDF exports and statistical test reports in a workspace or folder."""
    return agent_repository.list_artifacts(
        workspace_id=workspace_id,
        folder_id=folder_id,
        user_id=user_id,
        kind=kind,
        limit=limit,
    )


@router.post("/workspaces/{workspace_id}/artifacts/statistical-test", response_model=WorkspaceArtifact)
async def save_statistical_test_artifact(
    workspace_id: str,
    request: StatisticalTestSaveRequest,
) -> WorkspaceArtifact:
    """Store a completed statistical test run so it stays in the workspace folder."""
    from datetime import UTC, datetime
    from uuid import uuid4

    if agent_repository.get_workspace(workspace_id) is None:
        raise HTTPException(status_code=404, detail="Workspace not found.")
    folder = _resolve_folder(workspace_id, request.folder_id)
    payload = request.result.model_dump(mode="json")
    label = mask_text(request.name) or f"{request.result.test_type} - {request.result.source_name}"
    artifact = WorkspaceArtifact(
        id=f"art_{uuid4().hex[:12]}",
        workspace_id=workspace_id,
        folder_id=folder.id,
        user_id=request.user_id,
        kind="statistical_test",
        name=label[:256],
        source_name=request.result.source_name,
        run_id=None,
        mime_type="application/json",
        size=len(json.dumps(payload).encode("utf-8")),
        file_path=None,
        created_at=datetime.now(UTC).isoformat(),
    )
    return agent_repository.save_artifact(artifact, payload=payload)


@router.post("/profile/reports/{run_id}/pdf", response_model=WorkspaceArtifact)
async def export_report_pdf(run_id: str, request: ReportPdfExportRequest) -> WorkspaceArtifact:
    """Render one profiling report to PDF and save it as a workspace artifact."""
    from datetime import UTC, datetime
    from uuid import uuid4

    record = agent_repository.get_profile_report(run_id)
    if record is None:
        raise HTTPException(status_code=404, detail="Profile report not found.")

    workspace_id = request.workspace_id or record.workspace_id
    if agent_repository.get_workspace(workspace_id) is None:
        raise HTTPException(status_code=404, detail="Workspace not found.")
    folder = _resolve_folder(workspace_id, request.folder_id or record.folder_id)

    try:
        pdf_bytes = build_report_pdf(record.report, generated_for=request.user_id)
    except Exception as exc:  # pragma: no cover - surfaced to the client as a 500-level error
        raise HTTPException(status_code=500, detail=f"Could not render the PDF: {exc}") from exc

    artifact_id = f"art_{uuid4().hex[:12]}"
    target_directory = agent_repository.database_path.parent / "artifacts"
    target_directory.mkdir(parents=True, exist_ok=True)
    file_path = target_directory / f"{artifact_id}.pdf"
    file_path.write_bytes(pdf_bytes)

    artifact = WorkspaceArtifact(
        id=artifact_id,
        workspace_id=workspace_id,
        folder_id=folder.id,
        user_id=request.user_id,
        kind="pdf_report",
        name=f"{record.source_name}.pdf"[:256],
        source_name=record.source_name,
        run_id=run_id,
        mime_type="application/pdf",
        size=len(pdf_bytes),
        file_path=str(file_path),
        created_at=datetime.now(UTC).isoformat(),
    )
    return agent_repository.save_artifact(artifact)


@router.get("/artifacts/{artifact_id}", response_model=WorkspaceArtifactDetail)
async def get_artifact(artifact_id: str) -> WorkspaceArtifactDetail:
    """Return one artifact including its stored JSON payload when it has one."""
    artifact = agent_repository.get_artifact(artifact_id)
    if artifact is None:
        raise HTTPException(status_code=404, detail="Artifact not found.")
    return artifact


@router.get("/artifacts/{artifact_id}/download")
async def download_artifact(artifact_id: str) -> FileResponse:
    """Download a binary artifact such as an exported PDF."""
    artifact = agent_repository.get_artifact(artifact_id)
    if artifact is None:
        raise HTTPException(status_code=404, detail="Artifact not found.")
    if not artifact.file_path:
        raise HTTPException(status_code=400, detail="This artifact has no downloadable file.")
    path = Path(artifact.file_path)
    if not path.is_file():
        raise HTTPException(status_code=410, detail="The stored file for this artifact is no longer available.")
    return FileResponse(path, media_type=artifact.mime_type, filename=artifact.name)


@router.delete("/artifacts/{artifact_id}")
async def delete_artifact(artifact_id: str) -> dict[str, str]:
    """Delete one saved artifact and its stored file."""
    artifact = agent_repository.get_artifact(artifact_id)
    if artifact is None:
        raise HTTPException(status_code=404, detail="Artifact not found.")
    if artifact.file_path:
        Path(artifact.file_path).unlink(missing_ok=True)
    agent_repository.delete_artifact(artifact_id)
    return {"status": "deleted", "artifact_id": artifact_id}


def _resolve_folder(workspace_id: str, folder_id: str | None) -> WorkspaceFolder:
    """Return the requested folder, falling back to the workspace's default folder."""
    if folder_id:
        folder = agent_repository.get_folder(folder_id)
        if folder is None or folder.workspace_id != workspace_id:
            raise HTTPException(status_code=404, detail="Folder not found in this workspace.")
        return folder
    return agent_repository.ensure_default_folder(workspace_id)


@router.put("/workspaces/{workspace_id}", response_model=Workspace)
async def update_workspace(workspace_id: str, request: WorkspaceUpdateRequest) -> Workspace:
    """Rename or restyle one workspace. The default workspace keeps its system name."""
    from datetime import UTC, datetime

    existing = agent_repository.get_workspace(workspace_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Workspace not found.")
    if existing.is_default and mask_text(request.name) != existing.name:
        raise HTTPException(status_code=400, detail="The default workspace cannot be renamed.")
    existing.name = mask_text(request.name)
    existing.description = mask_text(request.description)
    existing.color = request.color
    existing.updated_at = datetime.now(UTC).isoformat()
    return agent_repository.save_workspace(existing)


@router.delete("/workspaces/{workspace_id}")
async def delete_workspace(workspace_id: str) -> dict[str, str]:
    """Delete one workspace and move its reports back to the default workspace."""
    if workspace_id == DEFAULT_WORKSPACE_ID:
        raise HTTPException(status_code=400, detail="The default workspace cannot be deleted.")
    if not agent_repository.delete_workspace(workspace_id):
        raise HTTPException(status_code=404, detail="Workspace not found.")
    return {"status": "deleted", "moved_to": DEFAULT_WORKSPACE_ID}


@router.put("/profile/reports/{run_id}/workspace", response_model=ProfileReportSummary)
async def assign_report_workspace(run_id: str, request: WorkspaceAssignRequest) -> ProfileReportSummary:
    """Move one saved report into another workspace."""
    if agent_repository.get_workspace(request.workspace_id) is None:
        raise HTTPException(status_code=404, detail="Workspace not found.")
    if not agent_repository.assign_report_workspace(run_id, request.workspace_id):
        raise HTTPException(status_code=404, detail="Profile report not found.")
    report = agent_repository.get_profile_report(run_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Profile report not found.")
    return ProfileReportSummary(**report.model_dump(exclude={"report"}))
