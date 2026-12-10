/**
 * Model prompts and their output sanitizers.
 *
 * Both prompts are strict-JSON by construction: the model return value goes
 * straight into `normalizeGraph` / the candidate merge, so nothing downstream
 * has to guess what shape it received.
 */
import { LIMITS, PROCESS_STAGES, safeRelativePath } from './flow.js';

const BUSINESS_NAME_LIMIT = 24;
const MAX_CANDIDATES = 20;

function text(value, limit) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, limit);
}

function clamp01(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0.5;
  return Math.round(Math.max(0, Math.min(1, number)) * 100) / 100;
}

export function buildIdentifyPrompt(facts) {
  return [
    '你是业务架构分析助手。根据下文的项目扫描事实，找出这个系统里可以画成业务流程图的**业务域**。',
    '粒度：领域模块级——像「订单」「支付」「库存」「会员」「结算」这样的业务域，不要按接口或单个功能点切分。',
    '数量：最多 20 个，宁少勿滥；只输出有代码证据支撑的域。',
    '输出：只输出一个 JSON 对象，不要 markdown 代码块，不要任何解释。',
    '{"businesses":[{"name":"订单","summary":"一句话说明该域负责什么业务","domainPaths":["事实里出现过的相对路径"],"evidence":[{"path":"事实里出现过的文件相对路径","label":"这条证据说明什么"}],"confidence":0.8}]}',
    '约束：',
    '- name 是 2-12 个字的中文业务名；summary 不超过 60 字；',
    '- domainPaths 最多 3 个，只能来自 facts 里的 units / modules 路径；',
    '- evidence 最多 3 条，path 必须是 facts 里出现过的文件路径；',
    '- confidence 是 0-1 的小数，没有把握就调低；',
    '- 系统里没有可识别的业务域时，返回 {"businesses":[]}。',
    '',
    'facts:',
    JSON.stringify(facts),
  ].join('\n');
}

export function sanitizeCandidates(parsed) {
  const list = Array.isArray(parsed?.businesses) ? parsed.businesses : [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const name = text(item.name, BUSINESS_NAME_LIMIT);
    if (!name) continue;
    const key = name.toLowerCase().replace(/\s+/g, '-');
    if (seen.has(key)) continue;
    seen.add(key);
    const domainPaths = Array.isArray(item.domainPaths)
      ? item.domainPaths.map((value) => safeRelativePath(value)).filter(Boolean).slice(0, 3)
      : [];
    const evidence = Array.isArray(item.evidence)
      ? item.evidence
        .filter((entry) => entry && typeof entry === 'object' && safeRelativePath(entry.path))
        .slice(0, 3)
        .map((entry) => ({ path: safeRelativePath(entry.path), label: text(entry.label, 60) }))
      : [];
    out.push({
      key: key.slice(0, 60),
      name,
      summary: text(item.summary, 160),
      domainPaths,
      evidence,
      confidence: clamp01(item.confidence),
    });
    if (out.length >= MAX_CANDIDATES) break;
  }
  return out;
}

export function buildFlowPrompt(facts) {
  const stages = PROCESS_STAGES.map((stage) => `${stage.id}=${stage.label}`).join(' / ');
  return [
    `你是业务流程建模助手。为业务域「${facts?.business?.name || '未命名业务'}」画一张业务流程图。`,
    '只使用下文的事实与源码，不要臆造不存在的模块、接口、外部系统或权限。',
    '输出：只输出一个 JSON 对象，不要 markdown 代码块，不要任何解释。',
    '{"nodes":[{"id":"n1","type":"start|step|decision|end|subflow","stage":"trigger|validate|process|persist|notify|respond","title":"业务动作","detail":"业务规则或异常说明","owner":"相对目录","evidence":[{"path":"事实里的相对路径","label":"证据说明"}]}],"edges":[{"from":"n1","to":"n2","label":"条件或结果","kind":"normal|failure|async"}]}',
    '硬性要求：',
    '1. 有且仅有 1 个 type=start 的节点（stage=trigger），至少 1 个 type=end 的节点；',
    '2. decision 节点必须有至少 2 条出边，边的 label 写明条件（例如「库存充足」/「库存不足」）；',
    `3. 节点总数 6-${LIMITS.nodes > 24 ? 24 : LIMITS.nodes}，覆盖主路径与关键失败路径；`,
    `4. stage 只能取这 6 个值：${stages}；`,
    '5. 节点标题描述业务动作（如「校验库存」「生成订单」），不要写代码结构（不要写「调用 InventoryService」）；',
    '6. detail 写业务规则、参与角色或异常处理，不要复述标题；',
    '7. 失败或异常路径用 kind=failure，异步动作（消息、回调）用 kind=async；',
    '8. 同一业务域里若包含多条独立流程，用 type=subflow 的节点表示子流程名称，不要展开。',
    '',
    'facts:',
    JSON.stringify(facts),
  ].join('\n');
}

