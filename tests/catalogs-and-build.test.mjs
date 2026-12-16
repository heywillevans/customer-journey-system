import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateTimingFormula,
  REQUIRED_STACK_CHANNELS,
  validateJourney,
  validateStoreDna,
} from '../skills/customer-journey-system/scripts/lib/io.mjs';
import {
  listPresets,
  loadBlueprints,
  loadDefaultStoreDna,
  loadModules,
  loadSegments,
} from '../skills/customer-journey-system/scripts/lib/data.mjs';
import { buildJourney } from '../skills/customer-journey-system/scripts/build-journey.mjs';

test('catalogs contain exact expected modular counts and valid structures', () => {
  const blueprints = loadBlueprints();
  const modules = loadModules();
  const segments = loadSegments();
  const presets = listPresets();

  assert.equal(blueprints.flows.length, 65);
  assert.equal(blueprints.categories.length, 9);
  assert.equal(blueprints.primitives.length, 5);
  assert.equal(modules.modules.length, 10);
  assert.equal(segments.segments.length, 72);
  assert.equal(presets.length, 8);

  const dna = loadDefaultStoreDna();
  assert.deepEqual(validateStoreDna(dna), []);
  assert.equal(REQUIRED_STACK_CHANNELS.length, 12);
  for (const ch of REQUIRED_STACK_CHANNELS) {
    assert.ok(dna.stack[ch], `Missing stack channel ${ch}`);
  }
});

test('evaluateTimingFormula handles Store DNA expressions deterministically', () => {
  const econ = { reorder_interval_days: 60, days_to_first_purchase: 12 };
  assert.equal(evaluateTimingFormula('immediate', econ), 0);
  assert.equal(evaluateTimingFormula('30', econ), 30);
  assert.equal(evaluateTimingFormula('days_to_first_purchase', econ), 12);
  assert.equal(evaluateTimingFormula('reorder_days', econ), 60);
  assert.equal(evaluateTimingFormula('reorder_days * 0.75', econ), 45);
  assert.equal(evaluateTimingFormula('reorder_days * 1.8', econ), 108);
  assert.equal(evaluateTimingFormula('reorder_days + 10', econ), 70);
});

test('all 8 vertical presets hydrate into schema-valid journeys', () => {
  const baseDna = loadDefaultStoreDna();
  for (const preset of listPresets()) {
    const dna = JSON.parse(JSON.stringify(baseDna));
    dna.store.vertical = preset.id;
    dna.economics = { ...dna.economics, ...preset.default_economics };
    const journey = buildJourney({ presetId: preset.id, dna });
    assert.deepEqual(validateJourney(journey), [], `Preset ${preset.id} produced invalid journey`);
    assert.equal(journey.stages.length, 5);
    assert.ok(journey.flows.length >= 20, `Preset ${preset.id} should have >=20 flows`);
  }
});

test('services-medspa-consultation preset overrides stage labels cleanly', () => {
  const dna = loadDefaultStoreDna();
  dna.store.vertical = 'services-medspa-consultation';
  const journey = buildJourney({ presetId: 'services-medspa-consultation', dna });
  assert.equal(journey.stages[1].label, 'Non-Patient');
  assert.equal(journey.stages[2].label, 'First-Time Patient');
  assert.equal(journey.stages[3].label, 'Repeat Patient');
});

test('buildJourney merges live As-Is telemetry and collapses PR/CS ops noise when requested', () => {
  const dna = loadDefaultStoreDna();
  const asIs = {
    flows: [
      {
        id: 'KL-1',
        klaviyo_status: 'live',
        name: 'Abandoned Checkout (Live)',
        trigger: { type: 'metric', event: 'Checkout Started' },
        flow_filters: ['Placed Order == 0 since_starting_flow', 'Subscribed to Email Marketing'],
        metrics: { revenue_12m: 250000, recipients_12m: 25000, rpr: 10 },
      },
      { id: 'KL-PR1', klaviyo_status: 'live', name: 'PR Seeding List Welcome', metrics: { revenue_12m: 0 } },
      { id: 'KL-CS1', klaviyo_status: 'live', name: 'CS Macro Follow Up', metrics: { revenue_12m: 0 } },
      { id: 'KL-GIV', klaviyo_status: 'live', name: 'Giveaway Partner Promo', metrics: { revenue_12m: 0 } },
    ],
  };

  const journey = buildJourney({
    presetId: 'beauty-replenishable',
    dna,
    asIs,
    collapseOps: true,
  });

  assert.equal(journey.meta.audit_mode, 'live_audit');
  assert.equal(journey.meta.executive_summary.annual_flow_revenue, 250000);
  assert.equal(journey.meta.executive_summary.collapsed_ops_count, 3);
  const collapsed = journey.flows.find((f) => f.id === 'OPS-COLLAPSED');
  assert.ok(collapsed);
  assert.equal(collapsed.audit_meta.collapsed_flow_names.length, 3);
});
