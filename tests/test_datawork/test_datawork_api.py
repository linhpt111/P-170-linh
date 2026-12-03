"""The data workspace end to end through HTTP: import, browse, inspect, SQL, notebooks, assistant."""

import io
import shutil
from uuid import uuid4

import pytest
import pytest_asyncio
from openpyxl import Workbook

from src.api import datawork_routes
from src.datawork import remote
from src.datawork.engine import engine, safe_table_name

WORKSPACE = "ws-unclassified"
CSV = (
    "order_id,region,amount,code,ordered_at\n"
    "1,North,10.5,001,2024-01-01\n"
    "2,South,20,002,2024-01-02\n"
    "3, North,,003,2024-01-03\n"
    "3, North,,003,2024-01-03\n"
    "4,East,1000,004,2024-02-01\n"
)


@pytest_asyncio.fixture
async def user():
    user_id = f"test-dw-{uuid4().hex[:10]}"
    yield user_id
    directory = engine.workspace_dir(user_id, WORKSPACE).resolve()
    for path, database in list(engine._databases.items()):
        if path.is_relative_to(directory):
            database.connection.close()
            engine._databases.pop(path, None)
    shutil.rmtree(directory.parent, ignore_errors=True)


async def _upload(client, user_id, name="orders.csv", content=CSV, folder_id=None):
    data = {"user_id": user_id, "workspace_id": WORKSPACE}
    if folder_id:
        data["folder_id"] = folder_id
    response = await client.post(
        "/api/v1/data/import/files",
        data=data,
        files=[("files", (name, io.BytesIO(content.encode() if isinstance(content, str) else content)))],
    )
    assert response.status_code == 200, response.text
    return response.json()


async def _query(client, user_id, sql, **extra):
    return await client.post(
        "/api/v1/data/query",
        json={"user_id": user_id, "workspace_id": WORKSPACE, "sql": sql, **extra},
    )


@pytest.mark.asyncio
async def test_uploaded_csv_becomes_a_table_listed_in_the_tree(client, user):
    [dataset] = await _upload(client, user)
    assert dataset["table_name"] == "orders"
    assert dataset["row_count"] == 5
    assert [column["name"] for column in dataset["columns"]][:3] == ["order_id", "region", "amount"]
    assert {column["name"]: column["kind"] for column in dataset["columns"]}["amount"] == "numeric"

    tree = (await client.get("/api/v1/data/tree", params={"user_id": user, "workspace_id": WORKSPACE})).json()
    assert [item["id"] for item in tree["datasets"]] == [dataset["id"]]


@pytest.mark.asyncio
async def test_rows_page_sort_and_search(client, user):
    [dataset] = await _upload(client, user)
    url = f"/api/v1/data/datasets/{dataset['id']}/rows"
    page = (await client.get(url, params={"user_id": user, "offset": 1, "limit": 2})).json()
    assert page["total_rows"] == 5 and len(page["rows"]) == 2 and page["rows"][0][0] == 2

    ordered = (await client.get(url, params={"user_id": user, "sort": "amount", "direction": "desc"})).json()
    assert ordered["rows"][0][2] == 1000

    found = (await client.get(url, params={"user_id": user, "search": "south"})).json()
    assert found["total_rows"] == 1 and found["rows"][0][1] == "South"


@pytest.mark.asyncio
async def test_inspector_reports_health_and_problems(client, user):
    [dataset] = await _upload(client, user)
    stats = (await client.get(f"/api/v1/data/datasets/{dataset['id']}/column-stats", params={"user_id": user})).json()
    amount = next(item for item in stats if item["name"] == "amount")
    assert amount["null_count"] == 2 and amount["histogram"]

    report = (await client.get(f"/api/v1/data/datasets/{dataset['id']}/inspect", params={"user_id": user})).json()
    assert report["duplicate_rows"] == 1
    assert 0 < report["health"]["score"] < 100
    kinds = {(problem["type"], problem.get("column")) for problem in report["problems"]}
    assert ("duplicates", None) in kinds
    assert ("nulls", "amount") in kinds
    assert ("whitespace", "region") in kinds
    region = next(column for column in report["columns"] if column["name"] == "region")
    assert region["top_values"][0]["value"] in {"North", " North"}


