/* What an empty workspace (or no selection) shows: three ways in (files, a
 * folder, a remote source) and one-click samples, so the first table is
 * always one step away. */

import React, { useEffect, useRef, useState } from "react";
import { Cloud, FileSpreadsheet, FilePlus2, FolderOpen } from "lucide-react";
import { listSamples } from "../services/dataApi.js";
import { formatBytes } from "./useDataTree.js";
import { Spinner } from "./primitives.jsx";
import { t } from "../i18n/index.js";

const FORMATS = ["CSV", "JSON", "XLSX", "Parquet"];

export function EmptyWorkspace({ apiBase, hasTables, importing, onFiles, onFolder, onOpenImport, onImportSample, onTour, folderName }) {
  const [samples, setSamples] = useState([]);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef(null);
  const folderInput = useRef(null);

  useEffect(() => {
    listSamples(apiBase).then((items) => setSamples(items.slice(0, 3))).catch(() => setSamples([]));
  }, [apiBase]);

  return (
    <div className="wb-empty">
      <div className="wb-empty-inner">
        <div className="wb-empty-title">
          <h1>{hasTables ? t("Pick a table to preview") : t("Get started with VDAgent")}</h1>
          {!hasTables && onTour ? (
            <>
              <span>{t("or")}</span>
              <button type="button" className="wb-empty-try" onClick={onTour}>{t("Take a tour")}</button>
            </>
          ) : null}
        </div>
        <p className="wb-empty-lede">
          {hasTables ? t("Choose a table in the sidebar, or bring in another one.") : t("Import your files to start analysing.")}
          <br />
          <span className="wb-empty-accent">{t("Everything runs locally")}</span>{" "}{t("— your data stays in this browser.")}</p>

        <div className="wb-empty-cards">
          <button
            type="button"
            className={`wb-empty-card ${dragging ? "dragging" : ""}`}
            onClick={() => fileInput.current?.click()}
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
            title={`Import into ${folderName || t("General")}`}
          >
            {importing ? (
              <Spinner size={18} label={importing} />
            ) : (
              <>
                <FilePlus2 size={20} />
                <strong>{t("Import Files")}</strong>
                <span className="wb-empty-formats">
                  {FORMATS.map((format) => <em key={format}>{format}</em>)}
                </span>
              </>
            )}
          </button>
          <button type="button" className="wb-empty-card" onClick={() => folderInput.current?.click()} disabled={Boolean(importing)}>
            <FolderOpen size={20} />
            <strong>{t("Open Folder")}</strong>
            <span>{t("Import entire directories")}</span>
          </button>
          <button type="button" className="wb-empty-card" onClick={() => onOpenImport("url")}>
            <Cloud size={20} />
            <strong>{t("Remote Sources")}</strong>
            <span>{t("Databases & cloud storage")}</span>
          </button>
        </div>
        <input
          ref={fileInput}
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
        <input
          ref={folderInput}
          type="file"
          hidden
          webkitdirectory=""
          directory=""
          onChange={(event) => {
            const files = Array.from(event.target.files || []);
            event.target.value = "";
            if (files.length) onFolder(files);
          }}
        />

        {samples.length ? (
          <div className="wb-empty-samples">
            <h2>{t("Sample datasets")}</h2>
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
                    <small>{t(sample.description)}</small>
                  </span>
                  <em>{formatBytes(sample.size_bytes)}</em>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
