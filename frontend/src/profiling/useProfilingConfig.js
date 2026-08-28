/* The single profiling configuration behind the whole flow.
 *
 * Upload and database runs share this object, which is why the two paths do not
 * need separate screens: whatever the analyst picks here is what gets sent,
 * whichever source it came from. The Agent edits the same object through
 * `applyDraft`, so a change made in chat shows up in the pickers immediately.
 */

import { useCallback, useMemo, useState } from "react";

export const ALL_METRIC_GROUPS = [
  "null_analysis",
  "distinct_analysis",
  "basic_statistics",
  "outlier_detection",
  "pattern_detection",
  "pii_detection",
  "top_values",
  "sample_values",
];

export const DEFAULT_SECTIONS = [
  "schema",
  "columns",
  "correlations",
  "findings",
  "quality_summary",
  "validations",
  "pii",
];

export const DEFAULT_OPTIONS = {
  sampling_enabled: false,
  sample_size: 10000,
  null_warning_threshold: 0.1,
  outlier_method: "iqr",
  correlation_enabled: true,
  top_values_limit: 5,
  pattern_detection: true,
};

export function createDefaultConfig() {
  return {
    columns: [],
    metrics: [...ALL_METRIC_GROUPS],
    sections: [...DEFAULT_SECTIONS],
    rules: [],
    tests: [],
    pii_policies: [],
    pii_detection_enabled: true,
    pii_masking_enabled: true,
    options: { ...DEFAULT_OPTIONS },
  };
}

let ruleCounter = 0;
function nextId(prefix) {
  ruleCounter += 1;
  return `${prefix}_${Date.now().toString(36)}${ruleCounter}`;
}

