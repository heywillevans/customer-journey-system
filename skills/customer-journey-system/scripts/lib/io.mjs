import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const SKILL_DIR = path.resolve(__dirname, '..', '..');
export const REPO_ROOT = path.resolve(SKILL_DIR, '..', '..');

export const REQUIRED_STACK_CHANNELS = [
  'email',
  'sms',
  'whatsapp',
  'popups_quizzes',
  'chat_helpdesk',
  'direct_mail',
  'loyalty_referrals',
  'subscriptions',
  'transactional_shipping',
  'reviews_ugc',
  'returns_exchanges',
  'mobile_push',
];

export const VALID_STAGES = [
  '01_prospect',
  '02_non_buyer',
  '03_first_time_buyer',
  '04_repeat_buyer',
  '05_vip',
];

export const VALID_STATUSES = [
  'live',
  'needs_fix',
  'in_progress',
  'pending',
  'gap',
];

export function resolveInputPath(inputPath, cwd = process.cwd()) {
  if (!inputPath) return null;
  if (path.isAbsolute(inputPath)) return inputPath;
  const fromCwd = path.resolve(cwd, inputPath);
  if (fs.existsSync(fromCwd)) return fromCwd;
  const fromSkill = path.resolve(SKILL_DIR, inputPath);
  if (fs.existsSync(fromSkill)) return fromSkill;
  const fromRepo = path.resolve(REPO_ROOT, inputPath);
  if (fs.existsSync(fromRepo)) return fromRepo;
  return fromCwd;
}

export function loadJSON(filePath) {
  const resolved = resolveInputPath(filePath);
  if (!resolved || !fs.existsSync(resolved)) {
    throw new Error(`File not found: ${filePath}`);
  }
  const raw = fs.readFileSync(resolved, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`Invalid JSON in ${resolved}: ${err.message}`);
  }
}

export function writeOutput(filePath, content) {
  const resolved = path.isAbsolute(filePath)
    ? filePath
    : path.resolve(process.cwd(), filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2) + '\n';
  fs.writeFileSync(resolved, text, 'utf8');
  return resolved;
}

export function parseCliArgs(argv) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith('--')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positional.push(token);
    }
  }
  return { flags, positional };
}

/**
 * Safely evaluates Store DNA timing formulas without eval().
 * Supports: "immediate", numeric days ("30"), "days_to_first_purchase",
 * "reorder_days", and "reorder_days * 0.78" / "reorder_days + 14" / "reorder_days - 5".
 */
export function evaluateTimingFormula(formula, economics = {}) {
  const reorder = Number(economics.reorder_interval_days ?? 45);
  const firstPurchase = Number(economics.days_to_first_purchase ?? 10);

  if (formula === undefined || formula === null || formula === '' || formula === 'immediate') {
    return 0;
  }
  if (typeof formula === 'number' && Number.isFinite(formula)) {
    return Math.max(0, Math.round(formula));
  }
  const trimmed = String(formula).trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    return Math.max(0, Math.round(Number(trimmed)));
  }
  if (trimmed === 'days_to_first_purchase') {
    return Math.max(0, Math.round(firstPurchase));
  }
  if (trimmed === 'reorder_days') {
    return Math.max(0, Math.round(reorder));
  }

  const exprMatch = trimmed.match(/^(reorder_days|days_to_first_purchase)\s*([*+\-/])\s*(\d+(?:\.\d+)?)$/);
  if (exprMatch) {
    const base = exprMatch[1] === 'reorder_days' ? reorder : firstPurchase;
    const op = exprMatch[2];
    const operand = Number(exprMatch[3]);
    let value = base;
    if (op === '*') value = base * operand;
    else if (op === '/') value = operand === 0 ? base : base / operand;
    else if (op === '+') value = base + operand;
    else if (op === '-') value = base - operand;
    return Math.max(0, Math.round(value));
  }
  return 0;
}

export function validateStoreDna(dna) {
  const errors = [];
  if (!dna || typeof dna !== 'object') {
    return ['Store DNA must be a JSON object'];
  }
  if (dna.schema_version !== '1.0.0') {
    errors.push(`store-dna.schema_version must be "1.0.0" (got ${dna.schema_version})`);
  }
  if (!dna.store?.name || !dna.store?.slug || !dna.store?.vertical) {
    errors.push('store-dna.store requires name, slug, and vertical');
  }
  if (!dna.economics || typeof dna.economics.reorder_interval_days !== 'number' || dna.economics.reorder_interval_days <= 0) {
    errors.push('store-dna.economics.reorder_interval_days must be a positive number');
  }
  if (!dna.economics?.vip_threshold || typeof dna.economics.vip_threshold.min_orders !== 'number') {
    errors.push('store-dna.economics.vip_threshold.min_orders is required');
  }
  if (!dna.stack || typeof dna.stack !== 'object') {
    errors.push('store-dna.stack object is required');
  } else {
    for (const ch of REQUIRED_STACK_CHANNELS) {
      if (!dna.stack[ch] || typeof dna.stack[ch].enabled !== 'boolean' || typeof dna.stack[ch].platform !== 'string') {
        errors.push(`store-dna.stack.${ch} must have string platform and boolean enabled`);
      }
    }
  }
  if (!dna.compliance || !Array.isArray(dna.compliance.regions) || dna.compliance.regions.length === 0) {
    errors.push('store-dna.compliance.regions must be a non-empty array');
  }
  return errors;
}

export function validateJourney(journey) {
  const errors = [];
  if (!journey || typeof journey !== 'object') {
    return ['Journey must be a JSON object'];
  }
  if (journey.schema_version !== '1.0.0') {
    errors.push(`journey.schema_version must be "1.0.0" (got ${journey.schema_version})`);
  }
  if (!journey.meta?.store_name || !journey.meta?.store_slug) {
    errors.push('journey.meta requires store_name and store_slug');
  }
  if (!Array.isArray(journey.stages) || journey.stages.length !== 5) {
    errors.push('journey.stages must contain exactly 5 lifecycle stages');
  } else {
    for (const s of journey.stages) {
      if (!VALID_STAGES.includes(s.id)) {
        errors.push(`Invalid stage id: ${s.id}`);
      }
    }
  }
  if (!Array.isArray(journey.flows)) {
    errors.push('journey.flows must be an array');
  } else {
    const ids = new Set();
    for (const f of journey.flows) {
      if (!f.id || !f.name) errors.push(`Flow missing id or name`);
      if (ids.has(f.id)) errors.push(`Duplicate flow id: ${f.id}`);
      ids.add(f.id);
      if (!VALID_STAGES.includes(f.stage) && f.stage !== 'modules') {
        errors.push(`Flow ${f.id} has invalid stage: ${f.stage}`);
      }
      if (!VALID_STATUSES.includes(f.status)) {
        errors.push(`Flow ${f.id} has invalid status: ${f.status}`);
      }
      if (!f.trigger || !f.trigger.event) {
        errors.push(`Flow ${f.id} missing trigger.event`);
      }
    }
  }
  if (!Array.isArray(journey.edges)) {
    errors.push('journey.edges must be an array');
  }
  return errors;
}

export function isMainModule(metaUrl) {
  if (!process.argv[1]) return false;
  return path.resolve(fileURLToPath(metaUrl)) === path.resolve(process.argv[1]);
}
