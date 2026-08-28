/* Data quality and validation rules.
 *
 * The rule catalog comes from the backend, so the picker never drifts from what
 * the engine can actually evaluate. Each rule renders the parameter inputs its
 * own definition declares, which is why adding a rule server-side needs no
 * change here.
 */

import React, { useMemo, useState } from "react";
import { Plus, ShieldCheck, Trash2, Wand2 } from "lucide-react";
import { Badge, DataTable, EmptyState, InlineStatus, Panel } from "../../shared/ui.jsx";

const SEVERITIES = ["info", "warning", "critical"];

export function RulesPanel({
  catalog = [],
  rules = [],
  columns = [],
  onAddRule,
  onUpdateRule,
  onRemoveRule,
  onSuggest,
  suggesting = false,
}) {
  const [draftType, setDraftType] = useState(catalog[0]?.rule_type || "not_null");
  const definitionByType = useMemo(
    () => new Map(catalog.map((definition) => [definition.rule_type, definition])),
    [catalog],
  );
  const draftDefinition = definitionByType.get(draftType);
  const [draftColumn, setDraftColumn] = useState("");

  const eligibleColumns = useMemo(
    () => columnsForRule(columns, draftDefinition),
    [columns, draftDefinition],
  );

  function addRule() {
    if (!draftDefinition) return;
    const isTableRule = draftDefinition.scope === "table";
    onAddRule?.({
      rule_type: draftType,
      column: isTableRule ? null : draftColumn || eligibleColumns[0]?.name || null,
      params: defaultParams(draftDefinition),
      description: draftDefinition.description,
    });
    setDraftColumn("");
  }

  const needsColumn = draftDefinition?.scope !== "table";
  const canAdd = Boolean(draftDefinition) && (!needsColumn || eligibleColumns.length > 0);

  return (
    <Panel
      title="Data quality and validation rules"
      description="Each rule is evaluated against the source and reported pass, fail, or skipped."
      aside={`${rules.length} rule(s)`}
      className="rules-panel"
      actions={
        onSuggest ? (
          <button className="secondary-button" type="button" onClick={onSuggest} disabled={suggesting}>
            <Wand2 size={14} /> {suggesting ? "Suggesting..." : "Suggest from profile"}
          </button>
        ) : null
      }
    >
      <div className="rule-builder">
        <label>
          Rule
          <select value={draftType} onChange={(event) => { setDraftType(event.target.value); setDraftColumn(""); }}>
            {catalog.map((definition) => (
              <option key={definition.rule_type} value={definition.rule_type}>{definition.label}</option>
            ))}
          </select>
        </label>
        {needsColumn ? (
          <label>
            Column
            <select value={draftColumn} onChange={(event) => setDraftColumn(event.target.value)}>
              <option value="">{eligibleColumns.length ? "Choose a column" : "No compatible column"}</option>
              {eligibleColumns.map((column) => (
                <option key={column.name} value={column.name}>{column.name}</option>
              ))}
            </select>
          </label>
        ) : (
          <div className="rule-scope-note">Applies to the whole source</div>
        )}
        <button className="primary-button" type="button" onClick={addRule} disabled={!canAdd}>
          <Plus size={14} /> Add rule
        </button>
      </div>

      {draftDefinition ? <p className="helper-text">{draftDefinition.description}</p> : null}
      {needsColumn && !eligibleColumns.length ? (
        <InlineStatus tone="info">
          No column in this scope matches what a {draftDefinition?.label?.toLowerCase()} rule applies to.
        </InlineStatus>
      ) : null}

      {!rules.length ? (
        <EmptyState
          icon={ShieldCheck}
          size="compact"
          title="No rules configured"
          description="The run will still profile and report findings. Add rules to assert what the data must satisfy."
        />
      ) : (
        <DataTable columns={["Rule", "Column", "Parameters", "Severity", "On", ""]} minWidth="720px">
          {rules.map((rule) => {
            const definition = definitionByType.get(rule.rule_type);
            return (
              <tr key={rule.id} className={rule.enabled === false ? "is-disabled" : ""}>
                <td><strong>{definition?.label || rule.rule_type}</strong></td>
                <td>{rule.column || <span className="ui-muted">whole source</span>}</td>
                <td>
                  <RuleParams
                    definition={definition}
                    rule={rule}
                    columns={columns}
                    onChange={(params) => onUpdateRule?.(rule.id, { params })}
                  />
                </td>
                <td>
                  <select
                    value={rule.severity}
                    onChange={(event) => onUpdateRule?.(rule.id, { severity: event.target.value })}
                  >
                    {SEVERITIES.map((severity) => (
                      <option key={severity} value={severity}>{severity}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    type="checkbox"
                    checked={rule.enabled !== false}
                    onChange={(event) => onUpdateRule?.(rule.id, { enabled: event.target.checked })}
                    aria-label={`Enable ${definition?.label || rule.rule_type}`}
                  />
                </td>
                <td>
                  <button
                    className="icon-button"
                    type="button"
                    onClick={() => onRemoveRule?.(rule.id)}
                    aria-label={`Remove ${definition?.label || rule.rule_type}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            );
          })}
        </DataTable>
      )}
    </Panel>
  );
}

function RuleParams({ definition, rule, onChange }) {
  const params = definition?.params || [];
  if (!params.length) return <span className="ui-muted">-</span>;

  return (
    <div className="rule-params">
      {params.map((param) => {
        const value = rule.params?.[param.name];
        if (param.type === "choice") {
          return (
            <label key={param.name} className="rule-param">
              <span>{param.label}</span>
              <select
                value={value ?? param.default}
                onChange={(event) => onChange({ ...rule.params, [param.name]: event.target.value })}
              >
                {(param.choices || []).map((choice) => (
                  <option key={choice} value={choice}>{choice}</option>
                ))}
              </select>
            </label>
          );
        }
        if (param.type === "list") {
          return (
            <label key={param.name} className="rule-param wide">
              <span>{param.label}</span>
              <input
                value={(value || []).join(", ")}
                placeholder="value one, value two"
                onChange={(event) =>
                  onChange({
                    ...rule.params,
                    [param.name]: event.target.value
                      .split(",")
                      .map((item) => item.trim())
                      .filter(Boolean),
                  })
                }
              />
            </label>
          );
        }
        return (
          <label key={param.name} className="rule-param">
            <span>{param.label}</span>
            <input
              type={param.type === "number" ? "number" : "text"}
              value={value ?? (param.default ?? "")}
              step="any"
              onChange={(event) => {
                const raw = event.target.value;
                const parsed = param.type === "number" ? (raw === "" ? null : Number(raw)) : raw;
                onChange({ ...rule.params, [param.name]: parsed });
              }}
            />
          </label>
        );
      })}
    </div>
  );
}

/* A rule only offers columns its definition can actually apply to, so a range
 * rule never lists a text column and a regex rule never lists a number. */
function columnsForRule(columns, definition) {
  if (!definition || definition.scope === "table") return [];
  const appliesTo = definition.applies_to;
  if (appliesTo === "numeric") return columns.filter((column) => isNumeric(column.data_type));
  if (appliesTo === "temporal") return columns.filter((column) => isTemporal(column.data_type));
  if (appliesTo === "text") return columns.filter((column) => !isNumeric(column.data_type) && !isTemporal(column.data_type));
  if (appliesTo === "categorical") return columns.filter((column) => !isNumeric(column.data_type));
  return columns;
}

function defaultParams(definition) {
  return (definition.params || []).reduce((params, param) => {
    if (param.default !== undefined && param.default !== null) params[param.name] = param.default;
    return params;
  }, {});
}

function isNumeric(dataType = "") {
  return /INT|DOUBLE|FLOAT|DECIMAL|NUMERIC|REAL|MONEY/i.test(dataType);
}

function isTemporal(dataType = "") {
  return /DATE|TIME/i.test(dataType);
}

export function badgeForStatus(status) {
  const tone = { passed: "success", failed: "critical", skipped: "neutral", error: "warning" }[status] || "neutral";
  return <Badge tone={tone}>{status}</Badge>;
}
