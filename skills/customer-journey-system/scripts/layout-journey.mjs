#!/usr/bin/env node
import { isMainModule, loadJSON, parseCliArgs, writeOutput } from './lib/io.mjs';

const DEFAULTS = {
  paddingX: 48,
  paddingY: 48,
  headerHeight: 74,
  colWidth: 296,
  colGap: 36,
  cardPaddingX: 16,
  cardGapY: 18,
  cardHeight: 108,
  moduleBandGap: 56,
  moduleHeight: 88,
  moduleCols: 5,
};

/**
 * Computes deterministic 2D coordinates for all 5 lifecycle columns,
 * flow cards, off-map module band, and orthogonal edge waypoints.
 */
export function layoutJourney(journey, options = {}) {
  const cfg = { ...DEFAULTS, ...options };
  const stages = journey.stages || [];
  const flows = journey.flows || [];
  const modules = journey.modules || [];
  const edges = journey.edges || [];

  const columns = [];
  const nodes = [];
  const nodeMap = new Map();

  let maxColHeight = 420;

  // Group flows by stage
  const flowsByStage = new Map(stages.map((s) => [s.id, []]));
  for (const flow of flows) {
    const bucket = flowsByStage.get(flow.stage);
    if (bucket) bucket.push(flow);
  }

  for (let i = 0; i < stages.length; i += 1) {
    const stage = stages[i];
    const stageFlows = flowsByStage.get(stage.id) || [];
    const colX = cfg.paddingX + i * (cfg.colWidth + cfg.colGap);
    const colY = cfg.paddingY;

    const cardWidth = cfg.colWidth - cfg.cardPaddingX * 2;
    let cursorY = colY + cfg.headerHeight + 16;

    for (const flow of stageFlows) {
      const node = {
        id: flow.id,
        kind: 'flow',
        stage: stage.id,
        x: colX + cfg.cardPaddingX,
        y: cursorY,
        width: cardWidth,
        height: cfg.cardHeight,
        cx: colX + cfg.cardPaddingX + cardWidth / 2,
        cy: cursorY + cfg.cardHeight / 2,
        data: flow,
      };
      nodes.push(node);
      nodeMap.set(flow.id, node);
      cursorY += cfg.cardHeight + cfg.cardGapY;
    }

    const colHeight = Math.max(360, cursorY - colY + 12);
    if (colHeight > maxColHeight) maxColHeight = colHeight;

    columns.push({
      id: stage.id,
      number: stage.number,
      label: stage.label,
      goal: stage.goal,
      x: colX,
      y: colY,
      width: cfg.colWidth,
      height: colHeight,
      flowCount: stageFlows.length,
    });
  }

  // Equalize column heights for crisp 5-column symmetry
  for (const col of columns) {
    col.height = maxColHeight;
  }

  const totalWidth =
    cfg.paddingX * 2 + stages.length * cfg.colWidth + Math.max(0, stages.length - 1) * cfg.colGap;

  // Layout off-map modules band below the 5 columns
  let moduleBand = null;
  const moduleNodes = [];
  if (modules.length > 0) {
    const bandY = cfg.paddingY + maxColHeight + cfg.moduleBandGap;
    const bandWidth = totalWidth - cfg.paddingX * 2;
    const colsPerRow = Math.min(cfg.moduleCols, Math.max(1, modules.length));
    const modGap = 20;
    const modWidth = Math.floor((bandWidth - 32 - modGap * (colsPerRow - 1)) / colsPerRow);
    const rows = Math.ceil(modules.length / colsPerRow);
    const bandHeight = 64 + rows * cfg.moduleHeight + Math.max(0, rows - 1) * 16 + 20;

    moduleBand = {
      id: 'modules_band',
      label: 'Plug-In Retention & Transactional Modules',
      x: cfg.paddingX,
      y: bandY,
      width: bandWidth,
      height: bandHeight,
    };

    for (let i = 0; i < modules.length; i += 1) {
      const mod = modules[i];
      const row = Math.floor(i / colsPerRow);
      const col = i % colsPerRow;
      const mx = cfg.paddingX + 16 + col * (modWidth + modGap);
      const my = bandY + 56 + row * (cfg.moduleHeight + 16);
      const mNode = {
        id: mod.id,
        kind: 'module',
        stage: 'modules',
        x: mx,
        y: my,
        width: modWidth,
        height: cfg.moduleHeight,
        cx: mx + modWidth / 2,
        cy: my + cfg.moduleHeight / 2,
        data: mod,
      };
      moduleNodes.push(mNode);
      nodeMap.set(mod.id, mNode);
    }
  }

  const totalHeight = moduleBand
    ? moduleBand.y + moduleBand.height + cfg.paddingY
    : cfg.paddingY * 2 + maxColHeight;

  // Orthogonal edge routing
  const routedEdges = [];
  for (let i = 0; i < edges.length; i += 1) {
    const edge = edges[i];
    const src = nodeMap.get(edge.from);
    const dst = nodeMap.get(edge.to);
    if (!src || !dst) continue;

    let points;
    if (src.stage === dst.stage) {
      // Same-column downward/upward connection
      const goingDown = dst.y >= src.y;
      const startX = src.cx;
      const startY = goingDown ? src.y + src.height : src.y;
      const endX = dst.cx;
      const endY = goingDown ? dst.y : dst.y + dst.height;
      points = [
        { x: startX, y: startY },
        { x: endX, y: endY },
      ];
    } else {
      // Cross-column left-to-right or right-to-left orthogonal elbow
      const goingRight = dst.x >= src.x;
      const startX = goingRight ? src.x + src.width : src.x;
      const startY = src.cy;
      const endX = goingRight ? dst.x : dst.x + dst.width;
      const endY = dst.cy;
      const midX = Math.round((startX + endX) / 2);
      points = [
        { x: startX, y: startY },
        { x: midX, y: startY },
        { x: midX, y: endY },
        { x: endX, y: endY },
      ];
    }

    routedEdges.push({
      id: `edge-${i + 1}`,
      from: edge.from,
      to: edge.to,
      kind: edge.kind || 'handoff',
      label: edge.label || '',
      points,
    });
  }

  return {
    schema_version: '1.0.0',
    width: totalWidth,
    height: totalHeight,
    columns,
    nodes,
    moduleBand,
    moduleNodes,
    edges: routedEdges,
  };
}

if (isMainModule(import.meta.url)) {
  const { flags, positional } = parseCliArgs(process.argv.slice(2));
  if (flags.help || positional.length === 0) {
    console.log('Usage: node layout-journey.mjs <journey.json> [--out <layout.json>]');
    process.exit(flags.help ? 0 : 1);
  }
  const journey = loadJSON(positional[0]);
  const layout = layoutJourney(journey);
  if (flags.out) {
    const saved = writeOutput(flags.out, layout);
    console.log(
      `Computed layout (${layout.width}x${layout.height}, ${layout.nodes.length} nodes, ${layout.edges.length} edges) -> ${saved}`
    );
  } else {
    process.stdout.write(JSON.stringify(layout, null, 2) + '\n');
  }
}
