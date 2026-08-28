"""Render a persisted profiling report as a PDF.

ReportLab is used rather than an HTML-to-PDF engine because it is pure Python and
needs no native GTK/Cairo stack, which keeps report export working on Windows.
The PDF is built from the stored report JSON, so it never depends on the browser
having rendered the charts.
"""

from __future__ import annotations

from datetime import UTC, datetime
from io import BytesIO

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    KeepTogether,
    PageBreak,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from src.models.schemas import ProfileResult

ACCENT = colors.HexColor("#0F6CBD")
MUTED = colors.HexColor("#605E5C")
LINE = colors.HexColor("#E1DFDD")
WARNING = colors.HexColor("#B45309")
CRITICAL = colors.HexColor("#C4314B")

SEVERITY_COLORS = {"critical": CRITICAL, "warning": WARNING, "info": ACCENT}
MAX_COLUMN_ROWS = 60
MAX_FINDINGS = 80
MAX_CORRELATIONS = 20


def build_report_pdf(report: ProfileResult, generated_for: str = "") -> bytes:
    """Return the PDF bytes for one profiling report."""
    buffer = BytesIO()
    document = SimpleDocTemplate(
        buffer,
        pagesize=landscape(A4),
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title=f"Profiling report - {report.source.name}",
        author="Fabric Data profiling platform",
    )
    styles = _styles()
    story: list[object] = []

    story.extend(_header(report, generated_for, styles))
    story.append(Spacer(1, 6 * mm))
    story.extend(_summary_table(report, styles))
    story.append(Spacer(1, 6 * mm))
    story.extend(_columns_table(report, styles))
    story.append(PageBreak())
    story.extend(_findings_table(report, styles))
    story.append(Spacer(1, 6 * mm))
    story.extend(_correlations_table(report, styles))
    story.append(PageBreak())
    story.extend(_pii_table(report, styles))
    story.append(Spacer(1, 6 * mm))
    story.extend(_validation_table(report, styles))
    story.append(Spacer(1, 6 * mm))
    story.extend(_tests_table(report, styles))
    story.append(Spacer(1, 6 * mm))
    story.extend(_cleaning_table(report, styles))
    story.append(Spacer(1, 6 * mm))
    story.extend(_insights_block(report, styles))

    document.build(story, onLaterPages=_page_footer, onFirstPage=_page_footer)
    return buffer.getvalue()


def _styles() -> dict[str, ParagraphStyle]:
    base = getSampleStyleSheet()
    return {
        "title": ParagraphStyle(
            "ReportTitle", parent=base["Title"], fontSize=18, leading=22, alignment=TA_LEFT, spaceAfter=2
        ),
        "kicker": ParagraphStyle(
            "Kicker", parent=base["Normal"], fontSize=8, leading=10, textColor=ACCENT, spaceAfter=2
        ),
        "meta": ParagraphStyle("Meta", parent=base["Normal"], fontSize=8.5, leading=12, textColor=MUTED),
        "section": ParagraphStyle(
            "Section", parent=base["Heading2"], fontSize=12, leading=15, spaceBefore=2, spaceAfter=4
        ),
        "cell": ParagraphStyle("Cell", parent=base["Normal"], fontSize=7.5, leading=9.5),
        "note": ParagraphStyle("Note", parent=base["Normal"], fontSize=8, leading=11, textColor=MUTED),
    }


def _header(report: ProfileResult, generated_for: str, styles: dict[str, ParagraphStyle]) -> list[object]:
    metadata = report.profile_metadata
    facts = [
        metadata.engine,
        metadata.profile_mode,
        f"v{metadata.profiling_version}",
        f"outliers: {metadata.outlier_method}",
        f"correlation: {metadata.correlation_method}",
    ]
    if metadata.sampled and metadata.sample_size:
        facts.append(f"sampled {metadata.sample_size:,} rows")
    exported = datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")
    who = f" - exported by {generated_for}" if generated_for else ""
    return [
        Paragraph("DATA PROFILING REPORT", styles["kicker"]),
        Paragraph(_escape(report.source.name), styles["title"]),
        Paragraph(
            f"{_escape(report.source.type)} &bull; profiled {_escape(metadata.generated_at)}<br/>"
            f"{_escape(' &bull; '.join(facts))}<br/>"
            f"Exported {exported}{_escape(who)}",
            styles["meta"],
        ),
    ]


