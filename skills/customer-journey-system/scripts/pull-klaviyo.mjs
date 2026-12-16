#!/usr/bin/env node
import { isMainModule, parseCliArgs, writeOutput } from './lib/io.mjs';

export const KLAVIYO_API_BASE = 'https://a.klaviyo.com/api';
export const KLAVIYO_REVISION = '2026-10-15';

const PIXEL_METRIC_PATTERNS = [
  { provider: 'Elevar SS', re: /elevar/i },
  { provider: 'Black Crow AI', re: /black\s*crow/i },
  { provider: 'Triple Whale Pixel', re: /triple\s*(whale|pixel)|sonar/i },
  { provider: 'Polar', re: /polar/i },
  { provider: 'Retention.com', re: /retention\.com|getemails/i },
  { provider: 'Wunderkind', re: /wunderkind/i },
  { provider: 'Orita', re: /orita/i },
];

/**
 * Strict API key validation: requires a Private API key (pk_...) and rejects 6-char public site IDs.
 */
export function validateApiKey(apiKey) {
  if (!apiKey || typeof apiKey !== 'string') {
    throw new Error('Missing KLAVIYO_API_KEY. Provide a read-only Private API Key (pk_...) or pass --dry-run.');
  }
  const trimmed = apiKey.trim();
  if (/^[A-Za-z0-9]{6}$/.test(trimmed)) {
    throw new Error('Refusing 6-character Public Site ID. Provide a read-only Private API Key (pk_...).');
  }
  if (!trimmed.startsWith('pk_')) {
    throw new Error('Invalid Klaviyo API key format. Read-only Private API Keys must begin with "pk_".');
  }
  return trimmed;
}

/**
 * Detects duplicate server-side/identity pixel metrics alongside native Shopify metrics.
 */
export function detectDuplicatePixelMetrics(metrics = []) {
  const detected = [];
  for (const m of metrics) {
    const name = m.attributes?.name || m.name || '';
    const integration = m.attributes?.integration?.name || m.integration || '';
    const combined = `${name} ${integration}`;
    for (const pat of PIXEL_METRIC_PATTERNS) {
      if (pat.re.test(combined)) {
        detected.push({
          metric_id: m.id,
          metric_name: name,
          provider: pat.provider,
        });
        break;
      }
    }
  }
  return detected;
}

/**
 * Normalizes a raw Klaviyo flow (with definition + report stats) into our schema's As-Is flow structure.
 */
