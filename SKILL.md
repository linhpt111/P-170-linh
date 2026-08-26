---
name: fabric-ui-refactor
description: Refactor the Data Profiling Agent frontend into a coherent Microsoft Fabric and Fluent-inspired enterprise experience while preserving routes, APIs, state, permissions, workspace scope, and profiling behavior. Use for UI/UX redesigns in this repository; do not use for backend or product-logic changes.
---

# Fabric UI Refactor

Refactor presentation aggressively while preserving application behavior. The repository, not screenshots, is the source of truth for features and contracts.

## Inspect Before Editing

Trace each screen in both directions before changing it:

```text
Page -> Components -> Hooks / State -> Services / API -> Backend contract
User action -> Event handler -> Application logic -> API or state mutation
```

Identify routes, URL parameters, workspace context, permissions, async workflows, and loading, empty, error, retry, cancel, and success states. Inspect consumers before replacing a shared component.

Classify the relevant code:

- Presentation: layout, component composition, styling, typography, icons, tables, forms, drawers, dialogs, and responsive behavior. This layer can be redesigned.
- Application logic: hooks, context, stores, derived state, and event orchestration. Modify only when the requested UI cannot be implemented safely without it.
- Contracts: APIs, schemas, routes, authentication, authorization, persisted models, and run lifecycle. Preserve unless the user explicitly requests a contract change.

## Preserve Behavior

Do not change existing behavior merely to simplify the UI. Preserve:

- backend endpoints and request/response contracts
- routes and URL parameters
- hooks, service functions, state transitions, and persisted models
- authentication, authorization, workspace scope, and permission checks
- profiling plans, polling, validation, HITL, retry, cancel, and re-analysis
- report generation, history, exports, and other existing actions

Never replace real data with mock data or display fabricated progress.

## Visual Direction

Build a calm, precise, data-dense enterprise product inspired by Microsoft Fabric and Fluent design. Use inspiration as a design direction, not as a pixel-for-pixel copy.

Prefer:

- neutral application backgrounds and surfaces
- subtle separators and restrained elevation
- near-black primary text and muted secondary text
- a restrained blue accent plus semantic status colors
- compact typography with hierarchy established before borders
- a consistent spacing rhythm based on 4, 8, 12, 16, 20, 24, and 32 pixels
- clear hover, focus, selected, disabled, loading, and error states

Avoid:

- marketing-page composition and oversized dashboard headings
- decorative gradients, heavy shadows, and playful styling
- excessive cards, rounded containers, badges, and visual noise
- nested cards or converting structured data tables into card grids
- generic dashboard templates that ignore the application's workflows

Use cards only for meaningful objects or interaction boundaries. Prefer spacing, alignment, typography, and subtle separators for ordinary grouping.

## App Shell And Workspace

Workspace is the top-level application context. The current workspace, the data it owns, and the actions available within it must remain obvious.

Use a persistent desktop sidebar with:

- product identity
- workspace switching
- workspace-scoped navigation
- secondary navigation
- user and settings access

Keep Overview Dashboard outside workspace-scoped navigation when that matches the existing product structure. Avoid stacked navigation bars. On smaller screens, collapse the sidebar into a drawer without hiding critical actions or workspace context.

Use one standard page header pattern across screens:

- breadcrumb or workspace context only when useful
- compact page title and optional description or metadata
- one clear primary action
- secondary actions in a command bar, icon button, or overflow menu

Keep page-level tabs in the content area and use the same tab treatment across jobs, profiling, reports, statistical tests, and other workspace items.

## Workspace Items

Organize workspace content around item types such as datasets, reports, profiling jobs, statistical tests, and other supported artifacts. Folder and item presentation may follow Fabric-like patterns when it improves scanning and storage, but it must reuse existing routes, data, and actions.

Use tables for structured collections. Provide clear identity, type, status, owner or lineage when available, updated time, and unobtrusive row actions. Do not invent unsupported item types or persistence behavior.

## Data Tables

Tables should provide:

- compact, readable rows and aligned headers
- numeric alignment and stable column widths where useful
- hover, focus, selection, disabled, and loading states
- subtle separators and sticky headers when useful
- contextual row actions that do not dominate the row
- pagination or virtualization for large collections when already supported or clearly needed

Use status badges sparingly and never rely on color alone.

## Forms And Source Connections

Keep labels, validation, required indicators, help text, and action placement consistent. Group related fields without wrapping every group in a heavy card. Show errors beside the affected field when possible.

Make source connection workflows read as:

```text
Choose source -> Configure connection -> Test connection -> Select dataset or table -> Confirm
```

Preserve existing credential handling and connection logic. Explicitly design loading, success, connection failure, credential error, and retry states. Never render full secrets or connection strings.

## Data And Profiling Screens

For the dataset explorer, prioritize dataset context, schema, table or column navigation, preview, metadata, and actions. Use split panes or details panels when they improve scanning; move secondary metadata out of the main flow.

Make profiling configuration understandable as:

```text
Scope -> Metrics and checks -> Agent plan -> Review -> Run
```

During a live run, clearly show the real status, current step, completed steps, issues, elapsed information when available, and currently permitted actions. Keep Cancel, Retry, and View details wired to the existing implementation.

For reports and findings, prioritize:

1. run and dataset context
2. key summary and findings
3. quality, anomaly, or validation overview
4. dataset and column details
5. execution metadata and lineage

Findings should communicate importance, affected scope, explanation, evidence, validation status, and available actions. Keep raw metrics accessible without letting them dominate the first viewport.

## Agent And HITL

Use a contextual right drawer for quick assistance and a full page for deeper investigation, plan review, long conversations, or multi-step HITL. The assistant must not become the only way to perform a critical workflow.

Preserve agent state, review actions, and HITL semantics. Uncertain claims such as identifiers, relationships, PII, or business-rule violations must retain their existing confirmation path.

## Shared States

Reuse semantic primitives for run, validation, connection, and item states. Keep the same label, icon, color meaning, and interaction behavior across pages.

- Empty states explain what is empty and provide a valid next action.
- Skeletons represent page or content loading.
- Inline spinners represent local actions.
- Real progress indicators represent long-running jobs.
- Errors explain what failed and the next available action when the backend provides enough detail.
- Read-only and restricted states follow existing permission semantics.

## Refactor Workflow

For each screen:

1. Inspect the page, children, state, services, permissions, handlers, and edge states.
2. Map the existing user flow and contracts.
3. Identify hierarchy, consistency, density, and interaction problems.
4. Define the new structure and reusable presentation primitives.
5. Prefer restyling and composing existing components over parallel replacements.
6. Implement presentation changes while reusing existing logic.
7. Verify primary actions, edge states, permissions, and responsive behavior.
8. Run the relevant frontend tests, type checks, linting, and production build available in the repository.
9. Inspect the result at representative desktop and mobile sizes when browser tooling is available.

Do not create duplicate API clients, workspace contexts, profiling state, polling loops, or business logic.

## Completion Check

Before finishing, verify:

- routes, APIs, URL state, actions, and workspace context are unchanged
- permissions, validation, HITL, polling, retry, cancel, and re-analysis still work
- loading, empty, error, success, disabled, and read-only states are deliberate
- tabs, headers, command bars, forms, tables, status language, and spacing are consistent
- responsive layouts preserve context and critical actions without overlap
- the result feels like one coherent professional data product

Report briefly what changed, what behavior was preserved, and what was verified.
