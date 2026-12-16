# Klaviyo & Multi-Channel Flow Logic Specification

Canonical engineering rules encoded inside `scripts/lint-journey.mjs` (34 deterministic rules across `ERROR`, `WARN`, and `OPPORTUNITY`).

## 1. Consent vs. Order Count Separation

Never assume a buyer is a marketing subscriber, and never assume an email subscriber has SMS or WhatsApp consent:
- **Order Count** drives lifecycle stage (`0` = Non-buyer, `1` = First-time buyer, `2+` = Repeat buyer, `>= VIP threshold` = VIP).
- **Channel Consent** (`email_marketing`, `sms_marketing`, `whatsapp_marketing`) gates every promotional step independently.
- **Transactional flows** (`MOD-01` Order/Receipt, `MOD-02` Shipping/Delivery, `SUB-03` Failed Payment Dunning) legally bypass marketing consent and MUST set `smart_sending: false`.

## 2. Abandonment Inverse Mutual-Exclusion Ladder (`ERR-01`)

When multiple abandonment flows run simultaneously, every lower-intent flow MUST exclude higher-intent triggers inside `flow_filters` (evaluated continuously before every send):

| Flow | Trigger | Required Exclusion Filters (`since_starting_flow`) |
| :--- | :--- | :--- |
| **Checkout Abandon (`NB-08`)** | `Checkout Started` | `Placed Order == 0` |
| **Added to Cart (`NB-07`)** | `Added to Cart` | `Placed Order == 0`, `Checkout Started == 0` |
| **Browse Abandon (`NB-05`)** | `Viewed Product` | `Placed Order == 0`, `Checkout Started == 0`, `Added to Cart == 0` |
| **Site Abandon (`NB-04`)** | `Active on Site` | `Placed Order == 0`, `Checkout Started == 0`, `Added to Cart == 0`, `Viewed Product == 0` |

### Trigger Filters vs. Flow Filters (`ERR-06`)
- **`trigger_filters`** are evaluated **once at entry** (e.g., `Value >= 150`, `Collection contains Skincare`).
- **`flow_filters`** are evaluated **at entry AND before every single message send**. Exit guards (`Placed Order == 0 since_starting_flow`, `Checkout Started == 0 since_starting_flow`) MUST live in `flow_filters` — never only in `trigger_filters`.

## 3. Identity & Server-Side Pixel Collisions (`ERR-09`)

Modern eCommerce stacks frequently layer third-party identity/server-side tracking events alongside native storefront metrics:
- `Elevar SS` (`Checkout Started - Elevar SS`, `Added to Cart - Elevar SS`)
- `Black Crow AI` (`Black Crow Viewed Product`, `Black Crow Checkout Started`)
- `Triple Whale Pixel` / `Sonar`
- `Polar Analytics`
- `Retention.com` / `Wunderkind` / `Orita`

**Rule:** Whenever both a native metric flow AND a server-side/identity-pixel flow target the same behavioral intent (Checkout, Cart, Browse, or Winback), they MUST have mutual-exclusion `flow_filters` (`Has not been in flow X in last N days` or `Has not received message from flow X in last N days`) — otherwise shoppers receive duplicate emails within minutes.

## 4. Legal Compliance Guardrails

- **US CTIA Abandonment SMS Cap (`ERR-10`):** Abandonment flows (Site, Browse, Cart, Checkout) sending to US numbers MUST send **at most 1 SMS** per abandonment event, and that SMS MUST fire **within 48 hours** of the trigger.
- **GDPR Non-US Behavioral Opt-In (`ERR-11`):** Behavioral abandonment flows serving EU/UK/EEA traffic MUST explicitly require `Subscribed to Email Marketing` (double or affirmative opt-in) before sending.
- **SMS Consent & Quiet Hours (`ERR-03`):** Every promotional SMS step MUST sit behind an explicit SMS consent check and respect local quiet hours (`8pm–9am` recipient local time).

## 5. Deliverability & Active-Profile Billing (`WARN-03`, `WARN-09`)

- **Apple Mail Privacy Protection (MPP):** Never rely solely on `Opened Email` for sunsetting or engagement scoring because Apple Mail pre-fetches tracking pixels. Pair `Clicked Email == 0`, `Placed Order == 0`, `Active on Site == 0`, and `Email Open (excluding Apple MPP) == 0`.
- **Active Profile Billing:** Sunset flows MUST terminate with an automated profile suppression action (or scheduled suppression sync) rather than leaving unengaged profiles active on paid tiers.

## 6. Timing & Discount Physics

- **Coupon Expiry (`ERR-08`):** Dynamic coupon expiration must be `>=` the remaining duration of the flow after the coupon is introduced.
- **Store DNA Timing Alignment (`WARN-04`):** Replenishment and Winback delays must align with `store-dna.json -> economics.reorder_interval_days` (typically `0.75 * reorder_days` for replenishment, `1.6 * reorder_days` to `2.2 * reorder_days` for winback).
- **SMS-Only Split Leaks (`WARN-11`):** Never drop non-SMS subscribers on a dead-end `No` branch of an SMS split (always fall back to Email), and never build an SMS-only abandonment flow with no Email counterpart.
- **Zero-Party Split Safety (`WARN-13`):** Quiz/concern/category splits should cap at `<= 4` custom branches and MUST always include a `Catch-All / Default` branch.
- **Smart Sending (`ERR-04`, `WARN-01`):** OFF for transactional flows, Welcome #1, and Checkout #1; ON for nurture, browse, winback, and general lifecycle sequences.
- **Open-Ticket / Refund Suppression (`WARN-08`):** Review requests, cross-sells, and VIP asks should exclude customers with open helpdesk tickets (`Gorgias` / `Zendesk`) or recent refunds (`Loop Returns` / `Refunded Order`).
