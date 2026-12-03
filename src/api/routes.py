"""Compose the API routers, all mounted under /api/v1."""

from fastapi import APIRouter

from src.api.datawork_routes import router as datawork_router
from src.api.folder_routes import router as folder_router
from src.api.source_routes import router as source_router

router = APIRouter()

for part in (datawork_router, folder_router, source_router):
    router.include_router(part)
