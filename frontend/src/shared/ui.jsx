/* Shared UI primitives.
 *
 * Every screen used to hand-roll its own page header, stat strip, empty state and
 * tab bar - the audit found 9 different empty-state markups, 5 stat strips and 4
 * tab implementations. These primitives are the single source for those patterns
 * and they read their look from tokens.css, so a change lands everywhere.
 */

import React from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, ShieldAlert, X } from "lucide-react";

/* ---- Page scaffolding -------------------------------------------------- */

export function PageHeader({ eyebrow, title, description, actions, className = "", children }) {
  return (
    <header className={`ui-page-header ${className}`}>
      <div className="ui-page-header-copy">
        {eyebrow ? <span className="ui-eyebrow">{eyebrow}</span> : null}
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
        {children}
      </div>
      {actions ? <div className="ui-page-header-actions">{actions}</div> : null}
    </header>
  );
}

/* A bordered surface. `aside` sits opposite the title in the header row. */
export function Panel({ title, description, aside, actions, className = "", bodyClassName = "", children }) {
  return (
    <section className={`ui-panel ${className}`}>
      {title || description || aside || actions ? (
        <div className="ui-panel-head">
          <div className="ui-panel-heading">
            {title ? <h2>{title}</h2> : null}
            {description ? <p>{description}</p> : null}
          </div>
          {aside ? <span title={typeof aside === "string" ? aside : undefined}>{aside}</span> : null}
          {actions ? <div className="ui-panel-actions">{actions}</div> : null}
        </div>
      ) : null}
      <div className={`ui-panel-body ${bodyClassName}`}>{children}</div>
    </section>
  );
}

/* ---- Numbers ----------------------------------------------------------- */

/* One inline row of `value label` pairs above a divider. Preferred over a row of
 * cards when the numbers are context rather than the subject of the screen. */
export function StatStrip({ items = [], className = "" }) {
  return (
    <div className={`ui-stat-strip ${className}`}>
      {items.filter(Boolean).map((item) => (
        <span key={item.label} className={item.tone || ""}>
          <b>{formatStat(item.value)}</b> {item.label}
        </span>
      ))}
    </div>
  );
}

/* The card variant, for when the counters *are* the subject of the screen. */
export function KpiCard({ label, value, icon: Icon, tone = "", suffix }) {
  return (
    <article className={`ui-kpi ${tone}`}>
      <div>
        <span>{label}</span>
        <strong>
          {formatStat(value)}
          {suffix ? <small>{suffix}</small> : null}
        </strong>
      </div>
      {Icon ? <Icon size={18} /> : null}
    </article>
  );
}

export function KpiRow({ children, className = "", ...props }) {
  return <div className={`ui-kpi-row ${className}`} {...props}>{children}</div>;
}

/* ---- Navigation -------------------------------------------------------- */

/* items: [{ id, label, icon?, count? }] */
export function Tabs({ items = [], activeId, onSelect, ariaLabel = "Sections" }) {
  return (
    <nav className="ui-tabs" aria-label={ariaLabel}>
      {items.map((item) => (
        <button
          key={item.id}
          className={activeId === item.id ? "active" : ""}
          type="button"
          onClick={() => onSelect?.(item.id)}
          aria-current={activeId === item.id ? "page" : undefined}
        >
          {item.icon ? <item.icon size={15} /> : null}
          <span>{item.label}</span>
          {item.count ? <b>{item.count}</b> : null}
        </button>
      ))}
    </nav>
  );
}

/* A vertical rail of choices, as used by Settings and the folder list. */
export function SideNav({ items = [], activeId, onSelect, ariaLabel = "Sections", footer }) {
  return (
    <nav className="ui-side-nav" aria-label={ariaLabel}>
      {items.map((item) => (
        <button
          key={item.id}
          className={activeId === item.id ? "active" : ""}
          type="button"
          onClick={() => onSelect?.(item.id)}
        >
          {item.icon ? <item.icon size={14} /> : null}
          <span title={item.label}>{item.label}</span>
          {item.count === undefined ? null : <b>{item.count}</b>}
        </button>
      ))}
      {footer}
    </nav>
  );
}

