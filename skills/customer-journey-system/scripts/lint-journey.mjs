#!/usr/bin/env node
import {
  isMainModule,
  loadJSON,
  parseCliArgs,
  VALID_STAGES,
  writeOutput,
} from './lib/io.mjs';
import { loadDefaultStoreDna } from './lib/data.mjs';

const PIXEL_PROVIDERS = [
  'elevar',
  'black crow',
  'triple whale',
  'triple pixel',
  'sonar',
  'polar',
  'retention.com',
  'wunderkind',
  'orita',
];

const RETIRED_LEGACY_TOOLS = [
  'ocu',
  'one click upsell',
  'carthook',
  'legacy recharge',
  'churn buster',
];

const SEVERITY_PENALTY = {
  ERROR: 12,
  WARN: 4,
  OPPORTUNITY: 1,
};

function isActiveStatus(status) {
  return status === 'live' || status === 'needs_fix' || status === 'in_progress';
}

function hasFilterMatch(filters = [], regex) {
  return filters.some((f) => regex.test(String(f)));
}

function isAbandonmentFlow(flow) {
  const bp = flow.blueprint_id || flow.id || '';
  const ev = `${flow.name || ''} ${flow.trigger?.event || ''}`.toLowerCase();
  return (
    ['NB-04', 'NB-05', 'NB-07', 'NB-08', 'PROD-01', 'PROD-02', 'PROD-03'].includes(bp) ||
    /(site abandon|browse abandon|viewed product|added to cart|cart abandon|checkout started|abandon.*checkout)/i.test(ev)
  );
}

function getAbandonmentTier(flow) {
  const bp = flow.blueprint_id || flow.id || '';
  const ev = `${flow.trigger?.event || ''} ${flow.name || ''}`.toLowerCase();
  if (bp === 'NB-08' || bp === 'PROD-01' || /checkout started|abandon.*checkout/.test(ev)) return 'checkout';
  if (bp === 'NB-07' || bp === 'PROD-03' || /added to cart|cart abandon/.test(ev)) return 'cart';
  if (bp === 'NB-05' || bp === 'PROD-02' || /viewed product|browse abandon/.test(ev)) return 'browse';
  if (bp === 'NB-04' || /active on site|site abandon/.test(ev)) return 'site';
  return null;
}

function detectPixelProvider(flow) {
  const explicit = flow.trigger?.pixel_source;
  if (explicit && explicit.toLowerCase() !== 'native' && explicit.toLowerCase() !== 'shopify') {
    return explicit;
  }
  const text = `${flow.name || ''} ${flow.trigger?.event || ''}`.toLowerCase();
  for (const p of PIXEL_PROVIDERS) {
    if (text.includes(p)) return p;
  }
  return null;
}

function estimateMonthlyRisk(severity, dna, fallbackMultiplier = 0.01) {
  const monthlyRev = Number(dna?.economics?.monthly_revenue || 100000);
  if (severity === 'ERROR') return Math.round(monthlyRev * fallbackMultiplier);
  if (severity === 'WARN') return Math.round(monthlyRev * (fallbackMultiplier * 0.6));
  return Math.round(monthlyRev * (fallbackMultiplier * 0.4));
}

