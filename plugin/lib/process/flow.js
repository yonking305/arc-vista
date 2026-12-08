/**
 * Business-process graph DSL.
 *
 * A process graph is deliberately small: nodes carry a fixed stage, a type and
 * optional evidence; edges carry a label and a kind. Coordinates are never
 * stored — `layout()` derives them from the structure so the definition stays
 * portable across layout changes and re-generations.
 */

export const PROCESS_STAGES = [
  { id: 'trigger', label: '触发', labelEn: 'Trigger' },
  { id: 'validate', label: '校验', labelEn: 'Validate' },
  { id: 'process', label: '领域处理', labelEn: 'Process' },
  { id: 'persist', label: '数据变更', labelEn: 'Persist' },
  { id: 'notify', label: '通知', labelEn: 'Notify' },
  { id: 'respond', label: '响应', labelEn: 'Respond' },
];

export const STAGE_IDS = PROCESS_STAGES.map((stage) => stage.id);
export const NODE_TYPES = ['start', 'step', 'decision', 'end', 'subflow'];
export const EDGE_KINDS = ['normal', 'failure', 'async'];
export const REQUIREMENT_KINDS = ['rule', 'expectation', 'question'];

export const LIMITS = {
  nodes: 60,
  edges: 120,
  requirementsPerNode: 20,
  orphanRequirements: 200,
  title: 80,
  detail: 600,
  edgeLabel: 40,
  requirementText: 400,
  summary: 400,
  name: 60,
};

export const GEOMETRY = {
  nodeWidth: 236,
  nodeHeight: 96,
  gapY: 30,
  padding: 28,
  laneGap: 18,
  lanePaddingX: 18,
  laneHeader: 34,
  lanePaddingBottom: 26,
  laneTop: 10,
  loopLane: 96,
  cornerRadius: 9,
};

const NODE_ID_PATTERN = /^[A-Za-z0-9._-]{1,40}$/;
const STAGE_SET = new Set(STAGE_IDS);
const TYPE_SET = new Set(NODE_TYPES);
const EDGE_KIND_SET = new Set(EDGE_KINDS);
const REQUIREMENT_KIND_SET = new Set(REQUIREMENT_KINDS);
const DEFAULT_STAGE_FOR_TYPE = { start: 'trigger', end: 'respond', decision: 'validate', step: 'process', subflow: 'process' };

export function emptyGraph() {
  return { nodes: [], edges: [] };
}

function text(value, max) {
  if (value == null) return '';
  return String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function multiline(value, max) {
  if (value == null) return '';
  return String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
}

/** A project-relative posix path, or ''. Absolute paths and `..` are rejected. */
export function safeRelativePath(value, max = 240) {
  const raw = String(value ?? '').replace(/\\/g, '/').trim();
  if (!raw || raw.startsWith('/') || /^[A-Za-z]:\//.test(raw)) return '';
  const parts = raw.split('/').filter((part) => part && part !== '.');
  if (parts.includes('..')) return '';
  return parts.join('/').slice(0, max);
}

function cleanEvidence(value, limit = 4) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const filePath = safeRelativePath(item.path);
    if (!filePath || seen.has(filePath)) continue;
    seen.add(filePath);
    out.push({ path: filePath, label: text(item.label, 80) });
    if (out.length >= limit) break;
  }
  return out;
}

function uniqueId(base, taken) {
  let candidate = NODE_ID_PATTERN.test(base) ? base : '';
  if (candidate && !taken.has(candidate)) {
    taken.add(candidate);
    return candidate;
  }
  let index = 1;
  while (taken.has(`n${index}`)) index += 1;
  taken.add(`n${index}`);
  return `n${index}`;
}

function cleanRequirements(value, taken) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const body = text(item.text, LIMITS.requirementText);
    if (!body) continue;
    const key = body.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    let id = typeof item.id === 'string' && NODE_ID_PATTERN.test(item.id) ? item.id : '';
    if (!id || taken.has(id)) {
      let index = 1;
      while (taken.has(`r${index}`)) index += 1;
      id = `r${index}`;
    }
    taken.add(id);
    out.push({
      id,
      text: body,
      kind: REQUIREMENT_KIND_SET.has(item.kind) ? item.kind : 'rule',
      createdAt: typeof item.createdAt === 'string' && item.createdAt ? item.createdAt : new Date().toISOString(),
    });
    if (out.length >= LIMITS.requirementsPerNode) break;
  }
  return out;
}

