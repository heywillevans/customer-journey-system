# Read-Only Klaviyo MCP & API Audit Specification (`2026-10-15`)

Protocol for inspecting a live Klaviyo account with **zero risk to live revenue**, extracting full flow graphs + 12-month performance data, and feeding `build-journey.mjs` + `lint-journey.mjs`.

## 1. Strict Read-Only Security Rule

- **Default Posture:** `READ_ONLY=true`. Never invoke write endpoints (`POST /api/flows/`, `PATCH /api/flows/{id}`, campaign sends, list/profile mutations) during mapping or auditing.
- **API Key Hygiene:** Require a Private API Key (`pk_...`) scoped strictly to read-only permissions:
  - `flows:read`
  - `metrics:read`
  - `lists:read`
  - `segments:read`
  - `forms:read`
  - `campaigns:read`
  - `accounts:read`
  - Reject 6-character Public Site IDs immediately.
- **Revision Header:** Pin `revision: 2026-10-15` on every REST call.

## 2. Read-Only Endpoints Used by `pull-klaviyo.mjs`

| Step | Endpoint | Purpose |
| :--- | :--- | :--- |
| 1 | `GET /api/flows/` | List all `live`, `manual`, and `draft` flows with status, trigger type, created/updated timestamps. |
| 2 | `GET /api/flows/{id}?additional-fields[flow]=definition` | Pull the full flow graph: trigger metric/list/segment, `trigger_filters`, `profile_filter` (`flow_filters`), time delays, conditional/trigger splits, email/SMS/push actions, `smart_sending_enabled`, quiet hours. |
| 3 | `POST /api/flow-values-reports/` | Pull 12-month (or `--days N`) attributed revenue (`conversion_value`), conversions, recipients, RPR, open rate, click rate, bounce rate, and unsubscribe rate per flow. |
| 4 | `POST /api/flow-series-reports/` | Pull monthly recipient/delivery series to detect sudden month-over-month volume cliffs (broken storefront snippets or paused triggers). |
| 5 | `POST /api/metric-aggregates/` | Pull raw monthly storefront event counts (`Checkout Started`, `Added to Cart`, `Viewed Product`, `Subscribed to Back in Stock`) to compare against actual flow recipients. |
| 6 | `GET /api/metrics/` | Inventory all storefront + integration metrics to auto-detect duplicate server-side/identity pixel triggers (`Elevar`, `Black Crow`, `Triple Whale`, `Polar`, `Retention.com`, `Wunderkind`, `Orita`). |
| 7 | `GET /api/forms/` | Capture active pop-ups, flyouts, quizzes, and embedded lead forms for Column `01 Prospect`. |
| 8 | `GET /api/lists/` & `GET /api/segments/` | Inventory core lists and lifecycle/engagement segments for mapping and segment gap analysis. |

## 3. Five Enterprise Audit Detectors Powered by Live Pulls

1. **Capture-Rate / Entry-Leak Ratio (`WARN-15`):** Compares raw monthly metric volume (e.g., `22,000` `Checkout Started` events/mo) against actual flow recipients (e.g., `7,000` recipients/mo = `31.8%` capture, `68.2%` leak). Flags flows capturing `< 50%` of raw trigger events.
2. **Volume-Cliff / Broken-Script Detector (`WARN-16`):** Flags any live behavioral or Back-in-Stock flow whose monthly recipient volume dropped `> 60%` compared to its trailing 3-month average, OR whose Email #1 bounce/unsubscribe rate spikes above deliverability guardrails (`bounce > 1.5%` or `unsub > 1.2%`).
3. **Pixel / Server-Side Duplicate Trigger Detector (`ERR-09`):** Scans `metrics` and live flow triggers for parallel native + pixel events (`Elevar`, `Black Crow`, `Triple Pixel`, `Polar`, `Retention.com`, `Wunderkind`, `Orita`) firing without mutual-exclusion filters.
4. **Stale Replacement Drafts & Recently-Disabled Core Flows (`WARN-17`):** Flags replacement drafts sitting unpublished `> 30` days alongside aging live flows, and flags critical transactional or core revenue flows accidentally switched to `draft` or `manual`.
5. **Operations Noise Collapsing (`--collapse-ops`):** Enterprise accounts often accumulate 15–50 one-off PR, CS, giveaway, influencer, or internal webhook flows. `build-journey.mjs --collapse-ops` rolls non-core operational flows into a single clean `OPS-COLLAPSED` summary node on the board while preserving every flow in the underlying audit JSON.

## 4. Rate Limiting & Resiliency

- Respect `429 Too Many Requests` with `Retry-After` header backoff (default exponential backoff `1s -> 2s -> 4s`, max 4 retries).
- Reporting endpoints (`flow-values-reports`, `flow-series-reports`, `metric-aggregates`) carry stricter burst limits (`1/s`, `2/m` on some plans); throttle sequentially with explicit pacing and `--dry-run` support for zero-network validation.
