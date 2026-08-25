import React from "react";
import { Database, FlaskConical } from "lucide-react";
import { Modal } from "../shared/ui.jsx";

const ITEM_TYPES = [
  { id: "profile", label: "Data profile", category: "Profile data", icon: Database },
  { id: "test", label: "Statistical test", category: "Analyze data", icon: FlaskConical },
];

export function NewItemDialog({ workspaceName, onClose, onSelect }) {
  return (
    <Modal title="New item" subject={workspaceName} onClose={onClose} size="wide">
      <div className="new-item-grid">
        {ITEM_TYPES.map((item) => (
          <button
            key={item.id}
            className="new-item-option"
            type="button"
            onClick={() => onSelect?.(item.id)}
          >
            <span className="new-item-icon"><item.icon size={20} /></span>
            <span>
              <small>{item.category}</small>
              <strong>{item.label}</strong>
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
