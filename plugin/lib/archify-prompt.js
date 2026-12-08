/**
 * Compose the Archify authoring prompt for the scoped DSH agent.
 *
 * The plugin does not ask a model for a one-shot JSON candidate anymore: the
 * agent owns the authoring loop and calls the `archify` tool (validate →
 * finalize), exactly like the Archify skill's own workflow. The bundled skill,
 * schema and example become the system prompt; project facts and the tool
 * contract become the user prompt.
 */
import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = process.env.ARCVISTA_DATA || path.join(os.homedir(), '.dsh', 'arcvista');
const TOOL_NAME = 'archify';
let materialCache = null;

export function resolveArchifySkillRoot() {
  const installed = path.join(DATA_DIR, 'packages', 'archify');
  try {
    const versions = readdirSync(installed, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort().reverse();
    for (const version of versions) {
      const candidate = path.join(installed, version);
      if (existsSync(path.join(candidate, 'SKILL.md')) && existsSync(path.join(candidate, 'schemas', 'architecture.schema.json'))) return candidate;
    }
  } catch { /* not installed */ }
  const source = path.join(ROOT, '..', 'platform', 'subplugins', 'archify');
  if (existsSync(path.join(source, 'SKILL.md'))) return source;
  const legacy = path.join(ROOT, 'skills', 'archify');
  return existsSync(path.join(legacy, 'SKILL.md')) ? legacy : null;
}

async function readMaterial(root, rel, limit) {
  try {
    const text = await readFile(path.join(root, rel), 'utf8');
    return text.slice(0, limit);
  } catch {
    return '';
  }
}

async function materials() {
  const root = resolveArchifySkillRoot();
  if (!root) throw new Error('未找到 Archify Skill：请先在生态圈安装 Archify，或确认 platform/subplugins/archify 存在。');
  if (materialCache?.root === root && materialCache.skill) return materialCache;
  const [skill, repository, schema, example] = await Promise.all([
    readMaterial(root, 'SKILL.md', 18_000),
    readMaterial(root, 'references/repository-authoring.md', 10_000),
    readMaterial(root, 'schemas/architecture.schema.json', 8_000),
    readMaterial(root, 'examples/web-app.architecture.json', 4_000),
  ]);
  if (!skill) throw new Error(`Archify Skill 不完整：${root} 缺少 SKILL.md。`);
  materialCache = { root, skill, repository, schema, example };
  return materialCache;
}

const TOOL_CONTRACT = `# 工具契约
- 工具名：${TOOL_NAME}
- 参数：
  { candidate: <完整 architecture candidate 对象>, command: "validate" | "deliver" | "finalize", quality?: "standard" | "showcase", detail?: <下钻 detail 对象> }
- validate：只做 schema 与布局/路由校验，返回紧凑 diagnostics，不写 HTML；用于快速迭代。
- deliver / finalize：校验通过后写出 architecture.html；finalize 还带浏览器检查（更慢，更严格）。
- 每次调用最多返回 8 条诊断（每条 260 字符以内），并附带组件/关系数量；预算最多 10 次调用。
- 工具失败时返回 { ok: false, error, diagnostics }；按诊断修改 candidate 后再次调用，直到 ok=true。`;

function systemPrompt(material) {
  return [
    '你是 ArcVista 的 Archify 架构作者，在 DSH 内非交互地执行随包 Archify skill。',
    `你只有一个工具：${TOOL_NAME}。它把 candidate 写入版本产物目录，并调用官方 Archify CLI（validate / deliver / finalize）。`,
    '不要尝试读写文件、不要调用其他工具、不要把 candidate JSON 当作最终答复；画图只通过工具完成。',
    '',
    '工作方式（遵循 Archify skill 的 authoring 流程）：',
    '1. 读事实包，先确定抽象层级、用户主路径、必要的分支/返回、存储与信任边界；不要直接罗列目录。',
    '2. 按 SKILL 与 schema 写完整 candidate（components / boundaries / connections / cards / meta）。节点数、标签预算、命名与来源规则以 SKILL/schema 为准；示例只教形状，不得复制其事实。',
    '3. 先调用 {"command":"validate"}（快、不写 HTML）检查 schema 与布局；按诊断修改 candidate，重复直到 ok=true。',
    '4. 校验通过后调用 {"command":"finalize"} 生成最终 HTML；没有浏览器环境或需要快速交付时可用 {"command":"deliver"}。返回 ok=true 即完成，立即停止调用。',
    '5. diagnostics 中的 labelDx / labelDy / labelAt / labelSegment / via / fromSide / toSide 是权威修复建议；不得为通过校验而删除事实、来源、关系方向或卡片（确实需要精简时，先合并同层基础设施节点并保留语义）。',
    '6. 只使用事实包中出现的文件、接口与技术；不确定的内容不要画。',
    '',
    '=== Archify SKILL.md ===',
    material.skill,
    '',
    '=== Repository authoring / source evidence ===',
    material.repository,
    '',
    '=== Architecture schema ===',
    material.schema,
    '',
    '=== Official example (shape only) ===',
    material.example,
  ].join('\n');
}

function taskPrompt({ project, context, kind, node, customPrompt }) {
  const drilldown = kind === 'drilldown';
  const target = drilldown
    ? `为项目「${project.name}」的下钻节点「${node?.label || node?.id || 'node'}」生成聚焦子架构 candidate 与节点详情 detail。`
    : `为项目「${project.name}」生成系统总体架构 candidate。`;
  const lines = [
    '# 任务',
    target,
    drilldown
      ? '子图要解释这个节点内部由什么组成、它依赖谁、谁依赖它；detail 要给出可执行的入口、数据、风险与证据。'
      : '优先表达真实入口、网关路由、服务边界、鉴权、数据与消息；不要退化成只有几个组件的结构草图。',
    drilldown
      ? '组件 4-10 个；关系只保留这个节点的上下游与内部调用。'
      : '组件控制在 12-18 个：覆盖独立前端/小程序、网关与主要后端服务；MySQL/Redis/Kafka/Nacos 等基础设施合并为一个平台节点；Feign/Common 等公共库用关系或卡片表达，不单列节点。',
    '关系只保留主干（总体 18-28 条，下钻 8-16 条）；label 用配置里的短名称（如 Path=/adm/**、登录 Feign、HTTP），最多 15 个显示字符（宽字符算 2），不要放完整 URL 或长接口路径。',
    '组件按客户端/网关/服务/平台分层摆放；pos/size 由你按事实决定，插件不会覆盖。',
    '默认 quality=showcase；组件多、标签密或路由复杂时，可在工具参数里传 quality:"standard" 降低几何门槛（validate/deliver/finalize 都接受）。',
    '',
    '# 事实包',
    context.text,
    '',
    TOOL_CONTRACT,
  ];
  if (drilldown) {
    lines.push(
      '',
      '# detail 契约',
      '{"summary":"一句话职责","responsibilities":["..."],"entrypoints":[{"method":"GET","path":"/x","auth":"登录"}],"data":[{"name":"...","tech":"..."}],"dependencies":[{"name":"...","direction":"upstream|downstream","label":"..."}],"risks":["..."],"evidence":[{"path":"...","line":1,"end_line":5,"label":"..."}]}',
      'detail 只能使用事实包中的接口、文件与配置；evidence 只能引用“可用证据路径”。',
    );
  }
  if (drilldown && node?.kind === 'external') lines.push(
    '',
    '# 外部系统约束',
    '这个节点是外部系统，通常没有本地源码或配置。优先使用“用户额外要求”、邻居关系和接口线索推断；detail.evidence 可以为空，但 summary 与 risks 必须明确标注“外部系统 / 推断 / 低证据”。',
  );
  if (customPrompt) lines.push('', '# 用户额外要求', String(customPrompt).slice(0, 2000));
  return { system: null, user: lines.join('\n') };
}

/** Build system/user prompts for the scoped Archify authoring agent. */
export async function buildArchifyAuthoringPrompt({ project, context, kind = 'architecture', node = null, customPrompt = '' }) {
  const material = await materials();
  const task = taskPrompt({ project, context, kind, node, customPrompt });
  return { system: systemPrompt(material), user: task.user };
}