def _summary_table(report: ProfileResult, styles: dict[str, ParagraphStyle]) -> list[object]:
    summary = report.dataset_summary
    quality = report.quality_summary
    nulls = sum(column.null_count for column in report.columns)
    cells = summary.row_count * summary.column_count
    missing = f"{(nulls / cells * 100):.2f}%" if cells else "-"
    data = [
        ["Rows", "Columns", "Missing cells", "Critical", "Warnings", "Info"],
        [
            f"{summary.row_count:,}",
            f"{summary.column_count:,}",
            missing,
            str(quality.critical_count),
            str(quality.warning_count),
            str(quality.info_count),
        ],
    ]
    table = Table(data, hAlign="LEFT", colWidths=[42 * mm] * 6)
    table.setStyle(
        TableStyle(
            [
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, 0), 8),
                ("TEXTCOLOR", (0, 0), (-1, 0), MUTED),
                ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 1), (-1, 1), 14),
                ("TEXTCOLOR", (3, 1), (3, 1), CRITICAL if quality.critical_count else colors.black),
                ("TEXTCOLOR", (4, 1), (4, 1), WARNING if quality.warning_count else colors.black),
                ("LINEBELOW", (0, 0), (-1, 0), 0.5, LINE),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    return [Paragraph("Dataset summary", styles["section"]), table]


def _columns_table(report: ProfileResult, styles: dict[str, ParagraphStyle]) -> list[object]:
    header = ["Column", "Type", "Nulls", "Null %", "Distinct", "Min", "Max", "Mean", "Median", "PII"]
    rows: list[list[object]] = [[Paragraph(f"<b>{text}</b>", styles["cell"]) for text in header]]
    shown = report.columns[:MAX_COLUMN_ROWS]
    for column in shown:
        rows.append(
            [
                Paragraph(_escape(column.name), styles["cell"]),
                Paragraph(_escape(column.data_type), styles["cell"]),
                f"{column.null_count:,}",
                f"{column.null_ratio * 100:.1f}%",
                f"{column.distinct_count:,}",
                Paragraph(_short(column.min), styles["cell"]),
                Paragraph(_short(column.max), styles["cell"]),
                _number(column.avg),
                _number(column.median),
                "yes" if column.pii_detection else "-",
            ]
        )

    table = Table(
        rows,
        repeatRows=1,
        hAlign="LEFT",
        colWidths=[46 * mm, 20 * mm, 17 * mm, 15 * mm, 19 * mm, 30 * mm, 30 * mm, 22 * mm, 22 * mm, 12 * mm],
    )
    table.setStyle(_grid_style(len(rows)))
    story: list[object] = [Paragraph(f"Columns ({len(report.columns)})", styles["section"]), table]
    if len(report.columns) > len(shown):
        story.append(Spacer(1, 2 * mm))
        story.append(
            Paragraph(
                f"Showing the first {len(shown)} of {len(report.columns)} columns. "
                "Open the report in the app for the full list.",
                styles["note"],
            )
        )
    return story


def _findings_table(report: ProfileResult, styles: dict[str, ParagraphStyle]) -> list[object]:
    if not report.findings:
        return [
            Paragraph("Findings", styles["section"]),
            Paragraph("No findings were raised for this dataset.", styles["note"]),
        ]

    order = {"critical": 0, "warning": 1, "info": 2}
    findings = sorted(report.findings, key=lambda item: order.get(item.severity, 3))[:MAX_FINDINGS]
    rows: list[list[object]] = [
        [Paragraph(f"<b>{text}</b>", styles["cell"]) for text in ("Severity", "Column", "Finding")]
    ]
    for finding in findings:
        colour = SEVERITY_COLORS.get(finding.severity, MUTED)
        rows.append(
            [
                Paragraph(f'<font color="{colour.hexval()}"><b>{_escape(finding.severity)}</b></font>', styles["cell"]),
                Paragraph(_escape(finding.column or "dataset"), styles["cell"]),
                Paragraph(_escape(finding.message), styles["cell"]),
            ]
        )
    table = Table(rows, repeatRows=1, hAlign="LEFT", colWidths=[22 * mm, 42 * mm, 205 * mm])
    table.setStyle(_grid_style(len(rows)))
    story: list[object] = [Paragraph(f"Findings ({len(report.findings)})", styles["section"]), table]
    if len(report.findings) > len(findings):
        story.append(Spacer(1, 2 * mm))
        story.append(Paragraph(f"Showing {len(findings)} of {len(report.findings)} findings.", styles["note"]))
    return story


