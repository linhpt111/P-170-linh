"""PostgreSQL, MySQL and MariaDB sources against real servers.

These need the throwaway servers described in docker-compose.yml next to this
file, and are skipped otherwise:

    docker compose -f tests/integration/docker-compose.yml up -d --wait
    VDAGENT_TEST_DATABASES=1 pytest tests/integration
"""

import os
import re

import pytest

from src.models.sources import DatabaseConnectionConfig
from src.sources import dialects
from src.sources.database import DatabaseSource, friendly_error

pytestmark = pytest.mark.skipif(
    not os.getenv("VDAGENT_TEST_DATABASES"),
    reason="needs the test databases in tests/integration/docker-compose.yml (set VDAGENT_TEST_DATABASES=1)",
)

HOST = os.getenv("VDAGENT_TEST_DB_HOST", "127.0.0.1")
# Port and the schema the `orders` table lives in.
SERVERS = {"postgresql": (56432, "public"), "mysql": (56306, "shop"), "mariadb": (56307, "shop")}
KINDS = list(SERVERS)
PASSWORDS = {"reader": "reader-pass", "writer": "writer-pass", "role_reader": "role-pass", "role_writer": "role-pass"}


def source(kind: str, user: str) -> DatabaseSource:
    port, _ = SERVERS[kind]
    config = DatabaseConnectionConfig(type=kind, host=HOST, port=port, database="shop", username=user, password=PASSWORDS[user])
    return DatabaseSource(config)


def orders(handle: DatabaseSource, kind: str) -> str:
    return f"{handle.quote(SERVERS[kind][1])}.{handle.quote('orders')}"


@pytest.mark.parametrize("kind", KINDS)
def test_a_select_only_account_reads_tables_columns_and_rows(kind):
    reader = source(kind, "reader")
    assert reader.test()["status"] == "ok"
    assert {"schema": SERVERS[kind][1], "table": "orders"} in reader.list_tables()
    # The table the test created, not another `orders` a demo may have added in another schema.
    columns = next(item for item in reader.schema() if (item["schema"], item["table"]) == (SERVERS[kind][1], "orders"))["columns"]
    assert [column["name"] for column in columns] == ["id", "region", "amount", "placed_at", "note"]

    result = reader.run_query(f"SELECT id, region, amount, placed_at FROM {orders(reader, kind)} ORDER BY id", 2)
    assert result["truncated"] is True
    assert result["rows"][0] == [1, "North", 10.5, "2024-01-02T10:00:00"]
    assert [column["type"] for column in result["columns"]] == ["INTEGER", "VARCHAR", "DECIMAL", "TIMESTAMP"]


@pytest.mark.parametrize("kind", KINDS)
def test_a_table_streams_out_as_csv(kind):
    reader = source(kind, "reader")
    select, how = reader.select_table("orders", SERVERS[kind][1], 10, reader.count_rows("orders", SERVERS[kind][1]))
    assert how is None
    text = "".join(reader.stream_csv(select, 10, stop_at_limit=False))
    lines = text.strip().splitlines()
    assert lines[0] == "id,region,amount,placed_at,note"
    assert lines[1] == "1,North,10.50,2024-01-02T10:00:00,gift"
    assert lines[2] == "2,South,7.25,2024-01-03T11:30:00,"


@pytest.mark.parametrize("kind", KINDS)
def test_select_through_a_role_is_accepted(kind):
    assert source(kind, "role_reader").test()["status"] == "ok"


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("user", ["writer", "role_writer"])
def test_accounts_that_can_write_are_refused(kind, user):
    with pytest.raises(Exception) as caught:
        source(kind, user).test()
    assert "can write to the database" in friendly_error(caught.value)


WRITES = [
    "INSERT INTO {table} VALUES (9, 'East', 1, NULL, NULL)",
    "UPDATE {table} SET amount = 0",
    "DELETE FROM {table}",
    "CREATE TABLE scratch (a int)",
    "DROP TABLE {table}",
]


@pytest.mark.parametrize("kind", KINDS)
@pytest.mark.parametrize("statement", WRITES)
def test_the_session_refuses_writes_even_if_the_privilege_check_is_bypassed(kind, statement, monkeypatch):
    # Second line of defence: let a writer in, and the read-only session must still refuse.
    monkeypatch.setattr(dialects.PostgresDialect, "WRITE_ACCESS", "SELECT false")
    monkeypatch.setattr(dialects, "mysql_write_privileges", lambda lines: set())
    writer = source(kind, "writer")
    with pytest.raises(Exception) as caught:
        writer.run_query(statement.format(table=orders(writer, kind)), 10)
    message = re.sub(r"[-\s]+", " ", friendly_error(caught.value).lower())
    assert "read only transaction" in message

    reader = source(kind, "reader")
    assert reader.run_query(f"SELECT count(*) FROM {orders(reader, kind)}", 1)["rows"] == [[3]]


@pytest.mark.parametrize("kind", KINDS)
async def test_the_api_saves_a_reader_refuses_a_writer_and_queries_live(client, kind):
    port, _ = SERVERS[kind]
    base = {"type": kind, "host": HOST, "port": port, "database": "shop"}

    refused = await client.post(
        "/api/v1/connections",
        json={"user_id": "it", "name": "Writer", "connection": {**base, "username": "writer", "password": "writer-pass"}},
    )
    assert refused.status_code == 400
    assert "can write to the database" in refused.json()["detail"]

    saved = await client.post(
        "/api/v1/connections",
        json={"user_id": "it", "name": "Reader", "connection": {**base, "username": "reader", "password": "reader-pass"}},
    )
    assert saved.status_code == 200
    connection = saved.json()
    assert connection["type"] == kind and connection["port"] == port
    try:
        answer = await client.post(
            f"/api/v1/connections/{connection['id']}/query",
            params={"user_id": "it"},
            json={"sql": "SELECT count(*) AS n FROM orders", "password": "reader-pass"},
        )
        assert answer.status_code == 200
        assert answer.json()["rows"] == [[3]]

        blocked = await client.post(
            f"/api/v1/connections/{connection['id']}/query",
            params={"user_id": "it"},
            json={"sql": "DELETE FROM orders", "password": "reader-pass"},
        )
        assert blocked.status_code == 400
    finally:
        await client.delete(f"/api/v1/connections/{connection['id']}", params={"user_id": "it"})


@pytest.mark.parametrize("kind", KINDS)
def test_a_table_larger_than_the_limit_imports_as_a_random_sample(kind):
    reader = source(kind, "reader")
    schema = SERVERS[kind][1]
    assert reader.count_rows("orders", schema) == 3
    select, how = reader.select_table("orders", schema, 2, 3)
    assert how == "random"
    ids = set()
    for _ in range(12):
        lines = "".join(reader.stream_csv(select, 2, stop_at_limit=False)).strip().splitlines()
        assert lines[0] == "id,region,amount,placed_at,note" and len(lines) == 3
        ids.update(line.split(",")[0] for line in lines[1:])
    # Twelve draws of two out of three rows reach all three, as a random sample does.
    assert ids == {"1", "2", "3"}
