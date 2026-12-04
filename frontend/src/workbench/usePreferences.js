import { useEffect, useState } from "react";
import { DEFAULT_API_BASE } from "../services/api.js";
import { detectLanguage } from "../i18n/index.js";

const STORAGE_KEY = "profiling-agent.preferences";
/* Version 3: the app is dark only, with six accents, and the assistant
   defaults to an open model running in the browser. Older saved preferences
   are moved over once. */
const PREFERENCES_VERSION = 3;
const ACCENT_RENAMES = { slate: "blue", violet: "purple", amber: "teal", rose: "coral" };

export const DEFAULT_PREFERENCES = {
  version: PREFERENCES_VERSION,
  apiBase: DEFAULT_API_BASE,
  theme: "dark",
  accent: "teal",
  language: detectLanguage(),
  density: "comfortable",
  ai: { provider: "webllm", model: "", apiKey: "", baseUrl: "", ollamaUrl: "" },
  previewPageSize: 1000,
};

export const ACCENTS = {
  teal: { label: "Teal", value: "#00b8a9" },
  blue: { label: "Ocean blue", value: "#3498db" },
  purple: { label: "Royal purple", value: "#9b59b6" },
  red: { label: "Vibrant red", value: "#e74c3c" },
  green: { label: "Forest green", value: "#2ecc71" },
  coral: { label: "Coral pink", value: "#ff6b6b" },
};

/* Per-browser settings: accent, AI provider, API base, grid page size.
 *
 * They stay in this browser on purpose — an API key typed here is the
 * analyst's own and is sent only with their assistant requests. */
export function usePreferences() {
  const [preferences, setPreferences] = useState(load);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // Private windows can refuse storage; the session keeps working.
    }
  }, [preferences]);

  useEffect(() => {
    document.documentElement.dataset.theme = "dark";
  }, []);

  useEffect(() => {
    document.documentElement.dataset.accent = preferences.accent in ACCENTS ? preferences.accent : "teal";
  }, [preferences.accent]);

  function update(patch) {
    setPreferences((current) => ({ ...current, ...patch }));
  }

  function updateAi(patch) {
    setPreferences((current) => ({ ...current, ai: { ...current.ai, ...patch } }));
  }

  return { preferences, update, updateAi };
}

function load() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}");
    let migrated = stored;
    if ((stored.version || 1) < PREFERENCES_VERSION) {
      const accent = ACCENT_RENAMES[stored.accent] || stored.accent;
      const ai = { ...(stored.ai || {}) };
      if (!ai.provider || ai.provider === "default") ai.provider = "webllm";
      delete ai.explainResults;
      migrated = { ...stored, theme: "dark", accent: accent in ACCENTS ? accent : "teal", ai, version: PREFERENCES_VERSION };
    }
    return { ...DEFAULT_PREFERENCES, ...migrated, ai: { ...DEFAULT_PREFERENCES.ai, ...(migrated.ai || {}) } };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}
