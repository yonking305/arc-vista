import { createHash } from 'node:crypto';

export const ENDPOINT_RESULT_SCHEMA = {
  type: 'object',
  properties: {
    moduleId: { type: 'string', const: 'endpoints' },
    version: { type: 'string' },
    status: { type: 'string', enum: ['ready', 'failed'] },
    factsHash: { type: 'string' },
    facts: { type: 'object' },
    summary: { type: 'string' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          detail: { type: 'string' },
          severity: { type: 'string', enum: ['low', 'medium', 'high'] },
        },
        required: ['title'],
      },
    },
    evidence: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          line: { type: 'integer' },
          label: { type: 'string' },
        },
        required: ['path', 'label'],
      },
    },
    warnings: { type: 'array', items: { type: 'string' } },
    error: { type: 'string' },
  },
  required: ['moduleId', 'version', 'status', 'factsHash', 'facts', 'summary', 'findings', 'evidence'],
};

export const MODULE_DEFINITIONS = [
  { id: 'overview', label: '概览', group: 'discovery', description: '聚合项目概览', model: 'fast', status: 'planned' },
  { id: 'portrait', label: '系统画像', group: 'discovery', description: '生成系统架构与下钻', model: 'strong', status: 'planned' },
  { id: 'codegraph', label: '代码图谱', group: 'discovery', description: 'Graphify 代码图谱', model: 'fast', status: 'planned' },
  {
    id: 'endpoints', label: '接口清单', group: 'contract', description: '扫描接口、服务与鉴权', model: 'fast', status: 'ready',
    outputSchema: ENDPOINT_RESULT_SCHEMA, agentOptions: null,
  },
  { id: 'conventions', label: '规范', group: 'contract', description: '检查工程规范', model: 'fast', status: 'planned' },
  { id: 'wiki', label: '业务 Wiki', group: 'knowledge', description: '生成业务 Wiki', model: 'strong', status: 'planned' },
  { id: 'workflow', label: '工作流 (Comet)', group: 'knowledge', description: '识别 Comet / OpenSpec 工作流', model: 'fast', status: 'planned' },
];

export function listModules() {
  return MODULE_DEFINITIONS.map(({ id, label, group, description, model, status }) => ({ id, label, group, description, model, status }));
}

export function getModule(id) {
  const module = MODULE_DEFINITIONS.find((item) => item.id === id);
  if (!module) throw new Error(`UNKNOWN_MODULE:${id}`);
  return module;
}

export function getRunnableModule(id) {
  const module = getModule(id);
  if (module.status !== 'ready') throw new Error(`MODULE_NOT_IMPLEMENTED:${id}`);
  return module;
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function factsHash(value) {
  return `sha256:${createHash('sha256').update(stableJson(value)).digest('hex')}`;
}

export function validateModuleResult(moduleId, result, expectedFactsHash = null) {
  if (!result || typeof result !== 'object') throw new Error('RESULT_NOT_OBJECT');
  if (result.moduleId !== moduleId) throw new Error('MODULE_ID_MISMATCH');
  if (typeof result.version !== 'string' || !result.version) throw new Error('VERSION_REQUIRED');
  if (!['ready', 'failed'].includes(result.status)) throw new Error('STATUS_INVALID');
  if (result.status === 'failed' && typeof result.error !== 'string') throw new Error('ERROR_REQUIRED');
  if (typeof result.factsHash !== 'string') throw new Error('FACTS_HASH_REQUIRED');
  if (!result.facts || typeof result.facts !== 'object') throw new Error('FACTS_REQUIRED');
  if (factsHash(result.facts) !== result.factsHash) throw new Error('FACTS_HASH_MISMATCH');
  if (expectedFactsHash != null && expectedFactsHash !== result.factsHash) throw new Error('HOST_FACTS_HASH_MISMATCH');
  if (typeof result.summary !== 'string') throw new Error('SUMMARY_REQUIRED');
  if (!Array.isArray(result.findings)) throw new Error('FINDINGS_REQUIRED');
  if (!Array.isArray(result.evidence)) throw new Error('EVIDENCE_REQUIRED');
  return result;
}
