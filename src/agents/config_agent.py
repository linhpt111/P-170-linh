"""Turn a request in words into a profiling configuration the analyst can review.

Two paths produce the same shape. The LLM path reads the instruction, the column
list and any uploaded requirement document, and answers with a configuration.
The deterministic path runs when no model is reachable, or when the model returns
something that does not validate — it is keyword-driven and never guesses a
column that is not in the schema.

Nothing here executes anything. The output is a draft; the run happens only after
the analyst confirms it.
"""

from __future__ import annotations

import json
import re
from uuid import uuid4

from src.agents.persistence import agent_repository
from src.agents.pii import recommend_masking
from src.analysis import test_eligibility
from src.models.schemas import (
    DataQualityRule,
    PiiMaskingPolicy,
    ProfilingConfigDraft,
    ProfilingConfigRequest,
    ProfilingRunConfig,
    StatisticalTestSpec,
)
from src.profiling.planner import METRIC_GROUPS
from src.profiling.quality_rules import RULE_CATALOG
from src.services.llm import get_llm

MAX_DOCUMENT_CHARS = 8000

# Keyword sets are matched against accent-stripped lowercase text, so Vietnamese
# requirements written without diacritics match the same way English ones do.
PII_TERMS = (
    "pii", "mask", "masking", "privacy", "sensitive", "personal", "anonymise",
    "anonymize", "redact", "che", "an danh", "nhay cam", "du lieu ca nhan",
)
COMPLETENESS_TERMS = ("null", "missing", "complete", "required", "mandatory", "thieu", "bat buoc", "rong")
UNIQUE_TERMS = ("unique", "duplicate", "primary key", "distinct", "trung", "khoa chinh", "duy nhat")
RANGE_TERMS = ("range", "between", "min", "max", "bound", "valid value", "khoang", "gioi han")
ACCEPTED_TERMS = ("accepted values", "allowed values", "category", "enum", "domain", "gia tri hop le")
FRESHNESS_TERMS = ("fresh", "recent", "stale", "up to date", "cap nhat", "moi nhat")
CORRELATION_TERMS = ("correlation", "correlate", "relationship", "tuong quan", "lien he")
OUTLIER_TERMS = ("outlier", "anomaly", "extreme", "ngoai le", "bat thuong")
TEST_TERMS = {
    "pearson-correlation": ("pearson", "linear correlation"),
    "spearman-correlation": ("spearman", "rank correlation", "monotonic"),
    "independent-t-test": ("t-test", "t test", "ttest", "compare two", "two groups"),
    "chi-square-independence": ("chi-square", "chi square", "chisquare", "independence"),
    "one-way-anova": ("anova", "compare groups", "group means"),
}
MASKING_TERMS = {
    "redact": ("redact", "remove", "xoa"),
    "hash": ("hash", "hashed", "bam"),
    "tokenize": ("token", "tokenize", "surrogate"),
    "full": ("full mask", "fully mask", "hide completely", "an hoan toan"),
    "partial": ("partial", "partially", "last 4", "che mot phan"),
    "none": ("do not mask", "no masking", "leave unchanged", "khong che"),
}


