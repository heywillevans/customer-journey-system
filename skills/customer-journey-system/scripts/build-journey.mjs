#!/usr/bin/env node
import {
  evaluateTimingFormula,
  isMainModule,
  loadJSON,
  parseCliArgs,
  validateJourney,
  validateStoreDna,
  writeOutput,
} from './lib/io.mjs';
import {
  DEFAULT_STAGES,
  loadBlueprints,
  loadDefaultStoreDna,
  loadModules,
  loadPreset,
  resolveStackPlatform,
} from './lib/data.mjs';

const OPS_NOISE_PATTERNS = [
  /\bpr\b/i,
  /\binfluencer\b/i,
  /\bseed(ing)?\b/i,
  /\bgiveaway\b/i,
  /\bcs\s+macro\b/i,
  /\binternal\b/i,
  /\bwebhook\b/i,
  /\btest\s+flow\b/i,
  /\bpress\b/i,
  /\bevent\s+rsvp\b/i,
];

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function resolveStages(preset, customOverrides = {}) {
  const overrides = {
    ...(preset?.stage_overrides || {}),
    ...(customOverrides || {}),
  };
  return DEFAULT_STAGES.map((stage) => ({
    ...stage,
    ...(overrides[stage.id] || {}),
    id: stage.id,
    number: stage.number,
  }));
}

function hydrateBlueprintFlow(bp, entry, dna) {
  const platform = entry.platform || resolveStackPlatform(bp.stack_channel, bp.default_platform, dna);
  const resolvedDelayDays = evaluateTimingFormula(bp.timing_formula, dna.economics);
  const channels = Array.isArray(entry.channels) && entry.channels.length
    ? entry.channels
    : bp.channels.filter((ch) => {
        if (ch === 'whatsapp' && dna.stack?.whatsapp && !dna.stack.whatsapp.enabled) return false;
        if (ch === 'mobile_push' && dna.stack?.mobile_push && !dna.stack.mobile_push.enabled) return false;
        if (ch === 'direct_mail' && dna.stack?.direct_mail && !dna.stack.direct_mail.enabled) return false;
        return true;
      });
  const safeChannels = channels.length > 0 ? channels : [bp.channels[0] || 'email'];

  // Adapt VIP threshold metadata if present
  const auditMeta = clone(bp.audit_meta || {});
  if (bp.id === 'VIP-01' && dna.economics?.vip_threshold?.min_orders) {
    auditMeta.vip_min_orders = dna.economics.vip_threshold.min_orders;
  }

  // Adapt coupon posture for no-discount brands
  let coupon = bp.coupon ? clone(bp.coupon) : undefined;
  if (dna.economics?.discount_posture === 'none' && coupon?.enabled) {
    coupon = { enabled: false, type: 'none', expiry_days: 0, discount_pct: 0 };
  }

  const flow = {
    id: entry.id || bp.id,
    blueprint_id: bp.id,
    name: entry.name || bp.name,
    stage: entry.stage || bp.stage,
    category: bp.category,
    status: entry.status || 'gap',
    priority: entry.priority || bp.priority || 'P1',
    scale_level: bp.scale_level || 'L2',
    platform,
    stack_channel: bp.stack_channel,
    channels: safeChannels,
    transactional: Boolean(bp.transactional),
    verify_owner: Boolean(entry.verify_owner),
    trigger: clone(entry.trigger || bp.trigger),
    trigger_filters: clone(entry.trigger_filters || bp.trigger_filters || []),
    flow_filters: clone(entry.flow_filters || bp.flow_filters || []),
    smart_sending: entry.smart_sending !== undefined ? entry.smart_sending : Boolean(bp.smart_sending),
    cooldown_days: entry.cooldown_days !== undefined ? entry.cooldown_days : bp.cooldown_days,
    total_duration_days: entry.total_duration_days !== undefined ? entry.total_duration_days : bp.total_duration_days,
    timing_formula: bp.timing_formula || 'immediate',
    resolved_delay_days: resolvedDelayDays,
    ...(coupon ? { coupon } : {}),
    ...(bp.splits ? { splits: clone(entry.splits || bp.splits) } : {}),
    steps: clone(entry.steps || bp.steps || []),
    ...(entry.metrics ? { metrics: clone(entry.metrics) } : {}),
    ...(Object.keys(auditMeta).length > 0 || entry.audit_meta
      ? { audit_meta: { ...auditMeta, ...(entry.audit_meta || {}) } }
      : {}),
    notes: entry.notes || bp.summary || '',
  };

  // Scale step delays for timing-formula flows like replenishment/winback when not explicitly overridden
  if (!entry.steps && bp.timing_formula && bp.timing_formula !== 'immediate' && resolvedDelayDays > 0) {
    if (bp.id === 'REP-02' || bp.id === 'HYG-02' || bp.id === 'PROD-06') {
      const baseHours = resolvedDelayDays * 24;
      flow.steps = flow.steps.map((step, idx) => ({
        ...step,
        delay_hours: baseHours + idx * 120,
      }));
    }
  }

  return flow;
}

