# VDAgent UI Design System

## Direction

Build the product like an AI-native data design canvas:
- Left navigation behaves like a project rail.
- Center workspace is the canvas for the selected table: Preview, SQL or Notebook.
- Right panel is a quiet assistant surface that answers with the SQL it ran.
- UI should feel calm, precise, and production-ready rather than decorative.

## Palette

Dark is the default theme, with a light one beside it (`frontend/src/styles/themes.css`);
the sidebar foot and Settings → Appearance switch the theme (dark, light, match the
system), the accent and the interface language (English by default, or Vietnamese).

- Ground and panels: `hsl(240 10% 3.9%)`, near-black. Panels are told apart by
  hairline borders (white at 10–16%), not by fill.
- Headers and strips (grid header, row numbers, footers): `hsl(218 27% 10%)`.
- Framed content (query cards, menus): `hsl(222 18% 12%)`.
- Text: white at 100 / 90 / 80 / 62 / 48 / 30% for primary to disabled.
- Accent: teal `hsl(175 100% 36%)` for selection, focus and the primary action.
  Blue, purple, red, green and coral are offered as alternatives. Hover, border and tint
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
- The sidebar is one file tree: folders hold tables, notebooks and saved queries.
  Remote Sources and Temporary Tables sit below; Settings and the guide at the foot.
- The top bar carries the breadcrumb, the view switcher (Preview · SQL · Notebook)
  in the centre, and the view's own tools plus the assistant toggle on the right.
- Views stay mounted once opened, so switching never loses an editor or a notebook.
- The dark theme and its six accent colours come from `themes.css`, which only
  redefines tokens; components never pick colours of their own.
- Use the central area as a canvas with restrained grid texture and light surfaces.
- Prefer compact tables and data-dense panels over decorative card stacks.
- Keep cards and panels at `8px` radius.
- Avoid nested cards unless the inner card is a repeated item or a genuine framed tool.

## Components

- Selected items use an accent tint plus one left accent edge.
- Primary actions use the accent, outlined and softly lit.
- Secondary actions use the panel surface with a hairline border.
- Agent/chat surfaces should stay quiet and compact.
- Empty states should explain the next action and include one clear CTA when useful.

## Tables

- The data grid pages through the browser's DuckDB and sits in a framed area with a 24px gutter
  (8px on phones). Headers are one line (type icon, name, sort) and stay fixed
  while scrolling; the stats button in the top bar adds a mini distribution and
  `uniq` / mean, fetched only while shown.
- The top bar reads folder › table on the left, the labelled Preview / SQL /
  Notebook switch in the middle, and the view's tools plus the `Ctrl K`
  assistant button on the right.
- Numbers are right-aligned in the mono font; long values truncate with a tooltip.
- Column and table detail belongs in the Inspector, not in the grid.

## Copy

- Write interface strings in English in the code, wrapped in `t()`; the Vietnamese
  text lives in `frontend/src/i18n/vi.js`, keyed by the English string.
- Use concise labels.
- Explain technical options through helper text or tooltips, not long paragraphs.