@pytest.mark.asyncio
async def test_query_pages_results_and_records_history(client, user):
    await _upload(client, user)
    first = await _query(client, user, "SELECT * FROM orders ORDER BY order_id", limit=2)
    assert first.status_code == 200 and first.json()["rows"][0][0] == 1
    # Later pages of the same query are not new history entries.
    response = await _query(client, user, "SELECT * FROM orders ORDER BY order_id", limit=2, offset=2)
    result = response.json()
    assert response.status_code == 200
    assert result["total_rows"] == 5 and len(result["rows"]) == 2 and result["rows"][0][0] == 3

    failed = await _query(client, user, "SELECT nope FROM orders")
    assert failed.status_code == 400 and "nope" in failed.json()["detail"]

    history = (await client.get("/api/v1/data/query/history", params={"user_id": user, "workspace_id": WORKSPACE})).json()
    assert [entry["status"] for entry in history[:2]] == ["error", "success"]


@pytest.mark.asyncio
async def test_sql_created_tables_appear_and_dropped_ones_disappear(client, user):
    await _upload(client, user)
    created = await _query(client, user, "CREATE TABLE big_orders AS SELECT * FROM orders WHERE amount > 15; SELECT count(*) FROM big_orders")
    assert created.status_code == 200 and created.json()["tables_changed"] is True
    tree = (await client.get("/api/v1/data/tree", params={"user_id": user, "workspace_id": WORKSPACE})).json()
    made = next(item for item in tree["datasets"] if item["table_name"] == "big_orders")
    assert made["source_type"] == "sql" and made["row_count"] == 2

    await _query(client, user, "DROP TABLE big_orders")
    tree = (await client.get("/api/v1/data/tree", params={"user_id": user, "workspace_id": WORKSPACE})).json()
    assert all(item["table_name"] != "big_orders" for item in tree["datasets"])


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "sql",
    [
        "SELECT * FROM read_csv_auto('pyproject.toml')",
        "SELECT * FROM 'README.md'",
        "ATTACH 'data/agent_state.db' AS other",
        "COPY (SELECT 1) TO 'leak.csv'",
        "SET enable_external_access = true",
        "INSTALL httpfs",
        "SELECT * FROM read_csv_auto('https://example.com/data.csv')",
    ],
)
async def test_sql_cannot_escape_the_workspace(client, user, sql):
    await _upload(client, user)
    response = await _query(client, user, sql)
    assert response.status_code == 400


@pytest.mark.asyncio
async def test_save_as_table_export_rename_and_delete(client, user):
    [dataset] = await _upload(client, user)
    saved = await client.post(
        "/api/v1/data/query/save-table",
        json={"user_id": user, "workspace_id": WORKSPACE, "sql": "SELECT region, sum(amount) AS total FROM orders GROUP BY region", "name": "Totals by region"},
    )
    assert saved.status_code == 200 and saved.json()["table_name"] == "Totals_by_region"
    refused = await client.post(
        "/api/v1/data/query/save-table",
        json={"user_id": user, "workspace_id": WORKSPACE, "sql": "DROP TABLE orders", "name": "x"},
    )
    assert refused.status_code == 400

    exported = await client.get(f"/api/v1/data/datasets/{dataset['id']}/export", params={"user_id": user, "format": "csv"})
    assert exported.status_code == 200 and exported.text.splitlines()[0] == "order_id,region,amount,code,ordered_at"
    sample = await client.get(f"/api/v1/data/datasets/{dataset['id']}/export", params={"user_id": user, "limit": 2})
    assert len(sample.text.strip().splitlines()) == 3
    xlsx = await client.get(f"/api/v1/data/datasets/{dataset['id']}/export", params={"user_id": user, "format": "xlsx"})
    assert xlsx.status_code == 200 and xlsx.content[:2] == b"PK"

    renamed = await client.patch(f"/api/v1/data/datasets/{dataset['id']}", json={"user_id": user, "name": "Đơn hàng 2024"})
    assert renamed.json()["table_name"] == "Don_hang_2024"
    assert (await _query(client, user, 'SELECT count(*) FROM "Don_hang_2024"')).status_code == 200

    assert (await client.delete(f"/api/v1/data/datasets/{dataset['id']}", params={"user_id": user})).status_code == 200
    assert (await _query(client, user, 'SELECT count(*) FROM "Don_hang_2024"')).status_code == 400