function hydrateModule(modDef, entry, dna) {
  const stackEntry = dna.stack?.[modDef.stack_channel];
  const platform =
    entry.platform ||
    resolveStackPlatform(modDef.stack_channel, modDef.default_platform, dna);
  const verifyOwner =
    entry.verify_owner !== undefined
      ? Boolean(entry.verify_owner)
      : Boolean(stackEntry?.enabled && !stackEntry?.mcp_connected);
  return {
    id: modDef.id,
    name: modDef.name,
    status: entry.status || (stackEntry?.enabled ? 'live' : 'gap'),
    platform,
    stack_channel: modDef.stack_channel,
    transactional: Boolean(modDef.transactional),
    smart_sending: Boolean(modDef.smart_sending),
    verify_owner: verifyOwner,
    touchpoints: clone(modDef.touchpoints),
  };
}

function matchAsIsToBlueprint(liveFlow, blueprintsById) {
  if (liveFlow.blueprint_id && blueprintsById.has(liveFlow.blueprint_id)) {
    return liveFlow.blueprint_id;
  }
  const text = `${liveFlow.name || ''} ${liveFlow.trigger?.event || ''}`.toLowerCase();
  if (/welcome|new subscriber|pre-purchase/.test(text)) return 'NB-01';
  if (/quiz.*result/.test(text)) return 'NB-03';
  if (/quiz.*abandon/.test(text)) return 'NB-02';
  if (/active on site|site abandon/.test(text)) return 'NB-04';
  if (/browse abandon|viewed product/.test(text)) return 'NB-05';
  if (/added to cart|cart abandon/.test(text)) return 'NB-07';
  if (/checkout/.test(text)) return 'NB-08';
  if (/hail mary/.test(text)) return 'NB-11';
  if (/back in stock/.test(text)) return 'OPS-02';
  if (/low inventory/.test(text)) return 'OPS-03';
  if (/price drop/.test(text)) return 'OPS-04';
  if (/refund|return|exchange/.test(text)) return 'OPS-05';
  if (/review|okendo|yotpo|junip/.test(text)) return 'FTB-04';
  if (/cross[- ]?sell/.test(text)) return 'FTB-05';
  if (/bounce[- ]?back/.test(text)) return 'FTB-03';
  if (/replenish|refill/.test(text)) return 'REP-02';
  if (/post[- ]?purchase|thank you/.test(text)) {
    return /repeat|2x/.test(text) ? 'REP-01' : 'FTB-01';
  }
  if (/dunning|payment failed/.test(text)) return 'SUB-03';
  if (/upcoming charge|renewal/.test(text)) return 'SUB-04';
  if (/cancel|churn.*sub/.test(text)) return 'SUB-06';
  if (/subscription.*onboard|started sub/.test(text)) return 'SUB-01';
  if (/sunset|unengaged/.test(text)) return 'HYG-03';
  if (/winback|lapsed/.test(text)) return 'HYG-02';
  if (/vip.*welcome|vip.*perks/.test(text)) return 'VIP-01';
  if (/referral/.test(text)) return 'VIP-03';
  if (/vip.*at[- ]?risk|lapsed vip/.test(text)) return 'VIP-04';
  if (/shipping|transit|delivered|malomo|wonderment/.test(text)) return 'OPS-01';
  return null;
}

function isOpsNoiseFlow(liveFlow) {
  if (liveFlow.category === 'OPS_NOISE') return true;
  const name = liveFlow.name || '';
  return OPS_NOISE_PATTERNS.some((re) => re.test(name));
}