/* ---- Status ------------------------------------------------------------ */

const SEVERITY_ICON = { critical: ShieldAlert, warning: AlertTriangle, info: Info, success: CheckCircle2 };
const SEVERITY_TEXT = {
  critical: "Critical: a blocking or high-risk data quality issue.",
  warning: "Warning: a data quality risk that should be reviewed.",
  info: "Info: an observation or candidate signal, not necessarily a problem.",
};

/* tone: neutral | info | warning | critical | success */
export function Badge({ tone = "neutral", children, icon, title, pill = true }) {
  const Icon = icon || SEVERITY_ICON[tone];
  return (
    <span className={`ui-badge ${tone} ${pill ? "pill" : ""}`} title={title}>
      {Icon ? <Icon size={12} /> : null}
      {children}
    </span>
  );
}

export function SeverityBadge({ severity }) {
  return (
    <Badge tone={severity === "warning" ? "warning" : severity} title={SEVERITY_TEXT[severity]}>
      {severity}
    </Badge>
  );
}

/* A number with its severity colour, for dense table cells. */
export function CountBadge({ value, tone }) {
  if (!value) return <span className="ui-muted">0</span>;
  const Icon = SEVERITY_ICON[tone];
  return (
    <span className={`ui-count ${tone}`}>
      {Icon ? <Icon size={12} /> : null} {formatStat(value)}
    </span>
  );
}

/* ---- Feedback ---------------------------------------------------------- */

export function EmptyState({ title, description, action, size = "default", icon: Icon }) {
  return (
    <div className={`ui-empty ${size}`}>
      {Icon ? <Icon size={20} /> : null}
      {title ? <strong>{title}</strong> : null}
      {description ? <span>{description}</span> : null}
      {action}
    </div>
  );
}

export function LoadingState({ label = "Loading...", size = "default" }) {
  return (
    <div className={`ui-empty ${size}`} role="status" aria-live="polite">
      <Loader2 className="spin" size={18} />
      <span>{label}</span>
    </div>
  );
}

export function InlineStatus({ tone = "info", children }) {
  return <div className={`ui-inline-status ${tone}`}>{children}</div>;
}

/* ---- Tables ------------------------------------------------------------ */

/* Wraps a table so wide content scrolls inside its own container and never makes
 * the page scroll sideways.
 *
 * `columns` covers the plain case. `head` takes the whole header row when the
 * cells need to be interactive - sortable headers, for one - so a screen never
 * has to hand-roll a second table just to get one. */
export function DataTable({ columns = [], head, children, minWidth, className = "", caption }) {
  return (
    <div className="ui-table-wrap">
      <table className={`ui-table ${className}`} style={minWidth ? { minWidth } : undefined}>
        {caption ? <caption className="ui-visually-hidden">{caption}</caption> : null}
        {head ? <thead><tr>{head}</tr></thead> : null}
        {!head && columns.length ? (
          <thead>
            <tr>
              {columns.map((column) => {
                const label = typeof column === "string" ? column : column.label;
                const align = typeof column === "string" ? undefined : column.align;
                const width = typeof column === "string" ? undefined : column.width;
                return (
                  <th key={label} className={align === "right" ? "ui-num" : undefined} style={width ? { width } : undefined}>
                    {label}
                  </th>
                );
              })}
            </tr>
          </thead>
        ) : null}
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/* ---- Overlays ---------------------------------------------------------- */

export function Modal({ title, subject, onClose, footer, children, size = "default", asForm = false, onSubmit }) {
  const Body = asForm ? "form" : "div";
  return (
    <div className="ui-modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <Body className={`ui-modal ${size}`} onSubmit={onSubmit}>
        <div className="ui-modal-head">
          <h3>{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        {subject ? <p className="ui-modal-subject" title={subject}>{subject}</p> : null}
        <div className="ui-modal-body">{children}</div>
        {footer ? <div className="ui-modal-foot">{footer}</div> : null}
      </Body>
    </div>
  );
}

/* ---- helpers ----------------------------------------------------------- */

function formatStat(value) {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "number") return value.toLocaleString("en-US");
  return value;
}
