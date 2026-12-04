import os
import tempfile
from pathlib import Path

# Point the server state at a throwaway directory before the app reads
# its settings, so tests never touch the development database or data folder.
_TEST_DATA = Path(tempfile.mkdtemp(prefix="workbench-tests-"))
os.environ["APP_DATA_PATH"] = str(_TEST_DATA)
os.environ["DATABASE_URL"] = f"sqlite:///{(_TEST_DATA / 'state.db').as_posix()}"
os.environ["APP_ENV"] = "test"
# Empty values override any key in .env, so tests never reach a real model.
os.environ["OPENAI_API_KEY"] = ""
os.environ["DEEPSEEK_API_KEY"] = ""
os.environ["ANTHROPIC_API_KEY"] = ""
os.environ["GROQ_API_KEY"] = ""

import pytest_asyncio  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402

from src.main import app  # noqa: E402


@pytest_asyncio.fixture
async def client():
    """Async HTTP client for testing API endpoints."""
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac
