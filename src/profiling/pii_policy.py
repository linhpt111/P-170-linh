"""Column-level PII policy: detect, let a human override, then mask consistently.

The rule the whole platform follows is here: raw source data is never rewritten.
Masking is applied to what is *shown* — report previews, agent context, traces,
HITL evidence and exports — so the source of truth stays intact while nothing
downstream leaks a raw sensitive value.
"""

from __future__ import annotations

from typing import Any

from src.agents.pii import (
    apply_strategy,
    detect_column,
    mask_profile_columns,
    pii_type_label,
    recommend_masking,
)
from src.models.schemas import (
    ColumnProfile,
    PiiColumnAssessment,
    PiiMaskingPolicy,
    PiiMaskPreviewResult,
    PiiMaskPreviewSample,
    PiiSummary,
    ProfileResult,
)


def assess_profile_columns(columns: list[ColumnProfile]) -> list[PiiColumnAssessment]:
    """Classify every profiled column and propose a masking behaviour for it."""
    assessments: list[PiiColumnAssessment] = []
    for column in columns:
        values = list(column.sample_values) + [item.value for item in column.top_values]
        detections = list(column.pii_detection) or detect_column(column.name, values)
        primary = detections[0] if detections else None
        strategy = recommend_masking(primary.pii_type if primary else None)
        assessments.append(
            PiiColumnAssessment(
                column=column.name,
                data_type=column.data_type,
                is_pii=bool(detections),
                pii_type=primary.pii_type if primary else None,
                confidence=primary.confidence if primary else 0,
                detections=detections,
                recommended_masking=strategy,
                sample_values=[
                    apply_strategy(value, strategy, primary.pii_type if primary else None)
                    for value in column.sample_values[:5]
                ],
                reason=primary.reason if primary else "No PII rule matched this column.",
            )
        )
    return assessments


def assess_preview_columns(
    columns: list[dict[str, str]],
    rows: list[dict[str, Any]],
) -> list[PiiColumnAssessment]:
    """Classify columns straight from a schema preview, before any profiling run."""
    assessments: list[PiiColumnAssessment] = []
    for column in columns:
        name = column.get("name") or ""
        if not name:
            continue
        values = [row.get(name) for row in rows][:100]
        detections = detect_column(name, values)
        primary = detections[0] if detections else None
        strategy = recommend_masking(primary.pii_type if primary else None)
        assessments.append(
            PiiColumnAssessment(
                column=name,
                data_type=column.get("data_type", ""),
                is_pii=bool(detections),
                pii_type=primary.pii_type if primary else None,
                confidence=primary.confidence if primary else 0,
                detections=detections,
                recommended_masking=strategy,
                sample_values=[
                    apply_strategy(value, strategy, primary.pii_type if primary else None)
                    for value in values[:5]
                    if value is not None
                ],
                reason=primary.reason if primary else "No PII rule matched this column.",
            )
        )
    return assessments


def merge_policies(
    assessments: list[PiiColumnAssessment],
    user_policies: list[PiiMaskingPolicy] | None = None,
) -> list[PiiMaskingPolicy]:
    """A reviewer decision always wins over the automatic classification."""
    by_column = {policy.column: policy for policy in (user_policies or [])}
    merged: list[PiiMaskingPolicy] = []

    for assessment in assessments:
        override = by_column.pop(assessment.column, None)
        if override is not None:
            merged.append(override)
            continue
        if not assessment.is_pii:
            continue
        merged.append(
            PiiMaskingPolicy(
                column=assessment.column,
                is_pii=True,
                pii_type=assessment.pii_type,
                confidence=assessment.confidence,
                masking=assessment.recommended_masking,
                decided_by="auto",
                reason=assessment.reason,
            )
        )

    # Columns a reviewer marked that the detector never saw.
    merged.extend(by_column.values())
    return merged


def effective_strategies(
    policies: list[PiiMaskingPolicy],
    masking_enabled: bool = True,
) -> dict[str, str]:
    """Column -> masking strategy, honouring `is_pii=False` as an explicit clearance."""
    strategies: dict[str, str] = {}
    for policy in policies:
        if not policy.is_pii:
            strategies[policy.column] = "none"
            continue
        strategies[policy.column] = policy.masking if masking_enabled else "none"
    return strategies


def apply_to_profile(
    profile: ProfileResult,
    policies: list[PiiMaskingPolicy] | None = None,
    masking_enabled: bool = True,
    detection_enabled: bool = True,
) -> PiiSummary:
    """Mask the profile in place and return what a reader is allowed to know about it."""
    if not detection_enabled:
        return PiiSummary(masking_enabled=False)

    strategies = effective_strategies(policies or [], masking_enabled)
    masking = mask_profile_columns(profile.columns, strategies, masking_enabled)

    detected = list(masking.pii_columns)
    masked = [
        name for name in detected if masking.applied_strategies.get(name, "none") != "none"
    ]
    unmasked = [name for name in detected if name not in masked]

    resolved = merge_policies(assess_profile_columns(profile.columns), policies)
    return PiiSummary(
        detected_columns=detected,
        masked_columns=masked,
        unmasked_pii_columns=unmasked,
        masked_value_count=masking.masked_value_count,
        policies=resolved,
        masking_enabled=masking_enabled,
    )


def preview_masking(
    rows: list[dict[str, Any]],
    policies: list[PiiMaskingPolicy],
) -> PiiMaskPreviewResult:
    """Show the analyst what the chosen masking does before anything runs."""
    strategies = effective_strategies(policies, masking_enabled=True)
    types = {policy.column: policy.pii_type for policy in policies}
    masked_columns = [column for column, strategy in strategies.items() if strategy != "none"]

    masked_rows: list[dict[str, Any]] = []
    samples: list[PiiMaskPreviewSample] = []
    seen_columns: set[str] = set()

    for row in rows[:200]:
        masked_row: dict[str, Any] = {}
        for column, value in row.items():
            strategy = strategies.get(column, "none")
            masked_value = apply_strategy(value, strategy, types.get(column))
            masked_row[column] = masked_value
            if (
                strategy != "none"
                and value is not None
                and column not in seen_columns
                and str(value) != str(masked_value)
            ):
                seen_columns.add(column)
                samples.append(
                    PiiMaskPreviewSample(
                        column=column,
                        original=_shorten(str(value)),
                        masked=str(masked_value),
                        masking=strategy,
                    )
                )
        masked_rows.append(masked_row)

    return PiiMaskPreviewResult(rows=masked_rows, samples=samples, masked_columns=masked_columns)


def describe_policies(policies: list[PiiMaskingPolicy]) -> list[str]:
    """Human-readable policy lines for report and agent context."""
    return [
        f"{policy.column}: {pii_type_label(policy.pii_type)} -> {policy.masking}"
        for policy in policies
        if policy.is_pii
    ]


def _shorten(value: str, limit: int = 48) -> str:
    return value if len(value) <= limit else f"{value[:limit]}..."