/** Keep only what the graph normalizer understands; it does the real work. */
export function sanitizeFlow(parsed) {
  if (!parsed || typeof parsed !== 'object') return { nodes: [], edges: [] };
  return {
    nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
    edges: Array.isArray(parsed.edges) ? parsed.edges : [],
  };
}

/**
 * Archify workflow candidate prompt.
 *
 * The model authors the diagram in Archify's own schema; the host validates it
 * with the official CLI and then maps it back into the editable process graph.
 * Lanes carry our fixed stages so the mapping is lossless.
 */
export function buildArchifyFlowPrompt(facts) {
  const lanes = PROCESS_STAGES.map((stage) => `${stage.id}=${stage.label}`).join(' / ');
  return [
    `你是业务流程建模助手。用 Archify 的 workflow 图表达业务域「${facts?.business?.name || '未命名业务'}」的流程。`,
    '只使用下文事实与源码，不要臆造不存在的模块、接口、外部系统或权限。',
    '输出：只输出一个 JSON 对象（Archify workflow candidate），不要 markdown 代码块，不要任何解释。',
    '{"schema_version":2,"diagram_type":"workflow","meta":{"title":"业务名","output":"flow.html","locale":"zh-CN","quality_profile":"standard"},"lanes":[{"id":"trigger","label":"触发"}],"nodes":[{"id":"n1","lane":"trigger","col":0,"type":"frontend","label":"业务动作","sublabel":"业务说明","tag":"start"}],"edges":[{"id":"e1","from":"n1","to":"n2","label":"条件","variant":"default"}]}',
    '字段约束：',
    `- lanes 必须恰好是这 6 个，id 与 label 原样照抄：${lanes}；`,
    '- nodes[]：id 唯一（小写字母/数字/连字符）；lane 取 6 个阶段 id 之一；col 取 0-5 的整数表示流程先后，同一 lane 内 col 不可重复；',
    '- nodes[]：type 取 frontend|backend|database|cloud|security|messagebus|external；label ≤ 12 字；sublabel ≤ 24 字；',
    '- nodes[]：tag 只能是 start|step|decision|end|subflow，用来标记节点类型；',
    '- edges[]：from/to 必须是已有节点 id；label 写条件或结果（≤ 12 字）；variant 取 default|dashed|security（失败/异常用 security，异步用 dashed）；',
    '业务约束：',
    '1. 恰有 1 个 tag=start，至少 1 个 tag=end；',
    '2. tag=decision 的节点至少 2 条出边，边的 label 写明分支条件（例如「库存充足」/「库存不足」）；',
    '3. 节点 6-24 个，每个 lane 最多 5 个；',
    '4. label 描述业务动作（「校验库存」「生成订单」），不要写代码结构（不要写「调用 InventoryService」）；',
    '5. sublabel 写业务规则、参与角色或异常处理，不要复述 label；不要放接口路径或长英文（Archify 会按节点宽度做布局校验，超长直接失败）；',
    '6. 同一业务域里若包含多条独立流程，用 tag=subflow 的节点表示子流程名称，不要展开。',
    '',
    'facts:',
    JSON.stringify(facts),
  ].join('\n');
}
