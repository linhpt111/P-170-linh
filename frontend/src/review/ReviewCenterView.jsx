import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  MessageSquareText,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Badge, EmptyState, KpiCard, KpiRow, PageHeader, Panel } from "../shared/ui.jsx";

const PII_TYPE = "pii_masking_policy";

const PAGE_SIZE = 15;

export function ReviewCenterView({ hitlRecords = [], agentRuns = [], decideHitl }) {
  const [statusFilter, setStatusFilter] = useState("pending");
  const [page, setPage] = useState(1);
  const records = useMemo(() => {
    const filtered = statusFilter === "all"
      ? [...hitlRecords]
      : hitlRecords.filter((record) => record.status === statusFilter);
    return filtered.sort((left, right) => String(right.reviewed_at || right.id).localeCompare(String(left.reviewed_at || left.id)));
  }, [hitlRecords, statusFilter]);
  const pageCount = Math.max(1, Math.ceil(records.length / PAGE_SIZE));
  const activePage = Math.min(page, pageCount);
  const visibleRecords = records.slice((activePage - 1) * PAGE_SIZE, activePage * PAGE_SIZE);
  const counts = useMemo(() => ({
    pending: hitlRecords.filter((record) => record.status === "pending").length,
    approved: hitlRecords.filter((record) => record.status === "approved").length,
    rejected: hitlRecords.filter((record) => record.status === "rejected").length,
    pii: hitlRecords.filter((record) => record.type === PII_TYPE && record.status === "pending").length,
  }), [hitlRecords]);
  const runById = useMemo(() => new Map(agentRuns.map((run) => [run.run_id, run])), [agentRuns]);

  return (
    <section className="review-page">
      <PageHeader
        eyebrow="Human in the loop"
        title="Review center"
        description="Confirm, reject or annotate what the agent proposed. Approving a PII classification keeps its masking; rejecting clears the column for raw display."
      />

      <KpiRow className="review-summary-grid">
        <KpiCard icon={Clock3} label="Pending" value={counts.pending} tone={counts.pending ? "warn" : ""} />
        <KpiCard icon={CheckCircle2} label="Approved" value={counts.approved} tone="good" />
        <KpiCard icon={XCircle} label="Rejected" value={counts.rejected} tone={counts.rejected ? "bad" : ""} />
        <KpiCard icon={ShieldAlert} label="PII decisions" value={counts.pii} tone={counts.pii ? "warn" : ""} />
        <KpiCard icon={MessageSquareText} label="Agent runs" value={agentRuns.length} />
      </KpiRow>

      <Panel
        className="review-list-panel"
        title="Review items"
        actions={(
          <label className="compact-select">
            <span>Status</span>
            <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="all">All</option>
            </select>
          </label>
        )}
        bodyClassName="flush"
      >
        {records.length ? (
          <>
            <div className="review-record-list">
              {visibleRecords.map((record) => (
                <ReviewRecord
                  key={record.id}
                  record={record}
                  run={runById.get(record.run_id)}
                  decideHitl={decideHitl}
                />
              ))}
            </div>
            <div className="review-pagination" aria-label="Review item pagination">
              <span>{(activePage - 1) * PAGE_SIZE + 1}-{Math.min(activePage * PAGE_SIZE, records.length)} of {records.length}</span>
              <button
                className="icon-button"
                type="button"
                disabled={activePage === 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                aria-label="Previous review page"
                title="Previous page"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                className="icon-button"
                type="button"
                disabled={activePage === pageCount}
                onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                aria-label="Next review page"
                title="Next page"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </>
        ) : (
          <EmptyState size="flush" icon={ShieldCheck} title="No matching items" description="PII, key, relationship, and sensitive-rule proposals appear here." />
        )}
      </Panel>
    </section>
  );
}

/* A decision is often only useful with the reason attached, so the note travels
 * with the approval rather than being a separate step someone has to remember. */
function ReviewRecord({ record, run, decideHitl }) {
  const [note, setNote] = useState("");
  const pending = record.status === "pending";
  const isPii = record.type === PII_TYPE;

  function decide(decision) {
    decideHitl?.(record.id, decision, note.trim() || undefined);
    setNote("");
  }

  return (
    <article className={`review-record ${record.status}`}>
      <div className="review-record-main">
        <div className="review-record-title">
          <span className={`review-status-dot ${record.status}`} />
          <strong>{humanize(record.type)}</strong>
          <span className={`severity-badge ${record.severity}`}>{record.severity}</span>
          {isPii ? <Badge tone="warning" icon={ShieldAlert}>sensitive data</Badge> : null}
        </div>
        <p>{record.evidence}</p>
        <div className="review-record-meta">
          <span>{record.source}</span>
          {record.table ? <span>{record.table}</span> : null}
          {record.columns?.length ? <span>{record.columns.join(", ")}</span> : null}
          {run?.started_at ? <span>{new Date(run.started_at).toLocaleString("en-US")}</span> : null}
        </div>
        {record.comment ? <p className="review-record-note">Note: {record.comment}</p> : null}
      </div>
      <div className="review-record-action">
        <small>{record.proposed_action}</small>
        {pending ? (
          <>
            <label className="review-record-annotation">
              <span className="ui-visually-hidden">Reviewer note</span>
              <input
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Add a note (optional)"
              />
            </label>
            <div className="button-row">
              <button className="secondary-button" type="button" onClick={() => decide("reject")}>
                {isPii ? "Not sensitive" : "Reject"}
              </button>
              <button className="primary-button" type="button" onClick={() => decide("approve")}>
                {isPii ? "Keep masked" : "Confirm"}
              </button>
            </div>
          </>
        ) : (
          <span className="muted-text">
            {record.status === "approved" ? "Approved" : "Rejected"} by {record.reviewer || "analyst"}
          </span>
        )}
      </div>
    </article>
  );
}

function humanize(value = "Review") {
  return value.replaceAll("_", " ").replace(/^./, (character) => character.toUpperCase());
}
