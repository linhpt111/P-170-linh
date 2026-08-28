"""User workspace identity endpoints used by the Settings view."""

from datetime import UTC, datetime

from fastapi import APIRouter

from src.agents.persistence import agent_repository
from src.agents.pii import mask_text
from src.models.schemas import UserWorkspace, UserWorkspaceUpdateRequest

router = APIRouter()


@router.get("/users/{user_id}/workspace", response_model=UserWorkspace)
async def get_user_workspace(user_id: str) -> UserWorkspace:
    """Return or create the current user's logical workspace."""
    return agent_repository.get_or_create_user_workspace(user_id)


@router.put("/users/{user_id}/workspace", response_model=UserWorkspace)
async def update_user_workspace(user_id: str, request: UserWorkspaceUpdateRequest) -> UserWorkspace:
    """Update user display profile and workspace metadata."""
    existing = agent_repository.get_or_create_user_workspace(user_id)
    existing.display_name = mask_text(request.display_name)
    existing.role = request.role
    existing.metadata = request.metadata
    existing.updated_at = datetime.now(UTC).isoformat()
    return agent_repository.save_user_workspace(existing)
