# Contributing to Customer Journey System

Contributions are welcome — whether you are adding a vertical preset, refining a Klaviyo/SMS/WhatsApp collision rule, improving a whiteboard compiler, or expanding the segment catalog.

## Development Requirements

- Node.js `>= 18.0.0`
- **Zero runtime dependencies:** Do not add packages to `dependencies` in `package.json`. All core build, lint, layout, compile, and pull scripts must remain pure Node.js ESM using built-in modules.

## Local Workflow

```bash
git clone https://github.com/heywillevans/customer-journey-system.git
cd customer-journey-system
npm test
```

`npm test` runs three checks in sequence:
1. `npm run build:all` — rebuilds `docs/gallery-data.js` from the live manifests and presets.
2. `npm run lint:all` — validates JSON schemas, catalog cross-references, version parity across all plugin manifests, gallery freshness, and preset smoke compilation.
3. `npm run test:unit` — runs `node --test tests/*.test.mjs` covering catalog hydration, all 34 linter rules (pass + fail fixtures), all 8 compiler targets, and read-only Klaviyo ingestion helpers.

## What Makes a Great PR

- **New flow blueprint:** Include realistic trigger, `flow_filters`, `trigger_filters`, channel mix, default timing formula (referencing Store DNA variables like `reorder_days`), and vertical tags in `skills/customer-journey-system/blueprints/manifest.json`.
- **New vertical preset:** Place under `skills/customer-journey-system/presets/<vertical>.json`, verify it hydrates and lints with `0` errors via `npm test`.
- **New linter rule:** Include exact trigger/filter detection logic, intentional exception support (`exceptions[]` in `store-dna.json`), and both pass and fail tests in `tests/lint-journey.test.mjs`.
- **New compiler target:** Emit deterministic, valid output with zero external dependencies and add structural validation tests in `tests/compile-journey.test.mjs`.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
