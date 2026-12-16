import test from 'node:test';
import assert from 'node:assert/strict';
import { loadDefaultStoreDna } from '../skills/customer-journey-system/scripts/lib/data.mjs';
import { buildJourney } from '../skills/customer-journey-system/scripts/build-journey.mjs';
import { lintJourney } from '../skills/customer-journey-system/scripts/lint-journey.mjs';

function makeBaseCleanJourney() {
  const dna = loadDefaultStoreDna();
  dna.store.vertical = 'beauty-replenishable';
  const journey = buildJourney({ presetId: 'beauty-replenishable', dna });
  return { journey, dna };
}

function hasRule(report, ruleId) {
  return report.ranked_fixes.some((f) => f.rule_id === ruleId);
}

test('clean preset passes with 0 errors and high health score', () => {
  const { journey, dna } = makeBaseCleanJourney();
  const report = lintJourney(journey, dna);
  assert.equal(report.passed, true);
  assert.equal(report.counts.ERROR, 0);
  assert.ok(report.health_score >= 90, `Expected score >= 90, got ${report.health_score}`);
});

test('all 11 ERROR rules trigger deterministically on failing fixtures', () => {
  // ERR-01: Abandonment mutual-exclusion ladder missing
  {
    const { journey, dna } = makeBaseCleanJourney();
    const cart = journey.flows.find((f) => f.id === 'NB-07');
    cart.flow_filters = ['Placed Order == 0 since_starting_flow', 'Has not been in flow in last 14 days'];
    const r = lintJourney(journey, dna);
    assert.equal(hasRule(r, 'ERR-01'), true);
    assert.equal(r.passed, false);
  }

  // ERR-02: Missing Placed Order == 0 exit filter
  {
    const { journey, dna } = makeBaseCleanJourney();
    const checkout = journey.flows.find((f) => f.id === 'NB-08');
    checkout.flow_filters = ['Has not been in flow in last 14 days'];
    const r = lintJourney(journey, dna);
    assert.equal(hasRule(r, 'ERR-02'), true);
  }

  // ERR-03: Ungated SMS or quiet hours off
  {
    const { journey, dna } = makeBaseCleanJourney();
    const welcome = journey.flows.find((f) => f.id === 'NB-01');
    welcome.steps.find((s) => s.channel === 'sms').consent_gated = false;
    const r = lintJourney(journey, dna);
    assert.equal(hasRule(r, 'ERR-03'), true);
  }

  // ERR-04: Smart Sending ON in transactional flow
  {
    const { journey, dna } = makeBaseCleanJourney();
    const shipping = journey.flows.find((f) => f.id === 'OPS-01');
    shipping.smart_sending = true;
    const r = lintJourney(journey, dna);
    assert.equal(hasRule(r, 'ERR-04'), true);
  }

  // ERR-05: Broken edge & Trigger <-> Dynamic variable mismatch
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.edges.push({ from: 'NB-01', to: 'NON_EXISTENT_FLOW', kind: 'handoff' });
    const welcome = journey.flows.find((f) => f.id === 'NB-01');
    welcome.steps[0].dynamic_vars = ['event.extra.checkout_url'];
    const r = lintJourney(journey, dna);
    assert.equal(r.ranked_fixes.filter((x) => x.rule_id === 'ERR-05').length >= 2, true);
  }

  // ERR-06: Exit guard misplaced in entry-only trigger_filters
  {
    const { journey, dna } = makeBaseCleanJourney();
    const checkout = journey.flows.find((f) => f.id === 'NB-08');
    checkout.trigger_filters = ['Placed Order == 0 since_starting_flow'];
    const r = lintJourney(journey, dna);
    assert.equal(hasRule(r, 'ERR-06'), true);
  }

  // ERR-07: Unbounded behavioral re-entry loop
  {
    const { journey, dna } = makeBaseCleanJourney();
    const browse = journey.flows.find((f) => f.id === 'NB-05');
    browse.cooldown_days = 0;
    browse.flow_filters = browse.flow_filters.filter((x) => !/has not been in flow/i.test(x));
    const r = lintJourney(journey, dna);
    assert.equal(hasRule(r, 'ERR-07'), true);
  }

  // ERR-08: Coupon expiry shorter than flow duration
  {
    const { journey, dna } = makeBaseCleanJourney();
    const welcome = journey.flows.find((f) => f.id === 'NB-01');
    welcome.total_duration_days = 14;
    welcome.coupon = { enabled: true, type: 'dynamic', expiry_days: 3, discount_pct: 10 };
    const r = lintJourney(journey, dna);
    assert.equal(hasRule(r, 'ERR-08'), true);
  }

  // ERR-09: Server-side / Identity pixel duplicate collision
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.flows.push({
      id: 'NB-08-ELEVAR',
      name: 'Checkout Abandonment — Elevar SS',
      stage: '02_non_buyer',
      category: 'NB',
      status: 'live',
      platform: 'Klaviyo',
      channels: ['email'],
      trigger: { type: 'metric', event: 'Checkout Started - Elevar SS', pixel_source: 'Elevar SS' },
      flow_filters: ['Placed Order == 0 since_starting_flow', 'Subscribed to Email Marketing'],
      cooldown_days: 14,
      steps: [{ channel: 'email', delay_hours: 1, angle: 'Recovery' }],
    });
    const r = lintJourney(journey, dna);
    assert.equal(hasRule(r, 'ERR-09'), true);
  }

  // ERR-10: US CTIA violation (>1 SMS or SMS after 48h in abandonment)
  {
    const { journey, dna } = makeBaseCleanJourney();
    const checkout = journey.flows.find((f) => f.id === 'NB-08');
    checkout.steps.push({ channel: 'sms', delay_hours: 72, consent_gated: true, quiet_hours: true, angle: 'Late SMS' });
    const r = lintJourney(journey, dna);
    assert.equal(hasRule(r, 'ERR-10'), true);
  }

  // ERR-11: GDPR non-US behavioral opt-in gate missing
  {
    const { journey, dna } = makeBaseCleanJourney();
    dna.compliance.regions = ['US', 'EU'];
    const browse = journey.flows.find((f) => f.id === 'NB-05');
    browse.flow_filters = browse.flow_filters.filter((x) => !/subscribed to email/i.test(x));
    const r = lintJourney(journey, dna);
    assert.equal(hasRule(r, 'ERR-11'), true);
  }
});

