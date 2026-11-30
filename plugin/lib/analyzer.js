import path from 'node:path';
import { scanProject } from './scanner.js';
import { nextVersion, versionFolder, writeSnapshot } from './artifacts.js';
import { commitSnapshot } from './git.js';
import { buildWiki } from './wiki.js';
import { generateArchitectureArtifact } from './portrait.js';

function statusForHealth(health) {
  if (health >= 80) return 'ok';
  if (health >= 65) return 'warn';
  return 'risk';
}

export async function analyzeProject({ project, registry, llm, useModel = false, commit = false, version, onProgress, modelSelection = null, architecture: withArchitecture = true }) {
  if (!project?.path) throw new Error('project path is missing');
  const emit = async (stage, progress) => { if (onProgress) await onProgress({ stage, progress }); };
  await emit('读取项目文件', 8);
  const scan = await scanProject(project.path);
  await emit('生成系统画像', 58);
  let model = null;
  if (useModel && llm) {
    model = await llm.enrich(scan, { modelSelection });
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
  const wiki = buildWiki(scan, { projectName: project.name });
  if (useModel && llm?.enrichWiki && model?.meta?.status === 'ok') {
    const enriched = await llm.enrichWiki(wiki, scan, { projectName: project.name, modelSelection });
    wiki.model = enriched?.meta || null;
    if (enriched?.changed) wiki.source = 'model+scan';
  }
  await emit('构建业务 Wiki', 84);
  const snapshotVersion = version || (await nextVersion(project.path));
  await emit('生成系统架构图', 90);
  let architecture = null;
  if (withArchitecture !== false) {
    try {
      architecture = await generateArchitectureArtifact(project, {
        version: snapshotVersion,
        coverage: scan.coverage,
        payload: scan,
      }, { version: snapshotVersion });
    } catch (error) {
      architecture = {
        version: snapshotVersion,
        folder: versionFolder(snapshotVersion),
        status: 'failed',
        generatedAt: null,
        componentCount: 0,
        connectionCount: 0,
        generator: 'archify',
        error: String(error?.message || error),
      };
    }
  }
  await emit('写入 .arcvista 快照', 96);
  const artifacts = await writeSnapshot({
    root: project.path,
    project,
    scan,
    model,
    wiki,
    version: snapshotVersion,
    architecture,
  });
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
    architecture,
    scan,
    wiki,
  };
}
