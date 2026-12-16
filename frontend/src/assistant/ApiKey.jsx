/* Typing an API key for a hosted model: hidden as it is typed, stored encrypted
 * (keys.js), and shown afterwards only by its last four characters. */

import React, { useEffect, useRef, useState } from "react";
import { Eye, EyeOff, KeyRound, Trash2 } from "lucide-react";
import { Modal } from "../shared/ui.jsx";
import { forgetKey, saveKey, useSavedKeys } from "./keys.js";
import { t } from "../i18n/index.js";

export function maskedKey(saved) {
  return saved ? `••••${saved.hint || ""}` : "";
}

function KeyInput({ value, onChange, placeholder, inputRef, onEnter }) {
  const [visible, setVisible] = useState(false);
  return (
    <span className="wb-key-input">
      <input
        ref={inputRef}
        type={visible ? "text" : "password"}
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        aria-label={t("API key")}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && onEnter) {
            event.preventDefault();
            onEnter();
          }
        }}
      />
      <button type="button" onClick={() => setVisible((current) => !current)} aria-label={t(visible ? "Hide the key" : "Show the key")} title={t(visible ? "Hide the key" : "Show the key")}>
        {visible ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
    </span>
  );
}

function whereNote(where) {
  return where === "tab"
    ? t("This browser cannot store keys, so the key is kept for this tab only.")
    : t("Stored encrypted in this browser. It is sent only with your own questions, through the VDAgent server, to the provider.");
}

/* Asked when a hosted model is picked, or used, without a key. */
export function KeyDialog({ provider, onSaved, onClose }) {
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const inputRef = useRef(null);
  const saved = useSavedKeys()[provider.id];

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  async function submit(event) {
    event?.preventDefault();
    if (!value.trim() || saving) return;
    setSaving(true);
    const where = await saveKey(provider.id, value);
    setSaving(false);
    onSaved(where);
  }

  return (
    <Modal
      title={`${t("API key")} · ${provider.label}`}
      size="small"
      asForm
      onSubmit={submit}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="secondary-button" onClick={onClose}>{t("Cancel")}</button>
          <button type="submit" className="primary-button" disabled={!value.trim() || saving}>{t("Save key")}</button>
        </>
      }
    >
      <label className="wb-field">
        <span>{t("Your key")}</span>
        <KeyInput value={value} onChange={setValue} inputRef={inputRef} placeholder={saved ? `${t("Saved")} ${maskedKey(saved)}` : t("Paste the key")} />
      </label>
      <p className="helper-text"><KeyRound size={12} />{" "}{whereNote("browser")}</p>
    </Modal>
  );
}

/* Settings → AI: the saved key, hidden; replace or remove it. */
export function KeyField({ provider, serverHasKey }) {
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const saved = useSavedKeys()[provider.id];

  useEffect(() => {
    setValue("");
    setNote("");
  }, [provider.id]);

  async function save() {
    if (!value.trim()) return;
    const where = await saveKey(provider.id, value);
    setValue("");
    setNote(whereNote(where));
  }

  return (
    <div className="wb-key-field">
      <label>{t("API key")}{" "}{serverHasKey ? <small>{t("(optional — the server has one)")}</small> : null}
        <KeyInput value={value} onChange={setValue} onEnter={save} placeholder={saved ? `${t("Saved")} ${maskedKey(saved)}${saved.tabOnly ? ` (${t("this tab only")})` : ""}` : t("Your key")} />
      </label>
      <div className="wb-key-actions">
        <button type="button" className="secondary-button" disabled={!value.trim()} onClick={save}>
          <KeyRound size={14} />{" "}{t(saved ? "Replace key" : "Save key")}</button>
        {saved ? (
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              forgetKey(provider.id);
              setNote(t("The key was removed from this browser."));
            }}
          >
            <Trash2 size={14} />{" "}{t("Remove key")}</button>
        ) : null}
      </div>
      <p className="helper-text">{note || whereNote(saved?.tabOnly ? "tab" : "browser")}</p>
    </div>
  );
}
