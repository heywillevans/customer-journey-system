#!/usr/bin/env node
import path from 'node:path';
import zlib from 'node:zlib';
import {
  isMainModule,
  loadJSON,
  parseCliArgs,
  writeOutput,
} from './lib/io.mjs';
import {
  loadDefaultStoreDna,
  loadSegments,
  STATUS_STYLE,
} from './lib/data.mjs';
import { layoutJourney } from './layout-journey.mjs';
import { lintJourney } from './lint-journey.mjs';

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeHtml(str) {
  return escapeXml(str);
}

function sanitizeMermaidId(id) {
  return String(id).replace(/[^A-Za-z0-9_]/g, '_');
}

function sanitizeMermaidLabel(str) {
  return String(str ?? '')
    .replace(/"/g, "'")
    .replace(/\r?\n/g, ' ')
    .trim();
}

function formatMoney(n) {
  if (!n || Number.isNaN(Number(n))) return '$0';
  return '$' + Math.round(Number(n)).toLocaleString('en-US');
}

/**
 * 1. Whimsical Official MCP Native JSON (flowchart + Executive Scorecard table)
 */
export function compileWhimsicalJson(journey, lintReport = null) {
  const groups = journey.stages.map((s) => ({
    id: `grp_${s.id}`,
    label: `${s.number} · ${s.label}`,
  }));
  if ((journey.modules || []).length > 0) {
    groups.push({ id: 'grp_modules', label: 'Plug-In Retention & Transactional Modules' });
  }

  const nodes = journey.flows.map((f) => {
    const st = STATUS_STYLE[f.status] || STATUS_STYLE.gap;
    const revLine = f.metrics?.revenue_12m ? ` | ${formatMoney(f.metrics.revenue_12m)}/yr` : '';
    const rprLine = f.metrics?.rpr ? ` · $${Number(f.metrics.rpr).toFixed(2)} RPR` : '';
    const ownerTag = f.verify_owner ? ' (verify owner)' : '';
    return {
      id: f.id,
      group: f.stage === 'modules' ? 'grp_modules' : `grp_${f.stage}`,
      shape: f.category === 'OPT' ? 'pill' : 'rect',
      color: st.whimsicalColor,
      deco: st.whimsicalDeco,
      label: `${f.name}${ownerTag}\n${f.platform} · ${f.channels.join('+')}${revLine}${rprLine}`,
    };
  });

  for (const mod of journey.modules || []) {
    const st = STATUS_STYLE[mod.status] || STATUS_STYLE.gap;
    const ownerTag = mod.verify_owner ? ' (verify owner)' : '';
    nodes.push({
      id: mod.id,
      group: 'grp_modules',
      shape: 'rect',
      color: st.whimsicalColor,
      deco: st.whimsicalDeco,
      label: `${mod.name}${ownerTag}\n${mod.platform}`,
    });
  }

  const edges = (journey.edges || []).map((e, idx) => ({
    id: `e_${idx + 1}`,
    from: e.from,
    to: e.to,
    label: e.label || '',
    main: e.kind === 'primary',
    deco: e.kind === 'recovery' || e.kind === 'exclusion' ? 'dashes' : 'solid',
  }));

  const liveCount = journey.flows.filter((f) => f.status === 'live').length;
  const fixCount = journey.flows.filter((f) => f.status === 'needs_fix').length;
  const gapCount = journey.flows.filter((f) => f.status === 'gap').length;
  const annualRev = journey.meta?.executive_summary?.annual_flow_revenue || 0;

  const scorecardRows = [
    ['Health Score', lintReport ? `${lintReport.health_score}/100` : 'Not linted', lintReport?.passed ? '0 Errors' : `${lintReport?.counts?.ERROR || 0} Errors`],
    ['Live / Needs Fix / Gaps', `${liveCount} Live · ${fixCount} Fix · ${gapCount} Gaps`, `${journey.flows.length} total mapped`],
    ['12m Flow Revenue', annualRev > 0 ? formatMoney(annualRev) : 'Blueprint Mode', `${journey.meta?.executive_summary?.flow_share_of_store_pct || 0}% store share`],
  ];
  if (lintReport?.ranked_fixes?.length) {
    for (const fix of lintReport.ranked_fixes.slice(0, 5)) {
      scorecardRows.push([
        `Priority #${fix.rank} [${fix.rule_id}]`,
        `${fix.flow_id} — ${fix.message.slice(0, 72)}`,
        fix.revenue_at_risk_monthly ? `~${formatMoney(fix.revenue_at_risk_monthly)}/mo` : fix.severity,
      ]);
    }
  }

  return {
    schema_version: '1.0.0',
    board_title: `${journey.meta.store_name} — Customer Journey Map`,
    flowchart: {
      direction: 'lr',
      groups,
      nodes,
      edges,
    },
    scorecard_table: {
      columns: ['Metric / Priority', 'Summary', 'Impact / Status'],
      rows: scorecardRows,
    },
  };
}

/**
 * 2. Whimsical Native swimlane-beta TB Mermaid (free Cmd/Ctrl+V paste + MCP compatible)
 */
export function compileWhimsicalMermaid(journey) {
  const lines = ['swimlane-beta TB'];
  for (const stage of journey.stages) {
    lines.push(`  lane ${sanitizeMermaidId(stage.id)}["${sanitizeMermaidLabel(`${stage.number} ${stage.label}`)}"]`);
    const stageFlows = journey.flows.filter((f) => f.stage === stage.id);
    for (const f of stageFlows) {
      const statusLabel = STATUS_STYLE[f.status]?.label || f.status;
      const label = sanitizeMermaidLabel(`${f.name} [${statusLabel} · ${f.platform}]`);
      lines.push(`    ${sanitizeMermaidId(f.id)}["${label}"]`);
    }
    lines.push('  end');
  }
  if ((journey.modules || []).length > 0) {
    lines.push('  lane modules["Plug-In Modules"]');
    for (const m of journey.modules) {
      const statusLabel = STATUS_STYLE[m.status]?.label || m.status;
      lines.push(`    ${sanitizeMermaidId(m.id)}["${sanitizeMermaidLabel(`${m.name} [${statusLabel}]`)}"]`);
    }
    lines.push('  end');
  }
  lines.push('');
  for (const edge of journey.edges || []) {
    const arrow = edge.kind === 'recovery' || edge.kind === 'exclusion' ? '-.->' : '-->';
    const lbl = edge.label ? `|"${sanitizeMermaidLabel(edge.label)}"|` : '';
    lines.push(`  ${sanitizeMermaidId(edge.from)} ${arrow}${lbl} ${sanitizeMermaidId(edge.to)}`);
  }
  return lines.join('\n') + '\n';
}

/**
 * 3. Standard Mermaid flowchart LR (FigJam, Miro, GitHub, Notion)
 */
export function compileStandardMermaid(journey) {
  const lines = ['flowchart LR'];
  for (const stage of journey.stages) {
    lines.push(`  subgraph ${sanitizeMermaidId(stage.id)}["${sanitizeMermaidLabel(`${stage.number} ${stage.label}`)}"]`);
    const stageFlows = journey.flows.filter((f) => f.stage === stage.id);
    for (const f of stageFlows) {
      const statusLabel = STATUS_STYLE[f.status]?.label || f.status;
      const lbl = sanitizeMermaidLabel(`${f.name} (${statusLabel})`);
      lines.push(`    ${sanitizeMermaidId(f.id)}["${lbl}"]`);
    }
    lines.push('  end');
  }
  if ((journey.modules || []).length > 0) {
    lines.push('  subgraph modules["Plug-In Retention & Transactional Modules"]');
    for (const m of journey.modules) {
      lines.push(`    ${sanitizeMermaidId(m.id)}["${sanitizeMermaidLabel(`${m.name} (${m.platform})`)}"]`);
    }
    lines.push('  end');
  }
  lines.push('');
  for (const edge of journey.edges || []) {
    const arrow = edge.kind === 'recovery' || edge.kind === 'exclusion' ? '-.->' : '-->';
    const lbl = edge.label ? `|${sanitizeMermaidLabel(edge.label)}|` : '';
    lines.push(`  ${sanitizeMermaidId(edge.from)} ${arrow}${lbl} ${sanitizeMermaidId(edge.to)}`);
  }
  return lines.join('\n') + '\n';
}

/**
 * 4. Excalidraw v2 JSON (children BEFORE frames, bound text, bound arrows)
 */
export function compileExcalidraw(journey, layout) {
  const elements = [];
  let seedCounter = 1001;
  const nextSeed = () => (seedCounter += 17);

  const baseProps = {
    angle: 0,
    fillStyle: 'solid',
    strokeWidth: 2,
    roughness: 0,
    opacity: 100,
    groupIds: [],
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    updated: 1734300000000,
    link: null,
    locked: false,
  };

  // Pre-compute arrow attachments per node id
  const boundArrowsByNode = new Map();
  const arrowElements = [];
  for (const edge of layout.edges) {
    const arrowId = `arrow_${edge.id}`;
    const p0 = edge.points[0];
    const relPoints = edge.points.map((pt) => [pt.x - p0.x, pt.y - p0.y]);
    const xs = relPoints.map((p) => p[0]);
    const ys = relPoints.map((p) => p[1]);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    if (!boundArrowsByNode.has(edge.from)) boundArrowsByNode.set(edge.from, []);
    if (!boundArrowsByNode.has(edge.to)) boundArrowsByNode.set(edge.to, []);
    boundArrowsByNode.get(edge.from).push({ id: arrowId, type: 'arrow' });
    boundArrowsByNode.get(edge.to).push({ id: arrowId, type: 'arrow' });

    arrowElements.push({
      ...baseProps,
      id: arrowId,
      type: 'arrow',
      x: p0.x,
      y: p0.y,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
      strokeColor: edge.kind === 'primary' ? '#111827' : '#64748b',
      backgroundColor: 'transparent',
      strokeStyle: edge.kind === 'recovery' || edge.kind === 'exclusion' ? 'dashed' : 'solid',
      points: relPoints,
      seed: nextSeed(),
      frameId: null,
      boundElements: null,
      startBinding: { elementId: `rect_${edge.from}`, focus: 0, gap: 4 },
      endBinding: { elementId: `rect_${edge.to}`, focus: 0, gap: 4 },
      startArrowhead: null,
      endArrowhead: 'arrow',
    });
  }

  // Emit children BEFORE their parent frames (Excalidraw v2 frame Z-order rule)
  for (const col of layout.columns) {
    const frameId = `frame_${col.id}`;
    const colNodes = layout.nodes.filter((n) => n.stage === col.id);
    for (const node of colNodes) {
      const f = node.data;
      const st = STATUS_STYLE[f.status] || STATUS_STYLE.gap;
      const rectId = `rect_${node.id}`;
      const textId = `text_${node.id}`;
      const boundArrows = boundArrowsByNode.get(node.id) || [];

      elements.push({
        ...baseProps,
        id: rectId,
        type: 'rectangle',
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height,
        strokeColor: st.excalidrawStroke,
        backgroundColor: st.excalidrawBg,
        strokeStyle: f.status === 'gap' ? 'dashed' : 'solid',
        roundness: { type: 3 },
        seed: nextSeed(),
        frameId,
        boundElements: [{ id: textId, type: 'text' }, ...boundArrows],
      });

      const labelText = `${f.name}\n${f.platform} · ${f.channels.join('+')}\n[${st.label}]`;
      elements.push({
        ...baseProps,
        id: textId,
        type: 'text',
        x: node.x + 12,
        y: node.y + 14,
        width: node.width - 24,
        height: node.height - 28,
        strokeColor: st.text,
        backgroundColor: 'transparent',
        strokeStyle: 'solid',
        text: labelText,
        originalText: labelText,
        fontSize: 13,
        fontFamily: 2,
        textAlign: 'left',
        verticalAlign: 'middle',
        lineHeight: 1.25,
        containerId: rectId,
        frameId,
        seed: nextSeed(),
        boundElements: null,
      });
    }

    // Frame comes AFTER its children
    elements.push({
      ...baseProps,
      id: frameId,
      type: 'frame',
      name: `${col.number} · ${col.label}`,
      x: col.x,
      y: col.y,
      width: col.width,
      height: col.height,
      strokeColor: '#cbd5e1',
      backgroundColor: 'transparent',
      strokeStyle: 'solid',
      seed: nextSeed(),
      frameId: null,
      boundElements: null,
    });
  }

  // Modules band (children before frame)
  if (layout.moduleBand) {
    const modFrameId = 'frame_modules';
    for (const mNode of layout.moduleNodes) {
      const m = mNode.data;
      const st = STATUS_STYLE[m.status] || STATUS_STYLE.gap;
      const rectId = `rect_${mNode.id}`;
      const textId = `text_${mNode.id}`;
      elements.push({
        ...baseProps,
        id: rectId,
        type: 'rectangle',
        x: mNode.x,
        y: mNode.y,
        width: mNode.width,
        height: mNode.height,
        strokeColor: st.excalidrawStroke,
        backgroundColor: st.excalidrawBg,
        strokeStyle: m.status === 'gap' ? 'dashed' : 'solid',
        roundness: { type: 3 },
        seed: nextSeed(),
        frameId: modFrameId,
        boundElements: [{ id: textId, type: 'text' }],
      });
      const labelText = `${m.name}\n${m.platform} · [${st.label}]`;
      elements.push({
        ...baseProps,
        id: textId,
        type: 'text',
        x: mNode.x + 10,
        y: mNode.y + 12,
        width: mNode.width - 20,
        height: mNode.height - 24,
        strokeColor: st.text,
        backgroundColor: 'transparent',
        strokeStyle: 'solid',
        text: labelText,
        originalText: labelText,
        fontSize: 12,
        fontFamily: 2,
        textAlign: 'left',
        verticalAlign: 'middle',
        lineHeight: 1.25,
        containerId: rectId,
        frameId: modFrameId,
        seed: nextSeed(),
        boundElements: null,
      });
    }
    elements.push({
      ...baseProps,
      id: modFrameId,
      type: 'frame',
      name: layout.moduleBand.label,
      x: layout.moduleBand.x,
      y: layout.moduleBand.y,
      width: layout.moduleBand.width,
      height: layout.moduleBand.height,
      strokeColor: '#cbd5e1',
      backgroundColor: 'transparent',
      strokeStyle: 'solid',
      seed: nextSeed(),
      frameId: null,
      boundElements: null,
    });
  }

  // Arrows on top
  for (const arrow of arrowElements) {
    elements.push(arrow);
  }

  return {
    type: 'excalidraw',
    version: 2,
    source: 'https://github.com/heywillevans/customer-journey-system',
    elements,
    appState: {
      viewBackgroundColor: '#ffffff',
      gridSize: 20,
    },
    files: {},
  };
}

/**
 * 5. Draw.io 3-Layer mxGraph XML + Stateless #R URL via node:zlib
 */
export function compileDrawio(journey, layout, lintReport = null) {
  const cells = [
    '<mxCell id="0" />',
    '<mxCell id="layer_flows" value="Lifecycle Flows" parent="0" />',
    '<mxCell id="layer_edges" value="Exclusion &amp; Handoff Edges" parent="0" />',
    '<mxCell id="layer_lint" value="Lint Findings &amp; Priority Callouts" parent="0" />',
  ];

  // 5 swimlane columns
  for (const col of layout.columns) {
    const colId = `col_${col.id}`;
    const title = escapeXml(`<b>${col.number} · ${col.label}</b><br/><span style="font-size:10px;color:#64748b">${col.goal}</span>`);
    cells.push(
      `<mxCell id="${colId}" value="${title}" style="swimlane;html=1;startSize=56;rounded=1;arcSize=8;fillColor=#F8FAFC;strokeColor=#CBD5E1;fontColor=#0F172A;fontSize=13;" vertex="1" parent="layer_flows"><mxGeometry x="${col.x}" y="${col.y}" width="${col.width}" height="${col.height}" as="geometry" /></mxCell>`
    );

    const colNodes = layout.nodes.filter((n) => n.stage === col.id);
    for (const node of colNodes) {
      const f = node.data;
      const st = STATUS_STYLE[f.status] || STATUS_STYLE.gap;
      const dashed = f.status === 'gap' ? 'dashed=1;' : '';
      const rev = f.metrics?.revenue_12m ? ` · ${formatMoney(f.metrics.revenue_12m)}/yr` : '';
      const htmlVal = escapeXml(
        `<div style="text-align:left;padding:4px 6px;"><b>${escapeHtml(f.name)}</b><br/><span style="font-size:10px;color:#475569;">${escapeHtml(f.platform)} · ${escapeHtml(f.channels.join(' + '))}${escapeHtml(rev)}</span><br/><span style="font-size:10px;font-weight:bold;color:${st.border};">${escapeHtml(st.label)}</span></div>`
      );
      const relX = node.x - col.x;
      const relY = node.y - col.y;
      cells.push(
        `<mxCell id="node_${escapeXml(node.id)}" value="${htmlVal}" style="rounded=1;whiteSpace=wrap;html=1;arcSize=12;fillColor=${st.drawioFill};strokeColor=${st.drawioStroke};fontColor=${st.text};strokeWidth=1.5;${dashed}" vertex="1" parent="${colId}"><mxGeometry x="${relX}" y="${relY}" width="${node.width}" height="${node.height}" as="geometry" /></mxCell>`
      );
    }
  }

  // Off-map modules swimlane
  if (layout.moduleBand) {
    const mb = layout.moduleBand;
    cells.push(
      `<mxCell id="col_modules" value="${escapeXml(`<b>${mb.label}</b>`)}" style="swimlane;html=1;startSize=40;rounded=1;arcSize=6;fillColor=#F8FAFC;strokeColor=#CBD5E1;fontColor=#0F172A;fontSize=12;" vertex="1" parent="layer_flows"><mxGeometry x="${mb.x}" y="${mb.y}" width="${mb.width}" height="${mb.height}" as="geometry" /></mxCell>`
    );
    for (const mNode of layout.moduleNodes) {
      const m = mNode.data;
      const st = STATUS_STYLE[m.status] || STATUS_STYLE.gap;
      const dashed = m.status === 'gap' ? 'dashed=1;' : '';
      const val = escapeXml(`<b>${escapeHtml(m.name)}</b><br/><span style="font-size:10px;">${escapeHtml(m.platform)} · ${escapeHtml(st.label)}</span>`);
      cells.push(
        `<mxCell id="node_${escapeXml(mNode.id)}" value="${val}" style="rounded=1;whiteSpace=wrap;html=1;arcSize=10;fillColor=${st.drawioFill};strokeColor=${st.drawioStroke};fontColor=${st.text};${dashed}" vertex="1" parent="col_modules"><mxGeometry x="${mNode.x - mb.x}" y="${mNode.y - mb.y}" width="${mNode.width}" height="${mNode.height}" as="geometry" /></mxCell>`
      );
    }
  }

  // Layer 2: Edges
  for (const edge of layout.edges) {
    const dashed = edge.kind === 'recovery' || edge.kind === 'exclusion' ? 'dashed=1;' : '';
    const stroke = edge.kind === 'primary' ? '#0F172A' : '#64748B';
    cells.push(
      `<mxCell id="${escapeXml(edge.id)}" value="${escapeXml(edge.label)}" style="edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;strokeColor=${stroke};strokeWidth=1.5;${dashed}" edge="1" parent="layer_edges" source="node_${escapeXml(edge.from)}" target="node_${escapeXml(edge.to)}"><mxGeometry relative="1" as="geometry" /></mxCell>`
    );
  }

  // Layer 3: Lint Callout Badges
  const nodePosById = new Map(layout.nodes.map((n) => [n.id, n]));
  if (lintReport?.ranked_fixes?.length) {
    for (const fix of lintReport.ranked_fixes.slice(0, 12)) {
      const target = nodePosById.get(fix.flow_id);
      if (!target) continue;
      const fill = fix.severity === 'ERROR' ? '#DC2626' : fix.severity === 'WARN' ? '#D97706' : '#2563EB';
      cells.push(
        `<mxCell id="lint_${fix.rank}" value="${escapeXml(`#${fix.rank} ${fix.rule_id}`)}" style="rounded=1;arcSize=50;fillColor=${fill};strokeColor=#FFFFFF;fontColor=#FFFFFF;fontSize=10;fontStyle=1;" vertex="1" parent="layer_lint"><mxGeometry x="${target.x + target.width - 74}" y="${target.y - 10}" width="68" height="22" as="geometry" /></mxCell>`
      );
    }
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<mxfile host="customer-journey-system" modified="${escapeXml(journey.meta.generated_at)}" version="1.0.0">
  <diagram id="cjs-map" name="${escapeXml(journey.meta.store_name)}">
    <mxGraphModel dx="1422" dy="794" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="${layout.width}" pageHeight="${layout.height}">
      <root>
        ${cells.join('\n        ')}
      </root>
    </mxGraphModel>
  </diagram>
</mxfile>
`;
  return xml;
}

export function buildDrawioUrl(xml) {
  const deflated = zlib.deflateRawSync(Buffer.from(encodeURIComponent(xml), 'utf8'));
  const encoded = encodeURIComponent(deflated.toString('base64'));
  return `https://app.diagrams.net/#R${encoded}`;
}

/**
 * 6. Obsidian JSON Canvas v1.0 (.canvas)
 */
export function compileObsidianCanvas(journey, layout) {
  const nodes = [];
  for (const col of layout.columns) {
    nodes.push({
      id: `grp_${col.id}`,
      type: 'group',
      label: `${col.number} · ${col.label}`,
      x: col.x,
      y: col.y,
      width: col.width,
      height: col.height,
    });
  }
  for (const node of layout.nodes) {
    const f = node.data;
    const st = STATUS_STYLE[f.status] || STATUS_STYLE.gap;
    nodes.push({
      id: node.id,
      type: 'text',
      text: `**${f.name}**\n${f.platform} · ${f.channels.join(', ')}\nStatus: ${st.label}`,
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      color: st.canvasColor,
    });
  }
  if (layout.moduleBand) {
    nodes.push({
      id: 'grp_modules',
      type: 'group',
      label: layout.moduleBand.label,
      x: layout.moduleBand.x,
      y: layout.moduleBand.y,
      width: layout.moduleBand.width,
      height: layout.moduleBand.height,
    });
    for (const mNode of layout.moduleNodes) {
      const m = mNode.data;
      const st = STATUS_STYLE[m.status] || STATUS_STYLE.gap;
      nodes.push({
        id: mNode.id,
        type: 'text',
        text: `**${m.name}**\n${m.platform}\nStatus: ${st.label}`,
        x: mNode.x,
        y: mNode.y,
        width: mNode.width,
        height: mNode.height,
        color: st.canvasColor,
      });
    }
  }

  const edges = layout.edges.map((e) => ({
    id: e.id,
    fromNode: e.from,
    toNode: e.to,
    fromSide: 'right',
    toSide: 'left',
    label: e.label || undefined,
  }));

  return { nodes, edges };
}

/**
 * 7. Strategy Playbook + Recommended Segments + 13-Point Flow QC + Ready-to-Pin Team Summary
 */
export function compilePlaybook(journey, dna = null, lintReport = null) {
  const storeDna = dna || loadDefaultStoreDna();
  const segmentsManifest = loadSegments();
  const lines = [];

  const liveCount = journey.flows.filter((f) => f.status === 'live').length;
  const fixCount = journey.flows.filter((f) => f.status === 'needs_fix').length;
  const gapCount = journey.flows.filter((f) => f.status === 'gap').length;

  lines.push(`# ${journey.meta.store_name} — Customer Journey Strategy Playbook`);
  lines.push('');
  lines.push(`- **Vertical Preset:** \`${journey.meta.preset}\``);
  lines.push(`- **Audit Mode:** \`${journey.meta.audit_mode}\``);
  lines.push(`- **Reorder Cadence:** ${storeDna.economics.reorder_interval_days} days · **AOV:** $${storeDna.economics.aov} · **VIP Threshold:** ${storeDna.economics.vip_threshold.min_orders}+ orders or $${storeDna.economics.vip_threshold.min_ltv}+ LTV`);
  lines.push(`- **Coverage:** ${liveCount} Live · ${fixCount} Needs Fix · ${gapCount} Gaps / LTV Opportunities (${journey.flows.length} total flows, ${(journey.modules || []).length} modules)`);
  if (lintReport) {
    lines.push(`- **Journey Health Score:** **${lintReport.health_score}/100** (${lintReport.counts.ERROR} Errors · ${lintReport.counts.WARN} Warnings · ${lintReport.counts.OPPORTUNITY} Opportunities · Est. ${formatMoney(lintReport.monthly_revenue_at_risk)}/mo opportunity/risk)`);
  }
  lines.push('');

  // Priority Fixes / LTV Roadmap
  lines.push('## 1. Prioritized Fixes & LTV Roadmap');
  lines.push('');
  if (lintReport?.ranked_fixes?.length) {
    lines.push('| Rank | Severity | Rule | Flow | Issue | Recommended Fix | Est. Monthly Impact |');
    lines.push('| :--- | :--- | :--- | :--- | :--- | :--- | :--- |');
    for (const fix of lintReport.ranked_fixes) {
      lines.push(
        `| #${fix.rank} | ${fix.severity} | \`${fix.rule_id}\` | \`${fix.flow_id}\` | ${fix.message} | ${fix.fix} | ${fix.revenue_at_risk_monthly ? formatMoney(fix.revenue_at_risk_monthly) : '—'} |`
      );
    }
  } else {
    lines.push('All audited rules passed with zero open findings.');
  }
  lines.push('');

  // Stage-by-Stage Flow Architecture
  lines.push('## 2. Five-Stage Lifecycle Flow Blueprint');
  lines.push('');
  for (const stage of journey.stages) {
    lines.push(`### ${stage.number} · ${stage.label} — *${stage.goal}*`);
    lines.push('');
    const stageFlows = journey.flows.filter((f) => f.stage === stage.id);
    if (stageFlows.length === 0) {
      lines.push('_No flows mapped in this stage yet._');
      lines.push('');
      continue;
    }
    lines.push('| ID | Flow | Status | Platform & Channels | Trigger | Exit / Flow Filters |');
    lines.push('| :--- | :--- | :--- | :--- | :--- | :--- |');
    for (const f of stageFlows) {
      const st = STATUS_STYLE[f.status]?.label || f.status;
      const filters = (f.flow_filters || []).slice(0, 3).join('; ') || 'None';
      lines.push(
        `| \`${f.id}\` | **${f.name}** | ${st} | ${f.platform} (${f.channels.join(', ')}) | ${f.trigger.event} | ${filters} |`
      );
    }
    lines.push('');
  }

  // Plug-In Modules
  if ((journey.modules || []).length > 0) {
    lines.push('## 3. Off-Map Retention & Transactional Modules');
    lines.push('');
    lines.push('| ID | Module | Platform | Status | Key Touchpoints |');
    lines.push('| :--- | :--- | :--- | :--- | :--- |');
    for (const m of journey.modules) {
      lines.push(
        `| \`${m.id}\` | **${m.name}** | ${m.platform} | ${STATUS_STYLE[m.status]?.label || m.status} | ${(m.touchpoints || []).join(' · ')} |`
      );
    }
    lines.push('');
  }

  // Core MPP-Safe Segments
  lines.push('## 4. Core MPP-Safe Segments to Deploy');
  lines.push('');
  lines.push('| ID | Segment | Group | Definition |');
  lines.push('| :--- | :--- | :--- | :--- |');
  for (const seg of segmentsManifest.segments.slice(0, 18)) {
    lines.push(`| \`${seg.id}\` | **${seg.name}** | ${seg.group} | ${seg.definition} |`);
  }
  lines.push('');

  // 13-Point Flow QC Gate Checklist
  lines.push('## 5. 13-Point Pre-Launch Flow Quality Control Gate');
  lines.push('');
  const qcItems = [
    'Verify flow trigger event, entry trigger_filters, and continuous flow_filters (including Placed Order == 0 since_starting_flow).',
    'Confirm mutual-exclusion ladder against higher-intent abandonment flows and server-side/identity pixels.',
    'Confirm From Name, Reply-To address, and brand sending domain alignment.',
    'Proofread every subject line and preview text on both desktop and mobile lengths.',
    'Check copy grammar, spelling, regional spelling consistency, and offer accuracy.',
    'Click-test every link (hero, CTAs, inline links, navigation, dynamic cart/product links).',
    'Confirm descriptive ALT text on all images and clean rendering with images off.',
    'Verify dynamic coupon code prefix, expiration (>= remaining flow duration), and minimum-spend rules.',
    'Inspect mobile layout rendering (tap targets, font legibility, single-column stacking).',
    'Confirm UTM tracking parameters are active across all flow messages.',
    'Confirm Smart Sending is OFF for transactional, Welcome #1, and Checkout #1, and ON for non-urgent nurture.',
    'Confirm SMS consent splits, US CTIA 1-SMS/48h abandonment cap, and recipient quiet hours.',
    'Flip the flow status to Live on the journey board after final sign-off and monitor first 48h deliveries.',
  ];
  qcItems.forEach((item, idx) => {
    lines.push(`- [ ] **QC-${String(idx + 1).padStart(2, '0')}:** ${item}`);
  });
  lines.push('');

  // Ready-to-Pin Team Summary
  lines.push('## 6. Ready-to-Pin Team / Slack Summary');
  lines.push('');
  lines.push('```text');
  lines.push(`Customer Journey Map — ${journey.meta.store_name}`);
  lines.push(`Health Score: ${lintReport ? `${lintReport.health_score}/100` : 'Blueprint'} | ${liveCount} Live · ${fixCount} Needs Fix · ${gapCount} LTV Gaps`);
  if (lintReport?.ranked_fixes?.length) {
    lines.push('Top Priorities Next:');
    for (const fix of lintReport.ranked_fixes.slice(0, 3)) {
      lines.push(`  ${fix.rank}. [${fix.rule_id}] ${fix.flow_id}: ${fix.message}`);
    }
  }
  lines.push('Board Link: [Paste your live Whimsical / FigJam / draw.io URL here]');
  lines.push('```');
  lines.push('');

  return lines.join('\n');
}

/**
 * 8. Standalone Zero-Dep Interactive HTML/SVG Canvas
 */
export function compileHtmlCanvas(journey, layout, dna = null, lintReport = null) {
  const payload = {
    journey,
    layout,
    lintReport,
    whimsicalMmd: compileWhimsicalMermaid(journey),
    standardMmd: compileStandardMermaid(journey),
    excalidrawJson: JSON.stringify(compileExcalidraw(journey, layout), null, 2),
    drawioXml: compileDrawio(journey, layout, lintReport),
    drawioUrl: buildDrawioUrl(compileDrawio(journey, layout, lintReport)),
    playbookMd: compilePlaybook(journey, dna, lintReport),
  };

  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(journey.meta.store_name)} — Customer Journey System</title>
  <style>
    :root {
      --bg: #F6F7F9;
      --surface: #FFFFFF;
      --surface-alt: #F1F5F9;
      --border: #E2E8F0;
      --text: #0F172A;
      --muted: #475569;
      --accent: #0F172A;
    }
    [data-theme="dark"] {
      --bg: #0B1120;
      --surface: #111827;
      --surface-alt: #1E293B;
      --border: #334155;
      --text: #F8FAFC;
      --muted: #94A3B8;
      --accent: #38BDF8;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif; background: var(--bg); color: var(--text); }
    header { position: sticky; top: 0; z-index: 20; background: var(--surface); border-bottom: 1px solid var(--border); padding: 14px 20px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }
    .brand h1 { margin: 0; font-size: 16px; font-weight: 700; }
    .brand p { margin: 2px 0 0; font-size: 12px; color: var(--muted); }
    .controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    button, .pill { border: 1px solid var(--border); background: var(--surface); color: var(--text); border-radius: 8px; padding: 6px 11px; font-size: 12px; font-weight: 600; cursor: pointer; }
    button.active { background: var(--text); color: var(--surface); border-color: var(--text); }
    .export-bar { background: var(--surface-alt); border-bottom: 1px solid var(--border); padding: 8px 20px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; font-size: 12px; }
    .export-bar span { font-weight: 600; color: var(--muted); margin-right: 4px; }
    .workspace { display: grid; grid-template-columns: 1fr 340px; min-height: calc(100vh - 110px); }
    @media (max-width: 1024px) { .workspace { grid-template-columns: 1fr; } }
    .board { overflow-x: auto; padding: 20px; }
    .columns { display: grid; grid-template-columns: repeat(5, minmax(245px, 1fr)); gap: 14px; min-width: 1280px; }
    .col { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
    .col-head { border-bottom: 1px solid var(--border); padding-bottom: 10px; }
    .col-num { font-size: 11px; font-weight: 700; color: var(--muted); letter-spacing: 0.06em; }
    .col-title { font-size: 15px; font-weight: 700; margin: 2px 0; }
    .col-goal { font-size: 11px; color: var(--muted); }
    .card { border: 1.5px solid var(--border); border-radius: 10px; padding: 10px 11px; cursor: pointer; transition: transform 120ms ease, box-shadow 120ms ease; text-align: left; }
    .card:hover { transform: translateY(-1px); box-shadow: 0 4px 12px rgba(15,23,42,0.08); }
    .card.selected { outline: 2px solid var(--accent); outline-offset: 2px; }
    .card.status-live { background: #ECFDF3; border-color: #15803D; color: #14532D; }
    .card.status-needs_fix { background: #FEF2F2; border-color: #DC2626; color: #7F1D1D; }
    .card.status-in_progress { background: #EFF6FF; border-color: #2563EB; color: #1E3A8A; }
    .card.status-pending { background: #FFFBEB; border-color: #D97706; color: #78350F; }
    .card.status-gap { background: #F8FAFC; border-color: #64748B; border-style: dashed; color: #334155; }
    .card-top { display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-bottom: 4px; font-size: 10px; font-weight: 700; text-transform: uppercase; }
    .card-name { font-size: 13px; font-weight: 700; line-height: 1.3; margin-bottom: 4px; }
    .card-meta { font-size: 11px; opacity: 0.85; }
    .modules-wrap { margin-top: 18px; min-width: 1280px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 14px; }
    .modules-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; margin-top: 10px; }
    aside { background: var(--surface); border-left: 1px solid var(--border); padding: 18px; overflow-y: auto; }
    .inspector-section { margin-bottom: 16px; }
    .inspector-section h3 { margin: 0 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
    .badge { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 11px; font-weight: 700; background: var(--surface-alt); margin: 2px 4px 2px 0; }
    .finding { border-left: 3px solid #DC2626; background: var(--surface-alt); padding: 8px 10px; border-radius: 6px; margin-bottom: 8px; font-size: 12px; }
    .finding.WARN { border-left-color: #D97706; }
    .finding.OPPORTUNITY { border-left-color: #2563EB; }
    ul.compact { margin: 4px 0 0; padding-left: 18px; font-size: 12px; line-height: 1.5; }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <h1 id="storeTitle">Customer Journey System</h1>
      <p id="storeMeta"></p>
    </div>
    <div class="controls">
      <button id="lensFull" class="active">Full Opportunity Map</button>
      <button id="lensExec">Executive Audit View</button>
      <button id="filterAll" class="active">All Statuses</button>
      <button id="filterLive">Live</button>
      <button id="filterFix">Needs Fix</button>
      <button id="filterGap">Gaps</button>
      <button id="themeToggle">Dark Mode</button>
    </div>
  </header>
  <div class="export-bar">
    <span>1-Click Export:</span>
    <button onclick="copyText('whimsicalMmd', 'Whimsical Mermaid copied! Paste directly onto any Whimsical board.')">Copy Whimsical Mermaid</button>
    <button onclick="copyText('standardMmd', 'Mermaid copied for FigJam / Miro / GitHub!')">Copy FigJam / Miro Mermaid</button>
    <button onclick="downloadFile('excalidrawJson', 'journey-map.excalidraw', 'application/json')">Download .excalidraw</button>
    <button onclick="downloadFile('drawioXml', 'journey-map.drawio', 'application/xml')">Download .drawio</button>
    <button onclick="window.open(DATA.drawioUrl, '_blank', 'noopener')">Open in draw.io</button>
    <button onclick="downloadFile('playbookMd', 'strategy-playbook.md', 'text/markdown')">Download Playbook (.md)</button>
  </div>
  <div class="workspace">
    <main class="board">
      <div class="columns" id="columns"></div>
      <div class="modules-wrap" id="modulesWrap"></div>
    </main>
    <aside id="inspector"></aside>
  </div>
  <script>
    const DATA = ${safeJson};
    let lens = 'full';
    let statusFilter = 'all';
    let selectedId = DATA.journey.flows[0]?.id || null;

    function fmtMoney(n) { return '$' + Math.round(n || 0).toLocaleString('en-US'); }

    function copyText(key, msg) {
      navigator.clipboard?.writeText(DATA[key]).then(() => alert(msg)).catch(() => prompt('Copy below:', DATA[key]));
    }
    function downloadFile(key, filename, mime) {
      const blob = new Blob([DATA[key]], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; a.click();
      URL.revokeObjectURL(url);
    }

    function render() {
      const j = DATA.journey;
      const lr = DATA.lintReport;
      document.getElementById('storeTitle').textContent = j.meta.store_name + ' — Customer Journey Map';
      document.getElementById('storeMeta').textContent =
        'Preset: ' + j.meta.preset +
        ' · ' + j.flows.length + ' flows · ' + (j.modules || []).length + ' modules' +
        (lr ? ' · Health Score: ' + lr.health_score + '/100 (' + lr.counts.ERROR + 'E / ' + lr.counts.WARN + 'W / ' + lr.counts.OPPORTUNITY + 'O)' : '');

      const colsEl = document.getElementById('columns');
      colsEl.innerHTML = '';
      for (const stage of j.stages) {
        const col = document.createElement('section');
        col.className = 'col';
        col.innerHTML = '<div class="col-head"><div class="col-num">STAGE ' + stage.number + '</div><div class="col-title">' + stage.label + '</div><div class="col-goal">' + stage.goal + '</div></div>';
        let stageFlows = j.flows.filter((f) => f.stage === stage.id);
        if (lens === 'exec') {
          stageFlows = stageFlows.filter((f) => f.status === 'live' || f.status === 'needs_fix' || f.priority === 'P0');
        }
        if (statusFilter !== 'all') {
          stageFlows = stageFlows.filter((f) => f.status === statusFilter);
        }
        for (const f of stageFlows) {
          const card = document.createElement('button');
          card.className = 'card status-' + f.status + (selectedId === f.id ? ' selected' : '');
          const rev = f.metrics?.revenue_12m ? ' · ' + fmtMoney(f.metrics.revenue_12m) + '/yr' : '';
          card.innerHTML =
            '<div class="card-top"><span>' + f.id + '</span><span>' + f.status.replace('_', ' ') + '</span></div>' +
            '<div class="card-name">' + f.name + '</div>' +
            '<div class="card-meta">' + f.platform + ' · ' + f.channels.join(' + ') + rev + '</div>';
          card.onclick = () => { selectedId = f.id; render(); };
          col.appendChild(card);
        }
        colsEl.appendChild(col);
      }

      const modWrap = document.getElementById('modulesWrap');
      if (lens === 'full' && (j.modules || []).length) {
        modWrap.style.display = 'block';
        modWrap.innerHTML = '<strong>Plug-In Retention & Transactional Modules</strong><div class="modules-grid">' +
          j.modules.map((m) =>
            '<div class="card status-' + m.status + '"><div class="card-top"><span>' + m.id + '</span><span>' + m.status.replace('_', ' ') + '</span></div><div class="card-name">' + m.name + '</div><div class="card-meta">' + m.platform + '</div></div>'
          ).join('') + '</div>';
      } else {
        modWrap.style.display = 'none';
      }

      renderInspector();
    }

    function renderInspector() {
      const el = document.getElementById('inspector');
      const flow = DATA.journey.flows.find((f) => f.id === selectedId);
      const lr = DATA.lintReport;
      if (!flow) { el.innerHTML = '<p>Select any flow card to inspect trigger, filters, timing, and audit findings.</p>'; return; }
      const flowFindings = (lr?.ranked_fixes || []).filter((x) => x.flow_id === flow.id);
      el.innerHTML =
        '<div class="inspector-section"><h3>Flow Inspector</h3><h2 style="margin:0 0 6px;font-size:17px;">' + flow.name + '</h2>' +
        '<span class="badge">' + flow.id + '</span><span class="badge">' + flow.status.replace('_', ' ') + '</span><span class="badge">' + flow.platform + '</span>' +
        (flow.channels || []).map((c) => '<span class="badge">' + c + '</span>').join('') + '</div>' +
        '<div class="inspector-section"><h3>Trigger & Filters</h3><p style="margin:0;font-size:12px;"><strong>Trigger:</strong> ' + flow.trigger.event + ' (' + flow.trigger.type + ')</p>' +
        '<p style="margin:6px 0 0;font-size:12px;"><strong>Flow Filters:</strong></p><ul class="compact">' +
        ((flow.flow_filters || []).length ? flow.flow_filters.map((x) => '<li>' + x + '</li>').join('') : '<li>None</li>') + '</ul></div>' +
        '<div class="inspector-section"><h3>Steps (' + (flow.steps || []).length + ')</h3><ul class="compact">' +
        (flow.steps || []).map((s, i) => '<li><strong>#' + (i + 1) + ' ' + s.channel.toUpperCase() + ' (+' + s.delay_hours + 'h):</strong> ' + s.angle + '</li>').join('') + '</ul></div>' +
        '<div class="inspector-section"><h3>Audit Findings (' + flowFindings.length + ')</h3>' +
        (flowFindings.length ? flowFindings.map((f) => '<div class="finding ' + f.severity + '"><strong>#' + f.rank + ' [' + f.rule_id + ']</strong> ' + f.message + '<br/><em>Fix: ' + f.fix + '</em></div>').join('') : '<p style="font-size:12px;color:var(--muted);">No issues detected on this flow.</p>') + '</div>';
    }

    document.getElementById('lensFull').onclick = (e) => { lens = 'full'; e.target.classList.add('active'); document.getElementById('lensExec').classList.remove('active'); render(); };
    document.getElementById('lensExec').onclick = (e) => { lens = 'exec'; e.target.classList.add('active'); document.getElementById('lensFull').classList.remove('active'); render(); };
    for (const [btnId, val] of [['filterAll', 'all'], ['filterLive', 'live'], ['filterFix', 'needs_fix'], ['filterGap', 'gap']]) {
      document.getElementById(btnId).onclick = (e) => {
        statusFilter = val;
        ['filterAll', 'filterLive', 'filterFix', 'filterGap'].forEach((id) => document.getElementById(id).classList.remove('active'));
        e.target.classList.add('active');
        render();
      };
    }
    document.getElementById('themeToggle').onclick = (e) => {
      const dark = document.documentElement.getAttribute('data-theme') === 'dark';
      document.documentElement.setAttribute('data-theme', dark ? 'light' : 'dark');
      e.target.textContent = dark ? 'Dark Mode' : 'Light Mode';
    };
    render();
  </script>
</body>
</html>
`;
}

export function compileJourney({
  journey,
  dna = null,
  lintReport = null,
  targets = ['html', 'whimsical-json', 'whimsical-mmd', 'excalidraw', 'drawio', 'mermaid', 'canvas', 'playbook'],
  outDir = null,
} = {}) {
  const storeDna = dna || loadDefaultStoreDna();
  const report = lintReport || lintJourney(journey, storeDna);
  const layout = layoutJourney(journey);
  const outputs = {};

  for (const target of targets) {
    if (target === 'whimsical-json') {
      outputs['whimsical.json'] = compileWhimsicalJson(journey, report);
    } else if (target === 'whimsical-mmd') {
      outputs['whimsical.mmd'] = compileWhimsicalMermaid(journey);
    } else if (target === 'mermaid') {
      outputs['map.mmd'] = compileStandardMermaid(journey);
    } else if (target === 'excalidraw') {
      outputs['map.excalidraw'] = compileExcalidraw(journey, layout);
    } else if (target === 'drawio') {
      const xml = compileDrawio(journey, layout, report);
      outputs['map.drawio'] = xml;
      outputs['drawio-url.txt'] = buildDrawioUrl(xml) + '\n';
    } else if (target === 'canvas') {
      outputs['map.canvas'] = compileObsidianCanvas(journey, layout);
    } else if (target === 'playbook') {
      outputs['playbook.md'] = compilePlaybook(journey, storeDna, report);
    } else if (target === 'html') {
      outputs['canvas.html'] = compileHtmlCanvas(journey, layout, storeDna, report);
    } else {
      throw new Error(`Unknown compile target: "${target}"`);
    }
  }

  const writtenFiles = [];
  if (outDir) {
    for (const [filename, content] of Object.entries(outputs)) {
      const saved = writeOutput(path.join(outDir, filename), content);
      writtenFiles.push(saved);
    }
  }

  return { outputs, writtenFiles, layout, lintReport: report };
}

if (isMainModule(import.meta.url)) {
  const { flags, positional } = parseCliArgs(process.argv.slice(2));
  if (flags.help || positional.length === 0) {
    console.log(
      'Usage: node compile-journey.mjs <journey.json> [--dna <store-dna.json>] [--lint <lint-report.json>] [--targets html,whimsical-json,whimsical-mmd,excalidraw,drawio,mermaid,canvas,playbook] [--out-dir ./output/]'
    );
    process.exit(flags.help ? 0 : 1);
  }
  const journey = loadJSON(positional[0]);
  const dna = flags.dna ? loadJSON(flags.dna) : loadDefaultStoreDna();
  const lintReport = flags.lint ? loadJSON(flags.lint) : null;
  const targets = flags.targets
    ? String(flags.targets).split(',').map((s) => s.trim()).filter(Boolean)
    : ['html', 'whimsical-json', 'whimsical-mmd', 'excalidraw', 'drawio', 'mermaid', 'canvas', 'playbook'];
  const outDir = flags['out-dir'] || './output';
  const result = compileJourney({ journey, dna, lintReport, targets, outDir });
  console.log(`Compiled ${result.writtenFiles.length} artifacts to ${path.resolve(outDir)}:`);
  for (const file of result.writtenFiles) {
    console.log(`  - ${file}`);
  }
}
