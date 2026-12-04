/**
 * Compose the non-interactive Archify authoring prompt. The plugin cannot run
 * the skill's interactive agent loop, so the bundled skill material, schema and
 * one official example become the system prompt; project facts and the output
 * contract become the user prompt.
 */
import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = process.env.ARCVISTA_DATA || path.join(os.homedir(), '.dsh', 'arcvista');
let materialCache = null;

function resolveSkillRoot() {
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
  const root = resolveSkillRoot();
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

const OUTPUT_CONTRACT = `只输出一个 JSON 对象，不要 Markdown 围栏，不要解释。结构：
{"candidate": { ...一个完整的 Archify architecture candidate... }}
- candidate.schema_version = 1，candidate.diagram_type = "architecture"
- candidate.meta 至少包含 title、subtitle、quality_profile: "showcase"、output: "architecture.html"
- components：12-18 个；覆盖全部独立前端/小程序、网关和主要后端服务；基础设施合并为一个平台节点，公共库用关系或卡片表达而不单列节点。
- 每个 component 必须包含 id、type、label；尽量补充 sublabel、tag、pos、size、sources；type 使用 frontend/backend/cloud/database/security/messagebus/external。
- sources 只能引用事实包“可用证据路径”里的文件；可以给 path、line、end_line、label；不确定行号时省略 line/end_line。
- connections：18-28 条主干，把网关路由、服务调用、Feign/HTTP/calls/imports 转成有向关系；label 用配置里的短名称（如 Path=/adm/**、登录 Feign、HTTP），最多 15 个显示字符（宽字符算 2），不要放完整 URL 或长接口路径；不要输出 fromSide/toSide/route/via。
- cards：4-6 张项目特定的要点卡，例如入口与路由、服务边界与鉴权、数据与消息、仓库与构建、风险；不要写空泛的“规模”套话。
- 不要编造事实包没有的组件、技术、路由或文件。`;

const DRILL_CONTRACT = `只输出一个 JSON 对象，不要 Markdown 围栏，不要解释。结构：
{"candidate": { ...一个聚焦当前下钻节点的 Archify architecture candidate... }, "detail": { ...节点详情... }}
candidate 规则同上，但中心是当前节点：展示它内部可识别的模块/包，以及它的直接上游/下游；4-10 个 component 即可。
detail 结构：
{"summary":"一句话职责","responsibilities":["..."],"entrypoints":[{"method":"GET","path":"/x","auth":"登录"}],"data":[{"name":"...","tech":"..."}],"dependencies":[{"name":"...","direction":"upstream|downstream","label":"..."}],"risks":["..."],"evidence":[{"path":"...","line":1,"end_line":5,"label":"..."}]}
detail 只能使用事实包中的接口、文件、配置；sources/evidence 只能引用“可用证据路径”。`;

function systemPrompt(material) {
  return [
    '你是 ArcVista 的 Archify 架构作者，正在非交互地执行随包 Archify skill。',
    '你只有一个回合：不能调用工具、不能读取未提供的文件；所有事实必须来自用户提供的事实包。',
    '目标是产出可直接交给 `archify deliver architecture` 的 candidate JSON，质量档位 showcase。',
    '下面是你必须遵守的 Archify skill、仓库证据规则、schema 和一个官方示例；示例只教形状，不要复制它的项目事实。',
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

export async function buildArchitecturePrompt({ project, context, customPrompt = '' }) {
  const material = await materials();
  const user = [
    '# 任务',
    `为项目「${project.name}」生成系统总体架构 candidate。`,
    '优先表达真实入口、网关路由、服务边界、鉴权、数据与消息；不要退化成只有 8 个组件的结构草图。',
    '只根据事实包和随包 Archify skill/schema 生成；不要读取、引用或对齐项目里任何已有架构图、候选 candidate 或旧产物。',
    '组件控制在 12-18 个：覆盖全部独立前端/小程序、网关和主要后端服务；MySQL/Redis/Kafka/Nacos/OSS 等基础设施合并为一个平台节点；Feign/Common 等公共库用关系或卡片表达，不单列节点。',
    '关系只保留 18-28 条主干（入口、网关路由、服务调用、数据依赖）；不要为每个基础设施画边。组件按客户端/网关/服务/平台分层摆放，pos/size 留足间距。',
    '不要输出 fromSide、toSide、route 或 via；全部交给 Archify 自动路由，避免自己画出交叉。',
    '',
    '# 事实包',
    context.text,
    '',
    '# 输出契约',
    OUTPUT_CONTRACT,
    customPrompt ? `\n# 用户额外要求\n${String(customPrompt).slice(0, 2000)}` : '',
  ].join('\n');
  return { system: systemPrompt(material), user };
}

export async function buildDrilldownPrompt({ project, context, customPrompt = '' }) {
  const material = await materials();
  const user = [
    '# 任务',
    `为项目「${project.name}」的下钻节点「${context.node?.label || context.node?.id}」生成聚焦子架构 candidate 与节点详情 detail。`,
    '子图要能解释这个节点内部由什么组成、它依赖谁、谁依赖它；详情要给出可执行的入口、数据、风险和证据。',
    '',
    '# 事实包',
    context.text,
    '',
    '# 输出契约',
    DRILL_CONTRACT,
    customPrompt ? `\n# 用户额外要求\n${String(customPrompt).slice(0, 2000)}` : '',
  ].join('\n');
  return { system: systemPrompt(material), user };
}
