---
name: customer-journey-system
description: Map an entire eCommerce retention stack across five lifecycle stages (Prospect, Non-buyer, First-time buyer, Repeat buyer, VIP), audit live CRM/Klaviyo flows read-only for trigger collisions, CTIA/GDPR violations, and LTV revenue leaks, and compile editable boards for Whimsical, FigJam, draw.io, Miro, Excalidraw, Obsidian, and interactive HTML.
---

# Customer Journey System

Map an entire eCommerce customer journey on one live board across **five lifecycle stages** (`01 Prospect` -> `02 Non-buyer` -> `03 First-time buyer` -> `04 Repeat buyer` -> `05 VIP`), surface overlapping sends and revenue leaks with a **34-rule deterministic linter**, and compile editable outputs for **Whimsical**, **FigJam**, **draw.io**, **Miro**, **Excalidraw**, **Obsidian**, and **interactive HTML**.

> **Path Note:** All paths below (`scripts/`, `blueprints/`, `modules/`, `segments/`, `presets/`, `schema/`, `templates/`, `references/`) are **relative to this skill directory** (the folder containing this `SKILL.md`, e.g. `.agents/skills/customer-journey-system/`, `.claude/skills/customer-journey-system/`, or `skills/customer-journey-system/`). Resolve `<SKILL_DIR>` to that folder when running CLI commands from a user's workspace.

## Core Principles

1. **One Live Board Across 5 Columns:** Slot every touchpoint from the store's **12 retention channels** (Email, SMS/MMS, WhatsApp, Pop-ups/Quizzes, Live Chat/Chatbot/Helpdesk, Direct Mail, Loyalty/Referrals, Subscriptions, Transactional/Shipping, Reviews/UGC, Returns/Exchanges, Mobile Push/App) into the 5 lifecycle columns plus an off-map Modules band below. Keep marketing consent separate from order count (guest buyers can purchase without opting into marketing).
2. **Read-Only CRM Safety:** Always connect Klaviyo, Shopify, SMS, subscription, loyalty, and helpdesk MCPs or API keys in **strict read-only mode** while auditing and mapping. Never modify live flows, forms, lists, or campaigns.
3. **Dual-Lens Compilation From One Source (`journey.json`):** Compile both an **Executive Audit View** (live 12-month revenue, RPR, recipients, `#1-#N` ranked priority fixes, collapsed operational clutter) and a **Full Opportunity Map** (every live flow, broken flow, and LTV gap across all 5 stages + off-map modules) from the same validated `journey.json`.
4. **Canonical Modular Catalogs:** Pick exact IDs from `blueprints/manifest.json` (65 flows across 9 categories), `modules/manifest.json` (10 plug-in modules), `segments/manifest.json` (72 canonical MPP-safe segments), and `presets/*.json` (8 vertical presets) instead of inventing ad-hoc boxes.
5. **Deterministic QA Before Pushing to Any Board:** Always run `lint-journey.mjs` before compiling or pushing to a whiteboard MCP, honoring any documented `exceptions[]` in `store-dna.json`.

---

## Workflow 1 — Capture Store DNA & 12-Channel Retention Stack

1. **Inspect Context:** Read the store's URL/context, funnel metrics (TOFU/BOFU/Retention), typical reorder interval, VIP threshold, best-selling hero SKUs, and all **12 CRM & retention stack channels**:
   - Email platform
   - SMS / MMS platform
   - WhatsApp marketing
   - Pop-ups, lead forms & quizzes
   - Live chat, AI chatbot & helpdesk
   - Direct mail
   - Loyalty & referrals
   - Subscriptions
   - Transactional & shipping emails
   - Reviews & UGC
   - Returns & exchanges
   - Mobile push / app
2. **Pick Closest Vertical Preset** from `presets/`:
   - `consumables-subscription` (supplements, coffee, pet, CPG)
   - `beauty-replenishable` (skincare, haircare, cosmetics)
   - `hardware-refill-razor-blade` (durable device + recurring refills)
   - `apparel-multisku` (fashion, footwear, multi-category)
   - `high-aov-considered` (furniture, appliances, high-ticket equipment)
   - `single-hero-dtc` (1-5 core SKUs, paid-social acquisition)
   - `b2b-wholesale-hybrid` (DTC + trade/wholesale accounts)
   - `services-medspa-consultation` (clinics, medspas, appointment-driven; customizes stage labels to `Non-Patient -> Patient`)
3. **Write Store DNA Files:** Create `./store-dna.json` (matching `schema/store-dna.schema.json` and `templates/default-store-dna.json`) and `./store-dna.md` (matching `templates/store-dna.template.md`). For multi-client work, store per-brand files under `./brands/<client-slug>/`.

---

## Workflow 2 — Live Read-Only CRM / Klaviyo Audit (Optional)

Before inspecting a live Klaviyo account, read `references/klaviyo-mcp-audit-spec.md`.

