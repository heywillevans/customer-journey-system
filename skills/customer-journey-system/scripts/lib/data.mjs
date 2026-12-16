import fs from 'node:fs';
import path from 'node:path';
import { SKILL_DIR, loadJSON } from './io.mjs';

export const DEFAULT_STAGES = [
  {
    id: '01_prospect',
    number: '01',
    label: 'Prospect',
    goal: 'Convert site traffic into subscribers',
  },
  {
    id: '02_non_buyer',
    number: '02',
    label: 'Non-buyer',
    goal: 'Convert the first purchase',
  },
  {
    id: '03_first_time_buyer',
    number: '03',
    label: 'First-time buyer',
    goal: 'Deliver a great first experience and earn order #2',
  },
  {
    id: '04_repeat_buyer',
    number: '04',
    label: 'Repeat buyer',
    goal: 'Build habit, retention, and higher LTV',
  },
  {
    id: '05_vip',
    number: '05',
    label: 'VIP',
    goal: 'Turn best customers into advocates',
  },
];

export const STATUS_STYLE = {
  live: {
    label: 'Live',
    bg: '#ECFDF3',
    border: '#15803D',
    text: '#14532D',
    whimsicalColor: 'green',
    whimsicalDeco: 'fill',
    excalidrawBg: '#dcfce7',
    excalidrawStroke: '#15803d',
    drawioFill: '#ECFDF3',
    drawioStroke: '#15803D',
    canvasColor: '4',
  },
  needs_fix: {
    label: 'Needs Fix',
    bg: '#FEF2F2',
    border: '#DC2626',
    text: '#7F1D1D',
    whimsicalColor: 'red',
    whimsicalDeco: 'fill',
    excalidrawBg: '#fee2e2',
    excalidrawStroke: '#dc2626',
    drawioFill: '#FEF2F2',
    drawioStroke: '#DC2626',
    canvasColor: '1',
  },
  in_progress: {
    label: 'In Progress',
    bg: '#EFF6FF',
    border: '#2563EB',
    text: '#1E3A8A',
    whimsicalColor: 'blue',
    whimsicalDeco: 'fill',
    excalidrawBg: '#dbeafe',
    excalidrawStroke: '#2563eb',
    drawioFill: '#EFF6FF',
    drawioStroke: '#2563EB',
    canvasColor: '5',
  },
  pending: {
    label: 'Pending',
    bg: '#FFFBEB',
    border: '#D97706',
    text: '#78350F',
    whimsicalColor: 'yellow',
    whimsicalDeco: 'fill',
    excalidrawBg: '#fef3c7',
    excalidrawStroke: '#d97706',
    drawioFill: '#FFFBEB',
    drawioStroke: '#D97706',
    canvasColor: '3',
  },
  gap: {
    label: 'Gap / LTV Opportunity',
    bg: '#F8FAFC',
    border: '#64748B',
    text: '#334155',
    whimsicalColor: 'silver',
    whimsicalDeco: 'dashes',
    excalidrawBg: '#f8fafc',
    excalidrawStroke: '#64748b',
    drawioFill: '#F8FAFC',
    drawioStroke: '#64748B',
    canvasColor: '0',
  },
};

export function loadBlueprints() {
  return loadJSON(path.join(SKILL_DIR, 'blueprints', 'manifest.json'));
}

export function loadModules() {
  return loadJSON(path.join(SKILL_DIR, 'modules', 'manifest.json'));
}

export function loadSegments() {
  return loadJSON(path.join(SKILL_DIR, 'segments', 'manifest.json'));
}

export function loadDefaultStoreDna() {
  return loadJSON(path.join(SKILL_DIR, 'templates', 'default-store-dna.json'));
}

export function listPresets() {
  const presetsDir = path.join(SKILL_DIR, 'presets');
  return fs
    .readdirSync(presetsDir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => loadJSON(path.join(presetsDir, f)));
}

export function loadPreset(presetId) {
  const filePath = path.join(SKILL_DIR, 'presets', `${presetId}.json`);
  if (!fs.existsSync(filePath)) {
    const available = listPresets().map((p) => p.id).join(', ');
    throw new Error(`Unknown preset "${presetId}". Available presets: ${available}`);
  }
  return loadJSON(filePath);
}

export function resolveStackPlatform(stackChannel, defaultPlatform, dna) {
  const entry = dna?.stack?.[stackChannel];
  if (entry && entry.enabled && entry.platform && entry.platform.toLowerCase() !== 'none') {
    return entry.platform;
  }
  return defaultPlatform || 'Klaviyo';
}