/**
 * Coerce arbitrary input (model output or a user save) into a legal graph.
 * Never throws: illegal parts are dropped or defaulted and reported as warnings.
 */
export function normalizeGraph(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const rawNodes = Array.isArray(source.nodes) ? source.nodes.slice(0, LIMITS.nodes) : [];
  const warnings = [];
  if (Array.isArray(source.nodes) && source.nodes.length > LIMITS.nodes) {
    warnings.push(`节点超过上限 ${LIMITS.nodes}，已截断。`);
  }
  const nodeIds = new Set();
  const requirementIds = new Set();
  const nodes = [];

  for (const item of rawNodes) {
    if (!item || typeof item !== 'object') continue;
    const type = TYPE_SET.has(item.type) ? item.type : 'step';
    const stage = STAGE_SET.has(item.stage) ? item.stage : DEFAULT_STAGE_FOR_TYPE[type] || 'process';
    const id = uniqueId(typeof item.id === 'string' ? item.id.trim() : '', nodeIds);
    const title = text(item.title, LIMITS.title) || (type === 'start' ? '开始' : type === 'end' ? '结束' : '未命名步骤');
    nodes.push({
      id,
      type,
      stage,
      title,
      detail: multiline(item.detail, LIMITS.detail),
      owner: safeRelativePath(item.owner),
      evidence: cleanEvidence(item.evidence),
      requirements: cleanRequirements(item.requirements, requirementIds),
    });
  }

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const rawEdges = Array.isArray(source.edges) ? source.edges.slice(0, LIMITS.edges) : [];
  if (Array.isArray(source.edges) && source.edges.length > LIMITS.edges) {
    warnings.push(`连线超过上限 ${LIMITS.edges}，已截断。`);
  }
  const edges = [];
  const edgeIds = new Set();
  const edgeKeys = new Set();
  let dropped = 0;
  for (const item of rawEdges) {
    if (!item || typeof item !== 'object') { dropped += 1; continue; }
    const from = typeof item.from === 'string' ? item.from.trim() : '';
    const to = typeof item.to === 'string' ? item.to.trim() : '';
    if (!byId.has(from) || !byId.has(to) || from === to) { dropped += 1; continue; }
    const label = text(item.label, LIMITS.edgeLabel);
    const key = `${from}->${to}->${label}`;
    if (edgeKeys.has(key)) { dropped += 1; continue; }
    edgeKeys.add(key);
    const id = uniqueId(typeof item.id === 'string' ? item.id.trim() : '', edgeIds);
    edges.push({
      id,
      from,
      to,
      label,
      kind: EDGE_KIND_SET.has(item.kind) ? item.kind : 'normal',
    });
  }
  if (dropped) warnings.push(`${dropped} 条连线因端点缺失、自环或重复被丢弃。`);

  if (!nodes.length) return { ...emptyGraph(), warnings };
  if (!nodes.some((node) => node.type === 'start')) {
    const first = nodes.find((node) => node.stage !== 'respond') || nodes[0];
    const id = uniqueId('start', nodeIds);
    const start = { id, type: 'start', stage: 'trigger', title: '开始', detail: '', owner: '', evidence: [], requirements: [] };
    nodes.unshift(start);
    edges.unshift({ id: uniqueId('e1', edgeIds), from: id, to: first.id, label: '', kind: 'normal' });
    warnings.push('缺少开始节点，已自动补一个。');
  }
  if (!nodes.some((node) => node.type === 'end')) {
    warnings.push('没有结束节点，建议补一个。');
  }
  // Adding the implicit start may push the graph over the cap; trim from the
  // tail so the start node and its edge always survive.
  if (nodes.length > LIMITS.nodes) {
    const removed = new Set();
    while (nodes.length > LIMITS.nodes) {
      const tail = nodes.pop();
      removed.add(tail.id);
      nodeIds.delete(tail.id);
    }
    for (let index = edges.length - 1; index >= 0; index -= 1) {
      if (removed.has(edges[index].from) || removed.has(edges[index].to)) edges.splice(index, 1);
    }
    warnings.push(`节点超过上限 ${LIMITS.nodes}，已截断尾部节点。`);
  }
  return { nodes, edges, warnings };
}