1. **Via Klaviyo MCP (Preferred):** Use read-only MCP tools to pull live flows (including flow definitions, triggers, profile filters, delays, conditional splits, Smart Sending), 12-month & 30-day flow values/series reports, raw metric aggregates (`Checkout Started`, `Added to Cart`, `Viewed Product`, `Subscribed to Back in Stock`), forms, metrics (for duplicate Elevar / Black Crow / Triple Pixel / Polar / Orita triggers), and segments.
2. **Via Read-Only CLI (`pull-klaviyo.mjs`):**
```bash
# Dry-run config verification (zero network calls)
node <SKILL_DIR>/scripts/pull-klaviyo.mjs --dry-run --out ./output/as-is.json

# Live read-only pull (requires KLAVIYO_API_KEY=pk_... with read-only scopes)
node <SKILL_DIR>/scripts/pull-klaviyo.mjs --days 365 --out ./output/as-is.json
```
3. **Other Connected MCPs:** Inspect Shopify, Attentive/Postscript, Recharge/Skio/Loop, Gorgias/Zendesk, Yotpo/Smile/Rivo, Okendo/Junip, Malomo/Wonderment, and PostPilot read-only where connected; ask concise clarifying questions for any non-connected platform.

---

## Workflow 3 — Hydrate, Lint & Prioritize

1. **Hydrate `journey.json`** from a vertical preset (plus optional `--as-is` live pull and `--dna` timing formulas):
```bash
node <SKILL_DIR>/scripts/build-journey.mjs \
  --preset beauty-replenishable \
  --dna ./store-dna.json \
  --as-is ./output/as-is.json \
  --collapse-ops \
  --out ./output/journey.json
```
2. **Run the 34-Rule Deterministic Linter:**
```bash
node <SKILL_DIR>/scripts/lint-journey.mjs ./output/journey.json --dna ./store-dna.json --json ./output/lint-report.json
```
   - Inspect all `ERROR` (hard collisions, CTIA/GDPR compliance, trigger vs. flow filter bugs, duplicate pixel triggers), `WARN` (capture-rate leaks, volume cliffs, stale drafts, Apple MPP-unsafe sunset, active-profile billing leaks, SMS-only leaks), and `OPPORTUNITY` findings.
   - Record intentional business-rule overrides in `store-dna.json -> exceptions[]` with rationale and reviewer so audits stay noise-free.

---

## Workflow 4 — Compile & Push to Whiteboard

Before pushing to any whiteboard MCP, read `references/whiteboard-mcp-spec.md`.

1. **Compile Multi-Tool Outputs From One `journey.json`:**
```bash
node <SKILL_DIR>/scripts/compile-journey.mjs ./output/journey.json \
  --dna ./store-dna.json \
  --lint ./output/lint-report.json \
  --out-dir ./output/ \
  --targets html,whimsical-json,whimsical-mmd,excalidraw,drawio,mermaid,canvas,playbook
```
   Outputs generated:
   - `canvas.html` — Standalone interactive HTML/SVG Canvas (Executive Audit <-> Full Architecture toggle, channel/status filters, clickable Flow Inspector, 1-click browser export bar).
   - `whimsical.json` — Native Whimsical MCP payload (`nodes`, `edges`, `groups`, 5-status colors/decorations, Executive KPI scorecard table).
   - `whimsical.mmd` — Native Whimsical `swimlane-beta TB` Mermaid (works via MCP and free `Cmd/Ctrl+V` paste).
   - `map.excalidraw` — Excalidraw v2 JSON with 5 stage frames, bound text, and arrow bindings.
   - `map.drawio` + `drawio-url.txt` — 3-layer Draw.io mxGraph XML (Flows / Exclusions / Lint) + stateless 1-click `app.diagrams.net/#R...` link.
   - `map.mmd` — Standard Mermaid (`flowchart LR`) for FigJam, Miro, GitHub, and Notion.
   - `map.canvas` — Obsidian JSON Canvas v1.0.
   - `playbook.md` — Strategy Playbook (step timing, hypothesis, required segments, 13-point Flow QC checklist, and ready-to-pin team summary).
2. **Push Live via Connected Whiteboard MCP:**
   - **Whimsical MCP:** Create board (`create_resource`), write `whimsical.json` (`add_board_content` type `flowchart` + `table`), optionally add paired Playbook page (`add_page_to_id`), and run visual QA (`image: true` + spatial overlap checks).
   - **FigJam / Figma MCP:** Run seat/plan preflight first, then render `map.mmd` via `generate_diagram`.
   - **Miro / draw.io / Excalidraw MCP:** Push native payload or hand user the ready-to-import artifact / `#R` link.

---

## Reference Files

- `blueprints/manifest.json` — All 65 modular flow blueprints across 9 categories (`OPT`, `NB`, `FTB`, `REP`, `VIP`, `SUB`, `PROD`, `HYG`, `OPS`) and 5 atomic primitives.
- `modules/manifest.json` — All 10 off-map retention/transactional modules (`MOD-01`..`MOD-10`).
- `segments/manifest.json` — 72 canonical MPP-safe Klaviyo segments across 8 groups.
- `presets/*.json` — 8 vertical journey presets.
- `references/klaviyo-flow-logic-spec.md` — Trigger/filter physics, mutual-exclusion ladders, CTIA/GDPR rules, Apple MPP-safe sunset, and Active Profile Billing rules.
- `references/klaviyo-mcp-audit-spec.md` — Read-only Klaviyo MCP & `2026-10-15` API ingestion spec and enterprise anomaly detectors.
- `references/whiteboard-mcp-spec.md` — Whimsical MCP, FigJam/Figma MCP, Miro MCP, Draw.io `#R`/XML, and Excalidraw v2 publishing rules.
- `PROMPTS.md` (repo root) — Copy-paste Prompt Cookbook for 12-channel setup, live audits, presets, and multi-client workspaces.
