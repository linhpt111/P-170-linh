import React from "react";
import { ChevronRight, Database, FlaskConical, Layers3 } from "lucide-react";
import { Modal } from "../shared/ui.jsx";

const ITEM_TYPES = [
  { id: "profile", label: "Data profile", category: "Data preparation", icon: Database },
  { id: "test", label: "Statistical test", category: "Analysis", icon: FlaskConical },
];

export function NewItemDialog({ workspaceName, onClose, onSelect }) {
  return (
    <Modal title="New item" onClose={onClose}>
      <div className="new-item-workspace-context">
        <span className="new-item-workspace-icon"><Layers3 size={16} /></span>
        <span className="new-item-workspace-copy">
          <small>Create in workspace</small>
          <strong title={workspaceName}>{workspaceName}</strong>
        </span>
      </div>
      <div className="new-item-picker">
        <span className="new-item-section-label">Item type</span>
        <div className="new-item-list">
        {ITEM_TYPES.map((item) => (
          <button
            key={item.id}
            className="new-item-option"
            type="button"
            onClick={() => onSelect?.(item.id)}
          >
            <span className="new-item-icon"><item.icon size={18} /></span>
            <span className="new-item-option-copy">
              <strong>{item.label}</strong>
              <small>{item.category}</small>
            </span>
            <ChevronRight className="new-item-chevron" size={16} aria-hidden="true" />
          </button>
        ))}
        </div>
      </div>
    </Modal>
  );
}
