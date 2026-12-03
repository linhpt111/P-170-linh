"""Folders of the file tree (/api/v1/folders)."""

from fastapi import APIRouter, HTTPException, Query

from src.models.sources import Folder, FolderRequest
from src.storage.folders import DEFAULT_WORKSPACE_ID, FolderNameTakenError
from src.storage.repository import repository

router = APIRouter(tags=["folders"])
WorkspaceQuery = Query(default=DEFAULT_WORKSPACE_ID, min_length=1, max_length=64)


def _existing(folder_id: str) -> Folder:
    folder = repository.get_folder(folder_id)
    if folder is None:
        raise HTTPException(status_code=404, detail="Folder not found.")
    if folder.is_default:
        raise HTTPException(status_code=400, detail="The default folder cannot be changed.")
    return folder


@router.get("/folders", response_model=list[Folder])
async def list_folders(workspace_id: str = WorkspaceQuery) -> list[Folder]:
    """The default folder first, then the others in the order they were made."""
    return repository.list_folders(workspace_id)


@router.post("/folders", response_model=Folder)
async def create_folder(request: FolderRequest, workspace_id: str = WorkspaceQuery) -> Folder:
    try:
        return repository.create_folder(workspace_id, request.name.strip())
    except FolderNameTakenError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@router.put("/folders/{folder_id}", response_model=Folder)
async def rename_folder(folder_id: str, request: FolderRequest) -> Folder:
    try:
        return repository.rename_folder(_existing(folder_id), request.name.strip())
    except FolderNameTakenError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@router.delete("/folders/{folder_id}")
async def delete_folder(folder_id: str) -> dict[str, bool]:
    """Delete a folder; what it held moves back to the default folder."""
    repository.delete_folder(_existing(folder_id))
    return {"deleted": True}
