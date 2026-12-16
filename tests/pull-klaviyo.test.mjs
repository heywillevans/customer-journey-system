import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assembleAsIsAudit,
  detectDuplicatePixelMetrics,
  normalizeKlaviyoFlow,
  pullKlaviyo,
  validateApiKey,
} from '../skills/customer-journey-system/scripts/pull-klaviyo.mjs';

test('validateApiKey enforces strict Private API Key (pk_) format and rejects Public Site IDs', () => {
  assert.throws(() => validateApiKey(''), /Missing KLAVIYO_API_KEY/);
  assert.throws(() => validateApiKey('Ab12Cd'), /Public Site ID/);
  assert.throws(() => validateApiKey('sk_test_123'), /must begin with "pk_"/);
  assert.equal(validateApiKey('pk_live_readonly_example_key'), 'pk_live_readonly_example_key');
});

test('pullKlaviyo --dry-run succeeds with zero network calls and strict read-only endpoint list', async () => {
  const result = await pullKlaviyo({ dryRun: true, days: 365 });
  assert.equal(result.read_only, true);
  assert.equal(result.dry_run, true);
  assert.equal(result.revision, '2026-10-15');
  assert.ok(result.planned_read_only_endpoints.some((e) => e.includes('additional-fields[flow]=definition')));
  assert.ok(result.planned_read_only_endpoints.some((e) => e.includes('metric-aggregates')));
});

test('detectDuplicatePixelMetrics flags server-side & identity pixel duplicates', () => {
  const metrics = [
    { id: 'm1', attributes: { name: 'Checkout Started', integration: { name: 'Shopify' } } },
    { id: 'm2', attributes: { name: 'Checkout Started - Elevar SS', integration: { name: 'Elevar' } } },
    { id: 'm3', attributes: { name: 'Black Crow Viewed Product', integration: { name: 'Black Crow AI' } } },
    { id: 'm4', attributes: { name: 'Added to Cart (Triple Whale Pixel)', integration: { name: 'API' } } },
  ];
  const dupes = detectDuplicatePixelMetrics(metrics);
  assert.equal(dupes.length, 3);
  assert.deepEqual(
    dupes.map((d) => d.provider),
    ['Elevar SS', 'Black Crow AI', 'Triple Whale Pixel']
  );
});

test('normalizeKlaviyoFlow extracts delays, channels, pixel source, and draft age', () => {
  const now = Date.parse('2026-12-16T00:00:00Z');
  const raw = {
    id: 'FLW-99',
    attributes: {
      name: 'Abandoned Checkout — Elevar SS',
      status: 'live',
      trigger_type: 'Metric',
      created: '2026-01-01T00:00:00Z',
      updated: '2026-12-01T00:00:00Z',
      definition: {
        triggers: [{ type: 'metric', name: 'Checkout Started - Elevar SS' }],
        profile_filter: {
          condition_groups: [{ conditions: [{ description: 'Placed Order == 0 since_starting_flow' }] }],
        },
        actions: [
          { type: 'time-delay', data: { value: 1, unit: 'hours' } },
          { type: 'send-email', data: { message: { name: 'Email 1', smart_sending_enabled: false } } },
          { type: 'time-delay', data: { value: 3, unit: 'hours' } },
          { type: 'send-sms', data: { message: { name: 'SMS 1', smart_sending_enabled: false, quiet_hours_enabled: true }, consent_gated: true } },
        ],
      },
    },
  };

  const normalized = normalizeKlaviyoFlow(
    raw,
    { revenue_12m: 142000, recipients_12m: 14200, recipients_30d: 1200 },
    { 'Checkout Started - Elevar SS': 4000 },
    now
  );

  assert.equal(normalized.trigger.pixel_source, 'Elevar SS');
  assert.deepEqual(normalized.channels, ['email', 'sms']);
  assert.equal(normalized.steps.length, 2);
  assert.equal(normalized.steps[0].delay_hours, 1);
  assert.equal(normalized.steps[1].delay_hours, 4);
  assert.equal(normalized.metrics.rpr, 10);
  assert.equal(normalized.metrics.raw_metric_events_30d, 4000);

  const audit = assembleAsIsAudit({ flows: [raw], metrics: [], forms: [{ id: 'FM-1', name: 'Popup' }] });
  assert.equal(audit.summary.total_flows, 1);
  assert.equal(audit.summary.forms_count, 1);
});