export function normalizeKlaviyoFlow(rawFlow, stats = {}, metricAggregates = {}, now = Date.now()) {
  const attrs = rawFlow.attributes || rawFlow;
  const def = attrs.definition || {};
  const actions = Array.isArray(def.actions) ? def.actions : [];

  const klaviyoStatus = attrs.status || 'draft';
  const status = klaviyoStatus === 'live' ? 'live' : klaviyoStatus === 'manual' ? 'needs_fix' : 'pending';

  const triggerEvent =
    def.triggers?.[0]?.name ||
    def.triggers?.[0]?.type ||
    attrs.trigger_type ||
    'Unknown Trigger';

  const pixelMatch = PIXEL_METRIC_PATTERNS.find((p) => p.re.test(`${attrs.name || ''} ${triggerEvent}`));

  const channelsSet = new Set();
  const steps = [];
  let cumulativeHours = 0;

  for (const action of actions) {
    if (action.type === 'time-delay') {
      const val = Number(action.data?.value || 0);
      const unit = action.data?.unit || 'hours';
      const mult = unit === 'days' ? 24 : unit === 'minutes' ? 1 / 60 : 1;
      cumulativeHours += val * mult;
    } else if (action.type === 'send-email' || action.type === 'send-sms' || action.type === 'send-push') {
      const channel = action.type === 'send-sms' ? 'sms' : action.type === 'send-push' ? 'mobile_push' : 'email';
      channelsSet.add(channel);
      steps.push({
        channel,
        delay_hours: Math.round(cumulativeHours * 100) / 100,
        angle: action.data?.message?.name || `${channel.toUpperCase()} Step`,
        smart_sending: Boolean(action.data?.message?.smart_sending_enabled ?? true),
        consent_gated: channel === 'sms' ? Boolean(action.data?.consent_gated ?? true) : undefined,
        quiet_hours: channel === 'sms' ? Boolean(action.data?.message?.quiet_hours_enabled ?? true) : undefined,
      });
    } else if (action.type === 'update-profile-property' && /suppress/i.test(JSON.stringify(action.data || {}))) {
      steps.push({ channel: 'suppress', delay_hours: cumulativeHours, auto_suppress: true, angle: 'Auto-suppress profile' });
    }
  }

  const flowFilters = [];
  if (def.profile_filter?.condition_groups) {
    for (const grp of def.profile_filter.condition_groups) {
      for (const cond of grp.conditions || []) {
        flowFilters.push(cond.description || cond.type || JSON.stringify(cond));
      }
    }
  }

  const createdMs = attrs.created ? Date.parse(attrs.created) : now;
  const updatedMs = attrs.updated ? Date.parse(attrs.updated) : now;
  const draftAgeDays = klaviyoStatus === 'draft' ? Math.max(0, Math.round((now - createdMs) / 86400000)) : 0;
  const recentlyDisabledDays =
    klaviyoStatus === 'draft' && stats.prev_3m_avg_recipients > 50
      ? Math.max(1, Math.round((now - updatedMs) / 86400000))
      : 0;

  const rawEvents = metricAggregates[triggerEvent] || stats.raw_metric_events_30d;

  return {
    id: rawFlow.id,
    klaviyo_id: rawFlow.id,
    klaviyo_status: klaviyoStatus,
    status,
    name: attrs.name || 'Unnamed Flow',
    platform: 'Klaviyo',
    channels: channelsSet.size > 0 ? Array.from(channelsSet) : ['email'],
    transactional: Boolean(attrs.transactional || /order confirmation|shipping|dunning|payment failed/i.test(attrs.name || '')),
    trigger: {
      type: /list/i.test(attrs.trigger_type || '') ? 'list' : /segment/i.test(attrs.trigger_type || '') ? 'segment' : 'metric',
      event: triggerEvent,
      ...(pixelMatch ? { pixel_source: pixelMatch.provider } : {}),
    },
    trigger_filters: Array.isArray(def.trigger_filters) ? def.trigger_filters : [],
    flow_filters: flowFilters,
    smart_sending: steps.length > 0 ? steps.some((s) => s.smart_sending) : true,
    steps,
    metrics: {
      revenue_12m: Number(stats.revenue_12m || 0),
      revenue_30d: Number(stats.revenue_30d || 0),
      recipients_12m: Number(stats.recipients_12m || 0),
      recipients_30d: Number(stats.recipients_30d || 0),
      prev_3m_avg_recipients: Number(stats.prev_3m_avg_recipients || 0),
      ...(rawEvents !== undefined ? { raw_metric_events_30d: Number(rawEvents) } : {}),
      rpr: stats.recipients_12m > 0 ? Number((stats.revenue_12m / stats.recipients_12m).toFixed(2)) : Number(stats.rpr || 0),
      bounce_rate_pct: Number(stats.bounce_rate_pct || 0),
      unsub_rate_pct: Number(stats.unsub_rate_pct || 0),
    },
    audit_meta: {
      klaviyo_id: rawFlow.id,
      klaviyo_status: klaviyoStatus,
      draft_age_days: draftAgeDays,
      recently_disabled_days: recentlyDisabledDays,
      ...(attrs.replaces_flow_id ? { replaces_flow_id: attrs.replaces_flow_id } : {}),
    },
  };
}

export function assembleAsIsAudit({
  flows = [],
  metrics = [],
  forms = [],
  lists = [],
  segments = [],
  statsByFlowId = {},
  metricAggregates = {},
  days = 365,
  dryRun = false,
} = {}) {
  const pixelDuplicates = detectDuplicatePixelMetrics(metrics);
  const normalizedFlows = flows.map((f) =>
    normalizeKlaviyoFlow(f, statsByFlowId[f.id] || {}, metricAggregates)
  );
  return {
    schema_version: '1.0.0',
    source: 'klaviyo-read-only',
    revision: KLAVIYO_REVISION,
    read_only: true,
    dry_run: dryRun,
    lookback_days: days,
    pulled_at: new Date().toISOString(),
    summary: {
      total_flows: normalizedFlows.length,
      live_flows: normalizedFlows.filter((f) => f.klaviyo_status === 'live').length,
      draft_flows: normalizedFlows.filter((f) => f.klaviyo_status === 'draft').length,
      forms_count: forms.length,
      lists_count: lists.length,
      segments_count: segments.length,
      pixel_duplicate_metrics: pixelDuplicates,
    },
    flows: normalizedFlows,
    forms: forms.map((fm) => ({ id: fm.id, name: fm.attributes?.name || fm.name, status: fm.attributes?.status || fm.status })),
  };
}

async function fetchWithRetry(url, options, maxRetries = 4) {
  let attempt = 0;
  while (true) {
    const res = await fetch(url, options);
    if (res.status !== 429 || attempt >= maxRetries) {
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`Klaviyo API ${res.status} on ${url}: ${body.slice(0, 300)}`);
      }
      return res.json();
    }
    const retryAfter = Number(res.headers.get('retry-after') || 0);
    const delayMs = retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt;
    attempt += 1;
    await new Promise((r) => setTimeout(r, delayMs));
  }
}

