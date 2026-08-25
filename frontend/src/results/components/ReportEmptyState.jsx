import React from "react";
import { BarChart3, Plus } from "lucide-react";

export function ReportEmptyState({ onNewItem }) {
  return (
    <section className="report-page">
      <div className="report-empty-state large">
        <BarChart3 size={34} />
        <h2>No profiling report loaded</h2>
        <p>Create a data profile from a file or connected database to generate a report.</p>
        {onNewItem ? (
          <button className="primary-button" type="button" onClick={onNewItem}>
            <Plus size={15} /> New item
          </button>
        ) : null}
      </div>
    </section>
  );
}
