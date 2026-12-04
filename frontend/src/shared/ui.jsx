/* Shared UI primitives for the pages outside the workbench views (settings,
 * dialogs, toasts). They read their look from tokens.css. */

import React from "react";
import { CheckCircle2, X, XCircle } from "lucide-react";
import { t } from "../i18n/index.js";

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
          <span title={t(item.label)}>{t(item.label)}</span>
          {item.count === undefined ? null : <b>{item.count}</b>}
        </button>
      ))}
      {footer}
    </nav>
  );
}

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

export function Modal({ title, subject, onClose, footer, children, size = "default", asForm = false, onSubmit }) {
  const Body = asForm ? "form" : "div";
  return (
    <div className="ui-modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <Body className={`ui-modal ${size}`} onSubmit={onSubmit}>
        <div className="ui-modal-head">
          <h3>{title}</h3>
          <button type="button" onClick={onClose} aria-label={t("Close")}><X size={16} /></button>
        </div>
        {subject ? <p className="ui-modal-subject" title={subject}>{subject}</p> : null}
        <div className="ui-modal-body">{children}</div>
        {footer ? <div className="ui-modal-foot">{footer}</div> : null}
      </Body>
    </div>
  );
}

export function Toast({ toast }) {
  const message = toast.message || "Request failed. Please try again.";
  return (
    <div className={`toast ${toast.type}`}>
      {toast.type === "critical" ? <XCircle size={16} /> : <CheckCircle2 size={16} />}
      <span>{message}</span>
    </div>
  );
}