class ProfilingConfigAgent:
    """Writes and edits `ProfilingRunConfig` from natural language and documents."""

    def __init__(self, repository=None) -> None:
        self.repository = repository or agent_repository

    async def build(self, request: ProfilingConfigRequest, llm=None) -> ProfilingConfigDraft:
        document_text = self._read_documents(request)
        eligibility = test_eligibility.evaluate(
            request.columns,
            request.distinct_counts,
            request.source_name,
        )

        draft = await self._llm_draft(request, document_text, eligibility, llm)
        if draft is not None:
            return draft
        return self._deterministic_draft(request, document_text, eligibility)

    # ------------------------------------------------------------------ LLM path

    async def _llm_draft(
        self,
        request: ProfilingConfigRequest,
        document_text: str,
        eligibility,
        llm=None,
    ) -> ProfilingConfigDraft | None:
        try:
            model = llm or get_llm()
            response = await model.ainvoke(
                [
                    {"role": "system", "content": _system_prompt()},
                    {
                        "role": "user",
                        "content": _user_prompt(request, document_text, eligibility),
                    },
                ]
            )
        except Exception:
            return None

        payload = _extract_json(str(getattr(response, "content", "")))
        if payload is None:
            return None

        try:
            config = ProfilingRunConfig.model_validate(payload.get("config") or {})
        except Exception:
            return None

        config = self._sanitize(config, request, eligibility)
        return ProfilingConfigDraft(
            config=config,
            summary=str(payload.get("summary") or "Configuration drafted from your request."),
            changes=[str(item) for item in (payload.get("changes") or [])][:12],
            questions=[str(item) for item in (payload.get("questions") or [])][:6],
            evidence=[str(item) for item in (payload.get("evidence") or [])][:8],
            used_llm=True,
        )

    # -------------------------------------------------------- deterministic path

    def _deterministic_draft(
        self,
        request: ProfilingConfigRequest,
        document_text: str,
        eligibility,
    ) -> ProfilingConfigDraft:
        text = _normalize(f"{request.instruction}\n{document_text}")
        column_names = [column.name for column in request.columns]
        base = request.current_config or ProfilingRunConfig()

        config = base.model_copy(deep=True)
        changes: list[str] = []
        questions: list[str] = []
        evidence: list[str] = []

        mentioned = _mentioned_columns(text, column_names)
        if mentioned:
            config.columns = mentioned
            changes.append(f"Scoped profiling to {len(mentioned)} named column(s).")
            evidence.append(f"Columns named in the request: {', '.join(mentioned[:8])}.")
        elif not config.columns:
            config.columns = []

        if not config.metrics:
            config.metrics = list(METRIC_GROUPS)

        if _matches(text, OUTLIER_TERMS):
            if "outlier_detection" not in config.metrics:
                config.metrics.append("outlier_detection")
                changes.append("Enabled outlier detection.")
            evidence.append("Requirement mentions outliers or anomalies.")

        if _matches(text, CORRELATION_TERMS):
            config.options.correlation_enabled = True
            if "correlations" not in config.sections:
                config.sections.append("correlations")
            changes.append("Included correlation analysis.")

        rules, rule_changes, rule_questions = self._rules_from_text(text, request, config)
        if rules:
            existing = {(rule.rule_type, rule.column) for rule in config.rules}
            for rule in rules:
                if (rule.rule_type, rule.column) not in existing:
                    config.rules.append(rule)
            changes.extend(rule_changes)
            questions.extend(rule_questions)

        if _matches(text, PII_TERMS):
            strategy = _requested_masking(text)
            policies = self._pii_policies(request, mentioned, strategy)
            if policies:
                config.pii_policies = policies
                config.pii_detection_enabled = True
                config.pii_masking_enabled = strategy != "none"
                changes.append(
                    f"Set masking on {len(policies)} sensitive column(s)"
                    + (f" using {strategy}." if strategy else " using the recommended behaviour.")
                )
                evidence.append("Requirement mentions privacy or masking.")
            else:
                questions.append("Which columns should be treated as sensitive? None were detected.")

        tests, test_questions = self._tests_from_text(text, eligibility)
        if tests:
            config.tests = tests
            if "hypothesis_tests" not in config.sections:
                config.sections.append("hypothesis_tests")
            changes.append(f"Added {len(tests)} hypothesis test(s) with compatible columns.")
        questions.extend(test_questions)

        if not changes:
            changes.append("No change: the request did not name a column, metric, rule, or test.")
            questions.append(
                "Tell me which columns to profile, what to validate, or which columns are sensitive."
            )

        return ProfilingConfigDraft(
            config=config,
            summary=_summarize(config),
            changes=changes,
            questions=list(dict.fromkeys(questions))[:6],
            evidence=evidence[:8],
            used_llm=False,
        )

    def _rules_from_text(
        self,
        text: str,
        request: ProfilingConfigRequest,
        config: ProfilingRunConfig,
    ) -> tuple[list[DataQualityRule], list[str], list[str]]:
        rules: list[DataQualityRule] = []
        changes: list[str] = []
        questions: list[str] = []
        targets = config.columns or [column.name for column in request.columns]

        if _matches(text, COMPLETENESS_TERMS):
            for column in targets[:12]:
                rules.append(
                    DataQualityRule(
                        id=f"rule_{uuid4().hex[:8]}",
                        rule_type="not_null",
                        column=column,
                        severity="warning",
                        description="Completeness requested in the profiling request.",
                    )
                )
            changes.append(f"Added not-null checks on {min(len(targets), 12)} column(s).")

        if _matches(text, UNIQUE_TERMS):
            candidates = [name for name in targets if name.lower().endswith("id")] or targets[:3]
            for column in candidates[:6]:
                rules.append(
                    DataQualityRule(
                        id=f"rule_{uuid4().hex[:8]}",
                        rule_type="unique",
                        column=column,
                        severity="warning",
                        description="Uniqueness requested in the profiling request.",
                    )
                )
            changes.append(f"Added uniqueness checks on {min(len(candidates), 6)} column(s).")

        if _matches(text, RANGE_TERMS):
            questions.append("Which column and which minimum/maximum should the range rule enforce?")

        if _matches(text, ACCEPTED_TERMS):
            questions.append("Which values are allowed, and on which column?")

        if _matches(text, FRESHNESS_TERMS):
            temporal = [
                column.name
                for column in request.columns
                if any(token in column.data_type.upper() for token in ("DATE", "TIME"))
            ]
            for column in temporal[:3]:
                rules.append(
                    DataQualityRule(
                        id=f"rule_{uuid4().hex[:8]}",
                        rule_type="freshness",
                        column=column,
                        params={"max_age_days": 30},
                        severity="warning",
                        description="Freshness requested in the profiling request.",
                    )
                )
            if temporal:
                changes.append(f"Added a 30-day freshness check on {min(len(temporal), 3)} column(s).")
            else:
                questions.append("No date column was found; which column carries the load timestamp?")

        return rules, changes, questions

    def _pii_policies(
        self,
        request: ProfilingConfigRequest,
        mentioned: list[str],
        strategy: str | None,
    ) -> list[PiiMaskingPolicy]:
        detected = [item for item in request.pii_columns if item.is_pii]
        scoped = [item for item in detected if not mentioned or item.column in mentioned] or detected
        return [
            PiiMaskingPolicy(
                column=item.column,
                is_pii=True,
                pii_type=item.pii_type,
                confidence=item.confidence,
                masking=strategy or item.recommended_masking or recommend_masking(item.pii_type),
                decided_by="agent",
                reason=item.reason,
            )
            for item in scoped
        ]

    def _tests_from_text(self, text: str, eligibility) -> tuple[list[StatisticalTestSpec], list[str]]:
        by_type = {item.test_type: item for item in eligibility.tests}
        specs: list[StatisticalTestSpec] = []
        questions: list[str] = []

        for test_type, terms in TEST_TERMS.items():
            if not _matches(text, terms):
                continue
            definition = by_type.get(test_type)
            if definition is None or not definition.runnable:
                questions.append(
                    f"No column in this source satisfies the requirements for {test_type.replace('-', ' ')}."
                )
                continue
            spec = _spec_from_roles(test_type, definition)
            if spec is None:
                questions.append(f"Which columns should {test_type.replace('-', ' ')} use?")
                continue
            specs.append(spec)
        return specs, questions

    # ------------------------------------------------------------------ helpers

    def _read_documents(self, request: ProfilingConfigRequest) -> str:
        if not request.document_ids:
            return ""
        documents = self.repository.get_knowledge_documents(request.user_id, request.document_ids)
        joined = "\n\n".join(document.extracted_text or document.summary for document in documents)
        return joined[:MAX_DOCUMENT_CHARS]

    def _sanitize(
        self,
        config: ProfilingRunConfig,
        request: ProfilingConfigRequest,
        eligibility,
    ) -> ProfilingRunConfig:
        """Keep the model inside the real schema: no invented columns, no invalid tests."""
        known = {column.name for column in request.columns}
        if known:
            config.columns = [name for name in config.columns if name in known]
            config.rules = [
                rule for rule in config.rules if rule.column is None or rule.column in known
            ]
            config.pii_policies = [
                policy for policy in config.pii_policies if policy.column in known
            ]

        config.metrics = [group for group in config.metrics if group in METRIC_GROUPS]
        by_type = {item.test_type: item for item in eligibility.tests}
        config.tests = [
            spec for spec in config.tests if _test_is_valid(spec, by_type.get(_test_key(spec)))
        ]
        return config


