/* CodeMirror for SQL and Python, themed from the design tokens so it follows
 * light and dark mode, with the workbench's run and save shortcuts. */

import React, { useMemo, useRef } from "react";
import CodeMirror, { EditorView, Prec, keymap } from "@uiw/react-codemirror";
import { MariaSQL, MySQL, PostgreSQL, sql } from "@codemirror/lang-sql";
import { python } from "@codemirror/lang-python";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";

const tokenTheme = EditorView.theme({
  "&": {
    color: "var(--fd-text)",
    backgroundColor: "var(--wb-editor-bg)",
    fontSize: "13px",
    height: "100%",
  },
  ".cm-content": { fontFamily: "var(--wb-mono)", caretColor: "var(--fd-accent)", padding: "8px 0" },
  ".cm-scroller": { fontFamily: "var(--wb-mono)", lineHeight: "1.6" },
  ".cm-gutters": {
    backgroundColor: "var(--wb-editor-bg)",
    color: "var(--fd-text-subtle)",
    border: "none",
    paddingRight: "4px",
  },
  ".cm-activeLine": { backgroundColor: "var(--wb-editor-active)" },
  ".cm-activeLineGutter": { backgroundColor: "var(--wb-editor-active)", color: "var(--fd-text-2)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "var(--wb-editor-selection) !important",
  },
  ".cm-cursor": { borderLeftColor: "var(--fd-accent)" },
  ".cm-tooltip": {
    backgroundColor: "var(--fd-bg-panel)",
    border: "1px solid var(--fd-border-strong)",
    borderRadius: "6px",
    boxShadow: "var(--fd-shadow-overlay)",
  },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--fd-accent-subtle)",
    color: "var(--fd-text)",
  },
  ".cm-placeholder": { color: "var(--fd-text-subtle)" },
  "&.cm-focused": { outline: "none" },
});

const tokenHighlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier, tags.controlKeyword], color: "var(--wb-syn-keyword)", fontWeight: "500" },
  { tag: [tags.string, tags.special(tags.string)], color: "var(--wb-syn-string)" },
  { tag: [tags.number, tags.bool, tags.null], color: "var(--wb-syn-number)" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "var(--wb-syn-comment)", fontStyle: "italic" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.standard(tags.name)], color: "var(--wb-syn-function)" },
  { tag: [tags.typeName, tags.className, tags.special(tags.name)], color: "var(--wb-syn-type)" },
  { tag: [tags.operator, tags.punctuation, tags.bracket], color: "var(--fd-text-3)" },
  { tag: [tags.definition(tags.variableName), tags.propertyName], color: "var(--fd-text)" },
]);

// DuckDB's SQL is closest to PostgreSQL's; live queries use the source's own dialect.
const SQL_DIALECTS = { duckdb: PostgreSQL, postgresql: PostgreSQL, mysql: MySQL, mariadb: MariaSQL };

export function CodeEditor({
  value,
  onChange,
  language = "sql",
  dialect = "duckdb",
  schema,
  onRun,
  onRunAlt,
  onSave,
  placeholder,
  autoFocus = false,
  minHeight,
  maxHeight,
  height,
  lineNumbers = true,
  onCreateEditor,
  className = "",
}) {
  const handlers = useRef({});
  handlers.current = { onRun, onRunAlt, onSave };

  const extensions = useMemo(() => {
    const keys = Prec.highest(
      keymap.of([
        { key: "Mod-Enter", run: (view) => (handlers.current.onRun ? (handlers.current.onRun(view), true) : false) },
        { key: "Shift-Enter", run: (view) => (handlers.current.onRunAlt ? (handlers.current.onRunAlt(view), true) : false) },
        { key: "Mod-s", preventDefault: true, run: () => (handlers.current.onSave ? (handlers.current.onSave(), true) : false) },
      ]),
    );
    const lang =
      language === "python"
        ? [python()]
        : language === "sql"
          ? [sql({ dialect: SQL_DIALECTS[dialect] || PostgreSQL, schema: schema || {}, upperCaseKeywords: true })]
          : [];
    return [keys, ...lang, tokenTheme, syntaxHighlighting(tokenHighlight), EditorView.lineWrapping];
  }, [language, dialect, schema]);

  return (
    <CodeMirror
      className={`wb-code ${className}`}
      value={value}
      onChange={onChange}
      extensions={extensions}
      theme="none"
      placeholder={placeholder}
      autoFocus={autoFocus}
      height={height}
      minHeight={minHeight}
      maxHeight={maxHeight}
      onCreateEditor={onCreateEditor}
      basicSetup={{
        lineNumbers,
        foldGutter: false,
        highlightActiveLine: true,
        highlightActiveLineGutter: lineNumbers,
        autocompletion: true,
        bracketMatching: true,
        closeBrackets: true,
        indentOnInput: true,
        searchKeymap: true,
      }}
    />
  );
}

/* Text the analyst selected, or the whole document. */
export function selectionOrAll(view) {
  if (!view) return "";
  const { from, to } = view.state.selection.main;
  return from !== to ? view.state.sliceDoc(from, to) : view.state.doc.toString();
}
