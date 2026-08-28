import pytest
from fastapi import HTTPException

from src.api.uploads import save_upload_limited
from src.profiling.service import _read_only_query


@pytest.mark.parametrize(
    ("query", "dialect"),
    [
        ("SELECT * FROM customers", "postgresql"),
        ("WITH active AS (SELECT * FROM customers) SELECT * FROM active", "postgresql"),
        ("SELECT TOP (10) * FROM dbo.Customers", "sql_server"),
    ],
)
def test_read_only_query_accepts_a_single_select(query, dialect):
    assert _read_only_query(query, dialect) == query


@pytest.mark.parametrize(
    ("query", "dialect"),
    [
        ("SELECT 1; DROP TABLE customers", "postgresql"),
        ("DELETE FROM customers", "postgresql"),
        ("SELECT * INTO archived_customers FROM customers", "sql_server"),
        ("WITH deleted AS (DELETE FROM customers RETURNING *) SELECT * FROM deleted", "postgresql"),
    ],
)
def test_read_only_query_rejects_mutations_and_multiple_statements(query, dialect):
    with pytest.raises(ValueError):
        _read_only_query(query, dialect)


class _ChunkedUpload:
    def __init__(self, chunks):
        self._chunks = iter(chunks)
        self.size = None
        self.closed = False

    async def read(self, _size):
        return next(self._chunks, b"")

    async def close(self):
        self.closed = True


@pytest.mark.asyncio
async def test_streaming_upload_limit_removes_partial_file(tmp_path):
    upload = _ChunkedUpload([b"123456", b"789012"])
    target = tmp_path / "too-large.csv"

    with pytest.raises(HTTPException) as exc:
        await save_upload_limited(upload, target, max_bytes=10)

    assert exc.value.status_code == 413
    assert not target.exists()
    assert upload.closed