export function buildJourney({
  presetId,
  dna,
  config = null,
  asIs = null,
  collapseOps = false,
  generatedAt = new Date().toISOString(),
} = {}) {
  const blueprintsManifest = loadBlueprints();
  const modulesManifest = loadModules();
  const blueprintsById = new Map(blueprintsManifest.flows.map((f) => [f.id, f]));
  const modulesById = new Map(modulesManifest.modules.map((m) => [m.id, m]));

  const storeDna = dna ? clone(dna) : loadDefaultStoreDna();
  const dnaErrors = validateStoreDna(storeDna);
  if (dnaErrors.length > 0) {
    throw new Error(`Invalid Store DNA:\n- ${dnaErrors.join('\n- ')}`);
  }

  const effectivePresetId = presetId || config?.preset || storeDna.store.vertical;
  const preset = effectivePresetId ? loadPreset(effectivePresetId) : null;

  const stages = resolveStages(preset, config?.stage_overrides);
  const flowEntries = config?.flows || preset?.flows || [];
  const flows = [];
  const matchedBlueprintIds = new Set();

  for (const entry of flowEntries) {
    const bp = blueprintsById.get(entry.blueprint_id);
    if (bp) {
      flows.push(hydrateBlueprintFlow(bp, entry, storeDna));
      matchedBlueprintIds.add(bp.id);
    } else if (entry.id && entry.name && entry.stage && entry.trigger) {
      flows.push(clone(entry));
    } else {
      throw new Error(`Unknown blueprint_id "${entry.blueprint_id}" in preset/config`);
    }
  }

  let collapsedOpsNames = [];
  let totalAnnualFlowRev = 0;

  // Merge live read-only Klaviyo/CRM As-Is telemetry if provided
  if (asIs && Array.isArray(asIs.flows)) {
    const opsNoise = [];
    for (const liveFlow of asIs.flows) {
      const rev12m = Number(liveFlow.metrics?.revenue_12m || 0);
      totalAnnualFlowRev += rev12m;

      if (collapseOps && isOpsNoiseFlow(liveFlow)) {
        opsNoise.push(liveFlow.name || liveFlow.id);
        continue;
      }

      const bpId = matchAsIsToBlueprint(liveFlow, blueprintsById);
      const existing = bpId ? flows.find((f) => f.blueprint_id === bpId && !f.audit_meta?.klaviyo_id) : null;
      if (existing) {
        existing.status = liveFlow.status || (liveFlow.klaviyo_status === 'live' ? 'live' : 'gap');
        existing.name = liveFlow.name || existing.name;
        if (liveFlow.trigger) existing.trigger = clone(liveFlow.trigger);
        if (liveFlow.trigger_filters) existing.trigger_filters = clone(liveFlow.trigger_filters);
        if (liveFlow.flow_filters) existing.flow_filters = clone(liveFlow.flow_filters);
        if (liveFlow.smart_sending !== undefined) existing.smart_sending = liveFlow.smart_sending;
        if (liveFlow.steps) existing.steps = clone(liveFlow.steps);
        if (liveFlow.splits) existing.splits = clone(liveFlow.splits);
        if (liveFlow.metrics) existing.metrics = clone(liveFlow.metrics);
        existing.audit_meta = {
          ...(existing.audit_meta || {}),
          ...(liveFlow.audit_meta || {}),
          klaviyo_id: liveFlow.klaviyo_id || liveFlow.id,
          klaviyo_status: liveFlow.klaviyo_status || liveFlow.status,
        };
      } else {
        // Keep unmatched live/pixel/duplicate flows explicitly so linter catches ERR-09 / WARN-17!
        flows.push({
          id: liveFlow.id || `LIVE-${flows.length + 1}`,
          blueprint_id: bpId || undefined,
          name: liveFlow.name || 'Unnamed Live Flow',
          stage: liveFlow.stage || (bpId ? blueprintsById.get(bpId)?.stage : '02_non_buyer'),
          category: liveFlow.category || (bpId ? blueprintsById.get(bpId)?.category : 'OPS'),
          status: liveFlow.status || (liveFlow.klaviyo_status === 'live' ? 'live' : 'pending'),
          priority: liveFlow.priority || 'P1',
          scale_level: liveFlow.scale_level || 'L2',
          platform: liveFlow.platform || storeDna.stack.email.platform || 'Klaviyo',
          stack_channel: liveFlow.stack_channel || 'email',
          channels: liveFlow.channels?.length ? liveFlow.channels : ['email'],
          transactional: Boolean(liveFlow.transactional),
          verify_owner: Boolean(liveFlow.verify_owner),
          trigger: clone(liveFlow.trigger || { type: 'metric', event: 'Unknown Trigger' }),
          trigger_filters: clone(liveFlow.trigger_filters || []),
          flow_filters: clone(liveFlow.flow_filters || []),
          smart_sending: liveFlow.smart_sending !== undefined ? liveFlow.smart_sending : true,
          cooldown_days: liveFlow.cooldown_days,
          total_duration_days: liveFlow.total_duration_days || 7,
          steps: clone(liveFlow.steps || []),
          ...(liveFlow.splits ? { splits: clone(liveFlow.splits) } : {}),
          ...(liveFlow.metrics ? { metrics: clone(liveFlow.metrics) } : {}),
          audit_meta: {
            ...(liveFlow.audit_meta || {}),
            klaviyo_id: liveFlow.klaviyo_id || liveFlow.id,
            klaviyo_status: liveFlow.klaviyo_status || liveFlow.status,
          },
          notes: liveFlow.notes || 'Imported from live read-only CRM audit.',
        });
      }
    }

    if (collapseOps && opsNoise.length > 0) {
      collapsedOpsNames = opsNoise;
      flows.push({
        id: 'OPS-COLLAPSED',
        name: `Operational & One-Off Flows (${opsNoise.length} collapsed)`,
        stage: '03_first_time_buyer',
        category: 'OPS',
        status: 'live',
        priority: 'P3',
        scale_level: 'L4',
        platform: storeDna.stack.email.platform || 'Klaviyo',
        stack_channel: 'email',
        channels: ['email'],
        transactional: false,
        verify_owner: false,
        trigger: { type: 'list', event: 'Multiple PR / CS / Internal Lists' },
        trigger_filters: [],
        flow_filters: [],
        smart_sending: true,
        cooldown_days: 30,
        total_duration_days: 1,
        steps: [],
        audit_meta: {
          collapsed_flow_names: opsNoise,
        },
        notes: `Collapsed ${opsNoise.length} non-core operational flows to keep the executive board clean.`,
      });
    }
  }

  // Hydrate modules
  const moduleEntries = config?.modules || preset?.modules || [];
  const modules = [];
  for (const entry of moduleEntries) {
    const modDef = modulesById.get(entry.id);
    if (!modDef) {
      throw new Error(`Unknown module id "${entry.id}"`);
    }
    modules.push(hydrateModule(modDef, entry, storeDna));
  }

  // Filter edges to existing flow IDs
  const flowIdSet = new Set(flows.map((f) => f.id));
  const rawEdges = config?.edges || preset?.edges || [];
  const edges = rawEdges
    .filter((e) => flowIdSet.has(e.from) && flowIdSet.has(e.to))
    .map((e) => clone(e));

  const liveCount = flows.filter((f) => f.status === 'live' || f.status === 'needs_fix').length;
  const annualStoreRev = (storeDna.economics.monthly_revenue || 0) * 12;

  const journey = {
    schema_version: '1.0.0',
    meta: {
      store_name: storeDna.store.name,
      store_slug: storeDna.store.slug,
      vertical: storeDna.store.vertical,
      generated_at: generatedAt,
      preset: effectivePresetId || 'custom',
      audit_mode: asIs ? 'live_audit' : 'blueprint',
      executive_summary: {
        annual_flow_revenue: Math.round(totalAnnualFlowRev),
        flow_share_of_crm_pct: storeDna.economics.flow_revenue_share_pct ?? 0,
        flow_share_of_store_pct:
          annualStoreRev > 0 && totalAnnualFlowRev > 0
            ? Number(((totalAnnualFlowRev / annualStoreRev) * 100).toFixed(1))
            : storeDna.economics.flow_revenue_share_pct ?? 0,
        total_live_flows: liveCount,
        collapsed_ops_count: collapsedOpsNames.length,
      },
    },
    stages,
    flows,
    modules,
    edges,
  };

  const journeyErrors = validateJourney(journey);
  if (journeyErrors.length > 0) {
    throw new Error(`Generated invalid journey:\n- ${journeyErrors.join('\n- ')}`);
  }

  return journey;
}

if (isMainModule(import.meta.url)) {
  const { flags } = parseCliArgs(process.argv.slice(2));
  if (flags.help) {
    console.log(
      'Usage: node build-journey.mjs [--preset <id>] [--dna <store-dna.json>] [--config <custom.json>] [--as-is <as-is.json>] [--collapse-ops] [--out <journey.json>]'
    );
    process.exit(0);
  }
  const dna = flags.dna ? loadJSON(flags.dna) : loadDefaultStoreDna();
  const config = flags.config ? loadJSON(flags.config) : null;
  const asIs = flags['as-is'] ? loadJSON(flags['as-is']) : null;
  const journey = buildJourney({
    presetId: flags.preset,
    dna,
    config,
    asIs,
    collapseOps: Boolean(flags['collapse-ops']),
  });
  if (flags.out) {
    const saved = writeOutput(flags.out, journey);
    console.log(
      `Built journey (${journey.flows.length} flows, ${journey.modules.length} modules, ${journey.edges.length} edges) -> ${saved}`
    );
  } else {
    process.stdout.write(JSON.stringify(journey, null, 2) + '\n');
  }
}
