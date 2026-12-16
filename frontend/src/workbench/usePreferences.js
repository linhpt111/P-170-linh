import { useEffect, useState } from "react";
import { DEFAULT_API_BASE } from "../services/api.js";
import { providerById } from "../assistant/llm.js";
import { saveKey } from "../assistant/keys.js";

const STORAGE_KEY = "profiling-agent.preferences";
/* Version 3: six accents, and the assistant defaults to an open model running
   in the browser. Version 4: English by default (version 3 followed the
   browser's language) and a light theme next to the dark one. Older saved
   preferences are moved over once. */
const PREFERENCES_VERSION = 4;
const ACCENT_RENAMES = { slate: "blue", violet: "purple", amber: "teal", rose: "coral" };

export const THEMES = {
  dark: "Dark",
  light: "Light",
  system: "Match the system",
};

export const DEFAULT_PREFERENCES = {
  version: PREFERENCES_VERSION,
  apiBase: DEFAULT_API_BASE,
  theme: "dark",
  accent: "teal",
  language: "en",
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
 * They stay in this browser on purpose. API keys are not among them: they are
 * kept encrypted apart from these (assistant/keys.js). */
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
    const root = document.documentElement;
    if (preferences.theme !== "system") {
      root.dataset.theme = preferences.theme === "light" ? "light" : "dark";
      return undefined;
    }
    const query = window.matchMedia?.("(prefers-color-scheme: light)");
    const apply = () => {
      root.dataset.theme = query?.matches ? "light" : "dark";
    };
    apply();
    query?.addEventListener?.("change", apply);
    return () => query?.removeEventListener?.("change", apply);
  }, [preferences.theme]);

  useEffect(() => {
    document.documentElement.dataset.accent = preferences.accent in ACCENTS ? preferences.accent : "teal";
  }, [preferences.accent]);

  // Keys used to be kept here as plain text; a hosted provider's key moves to the encrypted store.
  const { apiKey, provider } = preferences.ai;
  useEffect(() => {
    if (!apiKey || !providerById(provider).proxied) return;
    saveKey(provider, apiKey).then(() => updateAi({ apiKey: "" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey, provider]);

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
    const version = stored.version || 1;
    if (version < 3) {
      const accent = ACCENT_RENAMES[stored.accent] || stored.accent;
      const ai = { ...(stored.ai || {}) };
      if (!ai.provider || ai.provider === "default") ai.provider = "webllm";
      delete ai.explainResults;
      migrated = { ...stored, theme: "dark", accent: accent in ACCENTS ? accent : "teal", ai };
    }
    if (version < 4) {
      // The language used to follow the browser; English is now the default.
      migrated = { ...migrated, language: "en", version: PREFERENCES_VERSION };
    }
    if (!(migrated.theme in THEMES)) migrated = { ...migrated, theme: "dark" };
    return { ...DEFAULT_PREFERENCES, ...migrated, ai: { ...DEFAULT_PREFERENCES.ai, ...(migrated.ai || {}) } };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}
