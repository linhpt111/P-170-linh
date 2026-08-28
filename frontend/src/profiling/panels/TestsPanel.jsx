/* Hypothesis tests, restricted to columns each test can legally use.
 *
 * Eligibility is computed by the backend from the real data types and
 * cardinality, so a numeric-only test never lists a category and a grouping role
 * never lists a per-row identifier. A test with no eligible column is shown as
 * unavailable with the reason, rather than being offered and then failing.
 */

import React, { useMemo, useState } from "react";
import { FlaskConical, Lock, Plus, Trash2 } from "lucide-react";
import { Badge, EmptyState, InlineStatus, LoadingState, Panel } from "../../shared/ui.jsx";

export function TestsPanel({
  eligibility,
  tests = [],
  onAddTest,
  onUpdateTest,
  onRemoveTest,
  loading = false,
  emptyHint = "Inspect a source to see which tests it supports.",
}) {
  const definitions = eligibility?.tests || [];
  const runnable = definitions.filter((definition) => definition.runnable);
  const [draftType, setDraftType] = useState("");

  const selectedDefinition = useMemo(
    () => definitions.find((definition) => definition.test_type === (draftType || runnable[0]?.test_type)),
    [definitions, draftType, runnable],
  );
  const definitionByType = useMemo(
    () => new Map(definitions.map((definition) => [definition.test_type, definition])),
    [definitions],
  );

  function addTest() {
    if (!selectedDefinition) return;
    const assignment = {};
    const used = new Set();
    selectedDefinition.roles.forEach((role) => {
      const choice = role.columns.find((name) => !used.has(name));
      if (choice) {
        assignment[role.role] = choice;
        used.add(choice);
      }
    });
    onAddTest?.({ test_type: selectedDefinition.test_type.replace(/-/g, "_"), alpha: 0.05, ...assignment });
  }

  if (loading) {
    return (
      <Panel title="Hypothesis tests">
        <LoadingState label="Checking which tests this source supports..." />
      </Panel>
    );
  }

  return (
    <Panel
      title="Hypothesis tests"
      description="Only columns compatible with each test are offered. Results are stored with the report."
      aside={`${tests.length} configured`}
      className="tests-panel"
    >
      {!definitions.length ? (
        <EmptyState icon={FlaskConical} size="compact" title="No source inspected" description={emptyHint} />
      ) : (
        <>
          <div className="test-availability">
            {definitions.map((definition) => (
              <span
                key={definition.test_type}
                className={`test-chip ${definition.runnable ? "available" : "blocked"}`}
                title={definition.reason}
              >
                {definition.runnable ? null : <Lock size={11} />}
                {definition.title}
              </span>
            ))}
          </div>

          {!runnable.length ? (
            <InlineStatus tone="warning">
              No test can run on this source. Tests need numeric columns for values and low-cardinality
              columns for groups.
            </InlineStatus>
          ) : (
            <div className="test-builder">
              <label>
                Test
                <select
                  value={draftType || runnable[0]?.test_type || ""}
                  onChange={(event) => setDraftType(event.target.value)}
                >
                  {runnable.map((definition) => (
                    <option key={definition.test_type} value={definition.test_type}>{definition.title}</option>
                  ))}
                </select>
              </label>
              <button className="primary-button" type="button" onClick={addTest}>
                <Plus size={14} /> Add test
              </button>
            </div>
          )}

          {selectedDefinition?.runnable ? (
            <p className="helper-text">
              {selectedDefinition.roles
                .map((role) => `${role.label}: ${role.requirement} (${role.columns.length} eligible)`)
                .join(" · ")}
            </p>
          ) : null}
        </>
      )}

      {tests.length ? (
        <div className="configured-tests">
          {tests.map((test, index) => {
            const definition = definitionByType.get(test.test_type.replace(/_/g, "-"));
            return (
              <article className="configured-test" key={`${test.test_type}-${index}`}>
                <header>
                  <strong>{definition?.title || test.test_type}</strong>
                  <button
                    className="icon-button"
                    type="button"
                    onClick={() => onRemoveTest?.(index)}
                    aria-label={`Remove ${definition?.title || test.test_type}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </header>
                <div className="configured-test-roles">
                  {(definition?.roles || []).map((role) => {
                    const value = test[role.role] || "";
                    const isValid = !value || role.columns.includes(value);
                    return (
                      <label key={role.role}>
                        {role.label}
                        <select
                          value={value}
                          onChange={(event) => onUpdateTest?.(index, { [role.role]: event.target.value })}
                          className={isValid ? "" : "invalid"}
                        >
                          <option value="">Choose a column</option>
                          {role.columns.map((name) => (
                            <option key={name} value={name}>{name}</option>
                          ))}
                        </select>
                        {!isValid ? <small className="field-error">Not compatible with this test</small> : null}
                      </label>
                    );
                  })}
                  <label className="alpha-field">
                    Alpha
                    <input
                      type="number"
                      step="0.01"
                      min="0.001"
                      max="0.5"
                      value={test.alpha ?? 0.05}
                      onChange={(event) => onUpdateTest?.(index, { alpha: Number(event.target.value) })}
                    />
                  </label>
                </div>
                {!definition ? (
                  <Badge tone="warning">This test is not available for the current source.</Badge>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : null}
    </Panel>
  );
}
