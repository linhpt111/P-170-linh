"""Compose the API routers used by the current web workflow.

Route implementations live in focused modules so chat, profiling, planning,
database, analysis, identity, and observability code are not duplicated in one
monolithic file.
"""

from fastapi import APIRouter

from src.api.analysis_routes import router as analysis_router
from src.api.catalog_routes import router as catalog_router
from src.api.chat_routes import router as chat_router
from src.api.config_agent_routes import router as config_agent_router
from src.api.connection_routes import router as connection_router
from src.api.database_routes import router as database_router
from src.api.datawork_routes import router as datawork_router
from src.api.identity_routes import router as identity_router
from src.api.observability_routes import router as observability_router
from src.api.pii_routes import router as pii_router
from src.api.planning_routes import router as planning_router
from src.api.profiling_routes import router as profiling_router
from src.api.run_routes import router as run_router

router = APIRouter()

for workflow_router in (
    chat_router,
    identity_router,
    observability_router,
    planning_router,
    profiling_router,
    database_router,
    analysis_router,
    pii_router,
    connection_router,
    run_router,
    catalog_router,
    config_agent_router,
    datawork_router,
):
    router.include_router(workflow_router)