export function lintJourney(journey, dna = null) {
  const storeDna = dna || loadDefaultStoreDna();
  const exceptions = Array.isArray(storeDna.exceptions) ? storeDna.exceptions : [];
  const findings = [];
  const suppressed = [];

  const flows = Array.isArray(journey.flows) ? journey.flows : [];
  const modules = Array.isArray(journey.modules) ? journey.modules : [];
  const edges = Array.isArray(journey.edges) ? journey.edges : [];
  const flowById = new Map(flows.map((f) => [f.id, f]));
  const activeFlows = flows.filter((f) => isActiveStatus(f.status));

  function addFinding(finding) {
    const matchedException = exceptions.find(
      (ex) =>
        ex.rule_id === finding.rule_id &&
        (!ex.flow_id || ex.flow_id === finding.flow_id)
    );
    if (matchedException) {
      suppressed.push({ ...finding, exception: matchedException });
      return;
    }
    findings.push(finding);
  }

  // Track abandonment flows by tier for ERR-01 & ERR-09
  const activeAbandonByTier = {
    checkout: [],
    cart: [],
    browse: [],
    site: [],
  };
  for (const flow of activeFlows) {
    const tier = getAbandonmentTier(flow);
    if (tier) activeAbandonByTier[tier].push(flow);
  }

  // --- ERR-01: Abandonment Inverse Mutual-Exclusion Ladder ---
  const hasCheckout = activeAbandonByTier.checkout.length > 0;
  const hasCart = activeAbandonByTier.cart.length > 0;
  const hasBrowse = activeAbandonByTier.browse.length > 0;

  for (const flow of activeAbandonByTier.cart) {
    if (hasCheckout && !hasFilterMatch(flow.flow_filters, /checkout started\s*==\s*0/i)) {
      addFinding({
        rule_id: 'ERR-01',
        severity: 'ERROR',
        flow_id: flow.id,
        flow_name: flow.name,
        message: 'Added to Cart flow is missing continuous "Checkout Started == 0 since_starting_flow" exclusion filter.',
        fix: 'Add "Checkout Started == 0 since_starting_flow" to flow_filters so checkout starters do not receive duplicate Cart + Checkout recovery.',
        revenue_at_risk_monthly: estimateMonthlyRisk('ERROR', storeDna, 0.015),
      });
    }
  }
  for (const flow of activeAbandonByTier.browse) {
    const missing = [];
    if (hasCheckout && !hasFilterMatch(flow.flow_filters, /checkout started\s*==\s*0/i)) missing.push('Checkout Started == 0');
    if (hasCart && !hasFilterMatch(flow.flow_filters, /added to cart\s*==\s*0/i)) missing.push('Added to Cart == 0');
    if (missing.length > 0) {
      addFinding({
        rule_id: 'ERR-01',
        severity: 'ERROR',
        flow_id: flow.id,
        flow_name: flow.name,
        message: `Browse Abandonment flow is missing inverse exclusion filter(s): ${missing.join(', ')}.`,
        fix: `Add ${missing.map((m) => `"${m} since_starting_flow"`).join(' and ')} to flow_filters.`,
        revenue_at_risk_monthly: estimateMonthlyRisk('ERROR', storeDna, 0.012),
      });
    }
  }
  for (const flow of activeAbandonByTier.site) {
    const missing = [];
    if (hasCheckout && !hasFilterMatch(flow.flow_filters, /checkout started\s*==\s*0/i)) missing.push('Checkout Started == 0');
    if (hasCart && !hasFilterMatch(flow.flow_filters, /added to cart\s*==\s*0/i)) missing.push('Added to Cart == 0');
    if (hasBrowse && !hasFilterMatch(flow.flow_filters, /viewed product\s*==\s*0/i)) missing.push('Viewed Product == 0');
    if (missing.length > 0) {
      addFinding({
        rule_id: 'ERR-01',
        severity: 'ERROR',
        flow_id: flow.id,
        flow_name: flow.name,
        message: `Site Abandonment flow is missing inverse exclusion filter(s): ${missing.join(', ')}.`,
        fix: `Add ${missing.map((m) => `"${m} since_starting_flow"`).join(', ')} to flow_filters.`,
        revenue_at_risk_monthly: estimateMonthlyRisk('ERROR', storeDna, 0.008),
      });
    }
  }

  // --- Per-Flow Checks ---
  const regions = storeDna.compliance?.regions || ['US'];
  const isUS = regions.includes('US') || regions.includes('GLOBAL');
  const isGDPR = Boolean(storeDna.compliance?.gdpr_strict) || regions.includes('EU') || regions.includes('UK');

  for (const flow of flows) {
    const active = isActiveStatus(flow.status);
    const steps = Array.isArray(flow.steps) ? flow.steps : [];
    const flowFilters = Array.isArray(flow.flow_filters) ? flow.flow_filters : [];
    const triggerFilters = Array.isArray(flow.trigger_filters) ? flow.trigger_filters : [];
    const bp = flow.blueprint_id || flow.id;

    // --- ERR-05 (Part A): Stage validity & Trigger <-> Dynamic Event Variable Compatibility ---
    if (!VALID_STAGES.includes(flow.stage) && flow.stage !== 'modules') {
      addFinding({
        rule_id: 'ERR-05',
        severity: 'ERROR',
        flow_id: flow.id,
        flow_name: flow.name,
        message: `Flow references invalid lifecycle stage "${flow.stage}".`,
        fix: `Assign stage to one of: ${VALID_STAGES.join(', ')}.`,
        revenue_at_risk_monthly: 0,
      });
    }
    const triggerEvent = String(flow.trigger?.event || '').toLowerCase();
    for (const step of steps) {
      const vars = Array.isArray(step.dynamic_vars) ? step.dynamic_vars : [];
      const usesCheckoutVar = vars.some((v) => /checkout_url|event\.items/i.test(v));
      if (usesCheckoutVar && !/checkout|order|cart/i.test(triggerEvent)) {
        addFinding({
          rule_id: 'ERR-05',
          severity: 'ERROR',
          flow_id: flow.id,
          flow_name: flow.name,
          message: `Step uses checkout/cart dynamic variables (${vars.join(', ')}) on incompatible trigger "${flow.trigger?.event}".`,
          fix: 'Remove event-specific checkout variables from list/segment-triggered flows or switch the trigger to Checkout Started.',
          revenue_at_risk_monthly: estimateMonthlyRisk('ERROR', storeDna, 0.01),
        });
      }
    }

    if (!active) {
      // Still check WARN-17 on draft replacement or recently disabled flows!
      if (flow.audit_meta?.draft_age_days > 30 && flow.audit_meta?.replaces_flow_id) {
        addFinding({
          rule_id: 'WARN-17',
          severity: 'WARN',
          flow_id: flow.id,
          flow_name: flow.name,
          message: `Stale replacement draft has sat unpublished for ${flow.audit_meta.draft_age_days} days (intended to replace ${flow.audit_meta.replaces_flow_id}).`,
          fix: 'Complete QA and publish the replacement flow or archive the stale draft.',
          revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.012),
        });
      }
      if (
        (flow.audit_meta?.recently_disabled_days > 0) ||
        (flow.transactional && (flow.status === 'pending' || flow.audit_meta?.klaviyo_status === 'draft'))
      ) {
        addFinding({
          rule_id: 'WARN-17',
          severity: 'WARN',
          flow_id: flow.id,
          flow_name: flow.name,
          message: `Core or transactional flow "${flow.name}" is disabled or stuck in draft.`,
          fix: 'Verify ownership immediately and restore the flow to Live if no external app handles it.',
          revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.02),
        });
      }
      continue;
    }

    // --- ERR-02: Missing Placed Order == 0 continuous exit filter ---
    const requiresOrderExit =
      isAbandonmentFlow(flow) ||
      ['NB-01', 'NB-02', 'NB-03', 'NB-06', 'NB-09', 'NB-11', 'FTB-03', 'FTB-05', 'FTB-06', 'REP-02', 'HYG-02'].includes(bp);
    if (
      requiresOrderExit &&
      !hasFilterMatch(flowFilters, /placed order\s*==\s*0/i)
    ) {
      addFinding({
        rule_id: 'ERR-02',
        severity: 'ERROR',
        flow_id: flow.id,
        flow_name: flow.name,
        message: 'Conversion/recovery flow is missing a continuous "Placed Order == 0 since_starting_flow" exit filter.',
        fix: 'Add "Placed Order == 0 since_starting_flow" to flow_filters so buyers exit immediately after purchasing.',
        revenue_at_risk_monthly: estimateMonthlyRisk('ERROR', storeDna, 0.015),
      });
    }

    // --- ERR-03: Ungated SMS or missing quiet hours ---
    const smsSteps = steps.filter((s) => s.channel === 'sms');
    for (const step of smsSteps) {
      if (!step.consent_gated || (storeDna.compliance?.sms_quiet_hours && step.quiet_hours === false)) {
        addFinding({
          rule_id: 'ERR-03',
          severity: 'ERROR',
          flow_id: flow.id,
          flow_name: flow.name,
          message: 'SMS step is missing explicit SMS marketing consent gating or quiet-hours enforcement.',
          fix: 'Place SMS steps behind an SMS Consent conditional split and enable quiet hours (8pm-9am recipient local time).',
          revenue_at_risk_monthly: estimateMonthlyRisk('ERROR', storeDna, 0.01),
        });
        break;
      }
    }

    // --- ERR-04: Smart Sending ON in transactional flow ---
    if (flow.transactional && (flow.smart_sending === true || steps.some((s) => s.smart_sending === true))) {
      addFinding({
        rule_id: 'ERR-04',
        severity: 'ERROR',
        flow_id: flow.id,
        flow_name: flow.name,
        message: 'Transactional flow has Smart Sending enabled, which can silently suppress receipts, shipping alerts, or dunning.',
        fix: 'Disable Smart Sending (smart_sending: false) on the flow and all transactional steps.',
        revenue_at_risk_monthly: estimateMonthlyRisk('ERROR', storeDna, 0.02),
      });
    }

    // --- ERR-06: Exit guard misplaced in entry-only trigger_filters ---
    const misplacedExit = triggerFilters.find((tf) =>
      /(since_starting_flow|placed order\s*==\s*0|checkout started\s*==\s*0|added to cart\s*==\s*0)/i.test(String(tf))
    );
    if (misplacedExit) {
      addFinding({
        rule_id: 'ERR-06',
        severity: 'ERROR',
        flow_id: flow.id,
        flow_name: flow.name,
        message: `Exit guard "${misplacedExit}" is placed in entry-only trigger_filters instead of continuous flow_filters.`,
        fix: 'Move exit conditions into flow_filters so they re-evaluate before every delayed step.',
        revenue_at_risk_monthly: estimateMonthlyRisk('ERROR', storeDna, 0.012),
      });
    }

    // --- ERR-07: Unbounded behavioral re-entry loop ---
    const isBehavioral = flow.trigger?.type === 'metric' && !flow.transactional && !/placed order|fulfilled order|delivered/i.test(triggerEvent);
    if (
      isBehavioral &&
      !(flow.cooldown_days > 0 || hasFilterMatch(flowFilters, /has not been in flow/i))
    ) {
      addFinding({
        rule_id: 'ERR-07',
        severity: 'ERROR',
        flow_id: flow.id,
        flow_name: flow.name,
        message: 'Behavioral metric-triggered flow lacks a re-entry cooldown filter, risking repetitive inbox fatigue.',
        fix: 'Add a cooldown_days >= 14 ("Has not been in flow in last 14-30 days") filter.',
        revenue_at_risk_monthly: estimateMonthlyRisk('ERROR', storeDna, 0.01),
      });
    }

    // --- ERR-08: Coupon expiry shorter than remaining flow duration ---
    if (
      flow.coupon?.enabled &&
      flow.coupon.expiry_days > 0 &&
      flow.total_duration_days > 0 &&
      flow.coupon.expiry_days < flow.total_duration_days
    ) {
      addFinding({
        rule_id: 'ERR-08',
        severity: 'ERROR',
        flow_id: flow.id,
        flow_name: flow.name,
        message: `Coupon expires in ${flow.coupon.expiry_days}d, which is shorter than the ${flow.total_duration_days}d flow duration.`,
        fix: `Extend coupon expiry_days to at least ${flow.total_duration_days} days or shorten the reminder cadence.`,
        revenue_at_risk_monthly: estimateMonthlyRisk('ERROR', storeDna, 0.012),
      });
    }

    // --- ERR-10: US CTIA Carrier Violation (>1 SMS or SMS after 48h in Abandonment) ---
    if (isUS && isAbandonmentFlow(flow) && smsSteps.length > 0) {
      const overCount = smsSteps.length > 1;
      const overWindow = smsSteps.some((s) => Number(s.delay_hours || 0) > 48);
      if (overCount || overWindow) {
        addFinding({
          rule_id: 'ERR-10',
          severity: 'ERROR',
          flow_id: flow.id,
          flow_name: flow.name,
          message: `US CTIA violation on abandonment flow: ${overCount ? `${smsSteps.length} SMS steps (max 1)` : 'SMS scheduled past 48h window'}.`,
          fix: 'Limit US abandonment flows to at most 1 SMS sent within 48 hours of the abandonment event.',
          revenue_at_risk_monthly: estimateMonthlyRisk('ERROR', storeDna, 0.018),
        });
      }
    }

    // --- ERR-11: GDPR Non-US Behavioral Opt-In Gate ---
    if (
      isGDPR &&
      isAbandonmentFlow(flow) &&
      !hasFilterMatch(flowFilters, /subscribed to email marketing|consent|opt[- ]?in/i)
    ) {
      addFinding({
        rule_id: 'ERR-11',
        severity: 'ERROR',
        flow_id: flow.id,
        flow_name: flow.name,
        message: 'GDPR compliance gap: behavioral abandonment flow lacks an explicit "Subscribed to Email Marketing" filter for EU/UK regions.',
        fix: 'Add "Subscribed to Email Marketing" to flow_filters on all behavioral recovery flows serving EU/UK.',
        revenue_at_risk_monthly: estimateMonthlyRisk('ERROR', storeDna, 0.015),
      });
    }

    // --- WARN-01: Smart Sending misalignment ---
    const isUrgentFirstStep = ['NB-01', 'NB-08', 'PROD-01', 'OPS-02'].includes(bp);
    if (isUrgentFirstStep && steps[0]?.smart_sending === true) {
      addFinding({
        rule_id: 'WARN-01',
        severity: 'WARN',
        flow_id: flow.id,
        flow_name: flow.name,
        message: 'Smart Sending is ON for high-intent Email #1 (Welcome / Checkout / Back-in-Stock), suppressing immediate intent sends.',
        fix: 'Turn Smart Sending OFF on step #1 while keeping it ON for follow-up nurture reminders.',
        revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.012),
      });
    } else if (
      !flow.transactional &&
      ['NB-05', 'REP-02', 'HYG-02', 'HYG-03'].includes(bp) &&
      flow.smart_sending === false
    ) {
      addFinding({
        rule_id: 'WARN-01',
        severity: 'WARN',
        flow_id: flow.id,
        flow_name: flow.name,
        message: 'Smart Sending is OFF on a non-urgent nurture/browse/winback flow, increasing double-send fatigue alongside campaigns.',
        fix: 'Enable Smart Sending (smart_sending: true) on non-urgent lifecycle nurture flows.',
        revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.005),
      });
    }

    // --- WARN-02: Missing 1x vs. Repeat Buyer split ---
    if (['NB-08', 'FTB-01', 'HYG-02'].includes(bp)) {
      const hasBuyerSplit = (flow.splits || []).some((sp) =>
        /buyer|order|1x|repeat/i.test(`${sp.kind || ''} ${(sp.branches || []).join(' ')}`)
      );
      if (!hasBuyerSplit) {
        addFinding({
          rule_id: 'WARN-02',
          severity: 'WARN',
          flow_id: flow.id,
          flow_name: flow.name,
          message: 'Core revenue flow lacks a First-Time (0x/1x) vs. Repeat Buyer conditional split.',
          fix: 'Split non-buyers/1x buyers from repeat buyers so repeat customers do not receive first-order intro copy or margin-eroding discounts.',
          revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.01),
        });
      }
    }

    // --- WARN-03: Apple MPP-unsafe Sunset ---
    if (bp === 'HYG-03' && flow.audit_meta?.has_mpp_safe_sunset === false) {
      addFinding({
        rule_id: 'WARN-03',
        severity: 'WARN',
        flow_id: flow.id,
        flow_name: flow.name,
        message: 'Sunset flow relies on raw Email Opens without excluding Apple Mail Privacy Protection (MPP) bot opens.',
        fix: 'Update sunset entry criteria to require Clicked == 0, Placed Order == 0, Active on Site == 0, and Non-MPP Opens == 0.',
        revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.008),
      });
    }

    // --- WARN-04: Store-DNA timing physics drift ---
    const reorderDays = Number(storeDna.economics?.reorder_interval_days || 45);
    if (bp === 'REP-02' && steps.length > 0) {
      const firstDelayDays = Number(steps[0].delay_hours || 0) / 24;
      if (firstDelayDays > reorderDays * 1.35 || (firstDelayDays > 0 && firstDelayDays < reorderDays * 0.35)) {
        addFinding({
          rule_id: 'WARN-04',
          severity: 'WARN',
          flow_id: flow.id,
          flow_name: flow.name,
          message: `Replenishment delay (${Math.round(firstDelayDays)}d) drifts outside Store DNA reorder cadence (${reorderDays}d).`,
          fix: `Anchor replenishment trigger delay near ~${Math.round(reorderDays * 0.78)} days (0.75-0.85x reorder_interval_days).`,
          revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.012),
        });
      }
    }
    if (bp === 'HYG-02' && steps.length > 0) {
      const firstDelayDays = Number(steps[0].delay_hours || 0) / 24;
      if (firstDelayDays > 0 && (firstDelayDays < reorderDays * 1.1 || firstDelayDays > reorderDays * 3.2)) {
        addFinding({
          rule_id: 'WARN-04',
          severity: 'WARN',
          flow_id: flow.id,
          flow_name: flow.name,
          message: `Winback delay (${Math.round(firstDelayDays)}d) is misaligned with Store DNA reorder interval (${reorderDays}d).`,
          fix: `Start winback around ${Math.round(reorderDays * 1.8)} days (~1.6-2.2x reorder_interval_days).`,
          revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.01),
        });
      }
    }

    // --- WARN-06: Discount posture conflict or static coupon leak ---
    if (flow.coupon?.enabled) {
      if (storeDna.economics?.discount_posture === 'none') {
        addFinding({
          rule_id: 'WARN-06',
          severity: 'WARN',
          flow_id: flow.id,
          flow_name: flow.name,
          message: 'Flow offers a discount coupon even though Store DNA discount_posture is set to "none".',
          fix: 'Swap discount incentive for value-add perk (GWP, free shipping, guarantee, or consultation) or update discount_posture.',
          revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.008),
        });
      } else if (flow.coupon.type === 'static') {
        addFinding({
          rule_id: 'WARN-06',
          severity: 'WARN',
          flow_id: flow.id,
          flow_name: flow.name,
          message: 'Flow uses a static coupon code that leaks onto Honey/Capital One Shopping extensions and erodes margin.',
          fix: 'Replace static code with unique single-use dynamic Klaviyo coupons.',
          revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.012),
        });
      }
    }

    // --- WARN-07: Misaligned VIP threshold ---
    if (
      bp === 'VIP-01' &&
      flow.audit_meta?.vip_min_orders !== undefined &&
      storeDna.economics?.vip_threshold?.min_orders !== undefined &&
      Number(flow.audit_meta.vip_min_orders) !== Number(storeDna.economics.vip_threshold.min_orders)
    ) {
      addFinding({
        rule_id: 'WARN-07',
        severity: 'WARN',
        flow_id: flow.id,
        flow_name: flow.name,
        message: `VIP Welcome triggers at ${flow.audit_meta.vip_min_orders}+ orders, conflicting with Store DNA VIP threshold (${storeDna.economics.vip_threshold.min_orders}+ orders).`,
        fix: `Align VIP segment and VIP-01 trigger to ${storeDna.economics.vip_threshold.min_orders}+ orders or $${storeDna.economics.vip_threshold.min_ltv}+ LTV.`,
        revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.005),
      });
    }

    // --- WARN-08: Missing open-ticket / refund suppression ---
    const helpdeskActive = Boolean(storeDna.stack?.chat_helpdesk?.enabled || storeDna.stack?.returns_exchanges?.enabled);
    if (helpdeskActive && ['FTB-04', 'FTB-05', 'VIP-03'].includes(bp)) {
      const hasSuppression =
        flow.audit_meta?.has_ticket_suppression === true ||
        hasFilterMatch(flowFilters, /ticket|gorgias|zendesk|refund/i);
      if (!hasSuppression) {
        addFinding({
          rule_id: 'WARN-08',
          severity: 'WARN',
          flow_id: flow.id,
          flow_name: flow.name,
          message: 'Review/Cross-Sell/Referral flow does not suppress customers with open support tickets or active returns.',
          fix: 'Add "Open Support Ticket == 0" and "Refunded Order == 0 since_starting_flow" to flow_filters.',
          revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.006),
        });
      }
    }

    // --- WARN-09: Active Profile Billing Leak ---
    if (bp === 'HYG-03') {
      const hasAutoSuppress =
        flow.audit_meta?.has_auto_suppression === true ||
        steps.some((s) => s.auto_suppress === true || s.channel === 'suppress');
      if (!hasAutoSuppress) {
        addFinding({
          rule_id: 'WARN-09',
          severity: 'WARN',
          flow_id: flow.id,
          flow_name: flow.name,
          message: 'Sunset flow does not end with automated profile suppression, causing ongoing Active Profile Billing waste.',
          fix: 'Add an automated Profile Suppression step at the end of the Sunset sequence.',
          revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.007),
        });
      }
    }

    // --- WARN-10: Escalating Hail Mary / Discount Stacking ---
    if (['NB-11', 'NB-08'].includes(bp) && flow.coupon?.enabled && Number(flow.coupon.discount_pct || 0) > 25) {
      addFinding({
        rule_id: 'WARN-10',
        severity: 'WARN',
        flow_id: flow.id,
        flow_name: flow.name,
        message: `Discount (${flow.coupon.discount_pct}%) exceeds margin-safe non-buyer guardrail (<=25%), training shoppers to abandon for bigger coupons.`,
        fix: 'Cap automated non-buyer recovery discounts at <=20-25% or switch to tiered spend/GWP perks.',
        revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.01),
      });
    }

    // --- WARN-11: SMS-Only Split Leak & Reverse SMS-Only Abandonment Leak ---
    const brokenSmsSplit = (flow.splits || []).find(
      (sp) => /sms|channel/i.test(String(sp.kind || '')) && sp.email_fallback === false
    );
    const reverseSmsOnlyAbandon =
      isAbandonmentFlow(flow) &&
      flow.channels.includes('sms') &&
      !flow.channels.includes('email') &&
      !steps.some((s) => s.channel === 'email');
    if (brokenSmsSplit || reverseSmsOnlyAbandon) {
      addFinding({
        rule_id: 'WARN-11',
        severity: 'WARN',
        flow_id: flow.id,
        flow_name: flow.name,
        message: brokenSmsSplit
          ? 'SMS conditional split drops non-SMS subscribers without an Email fallback branch.'
          : 'Abandonment flow sends SMS only with no Email recovery counterpart, leaking non-SMS checkout revenue.',
        fix: 'Ensure every SMS split routes non-SMS profiles to an Email fallback branch and every abandonment flow covers Email.',
        revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.015),
      });
    }

    // --- WARN-12: SMS Cadence / Ratio Spike ---
    if (smsSteps.length >= 2) {
      const sortedHours = smsSteps.map((s) => Number(s.delay_hours || 0)).sort((a, b) => a - b);
      let burstWithin48h = false;
      for (let i = 0; i < sortedHours.length - 2; i += 1) {
        if (sortedHours[i + 2] - sortedHours[i] <= 48) burstWithin48h = true;
      }
      const emailCount = steps.filter((s) => s.channel === 'email').length;
      const ratioSpike = emailCount >= 2 && smsSteps.length / emailCount > 0.6 && !flow.transactional;
      if (burstWithin48h || ratioSpike) {
        addFinding({
          rule_id: 'WARN-12',
          severity: 'WARN',
          flow_id: flow.id,
          flow_name: flow.name,
          message: 'High SMS density (>2 texts in 48h or SMS:Email ratio > 2:5) risks elevated STOP rates and carrier spend waste.',
          fix: 'Reserve SMS for high-urgency moments and space SMS touchpoints at least 48h apart.',
          revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.008),
        });
      }
    }

    // --- WARN-13: Zero-Party Split Missing Catch-All or >4 Custom Branches ---
    for (const sp of flow.splits || []) {
      if (/zero_party|quiz|concern|category|cancel_reason/i.test(String(sp.kind || ''))) {
        const customCount = (sp.branches || []).filter((b) => !/catch[- ]?all|default|other/i.test(b)).length;
        if (sp.has_catch_all === false || customCount > 4) {
          addFinding({
            rule_id: 'WARN-13',
            severity: 'WARN',
            flow_id: flow.id,
            flow_name: flow.name,
            message:
              sp.has_catch_all === false
                ? `Zero-party split "${sp.kind}" is missing a Catch-All / Default branch.`
                : `Zero-party split "${sp.kind}" has ${customCount} custom branches (>4), creating fragile maintenance overhead.`,
            fix: 'Consolidate into <=4 core paths and always keep a Catch-All fallback path.',
            revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.006),
          });
        }
      }
    }

    // --- WARN-14: Expected Next Order <500 Orders / Non-Merch SKU Feed Leak / Retired Legacy Checkout ---
    const totalOrdersAllTime = Number(storeDna.economics?.total_orders_all_time ?? 10000);
    if (bp === 'HYG-01' && totalOrdersAllTime < 500) {
      addFinding({
        rule_id: 'WARN-14',
        severity: 'WARN',
        flow_id: flow.id,
        flow_name: flow.name,
        message: `Expected Next Order predictive flow requires >=500 historical orders (store currently has ${totalOrdersAllTime}).`,
        fix: 'Use deterministic timed Replenishment (REP-02) anchored to reorder_interval_days until order volume exceeds 500.',
        revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.005),
      });
    }
    if (flow.audit_meta?.uses_dynamic_feed && flow.audit_meta?.excludes_non_merch_skus === false) {
      addFinding({
        rule_id: 'WARN-14',
        severity: 'WARN',
        flow_id: flow.id,
        flow_name: flow.name,
        message: 'Dynamic product feed does not exclude non-merchandise SKUs (shipping protection, gift wrap, warranties).',
        fix: 'Exclude Package Protection / Route / Navidium / Gift Wrap collections from dynamic product feeds.',
        revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.007),
      });
    }
    const legacyHit = RETIRED_LEGACY_TOOLS.find((t) =>
      `${flow.name || ''} ${flow.audit_meta?.retired_legacy_tool || ''}`.toLowerCase().includes(t)
    );
    if (legacyHit) {
      addFinding({
        rule_id: 'WARN-14',
        severity: 'WARN',
        flow_id: flow.id,
        flow_name: flow.name,
        message: `Flow depends on retired/legacy checkout or dunning tool "${legacyHit}".`,
        fix: 'Migrate trigger to native Shopify Checkout Extensibility or modern subscription/dunning events.',
        revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.009),
      });
    }

    // --- WARN-15: Capture-Rate / Entry-Leak Anomaly ---
    if (flow.metrics?.raw_metric_events_30d > 100 && flow.metrics?.recipients_30d !== undefined) {
      const captureRatio = flow.metrics.recipients_30d / flow.metrics.raw_metric_events_30d;
      if (captureRatio < 0.5) {
        const leakPct = Math.round((1 - captureRatio) * 100);
        addFinding({
          rule_id: 'WARN-15',
          severity: 'WARN',
          flow_id: flow.id,
          flow_name: flow.name,
          message: `Severe entry capture leak (${leakPct}% missed): ${flow.metrics.recipients_30d.toLocaleString()} recipients vs. ${flow.metrics.raw_metric_events_30d.toLocaleString()} raw monthly trigger events.`,
          fix: 'Audit flow filters, double opt-in drop-off, cookie/identification scripts, and checkout consent gates.',
          revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.03),
        });
      }
    }

    // --- WARN-16: Volume-Cliff / Broken-Script Detector & Bounce/Unsub Spike ---
    if (
      flow.metrics?.prev_3m_avg_recipients >= 200 &&
      flow.metrics?.recipients_30d !== undefined &&
      flow.metrics.recipients_30d < flow.metrics.prev_3m_avg_recipients * 0.4
    ) {
      const dropPct = Math.round((1 - flow.metrics.recipients_30d / flow.metrics.prev_3m_avg_recipients) * 100);
      addFinding({
        rule_id: 'WARN-16',
        severity: 'WARN',
        flow_id: flow.id,
        flow_name: flow.name,
        message: `Volume cliff detected (-${dropPct}% MoM: ${flow.metrics.recipients_30d} vs. ${flow.metrics.prev_3m_avg_recipients}/mo trailing avg) — likely broken storefront script or form.`,
        fix: 'Inspect site tracking snippet (Viewed Product / ATC / Back in Stock) and integration webhook health immediately.',
        revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.025),
      });
    }
    if ((flow.metrics?.bounce_rate_pct || 0) > 1.5 || (flow.metrics?.unsub_rate_pct || 0) > 1.2) {
      addFinding({
        rule_id: 'WARN-16',
        severity: 'WARN',
        flow_id: flow.id,
        flow_name: flow.name,
        message: `Deliverability alert: bounce (${flow.metrics.bounce_rate_pct || 0}%) or unsub (${flow.metrics.unsub_rate_pct || 0}%) exceeds safe thresholds.`,
        fix: 'Add bot/typo capture validation on forms, review Email #1 targeting, and tighten segment exclusions.',
        revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.015),
      });
    }
  }

  // --- ERR-04 on Modules ---
  for (const mod of modules) {
    if (isActiveStatus(mod.status) && mod.transactional && mod.smart_sending === true) {
      addFinding({
        rule_id: 'ERR-04',
        severity: 'ERROR',
        flow_id: mod.id,
        flow_name: mod.name,
        message: 'Transactional module has Smart Sending enabled.',
        fix: 'Set smart_sending: false on all transactional purchase and shipping notifications.',
        revenue_at_risk_monthly: estimateMonthlyRisk('ERROR', storeDna, 0.015),
      });
    }
  }

  // --- ERR-05 (Part B): Broken Edge References ---
  for (const edge of edges) {
    if (!flowById.has(edge.from) || !flowById.has(edge.to)) {
      addFinding({
        rule_id: 'ERR-05',
        severity: 'ERROR',
        flow_id: edge.from,
        flow_name: `${edge.from} -> ${edge.to}`,
        message: `Edge references missing flow node (${!flowById.has(edge.from) ? edge.from : edge.to}).`,
        fix: 'Remove dangling edge or restore the missing flow ID.',
        revenue_at_risk_monthly: 0,
      });
    }
  }

  // --- ERR-09: Identity / Server-Side Pixel Duplicate Collision ---
  for (const [tier, tierFlows] of Object.entries(activeAbandonByTier)) {
    if (tierFlows.length < 2) continue;
    const pixelFlows = tierFlows.filter((f) => detectPixelProvider(f) !== null);
    const nativeFlows = tierFlows.filter((f) => detectPixelProvider(f) === null);
    if (pixelFlows.length > 0 && nativeFlows.length > 0) {
      for (const pf of pixelFlows) {
        const provider = detectPixelProvider(pf);
        const mutuallyExcluded = hasFilterMatch(
          pf.flow_filters,
          /(has not been in flow|received email from|native|exclude.*abandon)/i
        );
        if (!mutuallyExcluded) {
          addFinding({
            rule_id: 'ERR-09',
            severity: 'ERROR',
            flow_id: pf.id,
            flow_name: pf.name,
            message: `Duplicate ${tier} abandonment collision: server-side/identity pixel flow (${provider}) runs parallel to native ${tier} flow without mutual exclusion.`,
            fix: 'Add mutual-exclusion flow_filters ("Has not been in native abandonment flow in last 7 days") so shoppers never get double-emailed.',
            revenue_at_risk_monthly: estimateMonthlyRisk('ERROR', storeDna, 0.02),
          });
        }
      }
    }
  }

  // --- WARN-05: Orphaned Non-Buyer Dead-End ---
  const hasWelcome = activeFlows.some((f) => (f.blueprint_id || f.id) === 'NB-01');
  const hasDownstreamNonBuyer = flows.some(
    (f) => ['NB-11', 'HYG-03'].includes(f.blueprint_id || f.id) && isActiveStatus(f.status)
  );
  if (hasWelcome && !hasDownstreamNonBuyer) {
    addFinding({
      rule_id: 'WARN-05',
      severity: 'WARN',
      flow_id: 'NB-01',
      flow_name: 'Welcome Series',
      message: 'Non-buyer dead-end: subscribers who finish Welcome without buying have no active 30-day Hail Mary (NB-11) or Sunset (HYG-03) path.',
      fix: 'Add NB-11 (30-Day Hail Mary) and HYG-03 (MPP-Safe Sunset) to close the non-buyer lifecycle loop.',
      revenue_at_risk_monthly: estimateMonthlyRisk('WARN', storeDna, 0.01),
    });
  }

  // --- OPPORTUNITY Rules (6) ---
  const activeBlueprints = new Set(activeFlows.map((f) => f.blueprint_id || f.id));

  // OPP-01: Missing L1 P0 Core Revenue Flows
  const coreP0 = ['NB-01', 'NB-05', 'NB-07', 'NB-08', 'FTB-01', 'HYG-02'];
  const missingP0 = coreP0.filter((id) => !activeBlueprints.has(id));
  if (missingP0.length > 0 && storeDna.store?.vertical !== 'services-medspa-consultation') {
    addFinding({
      rule_id: 'OPP-01',
      severity: 'OPPORTUNITY',
      flow_id: missingP0[0],
      flow_name: `Missing Core Revenue Flow(s): ${missingP0.join(', ')}`,
      message: `${missingP0.length} foundational P0 lifecycle flow(s) are missing or unbuilt (${missingP0.join(', ')}).`,
      fix: `Prioritize launching ${missingP0.join(', ')} to capture baseline automated retention revenue.`,
      revenue_at_risk_monthly: estimateMonthlyRisk('OPPORTUNITY', storeDna, 0.025 * missingP0.length),
    });
  }

  // OPP-02: Missing Sunset on >= 5k list
  if ((storeDna.economics?.list_size || 0) >= 5000 && !activeBlueprints.has('HYG-03')) {
    addFinding({
      rule_id: 'OPP-02',
      severity: 'OPPORTUNITY',
      flow_id: 'HYG-03',
      flow_name: 'MPP-Safe Unengaged Sunset',
      message: `List has ${(storeDna.economics.list_size).toLocaleString()} profiles with no active Sunset + Auto-Suppression flow.`,
      fix: 'Launch HYG-03 (MPP-Safe Sunset) to boost inbox placement and cut wasted active-profile billing.',
      revenue_at_risk_monthly: estimateMonthlyRisk('OPPORTUNITY', storeDna, 0.01),
    });
  }

  // OPP-03: Idle Subscription Lifecycle Track
  if (storeDna.stack?.subscriptions?.enabled) {
    const coreSub = ['SUB-01', 'SUB-03', 'SUB-04', 'SUB-06'];
    const missingSub = coreSub.filter((id) => !activeBlueprints.has(id));
    if (missingSub.length > 0) {
      addFinding({
        rule_id: 'OPP-03',
        severity: 'OPPORTUNITY',
        flow_id: missingSub[0],
        flow_name: `Subscription Track Gap (${missingSub.join(', ')})`,
        message: `Subscriptions (${storeDna.stack.subscriptions.platform}) are enabled, but ${missingSub.join(', ')} are not active.`,
        fix: `Activate ${missingSub.join(', ')} to reduce involuntary payment churn and Month-1 cancellations.`,
        revenue_at_risk_monthly: estimateMonthlyRisk('OPPORTUNITY', storeDna, 0.02),
      });
    }
  }

  // OPP-04: Under-utilized Paid Retention Stack
  const stackChecks = [
    { key: 'direct_mail', modId: 'MOD-08', channel: 'direct_mail', label: 'Direct Mail' },
    { key: 'loyalty_referrals', modId: 'MOD-07', channel: 'loyalty_referrals', label: 'Loyalty & Referrals' },
    { key: 'reviews_ugc', modId: null, bpIds: ['FTB-04'], label: 'Reviews & UGC' },
    { key: 'returns_exchanges', modId: 'MOD-04', bpIds: ['OPS-05'], label: 'Returns & Exchanges' },
    { key: 'whatsapp', modId: null, channel: 'whatsapp', label: 'WhatsApp Marketing' },
    { key: 'mobile_push', modId: null, channel: 'mobile_push', label: 'Mobile Push / App' },
  ];
  const underUtilized = [];
  for (const sc of stackChecks) {
    if (!storeDna.stack?.[sc.key]?.enabled) continue;
    const modActive = sc.modId && modules.some((m) => m.id === sc.modId && isActiveStatus(m.status));
    const flowActive = activeFlows.some(
      (f) =>
        f.stack_channel === sc.key ||
        (sc.channel && f.channels.includes(sc.channel)) ||
        (sc.bpIds && sc.bpIds.includes(f.blueprint_id || f.id))
    );
    if (!modActive && !flowActive) {
      underUtilized.push(`${sc.label} (${storeDna.stack[sc.key].platform})`);
    }
  }
  if (underUtilized.length > 0) {
    addFinding({
      rule_id: 'OPP-04',
      severity: 'OPPORTUNITY',
      flow_id: 'STACK',
      flow_name: 'Under-Utilized Retention Tools',
      message: `Paid stack tool(s) enabled with zero active mapped touchpoints: ${underUtilized.join(', ')}.`,
      fix: 'Map active lifecycle triggers or plug-in modules for every paid retention platform.',
      revenue_at_risk_monthly: estimateMonthlyRisk('OPPORTUNITY', storeDna, 0.015),
    });
  }

  // OPP-05: Hero SKU >= 20% or Top LP >= 25% lacking Product-Specific path
  const heroSku = (storeDna.store?.best_sellers || []).find((s) => Number(s.revenue_share_pct || 0) >= 20);
  const hasProdFlow = activeFlows.some((f) => ['PROD-01', 'PROD-02', 'PROD-03', 'PROD-04'].includes(f.blueprint_id || f.id));
  if (heroSku && !hasProdFlow) {
    addFinding({
      rule_id: 'OPP-05',
      severity: 'OPPORTUNITY',
      flow_id: 'PROD-01',
      flow_name: `Hero SKU Path (${heroSku.name})`,
      message: `Hero SKU "${heroSku.name}" drives ${heroSku.revenue_share_pct}% of revenue but has no active product-specific checkout or onboarding flow.`,
      fix: 'Launch PROD-01 (Hero Checkout Abandon) and PROD-04 (Product-Specific Setup) tailored to the hero SKU.',
      revenue_at_risk_monthly: estimateMonthlyRisk('OPPORTUNITY', storeDna, 0.018),
    });
  }

  // OPP-06: Missing Replenishment / Back-in-Stock / Low-Inventory on Replenishable/Catalog Verticals
  const replenVertical = ['consumables-subscription', 'beauty-replenishable', 'hardware-refill-razor-blade'].includes(
    storeDna.store?.vertical
  );
  if (replenVertical && (!activeBlueprints.has('REP-02') || !activeBlueprints.has('OPS-02'))) {
    const missing = [!activeBlueprints.has('REP-02') ? 'REP-02 (Replenishment)' : null, !activeBlueprints.has('OPS-02') ? 'OPS-02 (Back in Stock)' : null].filter(Boolean);
    addFinding({
      rule_id: 'OPP-06',
      severity: 'OPPORTUNITY',
      flow_id: !activeBlueprints.has('REP-02') ? 'REP-02' : 'OPS-02',
      flow_name: missing.join(' & '),
      message: `Replenishable vertical is missing high-RPR retention trigger(s): ${missing.join(', ')}.`,
      fix: 'Activate timed replenishment anchored to Store DNA reorder_interval_days and Back-in-Stock restock alerts.',
      revenue_at_risk_monthly: estimateMonthlyRisk('OPPORTUNITY', storeDna, 0.02),
    });
  }

  // Score & Priority Rank (#1 - #N)
  const severityOrder = { ERROR: 0, WARN: 1, OPPORTUNITY: 2 };
  findings.sort((a, b) => {
    const sevDiff = severityOrder[a.severity] - severityOrder[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return (b.revenue_at_risk_monthly || 0) - (a.revenue_at_risk_monthly || 0);
  });

  const rankedFixes = findings.map((f, idx) => ({
    rank: idx + 1,
    ...f,
  }));

  const penalty = findings.reduce((acc, f) => acc + (SEVERITY_PENALTY[f.severity] || 0), 0);
  const score = Math.max(0, Math.min(100, 100 - penalty));
  const counts = {
    ERROR: findings.filter((f) => f.severity === 'ERROR').length,
    WARN: findings.filter((f) => f.severity === 'WARN').length,
    OPPORTUNITY: findings.filter((f) => f.severity === 'OPPORTUNITY').length,
    SUPPRESSED: suppressed.length,
  };
  const totalMonthlyAtRisk = findings.reduce((sum, f) => sum + (f.revenue_at_risk_monthly || 0), 0);

  return {
    schema_version: '1.0.0',
    store_name: journey.meta?.store_name || storeDna.store?.name || 'Store',
    health_score: score,
    passed: counts.ERROR === 0,
    counts,
    monthly_revenue_at_risk: totalMonthlyAtRisk,
    ranked_fixes: rankedFixes,
    suppressed,
  };
}

