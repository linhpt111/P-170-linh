"""PII detection and masking utilities for safe agent-facing outputs.

This module contains deterministic rules only. It is used before data reaches
reports, traces, HITL records, or chat summaries so raw sensitive values are not
exposed by the agent platform.

Detection answers *what* a column is. Masking answers *how* a value is shown.
The two are kept separate so a reviewer can accept a detection while choosing a
different masking behaviour, or reject a detection entirely.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from typing import Any

from src.models.schemas import ColumnProfile, PiiDetection, TopValue

EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})$")
PHONE_RE = re.compile(r"^\+?[0-9][0-9 .()\-]{7,}$")
IP_RE = re.compile(r"^(\d{1,3}\.){3}\d{1,3}$")
CARD_RE = re.compile(r"^(?:\d[ -]?){13,19}$")
IBAN_RE = re.compile(r"^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$")
DATE_OF_BIRTH_RE = re.compile(r"^\d{4}[-/]\d{1,2}[-/]\d{1,2}$|^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$")
NATIONAL_ID_RE = re.compile(r"^\d{9}$|^\d{12}$|^\d{3}-\d{2}-\d{4}$")
PASSPORT_RE = re.compile(r"^[A-Z]{1,2}\d{6,8}$")
EMAIL_IN_TEXT_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
PHONE_IN_TEXT_RE = re.compile(r"(?<!\w)\+?[0-9][0-9 .()\-]{7,}[0-9](?!\w)")
IP_IN_TEXT_RE = re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")
CARD_IN_TEXT_RE = re.compile(r"(?<!\d)(?:\d[ -]?){13,19}(?!\d)")

MASKING_STRATEGIES = ("none", "partial", "full", "redact", "hash", "tokenize")

# Column-name tokens mapped to a PII category. Ordered longest-first at match time
# so `credit_card` wins over `card`, and `full_name` over `name`.
NAME_RULES: dict[str, str] = {
    "email": "email",
    "e_mail": "email",
    "mail_address": "email",
    "phone": "phone",
    "mobile": "phone",
    "telephone": "phone",
    "sdt": "phone",
    "so_dien_thoai": "phone",
    "dob": "date_of_birth",
    "date_of_birth": "date_of_birth",
    "birth_date": "date_of_birth",
    "birthday": "date_of_birth",
    "ngay_sinh": "date_of_birth",
    "ip_address": "ip_address",
    "ipaddress": "ip_address",
    "client_ip": "ip_address",
    "credit_card": "credit_card",
    "card_number": "credit_card",
    "cardnumber": "credit_card",
    "cc_number": "credit_card",
    "iban": "financial_account",
    "bank_account": "financial_account",
    "account_number": "financial_account",
    "so_tai_khoan": "financial_account",
    "routing_number": "financial_account",
    "swift": "financial_account",
    "tax_id": "national_identifier",
    "vat_number": "national_identifier",
    "ssn": "national_identifier",
    "social_security": "national_identifier",
    "passport": "national_identifier",
    "national_id": "national_identifier",
    "cccd": "national_identifier",
    "cmnd": "national_identifier",
    "citizen_id": "national_identifier",
    "driver_license": "national_identifier",
    "address": "address",
    "street": "address",
    "postcode": "address",
    "postal_code": "address",
    "zip_code": "address",
    "dia_chi": "address",
    "latitude": "geolocation",
    "longitude": "geolocation",
    "full_name": "person_name",
    "fullname": "person_name",
    "first_name": "person_name",
    "firstname": "person_name",
    "last_name": "person_name",
    "lastname": "person_name",
    "middle_name": "person_name",
    "person_name": "person_name",
    "contact_name": "person_name",
    "customer_name": "person_name",
    "ho_ten": "person_name",
    "username": "person_identifier",
    "customer_id": "person_identifier",
    "student_id": "person_identifier",
    "user_id": "person_identifier",
    "patient_id": "person_identifier",
    "employee_id": "person_identifier",
    "salary": "financial_amount",
    "income": "financial_amount",
    "luong": "financial_amount",
    "diagnosis": "health",
    "medical": "health",
    "blood_type": "health",
}

# What the platform recommends when it detects a category. A reviewer can change it.
DEFAULT_MASKING_BY_TYPE: dict[str, str] = {
    "email": "partial",
    "phone": "partial",
    "credit_card": "partial",
    "financial_account": "partial",
    "financial_amount": "none",
    "national_identifier": "partial",
    "person_identifier": "hash",
    "person_name": "redact",
    "address": "redact",
    "geolocation": "redact",
    "date_of_birth": "full",
    "ip_address": "partial",
    "health": "redact",
}

PII_TYPE_LABELS: dict[str, str] = {
    "email": "Email address",
    "phone": "Phone number",
    "credit_card": "Payment card",
    "financial_account": "Financial account",
    "financial_amount": "Financial amount",
    "national_identifier": "ID / passport number",
    "person_identifier": "Person identifier",
    "person_name": "Person name",
    "address": "Postal address",
    "geolocation": "Geolocation",
    "date_of_birth": "Date of birth",
    "ip_address": "IP address",
    "health": "Health data",
}

_TOKEN_SALT = "p170-profiling-token"


@dataclass(frozen=True)
class MaskingSummary:
    masked_value_count: int
    pii_columns: list[str]
    # Column -> the strategy that actually ran. "none" means the values were left
    # alone, whether by policy or because masking was switched off for the run.
    applied_strategies: dict[str, str]


def recommend_masking(pii_type: str | None) -> str:
    """The masking the platform proposes for a detected category."""
    if not pii_type:
        return "none"
    return DEFAULT_MASKING_BY_TYPE.get(pii_type, "partial")


def pii_type_label(pii_type: str | None) -> str:
    if not pii_type:
        return "Sensitive"
    return PII_TYPE_LABELS.get(pii_type, pii_type.replace("_", " ").title())


def detect_column(column_name: str, values: list[Any]) -> list[PiiDetection]:
    """Detect PII in one column from its name and a sample of its values."""
    detections: list[PiiDetection] = []
    seen: set[str] = set()

    name_detection = _detect_name_based(column_name)
    if name_detection:
        detections.append(name_detection)
        seen.add(name_detection.pii_type)

    text_values = [str(value).strip() for value in values if value is not None and str(value).strip()]
    if not text_values:
        return detections

    counts: dict[str, int] = {}
    for value in text_values:
        value_type = detect_value_type(value)
        if value_type:
            counts[value_type] = counts.get(value_type, 0) + 1

    for pii_type, count in counts.items():
        confidence = count / len(text_values)
        if confidence >= 0.4 and pii_type not in seen:
            detections.append(
                PiiDetection(
                    pii_type=pii_type,
                    confidence=round(confidence, 4),
                    reason=f"{count} of {len(text_values)} sampled values match the {pii_type} pattern.",
                )
            )
            seen.add(pii_type)
    return detections


def apply_strategy(value: Any, strategy: str, pii_type: str | None = None) -> Any:
    """Transform one value according to a masking strategy.

    `none` returns the value untouched, which is what keeps a reviewer-approved
    non-sensitive column readable in the report.
    """
    if value is None or strategy == "none":
        return value
    text = str(value)
    if not text:
        return value
    if strategy == "redact":
        return "[REDACTED]"
    if strategy == "full":
        return "*" * min(max(len(text), 4), 12)
    if strategy == "hash":
        return f"sha256:{_digest(text)[:12]}"
    if strategy == "tokenize":
        return f"tok_{_digest(text)[:10]}"
    return mask_value(value, pii_type)


def mask_profile_columns(
    columns: list[ColumnProfile],
    policies: dict[str, str] | None = None,
    masking_enabled: bool = True,
) -> MaskingSummary:
    """Detect PII on each column and mask the values the report will show.

    `policies` maps a column name to a masking strategy and overrides the
    recommended default; a column mapped to `none` keeps its values.
    """
    masked_count = 0
    pii_columns: list[str] = []
    applied: dict[str, str] = {}
    overrides = policies or {}

    for column in columns:
        detections = _merged_detections(column)
        if not detections:
            # A reviewer can mark a column sensitive even when no rule fires.
            if overrides.get(column.name) in {None, "none"}:
                continue
            detections = [
                PiiDetection(pii_type="custom", confidence=1.0, reason="Marked sensitive by a reviewer.")
            ]

        column.pii_detection = detections
        pii_columns.append(column.name)

        primary_type = detections[0].pii_type
        strategy = overrides.get(column.name, recommend_masking(primary_type))
        if not masking_enabled:
            strategy = "none"
        applied[column.name] = strategy
        if strategy == "none":
            continue

        masked_samples = []
        for value in column.sample_values:
            masked = apply_strategy(value, strategy, primary_type)
            masked_count += int(masked != value)
            masked_samples.append(masked)
        column.sample_values = masked_samples

        masked_top_values = []
        for item in column.top_values:
            masked = apply_strategy(item.value, strategy, primary_type)
            masked_count += int(masked != item.value)
            masked_top_values.append(TopValue(value=masked, count=item.count))
        column.top_values = masked_top_values

        # min/max leak raw endpoints for text identifiers; numeric ranges stay useful.
        if strategy != "none" and isinstance(column.min, str):
            column.min = apply_strategy(column.min, strategy, primary_type)
        if strategy != "none" and isinstance(column.max, str):
            column.max = apply_strategy(column.max, strategy, primary_type)

    return MaskingSummary(
        masked_value_count=masked_count,
        pii_columns=pii_columns,
        applied_strategies=applied,
    )


def mask_value(value: Any, pii_type: str | None = None) -> Any:
    """Type-aware partial masking: keep enough shape to be recognisable, hide the rest."""
    if value is None:
        return None
    text = str(value)
    pii_type = pii_type or detect_value_type(text)
    if pii_type == "email":
        return _mask_email(text)
    if pii_type == "phone":
        return _mask_keep_suffix(text, 2)
    if pii_type in {"credit_card", "national_identifier", "person_identifier", "financial_account"}:
        return _mask_keep_suffix(text, 4)
    if pii_type in {"person_name", "address", "geolocation", "health"}:
        return "[REDACTED]"
    if pii_type == "date_of_birth":
        return "****-**-**"
    if pii_type == "ip_address":
        parts = text.split(".")
        return ".".join(parts[:2] + ["*", "*"]) if len(parts) == 4 else "[REDACTED]"
    return value


def mask_text(text: str) -> str:
    """Mask common PII embedded in free-form chat before persistence or tracing."""
    masked = EMAIL_IN_TEXT_RE.sub(lambda match: _mask_email(match.group(0)), text)
    masked = IP_IN_TEXT_RE.sub(lambda match: str(mask_value(match.group(0), "ip_address")), masked)
    masked = CARD_IN_TEXT_RE.sub(lambda match: str(mask_value(match.group(0), "credit_card")), masked)
    return PHONE_IN_TEXT_RE.sub(lambda match: str(mask_value(match.group(0), "phone")), masked)


def detect_value_type(text: str) -> str | None:
    stripped = text.strip()
    if EMAIL_RE.match(stripped):
        return "email"
    if IP_RE.match(stripped):
        return "ip_address"
    if IBAN_RE.match(stripped.replace(" ", "").upper()):
        return "financial_account"
    if CARD_RE.match(stripped.replace(" ", "").replace("-", "")):
        return "credit_card"
    if PHONE_RE.match(stripped):
        return "phone"
    if PASSPORT_RE.match(stripped.upper()):
        return "national_identifier"
    if NATIONAL_ID_RE.match(stripped):
        return "national_identifier"
    if DATE_OF_BIRTH_RE.match(stripped):
        return "date_of_birth"
    return None


def _merged_detections(column: ColumnProfile) -> list[PiiDetection]:
    detections = list(column.pii_detection)
    detected_types = {detection.pii_type for detection in detections}
    name_detection = _detect_name_based(column.name)
    if name_detection and name_detection.pii_type not in detected_types:
        detections.append(name_detection)
        detected_types.add(name_detection.pii_type)

    values = list(column.sample_values) + [item.value for item in column.top_values]
    value_counts: dict[str, int] = {}
    for value in values:
        value_type = detect_value_type(str(value)) if value is not None else None
        if value_type:
            value_counts[value_type] = value_counts.get(value_type, 0) + 1
    total = max(len([value for value in values if value is not None]), 1)
    for pii_type, count in value_counts.items():
        confidence = count / total
        if confidence >= 0.4 and pii_type not in detected_types:
            detections.append(PiiDetection(
                pii_type=pii_type,
                confidence=confidence,
                reason=f"Sampled values match {pii_type} pattern.",
            ))
    return detections


def _detect_name_based(column_name: str) -> PiiDetection | None:
    normalized = column_name.lower().replace("-", "_").replace(" ", "_")
    # Longest token first so `credit_card` beats `card`, `full_name` beats `name`.
    for token in sorted(NAME_RULES, key=len, reverse=True):
        if token in normalized:
            pii_type = NAME_RULES[token]
            return PiiDetection(
                pii_type=pii_type,
                confidence=0.8,
                reason=f"Column name suggests {pii_type_label(pii_type).lower()}.",
            )
    return None


def _digest(text: str) -> str:
    return hashlib.sha256(f"{_TOKEN_SALT}:{text}".encode()).hexdigest()


def _mask_email(value: str) -> str:
    match = EMAIL_RE.match(value)
    if not match:
        return "[REDACTED_EMAIL]"
    local, domain = value.split("@", 1)
    prefix = local[:2] if len(local) >= 2 else local[:1]
    return f"{prefix}***@{domain}"


def _mask_keep_suffix(value: str, suffix_length: int) -> str:
    digits = re.sub(r"\D", "", value)
    if not digits:
        return "[REDACTED]"
    suffix = digits[-suffix_length:]
    return f"{'*' * max(len(digits) - suffix_length, 4)}{suffix}"
