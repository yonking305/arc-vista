import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const RUN_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

function assertRunId(runId) {
  if (typeof runId !== 'string' || !RUN_ID_PATTERN.test(runId) || runId === '.' || runId === '..') {
    throw new Error('INVALID_RUN_ID');
  }
}

// The parent's subagent catalog reserves a child name for the life of the
// Supervisor, so a stable moduleId would collide on the next run. Hash the run
// id into a fixed-length suffix that always satisfies DSH's name rules.
function activationName(moduleId, runId) {
  const slug = moduleId.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 21).replace(/-+$/g, '');
  const prefix = (/^[a-z]/.test(slug) ? slug : `module-${slug}`).slice(0, 21).replace(/-+$/g, '');
  const suffix = createHash('sha256').update(runId).digest('hex').slice(0, 10);
  return `${prefix}-${suffix}`;
}

function promptFor(module, input, inputFile, projectRoot) {
  const hostFactsHash = input.collected.factsHash;
  return [
    `你是 ArcVista 的「${module.label}」模块 agent，只读分析，不得修改项目文件。`,
    '只分析提供的 facts；不要改写 facts 中的数字、路径或端点。',
    `输入文件：${inputFile}`,
    `projectRoot: ${projectRoot}`,
    `runId: ${input.runId}`,
    `collected.factsHash: ${hostFactsHash}`,
    '返回符合 outputSchema 的 JSON，包含 moduleId、version、status、factsHash、facts、summary、findings、evidence。',
    `返回结果中的 factsHash 必须逐字等于 ${hostFactsHash}；facts 必须与下方事实完全一致，不得修改。`,
    JSON.stringify(input.collected.data),
  ].join('\n');
}

export function createModuleRunner({ subagents, sessions, collectors, registry }) {
  async function run({ project, moduleId, supervisor, runId, version, signal }) {
    assertRunId(runId);
    const module = registry.getRunnableModule(moduleId);
    const projectRoot = path.resolve(project.path);
    const input = await collectors.collectModuleInput({ module, project, version, runId });
    const inputDir = path.join(projectRoot, '.arcvista', 'runs', runId, 'input');
    const inputFile = path.join(inputDir, `${moduleId}.json`);
    await mkdir(inputDir, { recursive: true });
    await writeFile(inputFile, `${JSON.stringify(input, null, 2)}\n`, 'utf8');

    const activation = await subagents.startActivation({
      provider: 'spawn',
      parent: supervisor.agent,
      label: module.label,
      name: activationName(moduleId, runId),
      agentPreset: 'arcvista-module',
      prompt: [{ type: 'text', text: promptFor(module, input, inputFile, projectRoot) }],
      signal,
      delivery: 'caller',
      outputSchema: module.outputSchema,
      agentOptions: module.agentOptions || undefined,
    });
    const activationResult = await activation.result;
    const result = activationResult.structured || JSON.parse(activationResult.output?.[0]?.text || '{}');
    const validated = registry.validateModuleResult(moduleId, result, input.collected.factsHash);
    const resultDir = path.join(projectRoot, '.arcvista', 'runs', runId, 'modules', moduleId);
    await mkdir(resultDir, { recursive: true });
    await writeFile(path.join(resultDir, 'result.json'), `${JSON.stringify(validated, null, 2)}\n`, 'utf8');
    await sessions.setModule(project.id, moduleId, activation.childId, version);
    return validated;
  }

  return { run };
}