test('all 17 WARN rules trigger deterministically on failing fixtures', () => {
  // WARN-01: Smart Sending ON on Welcome #1
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.flows.find((f) => f.id === 'NB-01').steps[0].smart_sending = true;
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-01'), true);
  }
  // WARN-02: Missing 1x vs Repeat buyer split
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.flows.find((f) => f.id === 'NB-08').splits = [];
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-02'), true);
  }
  // WARN-03: Apple MPP-unsafe Sunset
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.flows.find((f) => f.id === 'HYG-03').audit_meta.has_mpp_safe_sunset = false;
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-03'), true);
  }
  // WARN-04: Store-DNA timing drift
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.flows.find((f) => f.id === 'REP-02').steps[0].delay_hours = 24 * 120;
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-04'), true);
  }
  // WARN-05: Orphaned non-buyer dead-end
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.flows = journey.flows.filter((f) => !['NB-11', 'HYG-03'].includes(f.id));
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-05'), true);
  }
  // WARN-06: Static coupon leak
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.flows.find((f) => f.id === 'NB-01').coupon.type = 'static';
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-06'), true);
  }
  // WARN-07: Misaligned VIP threshold
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.flows.find((f) => f.id === 'VIP-01').audit_meta.vip_min_orders = 2;
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-07'), true);
  }
  // WARN-08: Missing open-ticket suppression on Review
  {
    const { journey, dna } = makeBaseCleanJourney();
    const rev = journey.flows.find((f) => f.id === 'FTB-04');
    rev.audit_meta.has_ticket_suppression = false;
    rev.flow_filters = [];
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-08'), true);
  }
  // WARN-09: Active Profile Billing leak (Sunset without auto-suppression)
  {
    const { journey, dna } = makeBaseCleanJourney();
    const sunset = journey.flows.find((f) => f.id === 'HYG-03');
    sunset.audit_meta.has_auto_suppression = false;
    sunset.steps = sunset.steps.filter((s) => s.channel !== 'suppress');
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-09'), true);
  }
  // WARN-10: Escalating discount >25%
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.flows.find((f) => f.id === 'NB-08').coupon.discount_pct = 35;
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-10'), true);
  }
  // WARN-11: SMS-only split leak
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.flows.find((f) => f.id === 'NB-01').splits = [
      { kind: 'channel_consent', branches: ['SMS Only'], email_fallback: false },
    ];
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-11'), true);
  }
  // WARN-12: SMS cadence burst (>2 SMS in 48h)
  {
    const { journey, dna } = makeBaseCleanJourney();
    const welcome = journey.flows.find((f) => f.id === 'NB-01');
    welcome.steps.push(
      { channel: 'sms', delay_hours: 12, consent_gated: true, quiet_hours: true, angle: 'SMS 2' },
      { channel: 'sms', delay_hours: 24, consent_gated: true, quiet_hours: true, angle: 'SMS 3' }
    );
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-12'), true);
  }
  // WARN-13: Zero-party split missing catch-all
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.flows.find((f) => f.id === 'NB-03').splits = [
      { kind: 'zero_party_concern', branches: ['Dry', 'Oily'], has_catch_all: false },
    ];
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-13'), true);
  }
  // WARN-14: Non-merch SKU feed leak & retired legacy checkout
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.flows.find((f) => f.id === 'FTB-05').audit_meta.excludes_non_merch_skus = false;
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-14'), true);
  }
  // WARN-15: Capture-Rate / Entry-Leak anomaly (<50%)
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.flows.find((f) => f.id === 'NB-08').metrics = {
      raw_metric_events_30d: 22000,
      recipients_30d: 7000,
    };
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-15'), true);
  }
  // WARN-16: Volume-Cliff (>60% MoM drop) & Bounce spike
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.flows.find((f) => f.id === 'OPS-02').metrics = {
      prev_3m_avg_recipients: 1254,
      recipients_30d: 75,
    };
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-16'), true);
  }
  // WARN-17: Stale replacement draft (>30 days)
  {
    const { journey, dna } = makeBaseCleanJourney();
    journey.flows.push({
      id: 'NB-08-DRAFT',
      name: 'Checkout Recovery v2 (Draft)',
      stage: '02_non_buyer',
      category: 'NB',
      status: 'pending',
      platform: 'Klaviyo',
      channels: ['email'],
      trigger: { type: 'metric', event: 'Checkout Started' },
      audit_meta: { draft_age_days: 64, replaces_flow_id: 'NB-08' },
    });
    assert.equal(hasRule(lintJourney(journey, dna), 'WARN-17'), true);
  }
});