def _test_key(spec: StatisticalTestSpec) -> str:
    return spec.test_type.replace("_", "-")


def _test_is_valid(spec: StatisticalTestSpec, definition) -> bool:
    """A test survives only if every role it fills names an eligible column."""
    if definition is None or not definition.runnable:
        return False
    for role in definition.roles:
        chosen = getattr(spec, role.role, None)
        if not chosen or chosen not in role.columns:
            return False
    return True


def _spec_from_roles(test_type: str, definition) -> StatisticalTestSpec | None:
    values: dict[str, str] = {}
    used: set[str] = set()
    for role in definition.roles:
        candidates = [name for name in role.columns if name not in used]
        if not candidates:
            return None
        values[role.role] = candidates[0]
        used.add(candidates[0])
    return StatisticalTestSpec(test_type=test_type.replace("-", "_"), **values)


def _mentioned_columns(text: str, column_names: list[str]) -> list[str]:
    mentioned = []
    for name in column_names:
        normalized = _normalize(name)
        if len(normalized) >= 3 and normalized in text:
            mentioned.append(name)
    return mentioned


def _requested_masking(text: str) -> str | None:
    for strategy, terms in MASKING_TERMS.items():
        if _matches(text, terms):
            return strategy
    return None


def _matches(text: str, terms) -> bool:
    return any(term in text for term in terms)


