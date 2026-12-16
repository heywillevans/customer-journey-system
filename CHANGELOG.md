# Changelog

All notable changes to **Customer Journey System** will be documented in this file.

## [1.0.0] - 2026-12-16

### Added
- **5-Stage Retention Architecture:** Unified `01 Prospect` -> `02 Non-buyer` -> `03 First-time buyer` -> `04 Repeat buyer` -> `05 VIP` framework plus customizable stage labels (e.g., services/clinic journeys) and off-map retention/transactional modules.
- **12-Channel Store DNA Schema:** Structured capture for Email, SMS/MMS, WhatsApp, Pop-ups/Quizzes, Chat/Helpdesk, Direct Mail, Loyalty/Referrals, Subscriptions, Transactional/Shipping, Reviews/UGC, Returns/Exchanges, and Mobile Push/App, plus TOFU/BOFU/Retention funnel audit metrics and an Intentional Exception Registry.
- **Modular Catalogs:**
  - **65 Flow Blueprints** across 9 categories (`OPT`, `NB`, `FTB`, `REP`, `VIP`, `SUB`, `PROD`, `HYG`, `OPS`) and 5 atomic primitives.
  - **10 Plug-In Modules** (`MOD-01` through `MOD-10`) for transactional, shipping, account, returns, gift cards, subscriptions, loyalty, direct mail, influencer tiers, and paid audience sync.
  - **72 Canonical MPP-Safe Segments** across 8 lifecycle/intent/channel groups.
  - **8 Vertical Presets:** Consumables/Subscription, Beauty/Replenishable, Hardware + Refill, Apparel/Multi-SKU, High-AOV Considered, Single-Hero DTC, B2B/Wholesale Hybrid, and Services/MedSpa/Consultation.
- **34-Rule Deterministic Linter (`lint-journey.mjs`):** 11 hard `ERROR` rules (abandonment mutual-exclusion ladder, `Placed Order == 0`, CTIA 1-SMS/48h cap, GDPR opt-in gate, Smart Sending transactional guard, Elevar/Black Crow/Triple Pixel duplicate trigger collisions, coupon expiry vs. duration, trigger vs. flow filter placement), 17 `WARN` rules (capture-rate entry leak, month-over-month volume cliff, stale replacement drafts, Apple MPP-safe sunset & active-profile billing leak, SMS-only leaks), and 6 scale-gated `OPPORTUNITY` checks, with 0-100 health score and `#1-#N` priority ranking.
- **Multi-Target Compiler (`compile-journey.mjs`):** Compiles a single resolved `journey.json` into Interactive HTML/SVG Canvas (Executive Audit vs. Full Architecture toggle), Whimsical Native MCP JSON + `swimlane-beta TB` Mermaid, Excalidraw v2 JSON (`.excalidraw`), 3-layer Draw.io XML (`.drawio`) + stateless `#R` browser URL, standard Mermaid (`.mmd`), Obsidian `.canvas`, and Markdown Strategy Playbook + 13-point Flow QC checklist + team-pin summary.
- **Read-Only Live Klaviyo Audit Engine (`pull-klaviyo.mjs`):** Strict read-only `2026-10-15` API ingestion for live flow definitions, 12-month revenue/RPR reports, metric aggregates, forms, and pixel-duplicate detection.
- **Multi-Harness AI Skill Packaging:** Ready for `skills.sh` (`npx skills add heywillevans/customer-journey-system`), Claude Code, Codex, Cursor, and Antigravity.
- **Interactive GitHub Pages Explorer (`docs/index.html`):** Zero-CLI browser explorer with 8-preset switcher, Executive Audit vs. Full Opportunity toggle, clickable Flow Inspector, searchable catalogs, and 1-click browser downloads.