function reachableFromStarts(graph) {
  const outgoing = new Map(graph.nodes.map((node) => [node.id, []]));
  for (const edge of graph.edges) outgoing.get(edge.from)?.push(edge.to);
  const starts = graph.nodes.filter((node) => node.type === 'start').map((node) => node.id);
  const seen = new Set(starts);
  const queue = [...starts];
  while (queue.length) {
    const id = queue.shift();
    for (const next of outgoing.get(id) || []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

/** Structural checks on an already normalized graph. */
export function validateGraph(graph) {
  const errors = [];
  const warnings = [];
  const nodes = graph?.nodes || [];
  const edges = graph?.edges || [];
  if (!nodes.length) errors.push('流程图没有任何节点。');
  if (!nodes.some((node) => node.type === 'start')) errors.push('流程图缺少开始节点。');
  const ids = new Set(nodes.map((node) => node.id));
  for (const edge of edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) errors.push(`连线 ${edge.id} 指向不存在的节点。`);
    if (edge.from === edge.to) errors.push(`连线 ${edge.id} 是自环。`);
  }
  if (nodes.length > LIMITS.nodes) errors.push(`节点超过上限 ${LIMITS.nodes}。`);
  if (edges.length > LIMITS.edges) errors.push(`连线超过上限 ${LIMITS.edges}。`);
  const reachable = reachableFromStarts(graph);
  const unreachable = nodes.filter((node) => !reachable.has(node.id));
  if (unreachable.length) warnings.push(`${unreachable.length} 个节点无法从开始节点到达。`);
  const outgoing = new Map(nodes.map((node) => [node.id, 0]));
  for (const edge of edges) outgoing.set(edge.from, (outgoing.get(edge.from) || 0) + 1);
  const decisions = nodes.filter((node) => node.type === 'decision' && (outgoing.get(node.id) || 0) < 2);
  if (decisions.length) warnings.push(`${decisions.length} 个判断节点出边少于 2 条。`);
  if (!nodes.some((node) => node.type === 'end')) warnings.push('缺少结束节点。');
  return { ok: errors.length === 0, errors, warnings };
}

function breadthOrder(graph) {
  const outgoing = new Map(graph.nodes.map((node) => [node.id, []]));
  for (const edge of graph.edges) outgoing.get(edge.from)?.push(edge.to);
  const order = [];
  const seen = new Set();
  const queue = graph.nodes.filter((node) => node.type === 'start').map((node) => node.id);
  for (const id of queue) seen.add(id);
  while (queue.length) {
    const id = queue.shift();
    order.push(id);
    for (const next of outgoing.get(id) || []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  for (const node of graph.nodes) if (!seen.has(node.id)) order.push(node.id);
  return order;
}

/** Approximate chip width for an edge label (CJK is roughly full-width). */
export function edgeLabelWidth(label) {
  const text = String(label || '');
  let width = 0;
  for (const char of text) width += /[\u3000-\u9fff\uff00-\uffef]/.test(char) ? 10.6 : 6.4;
  return Math.round(width + 16);
}

/**
 * Deterministic layered layout: one lane per stage, rows in breadth-first
 * order from the start nodes.
 *
 * The renderer only draws: every lane, node card and edge arrives with final
 * geometry (including rounded elbow paths and label anchors), so the canvas
 * stays a pure function of the graph.
 */
export function layoutGraph(graph) {
  const g = GEOMETRY;
  const nodes = graph?.nodes || [];
  if (!nodes.length) {
    return { width: 720, height: 300, lanes: [], columns: [], nodes: [], edges: [] };
  }

  const order = breadthOrder(graph);
  const rank = new Map(order.map((id, index) => [id, index]));
  const columns = new Map(STAGE_IDS.map((id) => [id, []]));
  for (const node of nodes) (columns.get(node.stage) || columns.get('process')).push(node);
  for (const list of columns.values()) list.sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));

  const maxRows = Math.max(...[...columns.values()].map((list) => list.length), 1);
  const laneWidth = g.nodeWidth + g.lanePaddingX * 2;
  const laneHeight = g.laneHeader + maxRows * g.nodeHeight + (maxRows - 1) * g.gapY + g.lanePaddingBottom;
  const width = g.padding * 2 + STAGE_IDS.length * laneWidth + (STAGE_IDS.length - 1) * g.laneGap;
  const height = g.laneTop + laneHeight + g.loopLane;

  const lanes = [];
  const positions = new Map();
  STAGE_IDS.forEach((stage, index) => {
    const x = g.padding + index * (laneWidth + g.laneGap);
    lanes.push({
      id: stage,
      label: PROCESS_STAGES[index].label,
      labelEn: PROCESS_STAGES[index].labelEn,
      number: String(index + 1).padStart(2, '0'),
      x,
      y: g.laneTop,
      w: laneWidth,
      h: laneHeight,
    });
    (columns.get(stage) || []).forEach((node, row) => {
      positions.set(node.id, {
        id: node.id,
        x: x + g.lanePaddingX,
        y: g.laneTop + g.laneHeader + row * (g.nodeHeight + g.gapY),
        w: g.nodeWidth,
        h: g.nodeHeight,
        column: index,
        row,
        stage,
      });
    });
  });

  const edges = [];
  for (const edge of graph.edges || []) {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (!from || !to) continue;
    const srcLane = lanes[from.column];
    const dstLane = lanes[to.column];
    const backward = to.column < from.column;
    const x1 = from.x + from.w;
    const y1 = from.y + from.h / 2;
    // Backward wires enter the target's right edge; forward wires its left.
    const x2 = backward ? to.x + to.w : to.x;
    const y2 = to.y + to.h / 2;
    let d;
    let labelX;
    let labelY;

    if (from.column === to.column) {
      // Same stage: drop straight down (or up) along the card centre.
      const cx = from.x + from.w / 2;
      if (to.row > from.row) {
        d = `M ${cx} ${from.y + from.h} V ${to.y}`;
        labelY = (from.y + from.h + to.y) / 2;
      } else {
        d = `M ${cx} ${from.y} V ${to.y + to.h}`;
        labelY = (from.y + to.y + to.h) / 2;
      }
      labelX = cx + Math.min(70, Math.abs(y2 - y1) / 2 + 40);
    } else if (from.row === to.row) {
      // Same row: a single horizontal wire.
      d = `M ${x1} ${y1} H ${x2}`;
      labelX = (x1 + x2) / 2;
      labelY = y1 - 9;
    } else {
      // Different row: hop into the lane padding, run along the bus below the
      // lanes, then climb back up inside the target lane's padding. Cards are
      // never crossed.
      const railY = g.laneTop + laneHeight + 26;
      const srcIn = srcLane.x + srcLane.w - 6;
      const dstIn = backward ? dstLane.x + dstLane.w - 6 : dstLane.x + 6;
      d = `M ${x1} ${y1} H ${srcIn} V ${railY} H ${dstIn} V ${y2} H ${x2}`;
      labelX = (srcIn + dstIn) / 2;
      labelY = railY - 13;
    }
    edges.push({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      kind: edge.kind,
      label: edge.label,
      d,
      labelX,
      labelY,
      labelW: edge.label ? edgeLabelWidth(edge.label) : 0,
      railY: d.includes(' V ') ? labelY - 12 : null,
    });
  }

  // Keep bus labels from colliding: stack overlapping ones downward.
  const placed = [];
  for (const edge of edges) {
    if (!edge.label || edge.railY == null) continue;
    const half = edge.labelW / 2 + 5;
    let row = 0;
    while (placed.some((item) => item.row === row && Math.abs(item.x - edge.labelX) < item.half + half)) row += 1;
    placed.push({ x: edge.labelX, half, row });
    // Alternate above/below the wire so stacked labels never sit on the line.
    edge.labelY = edge.railY + (row % 2 === 0 ? -11 : 13) + Math.floor(row / 2) * 24;
  }

  return {
    width,
    height,
    lanes,
    columns: PROCESS_STAGES.map((stage, index) => ({
      id: stage.id,
      label: stage.label,
      labelEn: stage.labelEn,
      x: lanes[index].x + g.lanePaddingX,
      w: g.nodeWidth,
    })),
    nodes: [...positions.values()],
    edges,
  };
}

export function remapRequirements(previousGraph, nextGraph) {
  const next = nextGraph && Array.isArray(nextGraph.nodes) ? nextGraph : emptyGraph();
  const previous = previousGraph && Array.isArray(previousGraph.nodes) ? previousGraph : emptyGraph();
  const byTitle = new Map(next.nodes.map((node) => [node.title, node]));
  const orphans = [];
  const carried = new Set();

  for (const node of previous.nodes) {
    const requirements = Array.isArray(node.requirements) ? node.requirements : [];
    if (!requirements.length) continue;
    const target = byTitle.get(node.title) || null;
    for (const requirement of requirements) {
      if (!requirement?.text) continue;
      const key = String(requirement.text).toLowerCase();
      if (carried.has(key)) continue;
      carried.add(key);
      if (target) {
        const list = Array.isArray(target.requirements) ? target.requirements : [];
        if (list.length >= LIMITS.requirementsPerNode) {
          orphans.push({ ...requirement, fromNodeId: node.id, fromNodeTitle: node.title });
          continue;
        }
        target.requirements = [...list, { ...requirement, id: null, createdAt: requirement.createdAt || new Date().toISOString() }];
      } else {
        orphans.push({ ...requirement, fromNodeId: node.id, fromNodeTitle: node.title });
      }
    }
  }

  // Re-normalize so the re-attached requirements get legal ids.
  const normalized = normalizeGraph(next);
  const known = new Set();
  for (const node of normalized.nodes) for (const requirement of node.requirements) known.add(requirement.text.toLowerCase());
  const orphanList = [];
  const seen = new Set();
  for (const item of orphans) {
    const body = text(item.text, LIMITS.requirementText);
    if (!body) continue;
    const key = body.toLowerCase();
    if (seen.has(key) || known.has(key)) continue;
    seen.add(key);
    orphanList.push({
      id: null,
      text: body,
      kind: REQUIREMENT_KIND_SET.has(item.kind) ? item.kind : 'rule',
      fromNodeId: typeof item.fromNodeId === 'string' ? item.fromNodeId : null,
      fromNodeTitle: text(item.fromNodeTitle, LIMITS.title),
      createdAt: item.createdAt || new Date().toISOString(),
    });
    if (orphanList.length >= LIMITS.orphanRequirements) break;
  }
  return { graph: { nodes: normalized.nodes, edges: normalized.edges }, orphanRequirements: orphanList };
}

export function graphSummary(graph) {
  const nodes = graph?.nodes || [];
  const edges = graph?.edges || [];
  return {
    nodeCount: nodes.length,
    edgeCount: edges.length,
    requirementCount: nodes.reduce((total, node) => total + (Array.isArray(node.requirements) ? node.requirements.length : 0), 0),
  };
}

/** Sanitize the orphan list coming back from a user save. */
export function normalizeOrphans(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const body = text(item.text, LIMITS.requirementText);
    if (!body) continue;
    const key = body.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: null,
      text: body,
      kind: REQUIREMENT_KIND_SET.has(item.kind) ? item.kind : 'rule',
      fromNodeId: typeof item.fromNodeId === 'string' ? item.fromNodeId : null,
      fromNodeTitle: text(item.fromNodeTitle, LIMITS.title),
      createdAt: typeof item.createdAt === 'string' && item.createdAt ? item.createdAt : new Date().toISOString(),
    });
    if (out.length >= LIMITS.orphanRequirements) break;
  }
  return out;
}
