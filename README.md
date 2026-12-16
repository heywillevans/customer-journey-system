<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark) and (max-width: 620px)" srcset="assets/journey-mobile-dark.png">
    <source media="(max-width: 620px)" srcset="assets/journey-mobile.png">
    <source media="(prefers-color-scheme: dark)" srcset="assets/journey-dark.png">
    <img src="assets/journey.png" width="1000" alt="Customer Journey System — an open-source framework for mapping your entire retention stack across five stages: Prospect, Non-buyer, First-time buyer, Repeat buyer, and VIP.">
  </picture>
</h1>

<h2>Map your entire customer journey on one board.</h2>

**Find the gaps, ideate how to increase LTV, and decide which flow or journey you need to fix next.**

An open-source customer journey mapping system that pulls your entire retention stack — email, SMS, WhatsApp, popups, chat, direct mail, loyalty, subscriptions, and transactional messages — onto one live board in **Whimsical**, **FigJam**, **draw.io**, **Miro**, or **Excalidraw**.

**[Map Your Retention Stack](#map-your-retention-stack-into-five-columns) · [Connect via MCP](#connect-your-stack-via-mcp) · [Copy the Setup Prompt](#copy-the-setup-prompt)**

</div>

---

## Before and after

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/before-after-dark.png">
    <img src="assets/before-after.png" width="1000" alt="Before: fragmented tools, scattered reports, and overlapping messages across Klaviyo, SMS, chat, loyalty, and Shopify. After: your entire customer journey mapped live on one board in Whimsical, FigJam, draw.io, Miro, or Excalidraw.">
  </picture>
</div>

<br>

| Before: Fragmented tools & blind spots | After: One live journey board |
| :--- | :--- |
| **Scattered across apps and reports.** Email flows live in Klaviyo, texts in an SMS app, receipts in Shopify, tickets in chat, points in loyalty, and cards in direct mail. | **Your entire retention stack in one view.** Email, SMS, WhatsApp, popups, chatbot, direct mail, loyalty, subscriptions, reviews, and shipping sit side by side. |
| **Unsure what customers actually experience.** Duplicate abandonment reminders slip out, post-purchase dead zones go unnoticed, and nobody sees how channels overlap. | **Live in your favorite whiteboard.** Keep the board editable in **Whimsical**, **FigJam**, **draw.io**, **Miro**, or **Excalidraw** so the whole team works from one map. |
| **Guessing what to build next.** Teams chase random tweaks without seeing where revenue and repeat purchases are leaking. | **Clear LTV roadmap.** Instantly see what is **Live**, what **Needs Fixing**, and which **Gaps** will lift LTV the fastest. |

---

## Map your retention stack into five columns

Every eCommerce customer journey moves through the same **five stages**. Slot every channel, flow, form, and transactional touchpoint into these five columns so you can see the whole lifecycle at a glance.

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/five-stages-stack-dark.png">
    <img src="assets/five-stages-stack.png" width="1000" alt="Your entire retention stack mapped into five columns: 01 Prospect, 02 Non-buyer, 03 First-time buyer, 04 Repeat buyer, and 05 VIP — color-coded by Live, Needs Fix, and Gap / LTV Opportunity.">
  </picture>
</div>

<br>

| Stage | Goal | Retention stack touchpoints to map |
| :--- | :--- | :--- |
| **01 · Prospect** | Convert site traffic into subscribers | Landing pages, popups & lead forms, product quizzes, live chat / AI chatbot capture, SMS & WhatsApp opt-ins, waitlists, and back-in-stock signups |
| **02 · Non-buyer** | Convert the first purchase | Welcome series (email + SMS + WhatsApp), quiz results follow-up, site / browse / cart / checkout recovery, direct mail abandonment, and non-buyer nurture or sunset |
| **03 · First-time buyer** | Deliver a great first experience and earn order #2 | Order & shipping notifications (Shopify / Malomo / Wonderment), product onboarding & how-to guides, delivery-timed reviews, cross-sell & subscription upsells, and returns / refund recovery |
| **04 · Repeat buyer** | Build habit, retention, and higher LTV | Repeat thank-you & NPS surveys, timed or predictive replenishment, active subscription lifecycle (upcoming charge, swap/skip, failed payment dunning), loyalty points & tier nudges, and winback (email + SMS + direct mail) |
| **05 · VIP** | Turn best customers into advocates | VIP welcome & perks (3+ orders or high LTV — adjust to your store), early access & drops via SMS/WhatsApp/push, referral & affiliate invites, concierge outreach, and VIP at-risk saves |

Keep email, SMS, and WhatsApp consent separate from order count (a guest can buy once without opting into marketing), and tag every box on the board as **Live**, **Needs Fix**, or **Gap / LTV Opportunity**.

<details>
<summary><strong>Copy a 5-stage starter map into Whimsical, FigJam, draw.io, or Miro</strong></summary>

Paste this Mermaid diagram onto a [Whimsical board](https://whimsical.com/learn/boards/mermaid), into FigJam, into [draw.io](https://www.drawio.com/docs/manual/mermaid/), or into [Miro](https://help.miro.com/hc/en-us/articles/7004628130962-Create-Mermaid-diagrams):

```text
flowchart LR
  subgraph S1["01 Prospect"]
    P1["Popups & Forms"]
    P2["Product Quiz"]
    P3["Chat / Bot Capture"]
  end
  subgraph S2["02 Non-buyer"]
    N1["Welcome (Email + SMS)"]
    N2["Browse / Cart / Checkout"]
    N3["Non-buyer Nurture"]
  end
  subgraph S3["03 First-time buyer"]
    F1["Order & Shipping Alerts"]
    F2["Onboarding & Reviews"]
    F3["Cross-sell / Sub Upsell"]
  end
  subgraph S4["04 Repeat buyer"]
    R1["Replenishment & Subs"]
    R2["Loyalty & Tier Nudges"]
    R3["Winback (Email + Direct Mail)"]
  end
  subgraph S5["05 VIP"]
    V1["VIP Perks & Early Access"]
    V2["Referrals & Advocacy"]
    V3["VIP At-Risk Save"]
  end

  P1 --> N1
  P2 --> N1
  P3 --> N2
  N1 --> F1
  N2 --> F1
  F1 --> F2 --> F3 --> R1
  R1 --> R2 --> V1
  R3 -.-> R1
  V1 --> V2
```

</details>

---

## Connect your stack via MCP

Instead of manually clicking through 40 tabs or exporting spreadsheets, connect your AI assistant to your retention tools and whiteboard via **MCP (Model Context Protocol)** so it can inspect your real setup (read-only) and draw the entire journey map automatically.

| Layer | Connect via MCP (Read-Only on CRM · Write on Board) |
| :--- | :--- |
| **CRM, Email & SMS** | Klaviyo MCP · Shopify MCP · Attentive / Postscript *(or share flow/form lists for tools without MCP)* |
| **Lifecycle & Support Stack** | Subscriptions (Recharge / Skio / Loop) · Loyalty (Yotpo / Smile / Rivo) · Reviews (Okendo / Junip) · Helpdesk & Chatbot (Gorgias / Zendesk / Intercom) · Shipping (Malomo / Wonderment) · Direct Mail (PostPilot) · WhatsApp |
| **Whiteboard Output** | **Whimsical MCP** · **Figma / FigJam MCP** · **Miro MCP** · **draw.io MCP** · **Excalidraw MCP** *(or paste the generated diagram into any board)* |

> **Safety rule:** Always connect CRM and store MCPs in **read-only mode** when mapping. Never modify live flows, forms, or campaigns while building or auditing your journey map.

---

## Copy the setup prompt

Connect your CRM and whiteboard MCPs, fill in the brackets below, and paste this into your AI assistant to map your entire customer journey on one board:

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

<div align="center">
  <sub>Open-source MIT License — fork it, adapt it to your stack, and keep your customer journey on one live board. · Install as an AI skill: <code>npx skills add heywillevans/customer-journey-system</code> · <a href="PROMPTS.md">Prompt Cookbook</a> · <a href="https://heywillevans.github.io/customer-journey-system/">Interactive Explorer</a></sub>
</div>
