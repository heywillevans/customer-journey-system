# AGENTS.md — Customer Journey System

Operational guide for AI coding agents and human contributors working inside this repository.

## Architecture & Principles

- **Zero runtime dependencies:** Every script under `skills/customer-journey-system/scripts/` uses only Node.js built-in modules (`node:fs`, `node:path`, `node:zlib`, `node:url`, `node:test`, `node:assert`). Requires Node `>=18.0.0`.
- **Single source of truth:** All flows (`blueprints/manifest.json`), off-map modules (`modules/manifest.json`), segments (`segments/manifest.json`), vertical presets (`presets/*.json`), and schemas (`schema/*.schema.json`) live under `skills/customer-journey-system/`.
- **Five-stage lifecycle model:** Every journey map organizes the 12-channel retention stack across 5 vertical columns (`01_prospect`, `02_non_buyer`, `03_first_time_buyer`, `04_repeat_buyer`, `05_vip`) plus an optional off-map Modules band below. Stage labels are customizable per vertical (e.g., `Non-Patient → Patient` for services/clinics).
- **Read-only CRM safety:** `pull-klaviyo.mjs` is strictly read-only. Never add write/mutation endpoints to live customer flows, lists, or campaigns without explicit opt-in dry-run gates.
- **No brand lock-in:** Keep all public copy, catalogs, schemas, and docs brand-neutral (open-source Customer Journey System). `lint-all.mjs` enforces version/metadata parity and clean public docs.

## Core Commands

```bash
# Hydrate a preset or custom config + Store DNA into a resolved journey.json
npm run build -- --preset beauty-replenishable --dna skills/customer-journey-system/templates/default-store-dna.json --out ./output/journey.json

# Run the 34-rule collision, compliance, and revenue-leak linter
npm run lint -- ./output/journey.json --dna skills/customer-journey-system/templates/default-store-dna.json

# Compute deterministic 2D swimlane coordinates & orthogonal edge routes
npm run layout -- ./output/journey.json --out ./output/layout.json

# Compile all Tier-1 visual and playbook outputs from one journey.json
npm run compile -- ./output/journey.json --dna skills/customer-journey-system/templates/default-store-dna.json --out-dir ./output/ --targets html,whimsical-json,whimsical-mmd,excalidraw,drawio,mermaid,canvas,playbook

# Read-only Klaviyo live audit ingestion (--dry-run validates config without network calls)
npm run pull:klaviyo -- --dry-run --out ./output/as-is.json

# Rebuild docs/gallery-data.js from source manifests & presets
npm run build:all

# Run repo-wide metadata/schema/freshness gate + full node --test suite
npm test
```

## Multi-Harness Packaging Parity

Whenever bumping `version` or updating top-level metadata, keep all 6 files in sync (verified automatically by `npm run lint:all`):
1. `package.json`
2. `.claude-plugin/plugin.json`
3. `.claude-plugin/marketplace.json`
4. `.codex-plugin/plugin.json`
5. `.agents/plugins/marketplace.json`
6. `skills/customer-journey-system/blueprints/manifest.json`

## Adding Catalog Items or Linter Rules

1. Add new flows to `skills/customer-journey-system/blueprints/manifest.json` using existing category prefixes (`OPT`, `NB`, `FTB`, `REP`, `VIP`, `SUB`, `PROD`, `HYG`, `OPS`).
2. Add new linter rules to `skills/customer-journey-system/scripts/lint-journey.mjs` with deterministic `id`, `severity` (`ERROR` | `WARN` | `OPPORTUNITY`), `flowId`, `message`, `fix`, and optional `revenueAtRiskMonthly`.
3. Add both passing and failing unit test fixtures in `tests/lint-journey.test.mjs`.
4. Run `npm test` (which rebuilds `docs/gallery-data.js`, runs `lint-all.mjs`, and executes all unit tests) before committing.
