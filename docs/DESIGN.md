# Data Profiling Agent UI Design System

## Direction

Build the product like an AI-native data design canvas:
- Left navigation behaves like a project rail.
- Center workspace is a bright canvas for configuration, profiling, reports, and analysis.
- Right panel is a quiet assistant surface for contextual chat, HITL, and report help.
- UI should feel calm, precise, and production-ready rather than decorative.

## Palette

The default theme is dark (`frontend/src/styles/themes.css`); a light theme is
available in Settings → Appearance.

- Ground and panels: `hsl(240 10% 3.9%)`, near-black. Panels are told apart by
  hairline borders (white at 10–16%), not by fill.
- Headers and strips (grid header, row numbers, footers): `hsl(218 27% 10%)`.
- Framed content (query cards, menus): `hsl(222 18% 12%)`.
- Text: white at 100 / 90 / 80 / 62 / 48 / 30% for primary to disabled.
- Accent: teal `hsl(175 100% 36%)` for selection, focus and the primary action.
  Blue, violet, amber and rose are offered as alternatives. Hover, border and tint
  shades are mixed from the accent, never picked separately.
- Grid values: numbers `hsl(167 53% 49%)` in the mono face, dates violet,
  booleans in the accent.
- Status: critical `hsl(0 84% 66%)`, warning `#fbbf24`, success `hsl(167 53% 49%)`.

## Shape and type

- Radius: 4px (chips), 8px (buttons, inputs), 10px (panels, cards), 14px
  (dialogs, the assistant input).
- Manrope for the interface, Space Grotesk for headings, JetBrains Mono for code
  and numbers.
- The primary action on dark is an outlined accent with a soft glow, not a solid
  block; the active view and the open assistant use the same glow.

## Layout

- Keep the three-zone structure: sidebar, workspace, assistant.
- The sidebar is the workspace's file tree: folders hold tables, notebooks, saved
  queries, reports and saved results. Remote Sources and Temporary Tables sit below.
- The top bar carries the breadcrumb, the view switcher (Preview · SQL · Notebook ·
  Profile) in the centre, and the view's own tools plus the assistant toggle on the right.
- Views stay mounted once opened, so switching never loses an editor or a notebook.
- Light and dark themes and five accent colours come from `themes.css`, which only
  redefines tokens; components never pick colours of their own.
- Use the central area as a canvas with restrained grid texture and light surfaces.
- Prefer compact tables and data-dense panels over decorative card stacks.
- Keep cards and panels at `8px` radius.
- Avoid nested cards unless the inner card is a repeated item or a genuine framed tool.

## Components

- Selected items use an accent tint plus one left accent edge.
- Primary actions use the accent: outlined and softly lit on dark, solid on light.
- Secondary actions use the panel surface with a hairline border.
- Agent/chat surfaces should stay quiet and compact.
- Empty states should explain the next action and include one clear CTA when useful.

## Tables And Reports

- Report pages prioritize:
  1. Overview
  2. Column Summary
  3. Findings
- Use sticky-looking headers, restrained hover state, and fixed widths for long values.
- Do not show null or irrelevant fields in summary tables.
- Column details are drill-down, not part of the main summary table.

## Copy

- Interface language should be English.
- Use concise labels.
- Explain technical options through helper text or tooltips, not long paragraphs.
