# Prompt Cookbook

Copy-paste prompts for using **Customer Journey System** with Claude Code, Codex, Cursor, Antigravity, or any MCP-enabled AI assistant.

> **Install once:** `npx skills add heywillevans/customer-journey-system`

---

## 1. Full Setup Prompt (12-Channel Retention Stack + MCP)

Use this prompt to inspect your live stack (read-only) and map all five lifecycle stages onto one live board:

```text
Map our entire customer journey from first visit to VIP on one board so we can
find the gaps, ideate how to increase LTV, and decide which flow or journey to
fix next.

Store context:
- Our store: [store name and URL]
- Best-selling product(s): [product(s)]
- Top acquisition channels & landing pages: [e.g. Meta ads -> hero PDP, Google Search -> collection page]
- Typical reorder interval: [e.g. 30-45 days, 90 days, or unknown]
- VIP definition: [e.g. 3+ orders or $300+ LTV, or suggest one]

Our CRM & retention stack (every channel that touches customers):
- Email platform: [e.g. Klaviyo]
- SMS / MMS platform: [e.g. Klaviyo SMS, Attentive, Postscript]
- WhatsApp marketing: [e.g. Klaviyo WhatsApp, Charles, none]
- Pop-ups, lead forms & quizzes: [e.g. Klaviyo Forms, Alia, Amped, Octane AI]
- Live chat, AI chatbot & helpdesk: [e.g. Gorgias, Rep AI, Intercom, Zendesk]
- Direct mail: [e.g. PostPilot, Poplar, none]
- Loyalty & referrals: [e.g. Yotpo Loyalty, Smile.io, Rivo, LoyaltyLion, none]
- Subscriptions: [e.g. Recharge, Skio, Loop, Stay AI, none]
- Transactional & shipping emails: [e.g. Shopify, Malomo, Wonderment, AfterShip]
- Reviews & UGC: [e.g. Okendo, Yotpo, Junip, Judge.me]
- Returns & exchanges: [e.g. Loop Returns, Redo, none]
- Mobile push / app (if any): [e.g. Tapcart, OneSignal, none]

Whiteboard destination: [Whimsical / FigJam / draw.io / Miro / Excalidraw]

Instructions:
1. Connect via MCP (read-only — leave all live systems unchanged) to inspect every
   connected platform above. Pull live flows, triggers, filters, forms, delays,
   and cross-channel touchpoints. Ask me for quick context on any platform not
   connected via MCP.
2. Map the entire retention stack onto one board organized into five columns:
   01 Prospect -> 02 Non-buyer -> 03 First-time buyer -> 04 Repeat buyer -> 05 VIP.
3. For every touchpoint on the board, show which platform and channel sends it,
   what triggers it, what stops it, and tag its status: Live, Needs Fix, or
   Gap / LTV Opportunity.
4. Surface overlapping sends (e.g. duplicate recovery triggers or SMS/email clashes),
   missing handoffs, and the top prioritized flows or journeys to fix or build next
   to increase LTV.
5. Create the live board directly in my connected whiteboard MCP — or output a
   clean Mermaid diagram ready to paste into Whimsical, FigJam, draw.io, or Miro.
```

---

## 2. Read-Only Live Klaviyo Audit & Revenue-Leak Map

When Klaviyo MCP (or `KLAVIYO_API_KEY` with read-only scopes) is connected:

```text
Use customer-journey-system in STRICT READ-ONLY mode on our connected Klaviyo account:
1. Pull all live, manual, and draft flows with full definitions (triggers, profile filters,
   delays, conditional splits, Smart Sending settings), plus 12-month revenue, recipients,
   RPR, open/bounce/unsub rates, forms, and raw metric aggregates (Checkout Started,
   Added to Cart, Viewed Product, Back in Stock).
2. Run lint-journey.mjs to flag:
   - Duplicate pixel/server-side abandonment triggers (Elevar, Black Crow, Triple Pixel, Polar, Orita)
   - Missing mutual-exclusion ladders or missing Placed Order == 0 exit guards
   - Checkout/browse capture-rate leaks and month-over-month volume cliffs
   - US CTIA SMS abandonment cap violations (>1 SMS or >48h) and GDPR opt-in gaps
   - Apple MPP-unsafe Sunset flows and active-profile billing leaks
   - Stale replacement drafts and accidentally disabled core/transactional flows
3. Collapse one-off operational/PR/CS list flows into a single Operations node so the board
   stays executive-ready.
4. Compile BOTH an Executive Audit View (live $ revenue, RPR, #1-#8 ranked fixes) and a
   Full Opportunity Map (every gap across the 5 columns + off-map modules), then push to
   my connected whiteboard MCP (or export HTML + Whimsical + Excalidraw + draw.io).
```

---

## 3. Start From a Vertical Preset (No MCP Needed Yet)

Great for founders or strategists sketching a greenfield roadmap before connecting live tools:

```text
Use customer-journey-system to initialize a store-dna.json for [store URL] using the
closest preset from:
- consumables-subscription
- beauty-replenishable
- hardware-refill-razor-blade
- apparel-multisku
- high-aov-considered
- single-hero-dtc
- b2b-wholesale-hybrid
- services-medspa-consultation

Customize reorder intervals, VIP thresholds, hero SKU paths, and our 12-channel stack.
Hydrate the journey, run lint-journey.mjs until it scores 95+ with 0 errors, and compile:
1. Interactive HTML canvas (Executive Audit + Full Opportunity toggle)
2. Whimsical JSON + Whimsical swimlane Mermaid
3. Excalidraw (.excalidraw) and draw.io (.drawio + 1-click browser URL)
4. Strategy Playbook with step timing, segment definitions, and 13-point Flow QC checklist.
```

---

## 4. Multi-Client Agency Workspace (`brands/<slug>/`)

Keep multiple client journey maps cleanly separated in one local repo:

```text
Create a client workspace at brands/[client-slug]/ using customer-journey-system:
- brands/[client-slug]/store-dna.json & store-dna.md
- brands/[client-slug]/as-is.json (if auditing a live account read-only)
- brands/[client-slug]/journey.json
- brands/[client-slug]/output/ (canvas.html, whimsical.json, whimsical.mmd, map.excalidraw,
  map.drawio, map.canvas, playbook.md, lint-report.json)

Keep every client's private data inside brands/ (gitignored by default) and generate a
ready-to-pin team summary with the top 5 LTV fixes ranked by revenue impact.
```

---

## 5. Refresh & Re-Audit an Existing Board

```text
Re-pull our live Klaviyo account into brands/[client-slug]/as-is.json (read-only),
re-run build-journey.mjs and lint-journey.mjs, compare against our previous lint-report.json,
flip newly launched flows to Live, and update our Whimsical/FigJam/draw.io board with the
latest 12-month revenue and next prioritized LTV fixes.
```
