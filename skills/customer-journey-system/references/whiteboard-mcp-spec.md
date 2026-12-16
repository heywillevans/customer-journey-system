# Whiteboard MCP & Multi-Tool Export Specification

Guide for publishing compiled `journey.json` outputs into live collaborative whiteboards via MCP or zero-auth import files.

## 1. Status Color & Decoration Language (Consistent Across All Tools)

| Status | Label | Fill / Style | Meaning |
| :--- | :--- | :--- | :--- |
| `live` | **Live** | Solid green fill (`#2E7D5B` / Whimsical `green` `fill`) | Active and passing critical checks |
| `needs_fix` | **Needs Fix** | Solid coral/red fill (`#D94848` / Whimsical `red` `fill`) | Live flow with collision, compliance bug, or severe revenue leak |
| `in_progress` | **In Progress** | Solid blue fill (`#2563EB` / Whimsical `blue` `fill`) | Currently in build/QA |
| `pending` | **Pending** | Solid amber fill (`#D97706` / Whimsical `yellow` `fill`) | Approved and queued for build |
| `gap` | **Gap / LTV Opportunity** | Dashed neutral outline (`#6B7280` / Whimsical `silver` `dashes`) | Missing flow or high-LTV opportunity to build next |

## 2. Whimsical (Official MCP + Free Paste)

### Option A — Whimsical Official MCP (`https://mcp.whimsical.com/mcp`)
`compile-journey.mjs --targets whimsical-json` emits `whimsical.json` structured directly for Whimsical's `add_board_content`:
1. **Create the board:** `create_resource({ resource_type: "board", title: "<Store> — Customer Journey Map" })`.
2. **Draw the 5-column journey:** Pass `whimsical.json -> flowchart` to `add_board_content({ board_id, type: "flowchart", data: whimsical.flowchart, image: true })`.
   - Uses native `groups` (one per lifecycle column + optional Off-Map Modules group), `nodes` (with exact status `color` and `deco: "fill" | "outline" | "dashes"`), and `edges` (`main: true` for primary lifecycle progression).
   - Supports up to 1,000 nodes / 2,000 edges / 200 groups per call.
3. **Add the Executive Audit Scorecard Table:** Pass `whimsical.json -> scorecard_table` to `add_board_content({ board_id, type: "table", data: whimsical.scorecard_table, placement: { relative_to: <flowchart_bounds>, direction: "below", gap: 120, align: "start" } })`.
4. **Optional 2-Page Board + Playbook:** Use `create_resource({ resource_type: "doc", add_page_to_id: board_id, title: "Strategy Playbook & Audit" })` to attach `playbook.md` right beside the board.
5. **Spatial QA:** Inspect the returned image (`image: true`) and check for `crossed-by`, `label-overlaps`, or `loose-end` warnings before sharing.

### Option B — Free Zero-Auth Whimsical Paste (`whimsical.mmd`)
`compile-journey.mjs --targets whimsical-mmd` generates native `swimlane-beta TB` Mermaid syntax. Copy the contents of `whimsical.mmd` and paste (`Cmd/Ctrl + V`) directly onto any Whimsical canvas (bypasses Free-plan MCP object limits).

## 3. FigJam / Figma MCP

1. **Seat / Plan Preflight:** Call `whoami` (or equivalent MCP identity check) first to verify edit permissions on the target FigJam file.
2. **Generate Diagram:** Pass the compiled `map.mmd` (`flowchart LR` with 5 stage subgraphs) to FigJam's `generate_diagram` MCP tool, or paste `map.mmd` via FigJam's Mermaid import.
3. **Verify:** Inspect the rendered FigJam frame and ensure all 5 columns read cleanly left-to-right.

## 4. draw.io (`map.drawio` + Stateless `#R` Link)

- `map.drawio` is valid uncompressed mxGraph XML with native `shape=swimlane` containers for all 5 stages, styled HTML badges (platform, channel, status, optional live revenue/RPR), and **3 toggleable layers**:
  1. `Lifecycle Flows` (visible by default)
  2. `Exclusion & Handoff Edges` (visible by default)
  3. `Lint Findings & Priority Callouts` (toggleable overlay)
- `drawio-url.txt` contains a zero-auth 1-click browser URL (`https://app.diagrams.net/#R...`) built with Node's built-in `zlib.deflateRawSync`.

## 5. Excalidraw (`map.excalidraw`)

- Pure Excalidraw v2 JSON built directly from `layout-journey.mjs` coordinates.
- Strict Z-order compliance: child rectangle/text/arrow elements are ordered properly with `frameId` references to their parent `frame` swimlane container, with proper `boundElements`, `containerId`, and `startBinding`/`endBinding` on connectors.
- Drag-and-drop `map.excalidraw` into `excalidraw.com`, VS Code Excalidraw, or Obsidian Excalidraw.

## 6. Miro & Obsidian

- **Miro:** Paste `map.mmd` via Miro's native Mermaid Diagram app (or push frames/cards via connected Miro MCP).
- **Obsidian:** Open `map.canvas` (Obsidian JSON Canvas v1.0) directly in any Obsidian vault.
