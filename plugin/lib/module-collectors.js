import { scanProject } from './scanner.js';
import { factsHash } from './module-registry.js';

export async function collectModuleInput({ module, project, version, runId }) {
  if (module.id !== 'endpoints') throw new Error(`COLLECTOR_NOT_IMPLEMENTED:${module.id}`);
  const scan = await scanProject(project.path);
  const data = { endpoints: scan.endpoints || [] };
  return {
    runId,
    moduleId: module.id,
    version,
    projectId: project.id,
    projectRoot: project.path,
    collected: { data, factsHash: factsHash(data), generatedAt: new Date().toISOString() },
    previous: null,
    changeSummary: '',
  };
}
