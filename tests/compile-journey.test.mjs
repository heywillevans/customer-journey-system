import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { loadDefaultStoreDna } from '../skills/customer-journey-system/scripts/lib/data.mjs';
import { buildJourney } from '../skills/customer-journey-system/scripts/build-journey.mjs';
import { compileJourney } from '../skills/customer-journey-system/scripts/compile-journey.mjs';

test('compileJourney produces valid output across all 8 Tier-1 targets', () => {
  const dna = loadDefaultStoreDna();
  const journey = buildJourney({ presetId: 'consumables-subscription', dna });
  const { outputs, layout } = compileJourney({ journey, dna });

  // 1. Whimsical Native JSON
  const whimJson = outputs['whimsical.json'];
  assert.equal(whimJson.flowchart.direction, 'lr');
  assert.equal(whimJson.flowchart.groups.length, 6); // 5 stages + modules
  assert.ok(whimJson.flowchart.nodes.length >= journey.flows.length);
  assert.ok(Array.isArray(whimJson.scorecard_table.rows) && whimJson.scorecard_table.rows.length >= 3);

  // 2. Whimsical swimlane-beta TB Mermaid
  const whimMmd = outputs['whimsical.mmd'];
  assert.ok(whimMmd.startsWith('swimlane-beta TB'));
  assert.ok(whimMmd.includes('lane 01_prospect'));
  assert.ok(whimMmd.includes('lane 05_vip'));

  // 3. Standard Mermaid flowchart LR
  const stdMmd = outputs['map.mmd'];
  assert.ok(stdMmd.startsWith('flowchart LR'));
  assert.ok(stdMmd.includes('subgraph 01_prospect'));

  // 4. Excalidraw v2 JSON — verify children appear BEFORE their parent frame
  const excal = outputs['map.excalidraw'];
  assert.equal(excal.type, 'excalidraw');
  assert.equal(excal.version, 2);
  const frameIndex = new Map();
  excal.elements.forEach((el, idx) => {
    if (el.type === 'frame') frameIndex.set(el.id, idx);
  });
  assert.equal(frameIndex.size, 6); // 5 stages + modules band
  excal.elements.forEach((el, idx) => {
    if (el.frameId) {
      assert.ok(
        idx < frameIndex.get(el.frameId),
        `Excalidraw child ${el.id} (index ${idx}) must appear before frame ${el.frameId} (index ${frameIndex.get(el.frameId)})`
      );
    }
  });
  const arrows = excal.elements.filter((el) => el.type === 'arrow');
  assert.equal(arrows.length, layout.edges.length);
  assert.ok(arrows.every((a) => a.startBinding?.elementId && a.endBinding?.elementId));

  // 5. Draw.io 3-layer XML + stateless #R URL round-trip
  const drawioXml = outputs['map.drawio'];
  assert.ok(drawioXml.includes('<mxfile'));
  assert.ok(drawioXml.includes('id="layer_flows"'));
  assert.ok(drawioXml.includes('id="layer_edges"'));
  assert.ok(drawioXml.includes('id="layer_lint"'));
  assert.ok(drawioXml.includes('shape=swimlane') || drawioXml.includes('style="swimlane;'));

  const drawioUrl = outputs['drawio-url.txt'].trim();
  assert.ok(drawioUrl.startsWith('https://app.diagrams.net/#R'));
  const compressed = Buffer.from(decodeURIComponent(drawioUrl.split('#R')[1]), 'base64');
  const roundTripXml = decodeURIComponent(zlib.inflateRawSync(compressed).toString('utf8'));
  assert.equal(roundTripXml, drawioXml);

  // 6. Obsidian .canvas JSON v1.0
  const canvas = outputs['map.canvas'];
  assert.ok(Array.isArray(canvas.nodes) && canvas.nodes.length > 0);
  assert.ok(canvas.nodes.some((n) => n.type === 'group' && n.id === 'grp_01_prospect'));
  assert.equal(canvas.edges.length, layout.edges.length);

  // 7. Strategy Playbook Markdown (incl. 13-point QC + Slack/Team pin summary)
  const playbook = outputs['playbook.md'];
  assert.ok(playbook.includes('13-Point Pre-Launch Flow Quality Control Gate'));
  assert.ok(playbook.includes('QC-13'));
  assert.ok(playbook.includes('Ready-to-Pin Team / Slack Summary'));

  // 8. Standalone HTML/SVG Canvas
  const html = outputs['canvas.html'];
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.includes('Executive Audit View'));
  assert.ok(html.includes('Full Opportunity Map'));
  assert.ok(html.includes('Flow Inspector'));
});