if (isMainModule(import.meta.url)) {
  const { flags, positional } = parseCliArgs(process.argv.slice(2));
  if (flags.help || positional.length === 0) {
    console.log('Usage: node lint-journey.mjs <journey.json> [--dna <store-dna.json>] [--json <lint-report.json>]');
    process.exit(flags.help ? 0 : 1);
  }
  const journey = loadJSON(positional[0]);
  const dna = flags.dna ? loadJSON(flags.dna) : loadDefaultStoreDna();
  const report = lintJourney(journey, dna);

  if (flags.json) {
    writeOutput(flags.json, report);
  }

  console.log(
    `Customer Journey Lint — ${report.store_name} | Health Score: ${report.health_score}/100 | Errors: ${report.counts.ERROR} | Warnings: ${report.counts.WARN} | Opportunities: ${report.counts.OPPORTUNITY} | Suppressed: ${report.counts.SUPPRESSED}`
  );
  for (const item of report.ranked_fixes) {
    const risk = item.revenue_at_risk_monthly ? ` (~$${item.revenue_at_risk_monthly.toLocaleString()}/mo)` : '';
    console.log(`  #${item.rank} [${item.severity} ${item.rule_id}] ${item.flow_id}: ${item.message}${risk}`);
  }
  if (!report.passed) {
    process.exit(1);
  }
}
