#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  isMainModule,
  loadJSON,
  REPO_ROOT,
  SKILL_DIR,
  validateStoreDna,
} from './lib/io.mjs';
import {
  listPresets,
  loadBlueprints,
  loadDefaultStoreDna,
  loadModules,
  loadSegments,
} from './lib/data.mjs';
import { buildJourney } from './build-journey.mjs';
import { lintJourney } from './lint-journey.mjs';
import { compileJourney } from './compile-journey.mjs';
import { generateGalleryPayload, renderGalleryJs } from './build-gallery.mjs';

const FORBIDDEN_PATTERNS = [
  { label: 'FlowCandy brand leak', re: /flowcandy/i },
  { label: 'Email Design System coupling', re: /email design system/i },
  { label: 'Write an email brief section', re: /write an email brief/i },
];

function collectTextFiles(dir, ignoreDirs = new Set(['.git', 'node_modules', 'output', 'brands'])) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignoreDirs.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTextFiles(full, ignoreDirs));
    } else if (/\.(md|json|mjs|html|yml|yaml)$/i.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

export function runRepoLint() {
  const failures = [];

  // 1. Version & metadata parity across all 6 manifests
  const pkg = loadJSON(path.join(REPO_ROOT, 'package.json'));
  const claudePlugin = loadJSON(path.join(REPO_ROOT, '.claude-plugin', 'plugin.json'));
  const claudeMkt = loadJSON(path.join(REPO_ROOT, '.claude-plugin', 'marketplace.json'));
  const codexPlugin = loadJSON(path.join(REPO_ROOT, '.codex-plugin', 'plugin.json'));
  const agentsMkt = loadJSON(path.join(REPO_ROOT, '.agents', 'plugins', 'marketplace.json'));
  const blueprints = loadBlueprints();

  const expectedVersion = pkg.version;
  const versionChecks = [
    ['.claude-plugin/plugin.json', claudePlugin.version],
    ['.claude-plugin/marketplace.json (metadata)', claudeMkt.metadata?.version],
    ['.claude-plugin/marketplace.json (plugin[0])', claudeMkt.plugins?.[0]?.version],
    ['.codex-plugin/plugin.json', codexPlugin.version],
    ['.agents/plugins/marketplace.json (plugin[0])', agentsMkt.plugins?.[0]?.version],
    ['blueprints/manifest.json', blueprints.version],
  ];
  for (const [label, actual] of versionChecks) {
    if (actual !== expectedVersion) {
      failures.push(`Version drift in ${label}: expected ${expectedVersion}, got ${actual}`);
    }
  }

  // Zero runtime npm dependencies check
  if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
    failures.push(`package.json must have 0 runtime dependencies (found: ${Object.keys(pkg.dependencies).join(', ')})`);
  }

  // 2. Catalog counts & referential integrity
  const modules = loadModules();
  const segments = loadSegments();
  const presets = listPresets();

  if (blueprints.flows.length !== blueprints.count || blueprints.flows.length !== 65) {
    failures.push(`Expected 65 flow blueprints (manifest count=${blueprints.count}, actual=${blueprints.flows.length})`);
  }
  if (modules.modules.length !== modules.count || modules.modules.length !== 10) {
    failures.push(`Expected 10 modules (manifest count=${modules.count}, actual=${modules.modules.length})`);
  }
  if (segments.segments.length !== segments.count || segments.segments.length < 70) {
    failures.push(`Expected >=70 canonical segments (manifest count=${segments.count}, actual=${segments.segments.length})`);
  }
  if (presets.length !== 8) {
    failures.push(`Expected 8 vertical presets (found ${presets.length})`);
  }

  // Unique IDs in catalogs
  const seenFlows = new Set();
  for (const f of blueprints.flows) {
    if (seenFlows.has(f.id)) failures.push(`Duplicate blueprint id: ${f.id}`);
    seenFlows.add(f.id);
  }
  const seenSegs = new Set();
  for (const s of segments.segments) {
    if (seenSegs.has(s.id)) failures.push(`Duplicate segment id: ${s.id}`);
    seenSegs.add(s.id);
    if (!s.mpp_safe) failures.push(`Segment ${s.id} must be marked mpp_safe: true`);
  }

  // 3. Validate default Store DNA
  const baseDna = loadDefaultStoreDna();
  const dnaErrors = validateStoreDna(baseDna);
  for (const e of dnaErrors) failures.push(`default-store-dna.json: ${e}`);

  // 4. Hydrate, lint (0 hard errors), and smoke-compile all 8 vertical presets
  for (const preset of presets) {
    const dna = JSON.parse(JSON.stringify(baseDna));
    dna.store.name = preset.name;
    dna.store.slug = preset.id;
    dna.store.vertical = preset.id;
    dna.economics = { ...dna.economics, ...(preset.default_economics || {}) };

    try {
      const journey = buildJourney({ presetId: preset.id, dna });
      const report = lintJourney(journey, dna);
      if (!report.passed) {
        failures.push(
          `Preset "${preset.id}" failed lint with ${report.counts.ERROR} error(s): ${report.ranked_fixes
            .filter((x) => x.severity === 'ERROR')
            .map((x) => `${x.rule_id}:${x.flow_id}`)
            .join(', ')}`
        );
      }
      const compiled = compileJourney({ journey, dna, lintReport: report });
      const requiredOutputs = [
        'canvas.html',
        'whimsical.json',
        'whimsical.mmd',
        'map.excalidraw',
        'map.drawio',
        'drawio-url.txt',
        'map.mmd',
        'map.canvas',
        'playbook.md',
      ];
      for (const reqFile of requiredOutputs) {
        if (!compiled.outputs[reqFile]) {
          failures.push(`Preset "${preset.id}" missing compiled output ${reqFile}`);
        }
      }
    } catch (err) {
      failures.push(`Preset "${preset.id}" threw during build/compile: ${err.message}`);
    }
  }

  // 5. Required README assets exist
  const requiredAssets = [
    'journey.png',
    'journey-dark.png',
    'journey-mobile.png',
    'journey-mobile-dark.png',
    'before-after.png',
    'before-after-dark.png',
    'five-stages-stack.png',
    'five-stages-stack-dark.png',
  ];
  for (const asset of requiredAssets) {
    const full = path.join(REPO_ROOT, 'assets', asset);
    if (!fs.existsSync(full)) {
      failures.push(`Missing README visual asset: assets/${asset}`);
    }
  }

  // 6. Gallery freshness check
  const galleryPath = path.join(REPO_ROOT, 'docs', 'gallery-data.js');
  if (!fs.existsSync(galleryPath)) {
    failures.push('Missing docs/gallery-data.js — run `npm run build:all`');
  } else {
    const actualGallery = fs.readFileSync(galleryPath, 'utf8');
    const expectedGallery = renderGalleryJs(generateGalleryPayload());
    if (actualGallery !== expectedGallery) {
      failures.push('docs/gallery-data.js is stale — run `npm run build:all` to regenerate it');
    }
  }

  // 7. Brand & scope hygiene check across repo files (excluding lint-all.mjs itself)
  const selfPath = path.join(SKILL_DIR, 'scripts', 'lint-all.mjs');
  for (const filePath of collectTextFiles(REPO_ROOT)) {
    if (path.resolve(filePath) === path.resolve(selfPath)) continue;
    const text = fs.readFileSync(filePath, 'utf8');
    for (const pat of FORBIDDEN_PATTERNS) {
      if (pat.re.test(text)) {
        failures.push(`Forbidden string (${pat.label}) found in ${path.relative(REPO_ROOT, filePath)}`);
      }
    }
  }

  return {
    passed: failures.length === 0,
    failures,
    summary: {
      version: expectedVersion,
      blueprints: blueprints.flows.length,
      modules: modules.modules.length,
      segments: segments.segments.length,
      presets: presets.length,
    },
  };
}

if (isMainModule(import.meta.url)) {
  const result = runRepoLint();
  if (!result.passed) {
    console.error(`lint:all FAILED with ${result.failures.length} issue(s):`);
    for (const f of result.failures) {
      console.error(`  - ${f}`);
    }
    process.exit(1);
  }
  console.log(
    `lint:all PASSED (v${result.summary.version} · ${result.summary.blueprints} flows · ${result.summary.modules} modules · ${result.summary.segments} segments · ${result.summary.presets} presets · gallery fresh · 0 brand leaks)`
  );
}
