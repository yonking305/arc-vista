import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

function promptFor(module, input) {
  return [
    `你是 ArcVista 的「${module.label}」模块 agent。`,
    '只分析提供的 facts；不要改写 facts 中的数字、路径或端点。',
    '返回符合 outputSchema 的 JSON，包含 moduleId、version、status、factsHash、facts、summary、findings、evidence。',
    JSON.stringify(input.collected.data),
  ].join('\n');
}

export function createModuleRunner({ subagents, sessions, collectors, registry }) {
  async function run({ project, moduleId, supervisor, runId, version, signal }) {
    const module = registry.getRunnableModule(moduleId);
    const input = await collectors.collectModuleInput({ module, project, version, runId });
    const inputDir = path.join(project.path, '.arcvista', 'runs', runId, 'input');
    await mkdir(inputDir, { recursive: true });
    await writeFile(path.join(inputDir, `${moduleId}.json`), `${JSON.stringify(input, null, 2)}\n`, 'utf8');

    const activation = await subagents.startActivation({
      provider: 'spawn',
      parent: supervisor.agent,
      label: module.label,
      name: moduleId,
      prompt: [{ type: 'text', text: promptFor(module, input) }],
      signal,
      delivery: 'caller',
      outputSchema: module.outputSchema,
      agentOptions: module.agentOptions || undefined,
    });
    const activationResult = await activation.result;
    const result = activationResult.structured || JSON.parse(activationResult.output?.[0]?.text || '{}');
    const validated = registry.validateModuleResult(moduleId, result, input.collected.factsHash);
    const resultDir = path.join(project.path, '.arcvista', 'runs', runId, 'modules', moduleId);
    await mkdir(resultDir, { recursive: true });
    await writeFile(path.join(resultDir, 'result.json'), `${JSON.stringify(validated, null, 2)}\n`, 'utf8');
    await sessions.setModule(project.id, moduleId, activation.childId, version);
    return validated;
  }

  return { run };
}
