import React from "react";
import { BarChart3, Plus } from "lucide-react";
import { EmptyState } from "../../shared/ui.jsx";

export function ReportEmptyState({ onNewItem }) {
  return (
    <EmptyState
      size="large"
      icon={BarChart3}
      title="No profiling report loaded"
      description="Create a data profile from a file or connected database to generate a report."
      action={onNewItem ? (
        <button className="primary-button" type="button" onClick={onNewItem}>
          <Plus size={15} /> New item
        </button>
      ) : null}
    />
  );
}
