import path from 'node:path';
import { scanProject } from './scanner.js';
import { nextVersion, versionFolder, writeSnapshot } from './artifacts.js';
import { commitSnapshot } from './git.js';
import { buildWiki } from './wiki.js';
import { moduleIds, normalizeProjectConfig } from './project-config.js';
import { startArchitectureJob } from './archify-jobs.js';
import { ProcessStore } from './process/store.js';

function statusForHealth(health) {
  if (health >= 80) return 'ok';
  if (health >= 65) return 'warn';
  return 'risk';
}

export async function analyzeProject({ project, registry, llm, useModel = false, commit = false, version, onProgress, modelSelection = null, modelMaxTokens = null, modelTimeoutMs = null, architecture: withArchitecture = true, enabledModules = null }) {
  if (!project?.path) throw new Error('project path is missing');
  const emit = async (stage, progress) => { if (onProgress) await onProgress({ stage, progress }); };
  const requestedModules = Array.isArray(enabledModules) && enabledModules.length
    ? enabledModules
    : (Array.isArray(project.enabledModules) && project.enabledModules.length ? project.enabledModules : moduleIds());
  const enabled = new Set(requestedModules);
  const config = normalizeProjectConfig({
    projectType: project.projectType,
    tags: project.tags,
    enabledModules: requestedModules,
    configSource: project.configSource,
    configUpdatedAt: project.configUpdatedAt,
  }, { detected: { type: project.type, stack: project.stack } });
  await emit('读取项目文件', 8);
  const scan = await scanProject(project.path, { projectId: project.id, enabledModules: [...enabled] });
  await emit('生成系统画像', 58);
  let model = null;
  if (useModel && llm) {
    model = await llm.enrich(scan, { modelSelection, maxTokens: modelMaxTokens || undefined, timeoutMs: modelTimeoutMs || undefined });
    if (model && !model.skipped) {
      if (model.summary) scan.summary = model.summary;
      if (model.kind) scan.kind = model.kind;
      if (model.confidence != null) scan.confidence = model.confidence;
      if (model.dddLevel) scan.ddd.level = model.dddLevel;
      if (model.risks?.length) {
        scan.risks.push(...model.risks.map((title, index) => ({
          id: `model-risk-${index + 1}`,
          severity: 'low',
          title,
          detail: '由 DSH 模型补充的观察项。',
          evidence: model.meta?.model || 'DSH model',
        })));
        scan.counts.risks = scan.risks.length;
      }
    }
  }

  await emit('提取规范与需求', 72);
  const wiki = enabled.has('wiki') ? buildWiki(scan, { projectName: project.name }) : null;
  if (wiki && useModel && llm?.enrichWiki && model?.meta?.status === 'ok') {
    const enriched = await llm.enrichWiki(wiki, scan, { projectName: project.name, modelSelection, maxTokens: modelMaxTokens || undefined, timeoutMs: modelTimeoutMs || undefined });
    wiki.model = enriched?.meta || null;
    if (enriched?.changed) wiki.source = 'model+scan';
  }
  if (wiki) await emit('构建业务 Wiki', 84);
  const snapshotVersion = version || (await nextVersion(project.path));
  const portraitEnabled = withArchitecture !== false && enabled.has('portrait');
  const queuedArchitecture = portraitEnabled ? {
    version: snapshotVersion,
    folder: versionFolder(snapshotVersion),
    status: 'queued',
    stage: 'queued',
    stageLabel: '排队',
    progress: 0,
    startedAt: new Date().toISOString(),
    generatedAt: null,
    componentCount: null,
    connectionCount: null,
    generator: 'archify+agent',
    source: 'archify+agent',
    model: null,
    error: null,
  } : null;
  await emit('写入 .arcvista 快照', 94);
  // Business processes are user-editable project artifacts: the snapshot only
  // carries a summary + graphs so version history and platform sync see them.
  const processStore = enabled.has('process') ? new ProcessStore(project.path) : null;
  const process = processStore ? await processStore.payload().catch(() => null) : null;
  const processFiles = processStore ? await processStore.artifactFiles().catch(() => []) : [];
  const artifacts = await writeSnapshot({
    root: project.path,
    project,
    scan,
    model,
    wiki,
    version: snapshotVersion,
    architecture: queuedArchitecture,
    config,
    process,
    processFiles,
  });
  let architectureJob = null;
  if (portraitEnabled) {
    await emit('排队生成系统架构图', 97);
    try {
      architectureJob = await startArchitectureJob({
        project,
        snapshot: artifacts.snapshot,
        llm,
        modelSelection,
        options: {
          version: snapshotVersion,
          commit: commit === true,
          maxTokens: modelMaxTokens || undefined,
          modelTimeoutMs: modelTimeoutMs || undefined,
        },
      });
    } catch (error) {
      await emit('系统架构图排队失败', 99);
      architectureJob = { started: false, error: String(error?.message || error) };
    }
  }
  const artifactCommit = commit
    ? await commitSnapshot(project.path, snapshotVersion, `chore(arcvista): snapshot ${snapshotVersion}`)
    : { committed: false, reason: 'not-requested' };

  if (registry) {
    await registry.update(project.id, {
      kind: artifacts.snapshot.kind,
      health: artifacts.snapshot.health,
      status: statusForHealth(artifacts.snapshot.health),
      latestVersion: snapshotVersion,
      lastAnalyzedAt: artifacts.snapshot.createdAt,
    });
  }

  await emit('完成', 100);
  return {
    project: { ...project, kind: artifacts.snapshot.kind, health: artifacts.snapshot.health, latestVersion: snapshotVersion },
    snapshot: artifacts.snapshot,
    profile: artifacts.profile,
    model: model?.meta || null,
    artifacts: {
      dir: path.join(project.path, '.arcvista'),
      file: artifacts.file,
      manifest: artifacts.manifest,
    },
    artifactCommit,
    architecture: queuedArchitecture,
    architectureJob,
    scan,
    wiki,
  };
}
