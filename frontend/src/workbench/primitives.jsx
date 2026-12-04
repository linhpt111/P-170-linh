/* Small controls the workbench shares: icon buttons, menus, a name prompt. */

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Modal } from "../shared/ui.jsx";
import { t } from "../i18n/index.js";

export function IconButton({ icon: Icon, label, onClick, active = false, badge, kbd, disabled = false, size = 16, className = "", ...rest }) {
  return (
    <button
      type="button"
      className={`wb-icon-button ${active ? "active" : ""} ${className}`}
      onClick={onClick}
      title={kbd ? `${label} (${kbd})` : label}
      aria-label={label}
      aria-pressed={active || undefined}
      disabled={disabled}
      {...rest}
    >
      <Icon size={size} />
      {badge ? <span className="wb-icon-badge">{badge > 99 ? "99+" : badge}</span> : null}
    </button>
  );
}

export function Kbd({ children }) {
  return <kbd className="wb-kbd">{children}</kbd>;
}

export function Spinner({ size = 14, label }) {
  return (
    <span className="wb-spinner" role="status">
      <Loader2 className="spin" size={size} />
      {label ? <span>{label}</span> : null}
    </span>
  );
}

export const MOD_KEY = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";

/* A floating list of actions at a point (right click) or under a button. */
export function ContextMenu({ menu, onClose }) {
  const ref = useRef(null);
  const [position, setPosition] = useState({ left: menu.x, top: menu.y });

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    setPosition({
      left: Math.max(8, Math.min(menu.x, window.innerWidth - rect.width - 8)),
      top: Math.max(8, Math.min(menu.y, window.innerHeight - rect.height - 8)),
    });
  }, [menu.x, menu.y]);

  useEffect(() => {
    const close = (event) => {
      if (ref.current && !ref.current.contains(event.target)) onClose();
    };
    const onKey = (event) => event.key === "Escape" && onClose();
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);

  return (
    <div ref={ref} className="wb-menu" role="menu" style={position}>
      {menu.title ? <div className="wb-menu-title">{t(menu.title)}</div> : null}
      {menu.items.filter(Boolean).map((item, index) =>
        item.divider ? (
          <div key={`divider-${index}`} className="wb-menu-divider" role="separator" />
        ) : (
          <button
            key={t(item.label)}
            type="button"
            role="menuitem"
            className={`wb-menu-item ${item.danger ? "danger" : ""} ${item.active ? "active" : ""}`}
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.onClick?.();
            }}
          >
            {item.icon ? <item.icon size={14} /> : <span className="wb-menu-icon-space" />}
            <span>{t(item.label)}</span>
            {item.hint ? <span className="wb-menu-hint">{t(item.hint)}</span> : null}
          </button>
        ),
      )}
    </div>
  );
}

export function useContextMenu() {
  const [menu, setMenu] = useState(null);
  function openAt(event, items, title) {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget?.getBoundingClientRect?.();
    const fromButton = event.type === "click" && rect;
    setMenu({
      x: fromButton ? rect.left : event.clientX,
      y: fromButton ? rect.bottom + 4 : event.clientY,
      items,
      title,
    });
  }
  const element = menu ? <ContextMenu menu={menu} onClose={() => setMenu(null)} /> : null;
  return { openAt, element, close: () => setMenu(null) };
}

/* Ask for a name. Resolves the promise with the text, or null when cancelled. */
export function usePrompt() {
  const [prompt, setPrompt] = useState(null);

  function ask({ title, label, initial = "", confirm = "Save", placeholder = "", type = "text" }) {
    return new Promise((resolve) => setPrompt({ title, label, initial, confirm, placeholder, type, resolve }));
  }

  const element = prompt ? (
    <PromptDialog
      {...prompt}
      onDone={(value) => {
        prompt.resolve(value);
        setPrompt(null);
      }}
    />
  ) : null;
  return { ask, element };
}

function PromptDialog({ title, label, initial, confirm, placeholder, type = "text", onDone }) {
  const [value, setValue] = useState(initial);
  const inputRef = useRef(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  return (
    <Modal
      title={title}
      size="small"
      asForm
      onClose={() => onDone(null)}
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim()) onDone(value.trim());
      }}
      footer={
        <>
          <button type="button" className="secondary-button" onClick={() => onDone(null)}>{t("Cancel")}</button>
          <button type="submit" className="primary-button" disabled={!value.trim()}>{confirm}</button>
        </>
      }
    >
      <label className="wb-field">
        <span>{label}</span>
        <input ref={inputRef} type={type} autoComplete={type === "password" ? "off" : undefined} value={value} placeholder={placeholder} onChange={(event) => setValue(event.target.value)} />
      </label>
    </Modal>
  );
}

/* Confirm before something destructive. */
export function useConfirm() {
  const [state, setState] = useState(null);
  function confirm({ title, message, confirmLabel = "Delete", danger = true }) {
    return new Promise((resolve) => setState({ title, message, confirmLabel, danger, resolve }));
  }
  const element = state ? (
    <Modal
      title={t(state.title)}
      size="small"
      onClose={() => {
        state.resolve(false);
        setState(null);
      }}
      footer={
        <>
          <button type="button" className="secondary-button" onClick={() => { state.resolve(false); setState(null); }}>{t("Cancel")}</button>
          <button
            type="button"
            className={state.danger ? "danger-button" : "primary-button"}
            autoFocus
            onClick={() => { state.resolve(true); setState(null); }}
          >
            {state.confirmLabel}
          </button>
        </>
      }
    >
      <p className="wb-confirm-text">{state.message}</p>
    </Modal>
  ) : null;
  return { confirm, element };
}

/* Drag to resize a panel; returns the handler for the drag handle. */
export function useResizer({ value, onChange, min, max, invert = false, axis = "x" }) {
  return (event) => {
    event.preventDefault();
    const start = axis === "x" ? event.clientX : event.clientY;
    const initial = value;
    const move = (moveEvent) => {
      const delta = (axis === "x" ? moveEvent.clientX : moveEvent.clientY) - start;
      onChange(Math.min(max, Math.max(min, initial + (invert ? -delta : delta))));
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.classList.remove("is-resizing-panel", "is-resizing-y");
    };
    document.body.classList.add(axis === "x" ? "is-resizing-panel" : "is-resizing-y");
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };
}
