"""Compose the API routers, all mounted under /api/v1."""

from fastapi import APIRouter

from src.api.ai_routes import router as ai_router
from src.api.remote_routes import router as remote_router
from src.api.source_routes import router as source_router

router = APIRouter()

for part in (ai_router, remote_router, source_router):
    router.include_router(part)
