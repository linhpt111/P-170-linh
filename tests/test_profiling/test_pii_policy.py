"""PII classification, reviewer overrides, and the masking strategies."""

from src.agents.pii import apply_strategy, detect_column, recommend_masking
from src.models.schemas import ColumnProfile, PiiMaskingPolicy, TopValue
from src.profiling import pii_policy


def _column(name: str, values: list[str], data_type: str = "VARCHAR") -> ColumnProfile:
    return ColumnProfile(
        name=name,
        data_type=data_type,
        null_count=0,
        distinct_count=len(values),
        sample_values=list(values),
        top_values=[TopValue(value=value, count=1) for value in values],
    )


def test_detection_reads_the_column_name():
    detections = detect_column("customer_email", [])
    assert detections[0].pii_type == "email"


def test_detection_reads_the_values_when_the_name_says_nothing():
    detections = detect_column("col_a", ["alice@example.com", "bob@example.com", "eve@example.com"])
    assert any(item.pii_type == "email" for item in detections)


def test_longest_name_token_wins_over_a_shorter_one():
    assert detect_column("credit_card_number", [])[0].pii_type == "credit_card"
    assert detect_column("full_name", [])[0].pii_type == "person_name"


def test_financial_and_network_identifiers_are_recognised():
    assert detect_column("bank_account_no", [])[0].pii_type == "financial_account"
    assert detect_column("client_ip", [])[0].pii_type == "ip_address"
    assert detect_column("passport_no", [])[0].pii_type == "national_identifier"


def test_each_masking_strategy_transforms_a_value_differently():
    value = "alice@example.com"
    assert apply_strategy(value, "none") == value
    assert apply_strategy(value, "partial", "email") == "al***@example.com"
    assert apply_strategy(value, "redact") == "[REDACTED]"
    assert set(apply_strategy(value, "full")) == {"*"}
    assert apply_strategy(value, "hash").startswith("sha256:")
    assert apply_strategy(value, "tokenize").startswith("tok_")


def test_hash_and_token_are_stable_and_distinguish_values():
    assert apply_strategy("a", "hash") == apply_strategy("a", "hash")
    assert apply_strategy("a", "tokenize") != apply_strategy("b", "tokenize")


def test_recommended_masking_follows_the_pii_category():
    assert recommend_masking("person_name") == "redact"
    assert recommend_masking("email") == "partial"
    assert recommend_masking(None) == "none"


def test_apply_to_profile_masks_detected_columns():
    profile = _profile([_column("email", ["alice@example.com", "bob@example.com"])])
    summary = pii_policy.apply_to_profile(profile)

    assert summary.detected_columns == ["email"]
    assert summary.masked_columns == ["email"]
    assert all("@" in str(value) and "***" in str(value) for value in profile.columns[0].sample_values)


def test_a_reviewer_can_clear_a_column_and_keep_its_values():
    profile = _profile([_column("email", ["alice@example.com"])])
    policy = PiiMaskingPolicy(column="email", is_pii=False, decided_by="user")

    summary = pii_policy.apply_to_profile(profile, [policy])

    assert profile.columns[0].sample_values == ["alice@example.com"]
    assert summary.masked_columns == []
    assert summary.unmasked_pii_columns == ["email"]


def test_a_reviewer_can_mark_a_column_the_detector_missed():
    profile = _profile([_column("notes", ["some free text"])])
    policy = PiiMaskingPolicy(column="notes", is_pii=True, masking="redact", decided_by="user")

    summary = pii_policy.apply_to_profile(profile, [policy])

    assert profile.columns[0].sample_values == ["[REDACTED]"]
    assert "notes" in summary.masked_columns


def test_masking_can_be_switched_off_while_detection_still_reports():
    profile = _profile([_column("email", ["alice@example.com"])])
    summary = pii_policy.apply_to_profile(profile, [], masking_enabled=False)

    assert summary.detected_columns == ["email"]
    assert summary.masked_columns == []
    assert profile.columns[0].sample_values == ["alice@example.com"]


def test_detection_can_be_switched_off_entirely():
    profile = _profile([_column("email", ["alice@example.com"])])
    summary = pii_policy.apply_to_profile(profile, [], detection_enabled=False)

    assert summary.detected_columns == []
    assert profile.columns[0].sample_values == ["alice@example.com"]


def test_preview_shows_the_before_and_after_for_each_masked_column():
    policies = [PiiMaskingPolicy(column="email", pii_type="email", masking="partial")]
    rows = [{"email": "alice@example.com", "city": "Hanoi"}]

    result = pii_policy.preview_masking(rows, policies)

    assert result.masked_columns == ["email"]
    assert result.rows[0]["city"] == "Hanoi"
    assert result.rows[0]["email"] == "al***@example.com"
    assert result.samples[0].original == "alice@example.com"


def _profile(columns: list[ColumnProfile]):
    from src.models.schemas import (
        DatasetSummary,
        ProfileMetadata,
        ProfileRelationships,
        ProfileResult,
        ProfileSource,
        QualitySummary,
    )

    return ProfileResult(
        profile_metadata=ProfileMetadata(generated_at="2026-08-28T00:00:00+00:00"),
        source=ProfileSource(name="test.csv", type="file"),
        dataset_summary=DatasetSummary(row_count=len(columns[0].sample_values), column_count=len(columns)),
        columns=columns,
        relationships=ProfileRelationships(),
        findings=[],
        quality_summary=QualitySummary(),
    )
