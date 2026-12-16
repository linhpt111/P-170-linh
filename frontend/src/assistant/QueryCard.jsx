/* One SQL query in an assistant answer: the SQL, and the result it produced. */

import React, { useState } from "react";
import { AlertTriangle, BarChart3, ChevronDown, ChevronUp, Code2, Copy, Maximize2, NotebookPen, Pencil, Play, Table2 } from "lucide-react";
import { ResultChart } from "../sql/ResultChart.jsx";
import { ResultTable } from "../sql/ResultTable.jsx";
import { IconButton, Spinner } from "../workbench/primitives.jsx";
import { t } from "../i18n/index.js";

const KEYWORDS = /\b(SELECT|FROM|WHERE|GROUP|BY|ORDER|HAVING|LIMIT|OFFSET|JOIN|LEFT|RIGHT|INNER|OUTER|FULL|ON|AS|WITH|UNION|ALL|DISTINCT|CASE|WHEN|THEN|ELSE|END|AND|OR|NOT|IN|IS|NULL|LIKE|ILIKE|BETWEEN|DESC|ASC|OVER|PARTITION|SUMMARIZE|DESCRIBE|QUALIFY|FILTER|CAST|TRY_CAST|INTERVAL|EXCLUDE|REPLACE|PIVOT|UNPIVOT|USING|NULLS|FIRST|LAST)\b/gi;
const FUNCTIONS = /\b([a-z_][a-z0-9_]*)(?=\()/gi;
// A non-global copy: .test() on a /g regex keeps state between calls.
const IS_KEYWORD = new RegExp(`^(?:${KEYWORDS.source.slice(3, -3)})$`, "i");

export function QueryCard({ query, onRun, onOpenSql, showToast, running }) {
  const [collapsed, setCollapsed] = useState(false);
  const [view, setView] = useState("table");
  const result = query.result;
  return (
    <div className={`wb-qcard ${query.error ? "failed" : ""}`}>
      <header className="wb-qcard-head">
        <Code2 size={13} />
        <span>{t("Query")}</span>
        {query.primary ? <span className="wb-qcard-badge">{t("Primary")}</span> : null}
        {query.repaired ? (
          <span className="wb-qcard-badge" title={t("The first version failed; the model fixed it once.")}>{t("Fixed")}</span>
        ) : query.fixedLocally ? (
          <span className="wb-qcard-badge" title={t("The first version failed; VDAgent fixed it from the error, without the model.")}>{t("Fixed")}</span>
        ) : null}
        {query.title ? <span className="wb-qcard-title" title={t(query.title)}>{t(query.title)}</span> : null}
        <span className="wb-pane-spacer" />
        {!result && !query.error ? <IconButton icon={Play} label={t("Run")} size={13} onClick={() => onRun(query)} disabled={running} /> : null}
        <IconButton icon={collapsed ? ChevronDown : ChevronUp} label={collapsed ? t("Show SQL") : t("Hide SQL")} size={13} onClick={() => setCollapsed((value) => !value)} />
        <IconButton icon={Copy} label={t("Copy SQL")} size={13} onClick={() => navigator.clipboard?.writeText(query.sql).then(() => showToast?.("Copied", "success"))} />
        <IconButton icon={Pencil} label={t("Edit in SQL editor")} size={13} onClick={() => onOpenSql(query.sql, false)} />
      </header>
      {!collapsed ? <pre className="wb-qcard-sql" dangerouslySetInnerHTML={{ __html: highlightSql(query.sql) }} /> : null}
      {running ? <div className="wb-qcard-foot"><Spinner size={12} label={t("Running")} /></div> : null}
      {query.error ? (
        <div className="wb-qcard-error">
          <AlertTriangle size={13} />
          <span>{query.blocked ? t("Blocked: ") : ""}{query.error}</span>
        </div>
      ) : null}
      {result ? (
        <>
          <div className="wb-qcard-foot">
            <Table2 size={12} />
            <span>{result.total_rows.toLocaleString("en-US")}{" "}{t("rows,")}{" "}{result.columns.length}{" "}{t("columns")}</span>
            <span className="wb-pane-spacer" />
            {result.columns.some((column) => column.kind === "numeric") && result.rows.length > 1 ? (
              <div className="wb-segmented small">
                <button type="button" className={view === "table" ? "active" : ""} onClick={() => setView("table")}><Table2 size={12} /></button>
                <button type="button" className={view === "chart" ? "active" : ""} onClick={() => setView("chart")}><BarChart3 size={12} /></button>
              </div>
            ) : null}
            <button type="button" className="wb-qcard-full" onClick={() => onOpenSql(query.sql, true)}>
              <Maximize2 size={12} />{" "}{t("View full")}</button>
          </div>
          {result.columns.length ? (
            view === "chart" ? (
              <div className="wb-qcard-chart"><ResultChart columns={result.columns} rows={result.rows} height={200} /></div>
            ) : (
              <ResultTable columns={result.columns} rows={result.rows} maxRows={8} compact />
            )
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export function PythonCard({ code, onOpenNotebook, showToast }) {
  return (
    <div className="wb-qcard python">
      <header className="wb-qcard-head">
        <NotebookPen size={13} />
        <span>{t("Python")}</span>
        <span className="wb-pane-spacer" />
        <IconButton icon={Copy} label={t("Copy code")} size={13} onClick={() => navigator.clipboard?.writeText(code).then(() => showToast?.("Copied", "success"))} />
        <button type="button" className="wb-qcard-full" onClick={() => onOpenNotebook(code)}>
          <Play size={12} />{" "}{t("Run in notebook")}</button>
      </header>
      <pre className="wb-qcard-sql">{code}</pre>
    </div>
  );
}

function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
}

/* Light highlighting for read-only SQL: strings, comments, keywords, functions.
 * Everything is escaped first, so only these spans are ever inserted. */
export function highlightSql(sql) {
  const parts = [];
  const pattern = /('(?:[^']|'')*')|(--[^\n]*)/g;
  let last = 0;
  let match;
  while ((match = pattern.exec(sql))) {
    parts.push({ text: sql.slice(last, match.index), kind: "code" });
    parts.push({ text: match[0], kind: match[1] ? "string" : "comment" });
    last = match.index + match[0].length;
  }
  parts.push({ text: sql.slice(last), kind: "code" });
  return parts
    .map((part) => {
      const escaped = escapeHtml(part.text);
      if (part.kind === "string") return `<span class="syn-string">${escaped}</span>`;
      if (part.kind === "comment") return `<span class="syn-comment">${escaped}</span>`;
      return escaped
        .replace(FUNCTIONS, (name) => (IS_KEYWORD.test(name) ? name : `<span class="syn-fn">${name}</span>`))
        .replace(KEYWORDS, (word) => `<span class="syn-kw">${word.toUpperCase()}</span>`)
        .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="syn-num">$1</span>');
    })
    .join("");
}
