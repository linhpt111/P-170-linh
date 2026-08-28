"""Persistent human-in-the-loop service for governance decisions.

The store records candidates that the agent is not allowed to treat as trusted
metadata until a human reviewer approves them. PII classifications get their own
checkpoint type so a reviewer can overrule the detector — approving keeps the
masking, rejecting clears the column for raw display.
"""

from __future__ import annotations

from datetime import UTC, datetime
from uuid import uuid4

from src.agents.persistence import AgentRepository, agent_repository
from src.agents.pii import pii_type_label
from src.models.schemas import HitlDecisionRequest, HitlRecord, ProfileFinding, ProfileResult

PII_POLICY_TYPE = "pii_masking_policy"


class HitlStore:
    def __init__(self, repository: AgentRepository | None = None) -> None:
        self.repository = repository or agent_repository

    def create_from_profile(
        self,
        run_id: str,
        profile: ProfileResult,
        user_id: str = "anonymous",
    ) -> list[HitlRecord]:
        created: list[HitlRecord] = []
        seen_columns: set[str] = set()

        # One explicit checkpoint per sensitive column, carrying the masking decision.
        for policy in profile.pii_summary.policies:
            if not policy.is_pii:
                continue
            seen_columns.add(policy.column)
            created.append(
                self._save(
                    HitlRecord(
                        id=str(uuid4()),
                        run_id=run_id,
                        type=PII_POLICY_TYPE,
                        severity="critical" if policy.masking == "none" else "warning",
                        source=profile.source.name,
                        table=policy.column,
                        columns=[policy.column],
                        evidence=(
                            f"Classified as {pii_type_label(policy.pii_type)} "
                            f"({policy.confidence:.0%} confidence, set by {policy.decided_by}). "
                            f"Masking: {policy.masking}. {policy.reason}"
                        ),
                        proposed_action=(
                            "Approve to keep this classification and masking, or reject to clear the "
                            "column for unmasked display."
                        ),
                        status="pending",
                    ),
                    user_id,
                )
            )

        for finding in profile.findings:
            hitl_type = _classify_finding(finding)
            if not hitl_type:
                continue
            # The PII checkpoints above already cover these columns.
            if hitl_type == "possible_pii_column" and finding.column in seen_columns:
                continue
            created.append(
                self._save(
                    HitlRecord(
                        id=str(uuid4()),
                        run_id=run_id,
                        type=hitl_type,
                        severity=finding.severity,
                        source=profile.source.name,
                        table=finding.column or profile.source.name,
                        columns=[finding.column] if finding.column else [],
                        evidence=finding.message,
                        proposed_action=_proposed_action(hitl_type),
                        status="pending",
                    ),
                    user_id,
                )
            )
        return created

    def list_records(
        self,
        status: str | None = None,
        run_id: str | None = None,
        user_id: str | None = None,
        limit: int = 200,
        offset: int = 0,
    ) -> list[HitlRecord]:
        return self.repository.list_hitl_records(
            status=status,
            run_id=run_id,
            user_id=user_id,
            limit=limit,
            offset=offset,
        )

    def decide(self, record_id: str, status: str, request: HitlDecisionRequest) -> HitlRecord | None:
        record = self.repository.get_hitl_record(record_id)
        if not record:
            return None
        record.status = status
        record.reviewer = request.reviewer
        record.reviewed_at = datetime.now(UTC).isoformat()
        record.comment = request.comment
        saved = self.repository.save_hitl_record(record)
        self._update_run_metrics(record.run_id)
        return saved

    def _save(self, record: HitlRecord, user_id: str) -> HitlRecord:
        # user_id lives on the row, not the schema, so the API can scope the review queue.
        return self.repository.save_hitl_record(record, user_id=user_id)

    def _update_run_metrics(self, run_id: str) -> None:
        run = self.repository.get_run(run_id)
        if run is None:
            return
        records = self.repository.list_hitl_records(run_id=run_id, limit=500)
        run.metrics = {
            **run.metrics,
            "hitl_pending_count": sum(record.status == "pending" for record in records),
            "hitl_approved_count": sum(record.status == "approved" for record in records),
            "hitl_rejected_count": sum(record.status == "rejected" for record in records),
        }
        run.updated_at = datetime.now(UTC).isoformat()
        self.repository.save_run(run)


hitl_store = HitlStore()


def _classify_finding(finding: ProfileFinding) -> str | None:
    message = finding.message.lower()
    if "may contain" in message and "confidence" in message:
        return "possible_pii_column"
    if "identifier candidate" in message:
        return "possible_primary_key"
    if "identifier-like" in message and "duplicate" in message:
        return "duplicate_identifier"
    if "relationship" in message:
        return "relationship_candidate"
    if "invalid range" in message:
        return "invalid_range_assumption"
    if message.startswith("validation") and "failed" in message:
        return "failed_validation_rule"
    return None


def _proposed_action(hitl_type: str) -> str:
    actions = {
        "possible_pii_column": "Confirm whether this column must be governed and masked in downstream reports.",
        "possible_primary_key": "Approve only if the column is a trusted key in the source system.",
        "duplicate_identifier": "Confirm whether duplicates are expected or indicate a data quality issue.",
        "relationship_candidate": "Approve only after validating the relationship with domain knowledge.",
        "invalid_range_assumption": "Confirm the accepted business range before enforcing a rule.",
        "failed_validation_rule": "Confirm whether the rule is wrong or the data is wrong before acting.",
        PII_POLICY_TYPE: "Approve the classification and masking, or reject to clear the column.",
    }
    return actions.get(hitl_type, "Review and approve or reject the agent proposal.")