export function useProfilingConfig(initial) {
  const [config, setConfig] = useState(() => ({ ...createDefaultConfig(), ...(initial || {}) }));
  /* Column selection is the one thing that cannot be shared: each file, sheet or
   * table has its own column names. Everything else applies to the whole run. */
  const [columnsBySource, setColumnsBySource] = useState({});

  const patch = useCallback((changes) => {
    setConfig((current) => ({ ...current, ...changes }));
  }, []);

  const resetConfig = useCallback(() => {
    setConfig(createDefaultConfig());
    setColumnsBySource({});
  }, []);

  /* ---- scope ---------------------------------------------------------- */

  const setSourceColumns = useCallback((sourceName, columns) => {
    setColumnsBySource((current) => ({ ...current, [sourceName]: columns }));
  }, []);

  const toggleSourceColumn = useCallback((sourceName, columnName, allColumns) => {
    setColumnsBySource((current) => {
      const selected = current[sourceName] ?? allColumns;
      const next = selected.includes(columnName)
        ? selected.filter((name) => name !== columnName)
        : [...selected, columnName];
      return { ...current, [sourceName]: next };
    });
  }, []);

  const selectedColumnsFor = useCallback(
    (sourceName, allColumns = []) => columnsBySource[sourceName] ?? allColumns,
    [columnsBySource],
  );

  /* ---- metrics and sections ------------------------------------------- */

  const toggleMetric = useCallback((group) => {
    setConfig((current) => ({
      ...current,
      metrics: current.metrics.includes(group)
        ? current.metrics.filter((item) => item !== group)
        : [...current.metrics, group],
    }));
  }, []);

  const toggleSection = useCallback((section) => {
    setConfig((current) => ({
      ...current,
      sections: current.sections.includes(section)
        ? current.sections.filter((item) => item !== section)
        : [...current.sections, section],
    }));
  }, []);

  /* ---- rules ----------------------------------------------------------- */

  const addRule = useCallback((rule) => {
    setConfig((current) => ({
      ...current,
      rules: [...current.rules, { id: nextId("rule"), severity: "warning", enabled: true, params: {}, ...rule }],
    }));
  }, []);

  const addRules = useCallback((rules) => {
    setConfig((current) => {
      const seen = new Set(current.rules.map((rule) => `${rule.rule_type}:${rule.column || ""}`));
      const additions = (rules || [])
        .filter((rule) => !seen.has(`${rule.rule_type}:${rule.column || ""}`))
        .map((rule) => ({ id: nextId("rule"), severity: "warning", enabled: true, params: {}, ...rule }));
      return { ...current, rules: [...current.rules, ...additions] };
    });
  }, []);

  const updateRule = useCallback((id, changes) => {
    setConfig((current) => ({
      ...current,
      rules: current.rules.map((rule) => (rule.id === id ? { ...rule, ...changes } : rule)),
    }));
  }, []);

  const removeRule = useCallback((id) => {
    setConfig((current) => ({ ...current, rules: current.rules.filter((rule) => rule.id !== id) }));
  }, []);

  /* ---- hypothesis tests ------------------------------------------------ */

  const addTest = useCallback((test) => {
    setConfig((current) => ({
      ...current,
      tests: [...current.tests, { id: nextId("test"), alpha: 0.05, ...test }],
    }));
  }, []);

  const updateTest = useCallback((index, changes) => {
    setConfig((current) => ({
      ...current,
      tests: current.tests.map((test, position) => (position === index ? { ...test, ...changes } : test)),
    }));
  }, []);

  const removeTest = useCallback((index) => {
    setConfig((current) => ({
      ...current,
      tests: current.tests.filter((_test, position) => position !== index),
    }));
  }, []);

  /* ---- PII ------------------------------------------------------------- */

  const setPiiPolicies = useCallback((policies) => {
    setConfig((current) => ({ ...current, pii_policies: policies }));
  }, []);

  const upsertPiiPolicy = useCallback((policy) => {
    setConfig((current) => {
      const existing = current.pii_policies.findIndex((item) => item.column === policy.column);
      const policies = [...current.pii_policies];
      if (existing >= 0) policies[existing] = { ...policies[existing], ...policy };
      else policies.push({ is_pii: true, masking: "partial", decided_by: "user", confidence: 0, ...policy });
      return { ...current, pii_policies: policies };
    });
  }, []);

  const setOption = useCallback((key, value) => {
    setConfig((current) => ({ ...current, options: { ...current.options, [key]: value } }));
  }, []);

  /* ---- Agent hand-off --------------------------------------------------- */

  /* A draft replaces the config wholesale: the agent was given the current one
   * and returns the complete result, so merging field by field would reapply
   * choices the analyst asked it to drop. */
  const applyDraft = useCallback((draft) => {
    if (!draft?.config) return;
    setConfig({ ...createDefaultConfig(), ...draft.config });
  }, []);

  /* ---- what gets sent --------------------------------------------------- */

  const buildTargets = useCallback(
    (sources = []) =>
      sources
        .filter((source) => columnsBySource[source.name]?.length)
        .map((source) => ({
          kind: source.kind || "file",
          name: source.name,
          schema_name: source.schemaName || null,
          table_name: source.tableName || null,
          query: source.query || null,
          config: { ...config, columns: columnsBySource[source.name] },
        })),
    [columnsBySource, config],
  );

  const summary = useMemo(
    () => ({
      columnCount: Object.values(columnsBySource).reduce((total, names) => total + names.length, 0),
      metricCount: config.metrics.length,
      ruleCount: config.rules.filter((rule) => rule.enabled !== false).length,
      testCount: config.tests.length,
      maskedCount: config.pii_policies.filter((policy) => policy.is_pii && policy.masking !== "none").length,
      sectionCount: config.sections.length,
    }),
    [columnsBySource, config],
  );

  return {
    config,
    setConfig,
    patch,
    resetConfig,
    columnsBySource,
    setColumnsBySource,
    setSourceColumns,
    toggleSourceColumn,
    selectedColumnsFor,
    toggleMetric,
    toggleSection,
    addRule,
    addRules,
    updateRule,
    removeRule,
    addTest,
    updateTest,
    removeTest,
    setPiiPolicies,
    upsertPiiPolicy,
    setOption,
    applyDraft,
    buildTargets,
    summary,
  };
}
