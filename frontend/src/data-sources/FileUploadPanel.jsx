/* File and folder upload.
 *
 * Selected files stay visible until the analyst removes them, and adding more
 * appends rather than replaces — picking a second folder after a first one is a
 * normal thing to do, and losing the first would be surprising.
 *
 * Folder picking uses `webkitdirectory`, which every current browser supports
 * under that prefixed name. The picker returns every file in the tree, so the
 * non-tabular ones are filtered out here rather than failing at upload.
 */

import React, { useRef, useState } from "react";
import {
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Search,
  UploadCloud,
  X,
} from "lucide-react";
import { EmptyState, InlineStatus, Panel, StatStrip } from "../shared/ui.jsx";
import { formatBytes } from "../utils/formatters.js";

const ACCEPTED = [".csv", ".xlsx"];

export function FileUploadPanel({ files = [], onFilesChange, onInspect, loading }) {
  const folderInputRef = useRef(null);
  const [skipped, setSkipped] = useState([]);
  const [search, setSearch] = useState("");

  const selected = Array.from(files || []);
  const isInspecting = loading === "Inspecting sources";
  const visible = selected.filter((file) => file.name.toLowerCase().includes(search.toLowerCase()));
  const totalBytes = selected.reduce((total, file) => total + (file.size || 0), 0);

  function addFiles(fileList) {
    const incoming = Array.from(fileList || []);
    const accepted = incoming.filter((file) => ACCEPTED.some((suffix) => file.name.toLowerCase().endsWith(suffix)));
    const rejected = incoming.filter((file) => !accepted.includes(file));
    setSkipped(rejected.map((file) => file.name).slice(0, 12));

    const merged = [...selected];
    accepted.forEach((file) => {
      const exists = merged.some(
        (item) =>
          item.name === file.name && item.size === file.size && item.lastModified === file.lastModified,
      );
      if (!exists) merged.push(file);
    });
    onFilesChange?.(merged);
  }

  function removeFile(target) {
    onFilesChange?.(selected.filter((file) => file !== target));
  }

  return (
    <Panel
      title="Upload files or a folder"
      description="CSV and Excel. Every selected file is profiled under the same configuration."
      aside={selected.length ? `${selected.length} file(s)` : "nothing selected"}
      className="upload-panel"
    >
      <div className="upload-dropzones">
        <label className="dropzone">
          <UploadCloud size={26} />
          <strong>Choose files</strong>
          <span>Select one or many CSV or Excel files.</span>
          <input
            type="file"
            accept=".csv,.xlsx"
            multiple
            onChange={(event) => {
              addFiles(event.target.files);
              event.target.value = "";
            }}
          />
        </label>

        <button
          className="dropzone as-button"
          type="button"
          onClick={() => folderInputRef.current?.click()}
        >
          <FolderOpen size={26} />
          <strong>Choose a folder</strong>
          <span>Every CSV and Excel file inside is added.</span>
        </button>
        {/* webkitdirectory is the only way to pick a directory from a browser. */}
        <input
          ref={folderInputRef}
          type="file"
          className="visually-hidden-input"
          webkitdirectory=""
          directory=""
          multiple
          onChange={(event) => {
            addFiles(event.target.files);
            event.target.value = "";
          }}
        />
      </div>

      {skipped.length ? (
        <InlineStatus tone="info">
          Skipped {skipped.length} unsupported file(s): {skipped.join(", ")}
        </InlineStatus>
      ) : null}

      {selected.length ? (
        <>
          <StatStrip
            items={[
              { label: "files", value: selected.length },
              { label: "CSV", value: selected.filter((file) => file.name.toLowerCase().endsWith(".csv")).length },
              { label: "Excel", value: selected.filter((file) => file.name.toLowerCase().endsWith(".xlsx")).length },
              { label: "total", value: formatBytes(totalBytes) },
            ]}
          />

          {selected.length > 8 ? (
            <div className="toolbar">
              <label className="inline-field">
                <Search size={16} />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Filter selected files"
                  aria-label="Filter selected files"
                />
              </label>
              <button className="link-button" type="button" onClick={() => onFilesChange?.([])}>
                Remove all
              </button>
            </div>
          ) : null}

          <div className="file-list">
            {visible.map((file) => (
              <div className="file-row" key={`${file.webkitRelativePath || file.name}-${file.size}-${file.lastModified}`}>
                <span className="file-name-with-icon">
                  {file.name.toLowerCase().endsWith(".xlsx") ? <FileSpreadsheet size={16} /> : <FileText size={16} />}
                  <span>
                    <b>{file.name}</b>
                    {file.webkitRelativePath ? <small>{file.webkitRelativePath}</small> : null}
                  </span>
                </span>
                <span>{formatBytes(file.size)}</span>
                <button
                  className="file-remove-button"
                  type="button"
                  onClick={() => removeFile(file)}
                  aria-label={`Remove ${file.name}`}
                  title={`Remove ${file.name}`}
                >
                  <X size={15} />
                </button>
              </div>
            ))}
          </div>
        </>
      ) : (
        <EmptyState
          icon={FileText}
          size="compact"
          title="No files selected"
          description="Files stay listed here until you remove them, so you can build the set before inspecting."
        />
      )}

      <div className="step-actions">
        <button
          className="primary-button"
          type="button"
          disabled={!selected.length || isInspecting}
          onClick={onInspect}
        >
          {isInspecting ? "Inspecting..." : `Inspect ${selected.length || ""} source(s)`}
        </button>
        <small className="helper-text">
          Inspection reads schema, row and column counts, sample rows, and detects sensitive columns.
        </small>
      </div>
    </Panel>
  );
}