@pytest.mark.asyncio
async def test_workbook_sheets_become_separate_tables(client, user):
    workbook = Workbook()
    first = workbook.active
    first.title = "Sales"
    first.append(["id", "value"])
    first.append([1, 3.5])
    second = workbook.create_sheet("Staff")
    second.append(["name"])
    second.append(["An"])
    buffer = io.BytesIO()
    workbook.save(buffer)
    datasets = await _upload(client, user, name="book.xlsx", content=buffer.getvalue())
    assert [item["table_name"] for item in datasets] == ["book_Sales", "book_Staff"]
    assert datasets[0]["row_count"] == 1


@pytest.mark.asyncio
async def test_samples_can_be_imported(client, user):
    samples = (await client.get("/api/v1/data/samples")).json()
    assert any(item["id"] == "ecommerce_sales_analytics_5000" for item in samples)
    response = await client.post(
        "/api/v1/data/import/sample",
        json={"user_id": user, "workspace_id": WORKSPACE, "sample_id": "ecommerce_sales_analytics_5000"},
    )
    assert response.status_code == 200 and response.json()["row_count"] == 5000


@pytest.mark.asyncio
async def test_remote_import_refuses_private_addresses(client, user):
    response = await client.post(
        "/api/v1/data/import/remote",
        json={"user_id": user, "workspace_id": WORKSPACE, "provider": "url", "url": "http://127.0.0.1:8000/health"},
    )
    assert response.status_code == 400 and "private or local" in response.json()["detail"]


def test_remote_references_resolve_to_public_download_urls():
    assert remote.resolve("s3", url="s3://bucket/dir/file.csv").url == "https://bucket.s3.amazonaws.com/dir/file.csv"
    assert remote.resolve("gcs", url="gs://bucket/a b.parquet").url == "https://storage.googleapis.com/bucket/a%20b.parquet"
    sheet = remote.resolve("google_sheets", url="https://docs.google.com/spreadsheets/d/AbC_123/edit#gid=42")
    assert sheet.url == "https://docs.google.com/spreadsheets/d/AbC_123/export?format=csv&gid=42"
    with pytest.raises(remote.RemoteImportError):
        remote.resolve("url", url="file:///etc/passwd")


def test_table_names_are_readable_and_unique():
    assert safe_table_name("Doanh số 2024.csv", set()) == "Doanh_so_2024"
    assert safe_table_name("2024.csv", set()) == "t_2024"
    assert safe_table_name("orders.csv", {"ORDERS"}) == "orders_2"


