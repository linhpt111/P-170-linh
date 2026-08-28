"""End-to-end HTTP coverage for the unified profiling flow."""

import json

import pytest

CSV = (
    "customer_id,email,full_name,age,region,signup_date\n"
    "1,alice@example.com,Alice Nguyen,34,north,2026-01-05\n"
    "2,bob@example.com,Bob Tran,28,south,2026-02-11\n"
    "3,carol@example.com,Carol Le,45,north,2026-03-02\n"
    "4,dave@example.com,Dave Pham,31,south,2026-04-18\n"
    "5,erin@example.com,Erin Vo,52,north,2026-05-09\n"
)


def _csv_upload(name: str = "customers.csv"):
    return (name, CSV.encode("utf-8"), "text/csv")


@pytest.mark.asyncio
async def test_catalog_exposes_every_configuration_choice(client):
    response = await client.get("/api/v1/profiling/catalog")
    assert response.status_code == 200

    catalog = response.json()
    assert {group["id"] for group in catalog["metric_groups"]} >= {
        "basic_statistics",
        "null_analysis",
        "pii_detection",
    }
    assert {rule["rule_type"] for rule in catalog["rules"]} >= {"not_null", "unique", "range"}
    assert {strategy["id"] for strategy in catalog["masking_strategies"]} == {
        "none",
        "partial",
        "full",
        "redact",
        "hash",
        "tokenize",
    }


@pytest.mark.asyncio
async def test_pii_detection_labels_sensitive_columns_with_a_recommendation(client):
    response = await client.post("/api/v1/pii/detect/file", files={"file": _csv_upload()})
    assert response.status_code == 200

    payload = response.json()
    detected = {item["column"]: item for item in payload["columns"] if item["is_pii"]}
    assert "email" in detected
    assert detected["email"]["pii_type"] == "email"
    assert detected["email"]["recommended_masking"] == "partial"
    assert detected["full_name"]["recommended_masking"] == "redact"
    assert payload["pii_column_count"] >= 3


@pytest.mark.asyncio
async def test_masking_preview_returns_before_and_after(client):
    response = await client.post(
        "/api/v1/pii/preview",
        json={
            "policies": [
                {"column": "email", "is_pii": True, "pii_type": "email", "masking": "partial"},
                {"column": "full_name", "is_pii": True, "pii_type": "person_name", "masking": "redact"},
            ],
            "rows": [{"email": "alice@example.com", "full_name": "Alice Nguyen", "region": "north"}],
        },
    )
    assert response.status_code == 200

    payload = response.json()
    assert payload["rows"][0]["email"] == "al***@example.com"
    assert payload["rows"][0]["full_name"] == "[REDACTED]"
    assert payload["rows"][0]["region"] == "north"
    assert set(payload["masked_columns"]) == {"email", "full_name"}


@pytest.mark.asyncio
async def test_test_eligibility_only_offers_compatible_columns(client):
    response = await client.post("/api/v1/analysis/test-eligibility/file", files={"file": _csv_upload()})
    assert response.status_code == 200

    tests = {item["test_type"]: item for item in response.json()["tests"]}
    anova_roles = {role["role"]: role["columns"] for role in tests["one-way-anova"]["roles"]}
    assert "region" in anova_roles["group_column"]
    # Unique-per-row columns are identifiers, not groups, even on a small sample.
    assert "email" not in anova_roles["group_column"]
    assert "customer_id" not in anova_roles["group_column"]
    assert "age" in anova_roles["value_column"]
    assert "region" not in anova_roles["value_column"]


@pytest.mark.asyncio
async def test_unified_run_applies_columns_rules_and_masking(client):
    config = {
        "columns": ["customer_id", "email", "age", "region"],
        "rules": [
            {"id": "r1", "rule_type": "not_null", "column": "email", "severity": "critical"},
            {"id": "r2", "rule_type": "min_row_count", "params": {"min": 3}},
            {
                "id": "r3",
                "rule_type": "accepted_values",
                "column": "region",
                "params": {"values": ["north"]},
            },
        ],
        "tests": [
            {"test_type": "one_way_anova", "value_column": "age", "group_column": "region"}
        ],
        "pii_policies": [
            {"column": "email", "is_pii": True, "pii_type": "email", "masking": "redact", "decided_by": "user"}
        ],
    }
    response = await client.post(
        "/api/v1/profile/run/files",
        files={"files": _csv_upload()},
        data={"config": json.dumps(config), "user_id": "flow-test", "workspace_id": "ws-unclassified"},
    )
    assert response.status_code == 200, response.text

    report = response.json()["sources"][0]
    assert [column["name"] for column in report["columns"]] == config["columns"]

    validations = {item["rule_type"]: item for item in report["validations"]}
    assert validations["not_null"]["status"] == "passed"
    assert validations["min_row_count"]["status"] == "passed"
    assert validations["accepted_values"]["status"] == "failed"
    assert report["validation_summary"]["failed"] == 1

    # The reviewer chose redact for email; customer_id is auto-detected and hashed.
    assert set(report["pii_summary"]["masked_columns"]) == {"email", "customer_id"}
    assert report["pii_summary"]["unmasked_pii_columns"] == []
    email_column = next(column for column in report["columns"] if column["name"] == "email")
    assert all(value == "[REDACTED]" for value in email_column["sample_values"])
    id_column = next(column for column in report["columns"] if column["name"] == "customer_id")
    assert all(str(value).startswith("sha256:") for value in id_column["sample_values"])

    assert len(report["hypothesis_tests"]) == 1
    assert report["hypothesis_tests"][0]["test_type"] == "one_way_anova"
    assert report["cleaning_recommendations"]
    assert report["agent_insights"]
    assert report["hitl_summary"]["total"] >= 1


@pytest.mark.asyncio
async def test_run_rejects_an_unsupported_file_type(client):
    response = await client.post(
        "/api/v1/profile/run/files",
        files={"files": ("notes.txt", b"hello", "text/plain")},
    )
    assert response.status_code == 400
    assert "only .csv and .xlsx" in response.json()["detail"]


@pytest.mark.asyncio
async def test_saved_connections_start_empty_and_report_secret_capability(client):
    listed = await client.get("/api/v1/connections", params={"user_id": "conn-test"})
    assert listed.status_code == 200
    assert listed.json() == []

    capabilities = await client.get("/api/v1/connections/capabilities")
    assert capabilities.status_code == 200
    assert "can_store_secrets" in capabilities.json()


@pytest.mark.asyncio
async def test_deleting_an_unknown_connection_is_a_404(client):
    response = await client.delete("/api/v1/connections/conn_missing", params={"user_id": "conn-test"})
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_agent_drafts_a_config_without_inventing_columns(client):
    response = await client.post(
        "/api/v1/agent/profiling-config",
        json={
            "instruction": "mask all personal data and check that email is never null",
            "source_name": "customers.csv",
            "columns": [
                {"name": "email", "data_type": "VARCHAR"},
                {"name": "age", "data_type": "BIGINT"},
            ],
            "pii_columns": [
                {
                    "column": "email",
                    "is_pii": True,
                    "pii_type": "email",
                    "confidence": 0.8,
                    "recommended_masking": "partial",
                }
            ],
        },
    )
    assert response.status_code == 200, response.text

    draft = response.json()
    known = {"email", "age"}
    assert set(draft["config"]["columns"]) <= known
    assert {rule["column"] for rule in draft["config"]["rules"] if rule["column"]} <= known
    assert {policy["column"] for policy in draft["config"]["pii_policies"]} <= known
    assert draft["summary"]
