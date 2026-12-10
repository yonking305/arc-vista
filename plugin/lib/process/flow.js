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
export const COMPONENT_KINDS = ['frontend', 'backend', 'database', 'cloud', 'security', 'messagebus', 'external'];
export const KIND_FOR_STAGE = {
  trigger: 'frontend',
  validate: 'backend',
  process: 'backend',
  persist: 'database',
  notify: 'messagebus',
  respond: 'backend',
};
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
  nodeHeight: 88,
  colStep: 300,
  rowGap: 26,
  laneGap: 14,
  laneHeader: 32,
  lanePaddingX: 22,
  lanePaddingY: 14,
  canvasPadding: 22,
  cornerRadius: 9,
};

const NODE_ID_PATTERN = /^[A-Za-z0-9._-]{1,40}$/;
const STAGE_SET = new Set(STAGE_IDS);
const TYPE_SET = new Set(NODE_TYPES);
const KIND_SET = new Set(COMPONENT_KINDS);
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
    const col = Number.isInteger(item.col) ? Math.max(0, Math.min(40, item.col)) : null;
    const kind = KIND_SET.has(item.kind) ? item.kind : KIND_FOR_STAGE[stage] || 'backend';
    nodes.push({
      id,
      type,
      stage,
      title,
      detail: multiline(item.detail, LIMITS.detail),
      owner: safeRelativePath(item.owner),
      evidence: cleanEvidence(item.evidence),
      requirements: cleanRequirements(item.requirements, requirementIds),
      kind,
      ...(col == null ? {} : { col }),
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
 * Archify-style layout: six horizontal stage lanes, nodes positioned by their
 * column hint (0..N) which is preserved from the Archify candidate. Nodes
 * without a hint fall back to breadth-first order, so a hand-edited graph still
 * lays out deterministically.
 */
export function layoutGraph(graph) {
  const g = GEOMETRY;
  const nodes = graph?.nodes || [];
  if (!nodes.length) {
    return { width: 900, height: 420, lanes: [], columns: [], nodes: [], edges: [] };
  }

  const order = breadthOrder(graph);
  const rank = new Map(order.map((id, index) => [id, index]));
  const cols = new Map();
  let maxCol = 0;
  // A graph saved without column hints (model mode, hand edits) still has to
  // fit: derive from breadth-first order but keep it within seven columns.
  const DERIVED_MAX_COL = 6;
  for (const node of nodes) {
    const hinted = Number.isInteger(node.col) ? node.col : Math.min(DERIVED_MAX_COL, rank.get(node.id) ?? 0);
    const col = Math.max(0, Math.min(40, hinted));
    cols.set(node.id, col);
    maxCol = Math.max(maxCol, col);
  }

  const width = g.canvasPadding * 2 + maxCol * g.colStep + g.nodeWidth;

  const byLane = new Map(STAGE_IDS.map((id) => [id, []]));
  for (const node of nodes) (byLane.get(node.stage) || byLane.get('process')).push(node);
  for (const list of byLane.values()) {
    list.sort((a, b) => (cols.get(a.id) - cols.get(b.id)) || ((rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0)));
  }

  let cursorY = g.canvasPadding;
  const lanes = [];
  const positions = new Map();
  STAGE_IDS.forEach((stage, index) => {
    const list = byLane.get(stage) || [];
    const seats = new Map();
    const placed = [];
    for (const node of list) {
      const col = cols.get(node.id);
      const row = seats.get(col) || 0;
      seats.set(col, row + 1);
      placed.push({ node, col, row });
    }
    const rowCount = Math.max(1, ...seats.values());
    const laneHeight = g.laneHeader + g.lanePaddingY * 2 + rowCount * g.nodeHeight + (rowCount - 1) * g.rowGap;
    lanes.push({
      id: stage,
      label: PROCESS_STAGES[index].label,
      labelEn: PROCESS_STAGES[index].labelEn,
      number: String(index + 1).padStart(2, '0'),
      x: g.canvasPadding,
      y: cursorY,
      w: width - g.canvasPadding * 2,
      h: laneHeight,
    });
    for (const { node, col, row } of placed) {
      positions.set(node.id, {
        id: node.id,
        x: g.canvasPadding + col * g.colStep,
        y: cursorY + g.laneHeader + g.lanePaddingY + row * (g.nodeHeight + g.rowGap),
        w: g.nodeWidth,
        h: g.nodeHeight,
        column: col,
        row,
        lane: index,
        stage,
      });
    }
    cursorY += laneHeight + g.laneGap;
  });

  const height = cursorY - g.laneGap + g.canvasPadding + 46;
  const laneOf = (pos) => lanes[pos.lane];
  const radius = g.cornerRadius;

  // Orthogonal polyline with rounded corners.
  const roundPath = (points) => {
    const pts = points.filter((point, index) => index === 0
      || Math.abs(point.x - points[index - 1].x) > 0.01
      || Math.abs(point.y - points[index - 1].y) > 0.01);
    if (pts.length === 0) return '';
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length - 1; i += 1) {
      const prev = pts[i - 1];
      const cur = pts[i];
      const next = pts[i + 1];
      const inLen = Math.hypot(cur.x - prev.x, cur.y - prev.y);
      const outLen = Math.hypot(next.x - cur.x, next.y - cur.y);
      if (inLen < 0.01 || outLen < 0.01) continue;
      const rr = Math.min(radius, inLen / 2, outLen / 2);
      const ux = (cur.x - prev.x) / inLen;
      const uy = (cur.y - prev.y) / inLen;
      const vx = (next.x - cur.x) / outLen;
      const vy = (next.y - cur.y) / outLen;
      d += ` L ${cur.x - ux * rr} ${cur.y - uy * rr} Q ${cur.x} ${cur.y} ${cur.x + vx * rr} ${cur.y + vy * rr}`;
    }
    const last = pts[pts.length - 1];
    return `${d} L ${last.x} ${last.y}`;
  };

  // Parallel wires get their own channel so they never overlap.
  const verticalChannels = new Map();
  const horizontalChannels = new Map();
  const takeVertical = (key, base) => {
    const used = verticalChannels.get(key) || 0;
    verticalChannels.set(key, used + 1);
    return base + used * 11;
  };
  const takeHorizontal = (key, base) => {
    const used = horizontalChannels.get(key) || 0;
    horizontalChannels.set(key, used + 1);
    return base + used * 9;
  };

  const edges = [];
  for (const edge of graph.edges || []) {
    const from = positions.get(edge.from);
    const to = positions.get(edge.to);
    if (!from || !to) continue;
    const sameLane = from.lane === to.lane;
    const sameColumn = from.column === to.column;
    const y1 = from.y + from.h / 2;
    const y2 = to.y + to.h / 2;
    const cxA = from.x + from.w / 2;
    const cxB = to.x + to.w / 2;
    let points;
    let labelX;
    let labelY;

    if (sameColumn) {
      const down = y2 > y1;
      points = [
        { x: cxA, y: down ? from.y + from.h : from.y },
        { x: cxA, y: down ? to.y : to.y + to.h },
      ];
      labelX = cxA + 18;
      labelY = (points[0].y + points[1].y) / 2;
    } else if (sameLane) {
      const right = cxB > cxA;
      const x1 = right ? from.x + from.w : from.x;
      const x2 = right ? to.x : to.x + to.w;
      points = [{ x: x1, y: y1 }, { x: x2, y: y1 }];
      labelX = (x1 + x2) / 2;
      labelY = y1 - (from.h / 2 + 14);
    } else {
      // Run in the column gutter, cross in the lane gutter, then enter the
      // target from its top (target below) or bottom (target above).
      const right = cxB > cxA;
      const below = y2 > y1;
      const vBase = right ? from.x + from.w + 24 : from.x - 24;
      const channelX = takeVertical(`v:${Math.round(right ? from.x + from.w : from.x)}`, vBase);
      const boundary = below
        ? laneOf(from).y + laneOf(from).h + g.laneGap / 2
        : laneOf(from).y - g.laneGap / 2;
      const channelY = takeHorizontal(`h:${Math.round(boundary)}`, boundary);
      const entryY = below ? to.y : to.y + to.h;
      points = [
        { x: right ? from.x + from.w : from.x, y: y1 },
        { x: channelX, y: y1 },
        { x: channelX, y: channelY },
        { x: cxB, y: channelY },
        { x: cxB, y: entryY },
      ];
      labelX = (channelX + cxB) / 2;
      labelY = channelY - 9;
    }

    edges.push({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      kind: edge.kind,
      label: edge.label,
      d: roundPath(points),
      labelX,
      labelY,
      labelW: edge.label ? edgeLabelWidth(edge.label) : 0,
    });
  }

  // Keep labels from colliding with each other. The candidate position must be
  // part of the loop condition and the loop must be bounded: an unconditional
  // `row += 1` here used to spin forever on the host thread as soon as two
  // labels overlapped, freezing the whole app while a business was opened.
  const placedLabels = [];
  for (const edge of edges) {
    if (!edge.label) continue;
    const half = edge.labelW / 2 + 6;
    const baseY = edge.labelY;
    let row = 0;
    let candidateY = baseY;
    const collides = (y) => placedLabels.some((item) => Math.abs(item.y - y) < 14 && Math.abs(item.x - edge.labelX) < item.half + half);
    while (row < 16 && collides(candidateY)) {
      row += 1;
      candidateY = baseY - row * 16;
    }
    placedLabels.push({ x: edge.labelX, half, y: candidateY });
    edge.labelY = candidateY;
  }

  return {
    width,
    height,
    lanes,
    columns: lanes.map((lane) => ({ id: lane.id, label: lane.label, labelEn: lane.labelEn, x: lane.x, w: lane.w })),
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