def _correlations_table(report: ProfileResult, styles: dict[str, ParagraphStyle]) -> list[object]:
    correlations = report.relationships.correlations[:MAX_CORRELATIONS]
    if not correlations:
        return [
            Paragraph("Correlations", styles["section"]),
            Paragraph("No numeric correlations were returned for this dataset.", styles["note"]),
        ]
    rows: list[list[object]] = [
        [Paragraph(f"<b>{text}</b>", styles["cell"]) for text in ("Left column", "Right column", "Coefficient", "Strength")]
    ]
    for item in correlations:
        rows.append(
            [
                Paragraph(_escape(item.left_column), styles["cell"]),
                Paragraph(_escape(item.right_column), styles["cell"]),
                f"{item.coefficient:.4f}",
                Paragraph(_escape(item.strength), styles["cell"]),
            ]
        )
    table = Table(rows, repeatRows=1, hAlign="LEFT", colWidths=[80 * mm, 80 * mm, 30 * mm, 30 * mm])
    table.setStyle(_grid_style(len(rows)))
    return [
        KeepTogether([Paragraph(f"Correlations ({report.profile_metadata.correlation_method})", styles["section"]), table])
    ]


def _pii_table(report: ProfileResult, styles: dict[str, ParagraphStyle]) -> list[object]:
    """Sensitive columns and the masking each one carries.

    The export inherits the masking already applied to the report, so this table
    states policy, never a value. An unmasked column is called out because the
    exported file travels further than the screen it came from.
    """
    summary = report.pii_summary
    if not summary.policies:
        return [
            Paragraph("PII and masking", styles["section"]),
            Paragraph(
                "PII detection was disabled for this run."
                if not summary.masking_enabled and not summary.detected_columns
                else "No sensitive column was detected or marked in this dataset.",
                styles["note"],
            ),
        ]

    rows: list[list[object]] = [
        [Paragraph(f"<b>{text}</b>", styles["cell"]) for text in ("Column", "Classified as", "Confidence", "Masking", "Decided by")]
    ]
    for policy in summary.policies[:60]:
        rows.append(
            [
                Paragraph(_escape(policy.column), styles["cell"]),
                Paragraph(_escape(policy.pii_type or ("sensitive" if policy.is_pii else "not sensitive")), styles["cell"]),
                Paragraph(f"{policy.confidence:.0%}" if policy.confidence else "-", styles["cell"]),
                Paragraph(_escape(policy.masking), styles["cell"]),
                Paragraph(_escape(policy.decided_by), styles["cell"]),
            ]
        )
    table = Table(rows, repeatRows=1, hAlign="LEFT", colWidths=[60 * mm, 50 * mm, 25 * mm, 30 * mm, 30 * mm])
    table.setStyle(_grid_style(len(rows)))

    story: list[object] = [
        Paragraph(f"PII and masking ({len(summary.masked_columns)} masked)", styles["section"]),
        table,
    ]
    if summary.unmasked_pii_columns:
        story.append(
            Paragraph(
                "Warning: these sensitive columns are exported unmasked: "
                f"{_escape(', '.join(summary.unmasked_pii_columns))}.",
                styles["note"],
            )
        )
    return story


def _validation_table(report: ProfileResult, styles: dict[str, ParagraphStyle]) -> list[object]:
    if not report.validations:
        return [
            Paragraph("Validation results", styles["section"]),
            Paragraph("No data quality rules were configured for this run.", styles["note"]),
        ]

    rows: list[list[object]] = [
        [Paragraph(f"<b>{text}</b>", styles["cell"]) for text in ("Status", "Rule", "Column", "Expected", "Observed")]
    ]
    for item in report.validations[:60]:
        colour = SEVERITY_COLORS.get("critical" if item.status == "failed" else "info", MUTED)
        rows.append(
            [
                Paragraph(f'<font color="{colour.hexval()}"><b>{_escape(item.status)}</b></font>', styles["cell"]),
                Paragraph(_escape(item.rule_type.replace("_", " ")), styles["cell"]),
                Paragraph(_escape(item.column or "whole source"), styles["cell"]),
                Paragraph(_escape(item.expected or "-"), styles["cell"]),
                Paragraph(_escape(item.observed or "-"), styles["cell"]),
            ]
        )
    table = Table(rows, repeatRows=1, hAlign="LEFT", colWidths=[22 * mm, 45 * mm, 45 * mm, 60 * mm, 55 * mm])
    table.setStyle(_grid_style(len(rows)))

    summary = report.validation_summary
    return [
        Paragraph(
            f"Validation results ({summary.passed} passed, {summary.failed} failed, {summary.skipped} skipped)",
            styles["section"],
        ),
        table,
    ]