test('all 6 OPPORTUNITY rules and Intentional Exception Registry work accurately', () => {
  const { journey, dna } = makeBaseCleanJourney();
  // Remove core P0, Sunset, Replenishment, BIS, and keep paid stack enabled
  journey.flows = journey.flows.filter((f) => !['NB-05', 'HYG-03', 'REP-02', 'OPS-02', 'PROD-01'].includes(f.id));
  dna.stack.whatsapp.enabled = true;
  dna.stack.whatsapp.platform = 'Klaviyo WhatsApp';

  const r1 = lintJourney(journey, dna);
  assert.equal(hasRule(r1, 'OPP-01'), true);
  assert.equal(hasRule(r1, 'OPP-02'), true);
  assert.equal(hasRule(r1, 'OPP-03'), true);
  assert.equal(hasRule(r1, 'OPP-04'), true);
  assert.equal(hasRule(r1, 'OPP-05'), true);
  assert.equal(hasRule(r1, 'OPP-06'), true);

  // Suppress OPP-05 via Intentional Exception Registry
  dna.exceptions = [
    { rule_id: 'OPP-05', flow_id: 'PROD-01', reason: 'Hero SKU launch planned Q2', approved_by: 'Strategy Lead' },
  ];
  const r2 = lintJourney(journey, dna);
  assert.equal(hasRule(r2, 'OPP-05'), false);
  assert.equal(r2.counts.SUPPRESSED, 1);
});
