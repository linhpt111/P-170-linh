/* The Inspector: a table's health at a glance, column by column detail, the
 * problems worth fixing, and exports. Everything links back to SQL, so each
 * finding can be checked (or fixed) in the editor with one click. */

import React, { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Code2,
  Download,
  FileDown,
  MessageSquare,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { downloadDataset, inspectDataset, saveBlob } from "../services/dataApi.js";
import { KIND_ICONS, compact } from "./ColumnHeader.jsx";
import { Spinner } from "../workbench/primitives.jsx";
import { t } from "../i18n/index.js";
import { sampleNote } from "./sampleNote.js";

const VIEWS = [
  { id: "overview", label: "Overview" },
  { id: "columns", label: "Columns" },
  { id: "problems", label: "Problems" },
  { id: "export", label: "Export" },
];

export function InspectorPanel({ apiBase, userId, dataset, width, onClose, onOpenSql, onAskAssistant, refreshKey }) {
  const [view, setView] = useState("overview");
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    inspectDataset(apiBase, dataset.id, userId, controller.signal)
      .then(setReport)
      .catch((problem) => {
        if (problem.name !== "AbortError") setError(problem.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [apiBase, userId, dataset.id, reload, refreshKey]);

  const problemCount = report?.problems?.length || 0;
  const sample = sampleNote(dataset);
  return (
    <aside className="wb-inspector" style={{ width }} aria-label={t("Inspector")}>
      <header className="wb-inspector-head">
        <div>
          <strong>{t("Inspector")}</strong>
          <span className="wb-muted" title={dataset.name}>{dataset.name}</span>
        </div>
        <button type="button" className="wb-icon-button" onClick={() => setReload((value) => value + 1)} aria-label={t("Re-analyse")}><RefreshCw size={14} /></button>
        <button type="button" className="wb-icon-button" onClick={onClose} aria-label={t("Close inspector")}><X size={14} /></button>
      </header>
      <div className="wb-inspector-tabs" role="tablist">
        {VIEWS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={view === item.id}
            className={view === item.id ? "active" : ""}
            onClick={() => setView(item.id)}
          >
            {t(item.label)}
            {item.id === "problems" && problemCount ? <span className="wb-tab-badge">{problemCount}</span> : null}
          </button>
        ))}
      </div>
      <div className="wb-inspector-body">
        {sample ? <div className="wb-notice" role="note"><AlertTriangle size={13} /><span>{sample.note}</span></div> : null}
        {loading && !report ? <div className="wb-inspector-loading"><Spinner label={t("Analysing every column")} /></div> : null}
        {error ? <p className="wb-error">{error}</p> : null}
        {report ? (
          <>
            {view === "overview" ? <Overview report={report} onShowProblems={() => setView("problems")} onAskAssistant={onAskAssistant} dataset={dataset} /> : null}
            {view === "columns" ? <Columns report={report} onOpenSql={onOpenSql} /> : null}
            {view === "problems" ? <Problems report={report} onOpenSql={onOpenSql} onAskAssistant={onAskAssistant} /> : null}
            {view === "export" ? <Export dataset={dataset} report={report} /> : null}
          </>
        ) : null}
      </div>
    </aside>
  );
}

function Overview({ report, onShowProblems, onAskAssistant, dataset }) {
  const { health } = report;
  const tone = health.score >= 85 ? "good" : health.score >= 65 ? "fair" : "poor";
  return (
    <div className="wb-ins-overview">
      <div className={`wb-health ${tone}`}>
        <svg viewBox="0 0 36 36" className="wb-health-ring" aria-hidden="true">
          <circle cx="18" cy="18" r="15.5" className="track" />
          <circle cx="18" cy="18" r="15.5" className="value" strokeDasharray={`${health.score} 100`} pathLength="100" />
        </svg>
        <div className="wb-health-score">
          <strong>{health.score}</strong>
          <span>{t("Health")}</span>
        </div>
        <div className="wb-health-parts">
          {[
            ["Completeness", health.completeness],
            ["Uniqueness", health.uniqueness],
            ["Consistency", health.consistency],
          ].map(([label, value]) => (
            <div key={label} className="wb-health-part">
              <span>{label}</span>
              <div className="wb-bar"><i style={{ width: `${value}%` }} /></div>
              <em>{value}%</em>
            </div>
          ))}
        </div>
      </div>
      <dl className="wb-ins-stats">
        <div><dt>{t("Rows")}</dt><dd>{report.row_count.toLocaleString("en-US")}</dd></div>
        <div><dt>{t("Columns")}</dt><dd>{report.column_count}</dd></div>
        <div><dt>{t("Missing cells")}</dt><dd>{compact(report.missing_cells)}</dd></div>
        <div><dt>{t("Duplicate rows")}</dt><dd>{compact(report.duplicate_rows)}</dd></div>
      </dl>
      <div className="wb-ins-types">
        {Object.entries(report.type_counts).map(([kind, count]) => {
          const Icon = KIND_ICONS[kind] || KIND_ICONS.other;
          return <span key={kind} className="wb-chip"><Icon size={12} /> {count} {kind}</span>;
        })}
      </div>
      <div className="wb-ins-section">
        <div className="wb-ins-section-head">
          <strong>{t("Top problems")}</strong>
          {report.problems.length ? <button type="button" className="wb-link" onClick={onShowProblems}>{t("See all")}{" "}{report.problems.length}</button> : null}
        </div>
        {report.problems.length ? (
          report.problems.slice(0, 4).map((problem) => (
            <div key={problem.id} className={`wb-problem compact ${problem.severity}`}>
              <AlertTriangle size={13} />
              <span>{t(problem.title)}</span>
            </div>
          ))
        ) : (
          <p className="wb-muted">{t("No problems found. Every check passed.")}</p>
        )}
      </div>
      <button
        type="button"
        className="secondary-button wb-full"
        onClick={() => onAskAssistant(`Summarise the data quality of ${dataset.table_name} and suggest what to clean first.`)}
      >
        <MessageSquare size={14} />{" "}{t("Ask the assistant to explain")}</button>
    </div>
  );
}

function Columns({ report, onOpenSql }) {
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState(null);
  const columns = useMemo(
    () => report.columns.filter((column) => column.name.toLowerCase().includes(filter.toLowerCase())),
    [report.columns, filter],
  );
  return (
    <div className="wb-ins-columns">
      <label className="wb-ins-search">
        <Search size={13} />
        <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder={`Filter ${report.columns.length} columns`} />
      </label>
      {columns.map((column) => {
        const Icon = KIND_ICONS[column.kind] || KIND_ICONS.other;
        const expanded = open === column.name;
        return (
          <div key={column.name} className={`wb-col-row ${expanded ? "open" : ""}`}>
            <button type="button" className="wb-col-row-head" onClick={() => setOpen(expanded ? null : column.name)}>
              {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <Icon size={13} />
              <span className="wb-col-name" title={column.name}>{column.name}</span>
              <span className="wb-col-type">{column.type}</span>
              {column.null_count ? <span className="wb-col-null" title={t("Missing")}>{column.null_percentage}% ∅</span> : null}
            </button>
            {expanded ? <ColumnDetail column={column} onOpenSql={onOpenSql} /> : null}
          </div>
        );
      })}
    </div>
  );
}

function ColumnDetail({ column, onOpenSql }) {
  const facts = [
    ["Distinct", compact(column.unique_count)],
    ["Missing", `${compact(column.null_count)} (${column.null_percentage}%)`],
  ];
  if (column.kind === "numeric") {
    facts.push(["Min", compact(column.min)], ["Max", compact(column.max)], ["Mean", compact(column.mean)], ["Median", compact(column.median)], ["Std dev", compact(column.std)], ["Outliers", compact(column.outliers)]);
  } else if (column.kind === "text") {
    facts.push(["Avg length", compact(column.avg_length)], ["Max length", compact(column.max_length)], ["Empty strings", compact(column.empty_strings)]);
  } else if (column.kind === "date") {
    facts.push(["Earliest", String(column.min_date || "–").slice(0, 19)], ["Latest", String(column.max_date || "–").slice(0, 19)], ["Span", column.date_range_days != null ? `${compact(column.date_range_days)} days` : "–"]);
  } else if (column.kind === "boolean") {
    facts.push(["True", compact(column.true_count)], ["False", compact(column.false_count)]);
  }
  const histogram = (column.histogram || []).map((bin) => ({ label: typeof bin.start === "string" ? bin.start.slice(0, 10) : compact(bin.start), count: bin.count }));
  const top = (column.top_values || []).map((item) => ({ label: String(item.value), count: item.count, pct: item.percentage }));
  return (
    <div className="wb-col-detail">
      <dl className="wb-col-facts">
        {facts.map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ))}
      </dl>
      {histogram.length > 1 ? (
        <div className="wb-col-chart">
          <ResponsiveContainer width="100%" height={110}>
            <BarChart data={histogram} margin={{ top: 4, right: 4, bottom: 0, left: -24 }}>
              <XAxis dataKey="label" tick={{ fontSize: 9 }} interval="preserveStartEnd" />
              <YAxis tick={{ fontSize: 9 }} allowDecimals={false} />
              <Tooltip cursor={{ fill: "var(--fd-bg-hover)" }} />
              <Bar dataKey="count" fill="var(--fd-accent)" radius={[2, 2, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : null}
      {top.length && column.kind !== "numeric" ? (
        <div className="wb-top-values">
          {top.map((item) => (
            <div key={t(item.label)} className="wb-top-value" title={`${item.label}: ${item.count}`}>
              <span className="wb-top-label">{t(item.label)}</span>
              <span className="wb-bar"><i style={{ width: `${Math.max(item.pct, 1)}%` }} /></span>
              <em>{item.pct}%</em>
            </div>
          ))}
        </div>
      ) : null}
      {column.suggested_queries?.length ? (
        <div className="wb-suggested">
          <span className="wb-muted">{t("Suggested queries")}</span>
          {column.suggested_queries.map((query) => (
            <button key={t(query.title)} type="button" className="wb-suggested-query" onClick={() => onOpenSql(query.sql)}>
              <Code2 size={12} /> {t(query.title)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Problems({ report, onOpenSql, onAskAssistant }) {
  if (!report.problems.length) return <p className="wb-muted">{t("No problems found. Missing values, duplicates, type issues, spacing and outliers were all checked.")}</p>;
  const groups = ["high", "medium", "low"].map((severity) => [severity, report.problems.filter((item) => item.severity === severity)]);
  return (
    <div className="wb-ins-problems">
      {groups.map(([severity, items]) =>
        items.length ? (
          <section key={severity}>
            <h4 className={`wb-sev-head ${severity}`}>{severity} <span>{items.length}</span></h4>
            {items.map((problem) => (
              <article key={problem.id} className={`wb-problem ${problem.severity}`}>
                <div className="wb-problem-title">
                  <AlertTriangle size={13} />
                  <strong>{t(problem.title)}</strong>
                </div>
                <p>{t(problem.detail)}</p>
                {problem.examples?.length ? (
                  <div className="wb-problem-examples">
                    {problem.examples.map((example) => <code key={example}>{example}</code>)}
                  </div>
                ) : null}
                <div className="wb-problem-actions">
                  {problem.fix_sql ? (
                    <button type="button" className="wb-link" onClick={() => onOpenSql(problem.fix_sql)}>
                      <Code2 size={12} /> {problem.fix_sql.trim().toUpperCase().startsWith("SELECT") ? t("Show rows") : t("Fix in SQL")}
                    </button>
                  ) : null}
                  <button type="button" className="wb-link" onClick={() => onAskAssistant(`How should I handle this problem: ${problem.title}? ${problem.detail}`)}>
                    <MessageSquare size={12} />{" "}{t("Ask")}</button>
                </div>
              </article>
            ))}
          </section>
        ) : null,
      )}
    </div>
  );
}

function Export({ dataset, report }) {
  const [busy, setBusy] = useState(null);
  const [failure, setFailure] = useState("");
  const formats = [
    ["csv", "CSV", "Opens anywhere"],
    ["parquet", "Parquet", "Typed and compact"],
    ["json", "JSON", "Array of records"],
    ["xlsx", "Excel", "Up to 1M rows"],
  ];
  async function download(format) {
    setBusy(format);
    setFailure("");
    try {
      await downloadDataset(dataset.id, format);
    } catch (problem) {
      setFailure(problem.message);
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="wb-ins-export">
      <h4>{t("Download the table")}</h4>
      {failure ? <p className="wb-error-text">{failure}</p> : null}
      <div className="wb-export-grid">
        {formats.map(([format, label, hint]) => (
          <button key={format} type="button" className="wb-export" onClick={() => download(format)} disabled={Boolean(busy)}>
            {busy === format ? <Spinner size={14} /> : <Download size={14} />}
            <strong>{label}</strong>
            <small>{hint}</small>
          </button>
        ))}
      </div>
      <h4>{t("Download this analysis")}</h4>
      <div className="wb-export-grid">
        <button type="button" className="wb-export" onClick={() => saveBlob(new Blob([inspectionHtml(dataset, report)], { type: "text/html" }), `${dataset.table_name}_inspection.html`)}>
          <FileDown size={14} />
          <strong>{t("HTML report")}</strong>
          <small>{t("Shareable, self-contained")}</small>
        </button>
        <button type="button" className="wb-export" onClick={() => saveBlob(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }), `${dataset.table_name}_inspection.json`)}>
          <FileDown size={14} />
          <strong>{t("JSON")}</strong>
          <small>{t("Every statistic")}</small>
        </button>
      </div>
    </div>
  );
}

function inspectionHtml(dataset, report) {
  const escape = (value) => String(value ?? "").replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
  const columnRows = report.columns
    .map((column) => `<tr><td>${escape(column.name)}</td><td>${escape(column.type)}</td><td>${column.unique_count}</td><td>${column.null_count} (${column.null_percentage}%)</td><td>${escape(column.min ?? "")}</td><td>${escape(column.max ?? "")}</td><td>${escape(column.mean ?? "")}</td></tr>`)
    .join("");
  const problemRows = report.problems
    .map((problem) => `<li class="${problem.severity}"><strong>${escape(problem.title)}</strong> — ${escape(problem.detail)}</li>`)
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(dataset.name)} — inspection</title>
<style>body{font-family:system-ui,sans-serif;margin:32px;color:#1c1b19;background:#f8f7f5}h1{font-size:22px}table{border-collapse:collapse;width:100%;background:#fff}td,th{border-bottom:1px solid #ebe8e3;padding:6px 8px;text-align:left;font-size:13px}th{background:#faf9f7}.tiles{display:flex;gap:12px;flex-wrap:wrap;margin:16px 0}.tile{background:#fff;border:1px solid #ebe8e3;border-radius:8px;padding:10px 14px}.tile b{display:block;font-size:20px}li.high{color:#96564f}li.medium{color:#7d6636}@media (prefers-color-scheme:dark){body{background:#1b1a18;color:#e8e5e3}table,.tile{background:#242220}th{background:#2b2926}td,th{border-color:#3a3733}}</style></head>
<body><h1>${escape(dataset.name)}</h1><p>Table <code>${escape(dataset.table_name)}</code> · generated ${new Date().toLocaleString()}</p>
<div class="tiles"><div class="tile"><b>${report.health.score}</b>Health score</div><div class="tile"><b>${report.row_count}</b>Rows</div><div class="tile"><b>${report.column_count}</b>Columns</div><div class="tile"><b>${report.missing_cells}</b>Missing cells</div><div class="tile"><b>${report.duplicate_rows}</b>Duplicate rows</div></div>
<h2>Problems</h2><ul>${problemRows || "<li>None found.</li>"}</ul>
<h2>Columns</h2><table><thead><tr><th>Column</th><th>Type</th><th>Distinct</th><th>Missing</th><th>Min</th><th>Max</th><th>Mean</th></tr></thead><tbody>${columnRows}</tbody></table></body></html>`;
}