def _tests_table(report: ProfileResult, styles: dict[str, ParagraphStyle]) -> list[object]:
    if not report.hypothesis_tests:
        return [
            Paragraph("Hypothesis tests", styles["section"]),
            Paragraph("No statistical tests were run with this profile.", styles["note"]),
        ]

    rows: list[list[object]] = [
        [Paragraph(f"<b>{text}</b>", styles["cell"]) for text in ("Test", "Columns", "Statistic", "p-value", "Significant", "Interpretation")]
    ]
    for test in report.hypothesis_tests[:30]:
        rows.append(
            [
                Paragraph(_escape(test.test_type.replace("_", " ")), styles["cell"]),
                Paragraph(_escape(", ".join(test.columns)), styles["cell"]),
                Paragraph(_number(test.statistic), styles["cell"]),
                Paragraph(_number(test.p_value), styles["cell"]),
                Paragraph("yes" if test.significant else "no", styles["cell"]),
                Paragraph(_escape(test.interpretation), styles["cell"]),
            ]
        )
    table = Table(rows, repeatRows=1, hAlign="LEFT", colWidths=[38 * mm, 45 * mm, 24 * mm, 24 * mm, 20 * mm, 118 * mm])
    table.setStyle(_grid_style(len(rows)))
    return [Paragraph(f"Hypothesis tests ({len(report.hypothesis_tests)})", styles["section"]), table]


def _cleaning_table(report: ProfileResult, styles: dict[str, ParagraphStyle]) -> list[object]:
    if not report.cleaning_recommendations:
        return []

    rows: list[list[object]] = [
        [Paragraph(f"<b>{text}</b>", styles["cell"]) for text in ("Severity", "Column", "Issue", "Recommended action")]
    ]
    for item in report.cleaning_recommendations[:40]:
        colour = SEVERITY_COLORS.get(item.severity, MUTED)
        rows.append(
            [
                Paragraph(f'<font color="{colour.hexval()}"><b>{_escape(item.severity)}</b></font>', styles["cell"]),
                Paragraph(_escape(item.column or "dataset"), styles["cell"]),
                Paragraph(_escape(item.issue), styles["cell"]),
                Paragraph(_escape(item.action), styles["cell"]),
            ]
        )
    table = Table(rows, repeatRows=1, hAlign="LEFT", colWidths=[22 * mm, 40 * mm, 100 * mm, 107 * mm])
    table.setStyle(_grid_style(len(rows)))
    return [
        Paragraph(f"Cleaning recommendations ({len(report.cleaning_recommendations)})", styles["section"]),
        table,
        Paragraph("These are proposals. No source data was modified by this platform.", styles["note"]),
    ]


def _insights_block(report: ProfileResult, styles: dict[str, ParagraphStyle]) -> list[object]:
    story: list[object] = []
    if report.agent_insights:
        story.append(Paragraph("Agent insights", styles["section"]))
        for insight in report.agent_insights[:12]:
            story.append(Paragraph(f"<b>{_escape(insight.title)}</b>: {_escape(insight.detail)}", styles["note"]))
    if report.hitl_summary:
        story.append(Spacer(1, 3 * mm))
        story.append(
            Paragraph(
                "Human review: "
                f"{report.hitl_summary.get('pending', 0)} pending, "
                f"{report.hitl_summary.get('approved', 0)} approved, "
                f"{report.hitl_summary.get('rejected', 0)} rejected.",
                styles["note"],
            )
        )
    return story


def _grid_style(row_count: int) -> TableStyle:
    commands = [
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#FAF9F8")),
        ("LINEBELOW", (0, 0), (-1, 0), 0.6, LINE),
        ("INNERGRID", (0, 1), (-1, -1), 0.25, LINE),
        ("BOX", (0, 0), (-1, -1), 0.4, LINE),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("FONTSIZE", (0, 0), (-1, -1), 7.5),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
    ]
    for index in range(2, row_count, 2):
        commands.append(("BACKGROUND", (0, index), (-1, index), colors.HexColor("#FCFCFB")))
    return TableStyle(commands)


def _page_footer(canvas, document) -> None:
    canvas.saveState()
    canvas.setFont("Helvetica", 7.5)
    canvas.setFillColor(MUTED)
    canvas.drawString(14 * mm, 8 * mm, "Generated by the Fabric Data profiling platform")
    canvas.drawRightString(document.pagesize[0] - 14 * mm, 8 * mm, f"Page {canvas.getPageNumber()}")
    canvas.restoreState()


def _escape(value: object) -> str:
    text = "" if value is None else str(value)
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _short(value: object, limit: int = 28) -> str:
    text = _escape(value if value is not None else "-")
    return text if len(text) <= limit else f"{text[: limit - 1]}..."


def _number(value: float | None) -> str:
    if value is None:
        return "-"
    return f"{value:,.4g}"