def _normalize(text: str) -> str:
    import unicodedata

    decomposed = unicodedata.normalize("NFKD", text or "")
    ascii_text = "".join(char for char in decomposed if not unicodedata.combining(char))
    return ascii_text.lower()


def _summarize(config: ProfilingRunConfig) -> str:
    scope = f"{len(config.columns)} selected column(s)" if config.columns else "every column"
    parts = [
        f"Profiles {scope} with {len(config.metrics) or len(METRIC_GROUPS)} metric group(s)",
        f"{len(config.rules)} validation rule(s)",
        f"{len(config.tests)} hypothesis test(s)",
    ]
    if config.pii_policies:
        parts.append(f"{len(config.pii_policies)} masked column(s)")
    return ", ".join(parts) + "."


def _extract_json(content: str) -> dict | None:
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", content, re.DOTALL)
    candidate = fenced.group(1) if fenced else content
    start = candidate.find("{")
    end = candidate.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        parsed = json.loads(candidate[start : end + 1])
    except json.JSONDecodeError:
        return None
    return parsed if isinstance(parsed, dict) else None


def _system_prompt() -> str:
    rule_types = ", ".join(rule["rule_type"] for rule in RULE_CATALOG)
    metric_groups = ", ".join(METRIC_GROUPS)
    return (
        "You configure a data profiling run. Answer with a single JSON object and nothing else.\n"
        "Shape: {\"config\": ProfilingRunConfig, \"summary\": string, \"changes\": [string], "
        "\"questions\": [string], \"evidence\": [string]}.\n"
        "ProfilingRunConfig fields: columns (list of column names), metrics (list from: "
        f"{metric_groups}), sections, rules (rule_type from: {rule_types}; with column and params), "
        "tests (test_type, x_column, y_column, value_column, group_column, alpha), "
        "pii_policies (column, is_pii, pii_type, masking from none|partial|full|redact|hash|tokenize), "
        "pii_detection_enabled, pii_masking_enabled, options "
        "(sampling_enabled, sample_size, null_warning_threshold, outlier_method, "
        "correlation_enabled, top_values_limit, pattern_detection).\n"
        "Rules: use only column names given to you; never invent one. Assign a statistical test only "
        "to columns listed as eligible for that role. When the request is ambiguous, still produce a "
        "config and put the ambiguity in questions. Never execute anything; this is a draft for review."
    )


def _user_prompt(request: ProfilingConfigRequest, document_text: str, eligibility) -> str:
    columns = "\n".join(
        f"- {column.name} ({column.data_type})"
        + (f", {request.distinct_counts[column.name]} distinct" if column.name in request.distinct_counts else "")
        for column in request.columns[:200]
    )
    eligible = "\n".join(
        f"- {test.test_type}: "
        + "; ".join(f"{role.role}={role.columns[:12]}" for role in test.roles)
        for test in eligibility.tests
        if test.runnable
    )
    detected = "\n".join(
        f"- {item.column}: {item.pii_type} ({item.confidence:.0%}), recommended {item.recommended_masking}"
        for item in request.pii_columns
        if item.is_pii
    )
    current = (
        json.dumps(request.current_config.model_dump(), default=str)[:3000]
        if request.current_config
        else "none"
    )
    sections = [
        f"Source: {request.source_name or 'unnamed'}",
        f"Analyst request: {request.instruction or '(none)'}",
        f"Columns:\n{columns or '(none)'}",
        f"Eligible test columns:\n{eligible or '(no test can run on this source)'}",
        f"Detected sensitive columns:\n{detected or '(none detected)'}",
        f"Current configuration: {current}",
    ]
    if document_text:
        sections.append(f"Requirement document extract:\n{document_text}")
    return "\n\n".join(sections)


config_agent = ProfilingConfigAgent()
