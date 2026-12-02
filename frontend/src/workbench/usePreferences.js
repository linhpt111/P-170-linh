import { useEffect, useState } from "react";
import { DEFAULT_API_BASE } from "../services/api.js";

const STORAGE_KEY = "profiling-agent.preferences";
/* Version 2 made the dark theme with the teal accent the product's look. A
   browser that saved the earlier defaults is moved to it once. */
const PREFERENCES_VERSION = 2;

export const DEFAULT_PREFERENCES = {
  version: PREFERENCES_VERSION,
  apiBase: DEFAULT_API_BASE,
  theme: "dark",
  accent: "teal",
  density: "comfortable",
  ai: { provider: "default", model: "", apiKey: "", baseUrl: "", explainResults: true },
  previewPageSize: 1000,
};

export const ACCENTS = {
  teal: { label: "Teal", value: "hsl(175 100% 36%)" },
  slate: { label: "Blue", value: "hsl(213 94% 62%)" },
  violet: { label: "Violet", value: "hsl(271 75% 60%)" },
  amber: { label: "Amber", value: "hsl(38 92% 50%)" },
  rose: { label: "Rose", value: "hsl(347 77% 56%)" },
};

/* Per-browser settings: theme, AI provider, API base, grid page size.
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
    const root = document.documentElement;
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = preferences.theme === "dark" || (preferences.theme === "system" && media?.matches);
      root.dataset.theme = dark ? "dark" : "light";
    };
    apply();
    media?.addEventListener?.("change", apply);
    return () => media?.removeEventListener?.("change", apply);
  }, [preferences.theme]);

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
    const migrated = (stored.version || 1) < PREFERENCES_VERSION
      ? { ...stored, theme: DEFAULT_PREFERENCES.theme, accent: DEFAULT_PREFERENCES.accent, version: PREFERENCES_VERSION }
      : stored;
    return { ...DEFAULT_PREFERENCES, ...migrated, ai: { ...DEFAULT_PREFERENCES.ai, ...(migrated.ai || {}) } };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}
