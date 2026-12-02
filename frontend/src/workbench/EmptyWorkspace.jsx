/* What an empty workspace (or no selection) shows: a drop zone, the remote
 * providers, and one-click samples, so the first table is always one step away. */

import React, { useEffect, useRef, useState } from "react";
import { Cloud, Database, FileSpreadsheet, Sheet, Sparkles, UploadCloud } from "lucide-react";
import { listSamples } from "../services/dataApi.js";
import { formatBytes } from "./useDataTree.js";
import { Spinner } from "./primitives.jsx";

const SHORTCUTS = [
  { id: "s3", label: "Amazon S3", text: "Public buckets", icon: Cloud },
  { id: "huggingface", label: "HuggingFace", text: "Datasets on the Hub", icon: Sparkles },
  { id: "google_sheets", label: "Google Sheets", text: "Shared sheets", icon: Sheet },
  { id: "database", label: "Database", text: "PostgreSQL, SQL Server", icon: Database },
];

export function EmptyWorkspace({ apiBase, hasTables, importing, onFiles, onOpenImport, onImportSample, folderName }) {
  const [samples, setSamples] = useState([]);
  const [dragging, setDragging] = useState(false);
  const input = useRef(null);

  useEffect(() => {
    listSamples(apiBase).then((items) => setSamples(items.slice(0, 3))).catch(() => setSamples([]));
  }, [apiBase]);

  return (
    <div className="wb-empty">
      <div className="wb-empty-inner">
        <h1>{hasTables ? "Pick a table to preview" : "Bring in your data"}</h1>
        <p className="wb-empty-lede">
          {hasTables
            ? "Choose a table in the sidebar, or add another one here."
            : "Each file becomes a table you can preview, query with SQL, analyse in a notebook, profile, and ask the assistant about."}
        </p>

        <button
          type="button"
          className={`wb-dropzone ${dragging ? "dragging" : ""}`}
          onClick={() => input.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setDragging(false);
            const files = Array.from(event.dataTransfer.files || []);
            if (files.length) onFiles(files);
          }}
          disabled={Boolean(importing)}
        >
          {importing ? (
            <Spinner size={20} label={importing} />
          ) : (
            <>
              <UploadCloud size={28} />
              <strong>Drop files here or click to browse</strong>
              <span>CSV · TSV · JSON · Parquet · Excel — into {folderName || "Draft"}</span>
            </>
          )}
        </button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept=".csv,.tsv,.txt,.json,.jsonl,.ndjson,.parquet,.xlsx,.gz"
          onChange={(event) => {
            const files = Array.from(event.target.files || []);
            event.target.value = "";
            if (files.length) onFiles(files);
          }}
        />

        <div className="wb-empty-divider"><span>or connect a source</span></div>
        <div className="wb-empty-shortcuts">
          {SHORTCUTS.map((item) => (
            <button key={item.id} type="button" className="wb-shortcut" onClick={() => onOpenImport(item.id)}>
              <item.icon size={18} />
              <strong>{item.label}</strong>
              <span>{item.text}</span>
            </button>
          ))}
        </div>

        {samples.length ? (
          <div className="wb-empty-samples">
            <h2>Try a sample</h2>
            <div className="wb-empty-sample-list">
              {samples.map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  className="wb-sample"
                  disabled={Boolean(importing)}
                  onClick={() => onImportSample(sample.id)}
                >
                  <FileSpreadsheet size={16} />
                  <span>
                    <strong>{sample.name}</strong>
                    <small>{sample.description}</small>
                  </span>
                  <em>{formatBytes(sample.size_bytes)}</em>
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <p className="wb-empty-privacy">
          Tables are stored in this workspace on your server, in an isolated database that SQL cannot read files outside of.
        </p>
      </div>
    </div>
  );
}