@pytest.mark.asyncio
async def test_notebooks_and_saved_queries_round_trip(client, user):
    notebook = await client.post(
        "/api/v1/data/notebooks",
        json={"user_id": user, "workspace_id": WORKSPACE, "name": "Exploration",
              "cells": [{"id": "c1", "type": "code", "source": "print(1)"}]},
    )
    assert notebook.status_code == 200
    notebook_id = notebook.json()["id"]
    updated = await client.put(
        f"/api/v1/data/notebooks/{notebook_id}",
        json={"user_id": user, "workspace_id": WORKSPACE, "name": "Exploration 2", "cells": []},
    )
    assert updated.json()["name"] == "Exploration 2"
    assert (await client.get(f"/api/v1/data/notebooks/{notebook_id}", params={"user_id": "someone-else"})).status_code == 404

    saved = await client.post(
        "/api/v1/data/saved-queries",
        json={"user_id": user, "workspace_id": WORKSPACE, "name": "Totals", "sql": "SELECT 1"},
    )
    tree = (await client.get("/api/v1/data/tree", params={"user_id": user, "workspace_id": WORKSPACE})).json()
    assert [item["id"] for item in tree["saved_queries"]] == [saved.json()["id"]]
    assert [item["name"] for item in tree["notebooks"]] == ["Exploration 2"]


@pytest.mark.asyncio
async def test_builtin_assistant_answers_without_a_model(client, user, monkeypatch):
    [dataset] = await _upload(client, user)
    monkeypatch.setattr(datawork_routes.assistant, "choose_model", lambda options: None)
    response = await client.post(
        "/api/v1/data/assistant",
        json={"user_id": user, "workspace_id": WORKSPACE, "message": "Cột nào bị thiếu dữ liệu?",
              "active_dataset_id": dataset["id"]},
    )
    body = response.json()
    assert response.status_code == 200 and body["mode"] == "builtin"
    column_name, _column_type, missing, _share = body["queries"][0]["result"]["rows"][0]
    assert (column_name, missing) == ("amount", 2)
    assert "amount" in body["summary"]


@pytest.mark.asyncio
async def test_assistant_queries_are_read_only(client, user):
    await _upload(client, user)
    from src.datawork.service import QueryError, dataset_service

    with pytest.raises(QueryError):
        dataset_service.run_query(user, WORKSPACE, "DROP TABLE orders", read_only=True)
    assert dataset_service.run_query(user, WORKSPACE, "SUMMARIZE orders", read_only=True).total_rows == 5


@pytest.mark.asyncio
async def test_latin1_files_import_and_bad_files_explain_without_server_paths(client, user):
    [dataset] = await _upload(client, user, name="latin1.csv", content="name,city\nJosé,São Paulo\n".encode("latin-1"))
    rows = (await client.get(f"/api/v1/data/datasets/{dataset['id']}/rows", params={"user_id": user})).json()["rows"]
    assert rows == [["José", "São Paulo"]]

    empty = await client.post(
        "/api/v1/data/import/files",
        data={"user_id": user, "workspace_id": WORKSPACE},
        files=[("files", ("empty.csv", io.BytesIO(b"")))],
    )
    assert empty.status_code == 400 and "empty" in empty.json()["detail"]

    broken = await client.post(
        "/api/v1/data/import/files",
        data={"user_id": user, "workspace_id": WORKSPACE},
        files=[("files", ("broken.csv", io.BytesIO(bytes(range(256)) * 40)))],
    )
    assert broken.status_code == 400
    assert "datawork" not in broken.json()["detail"] and "stage" not in broken.json()["detail"]


def test_builtin_keywords_match_whole_words_and_failed_sql_is_explained():
    from src.datawork.assistant import _fold, _mentions, explain_failed_sql

    assert not _mentions(_fold("What is wrong with this?"), ("rong",))
    assert _mentions(_fold("Cột nào bị rỗng?"), ("rong",))
    assert _mentions(_fold("any correlation here"), ("correlat",))

    message = (
        "This SQL failed:\n\n```sql\nSELECT nope FROM orders\n```\n\n"
        'Error: Binder Error: Referenced column "nope" not found in FROM clause!\n'
        'Candidate bindings: "amount", "region"\n\nWhat is wrong?'
    )
    answer = explain_failed_sql(message)
    assert "`nope`" in answer and '"amount", "region"' in answer
    assert explain_failed_sql("```python\n1/0\n```\n\nZeroDivisionError: division by zero") is None