async function fetchPaginated(endpoint, headers, maxPages = 10) {
  const items = [];
  let url = `${KLAVIYO_API_BASE}${endpoint}`;
  let page = 0;
  while (url && page < maxPages) {
    const json = await fetchWithRetry(url, { method: 'GET', headers });
    if (Array.isArray(json.data)) items.push(...json.data);
    url = json.links?.next || null;
    page += 1;
  }
  return items;
}

export async function pullKlaviyo({ apiKey, days = 365, dryRun = false } = {}) {
  const plannedEndpoints = [
    'GET /api/flows/',
    'GET /api/flows/{id}?additional-fields[flow]=definition',
    'POST /api/flow-values-reports/ (read-only reporting)',
    'POST /api/flow-series-reports/ (read-only reporting)',
    'POST /api/metric-aggregates/ (read-only capture-rate check)',
    'GET /api/metrics/',
    'GET /api/forms/',
    'GET /api/lists/',
    'GET /api/segments/',
  ];

  if (dryRun) {
    if (apiKey) validateApiKey(apiKey);
    return {
      ...assembleAsIsAudit({ days, dryRun: true }),
      planned_read_only_endpoints: plannedEndpoints,
    };
  }

  const validKey = validateApiKey(apiKey);
  const headers = {
    Authorization: `Klaviyo-API-Key ${validKey}`,
    revision: KLAVIYO_REVISION,
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };

  const [flowsList, metrics, forms, lists, segments] = await Promise.all([
    fetchPaginated('/flows/', headers),
    fetchPaginated('/metrics/', headers),
    fetchPaginated('/forms/', headers).catch(() => []),
    fetchPaginated('/lists/', headers),
    fetchPaginated('/segments/', headers),
  ]);

  // Fetch definitions sequentially to respect flow detail rate limits
  const detailedFlows = [];
  for (const f of flowsList) {
    try {
      const detail = await fetchWithRetry(
        `${KLAVIYO_API_BASE}/flows/${f.id}/?additional-fields[flow]=definition`,
        { method: 'GET', headers }
      );
      detailedFlows.push(detail.data || f);
    } catch {
      detailedFlows.push(f);
    }
  }

  // Pull 12-month / lookback flow values report (read-only POST reporting endpoint)
  const statsByFlowId = {};
  const placedOrderMetric = metrics.find((m) => (m.attributes?.name || '').toLowerCase() === 'placed order');
  if (placedOrderMetric) {
    try {
      const report = await fetchWithRetry(`${KLAVIYO_API_BASE}/flow-values-reports/`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          data: {
            type: 'flow-values-report',
            attributes: {
              statistics: ['recipients', 'conversion_value', 'open_rate', 'click_rate', 'bounce_rate', 'unsubscribe_rate'],
              timeframe: { key: days >= 365 ? 'last_365_days' : 'last_30_days' },
              conversion_metric_id: placedOrderMetric.id,
            },
          },
        }),
      });
      for (const row of report.data?.attributes?.results || []) {
        const fid = row.groupings?.flow_id;
        if (!fid) continue;
        statsByFlowId[fid] = {
          revenue_12m: Number(row.statistics?.conversion_value || 0),
          recipients_12m: Number(row.statistics?.recipients || 0),
          bounce_rate_pct: Number(((row.statistics?.bounce_rate || 0) * 100).toFixed(2)),
          unsub_rate_pct: Number(((row.statistics?.unsubscribe_rate || 0) * 100).toFixed(2)),
        };
      }
    } catch {
      // Non-fatal if reporting scope is absent; flow definitions still populate
    }
  }

  return assembleAsIsAudit({
    flows: detailedFlows,
    metrics,
    forms,
    lists,
    segments,
    statsByFlowId,
    days,
    dryRun: false,
  });
}

if (isMainModule(import.meta.url)) {
  const { flags } = parseCliArgs(process.argv.slice(2));
  if (flags.help) {
    console.log('Usage: node pull-klaviyo.mjs [--days 365] [--dry-run] [--out ./output/as-is.json]');
    console.log('Environment: KLAVIYO_API_KEY=pk_... (read-only Private API Key)');
    process.exit(0);
  }
  const dryRun = Boolean(flags['dry-run']);
  const days = Number(flags.days || 365);
  const apiKey = process.env.KLAVIYO_API_KEY;
  pullKlaviyo({ apiKey, days, dryRun })
    .then((result) => {
      if (flags.out) {
        const saved = writeOutput(flags.out, result);
        console.log(`Klaviyo read-only pull (${dryRun ? 'DRY RUN' : 'LIVE'}) complete -> ${saved}`);
      } else {
        process.stdout.write(JSON.stringify(result, null, 2) + '\n');
      }
    })
    .catch((err) => {
      console.error(`Error: ${err.message}`);
      process.exit(1);
    });
}
