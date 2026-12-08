import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { writeWiki } from './wiki.js';

export const ARTIFACT_DIR = '.arcvista';

function snapshotFileName(version) {
  const numeric = String(version || '').replace(/[^0-9]/g, '') || '1';
  return `v${numeric.padStart(3, '0')}.json`;
}

export function normalizeVersion(value) {
  const numeric = String(value || '').replace(/[^0-9]/g, '');
  return numeric ? `#${Number(numeric)}` : '#1';
}

export function versionFolder(value) {
  const numeric = String(value || '').replace(/[^0-9]/g, '') || '1';
  return `v${String(Number(numeric)).padStart(3, '0')}`;
}

export async function readSnapshots(root) {
  const dir = path.join(root, ARTIFACT_DIR, 'snapshots');
  let names;
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const snapshots = [];
  for (const name of names.filter((entry) => /^v\d+\.json$/.test(entry)).sort()) {
    try {
      const parsed = JSON.parse(await readFile(path.join(dir, name), 'utf8'));
      snapshots.push(parsed);
    } catch {
      // Ignore a partially written snapshot; the next analysis replaces it.
    }
  }
  return snapshots.sort((a, b) => Number(String(b.version).replace(/\D/g, '')) - Number(String(a.version).replace(/\D/g, '')));
}

export async function readSnapshot(root, version) {
  const normalized = normalizeVersion(version);
  const file = path.join(root, ARTIFACT_DIR, 'snapshots', snapshotFileName(normalized));
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

export async function nextVersion(root) {
  const snapshots = await readSnapshots(root);
  const max = snapshots.reduce((value, snapshot) => Math.max(value, Number(String(snapshot.version).replace(/\D/g, '')) || 0), 0);
  return `#${max + 1}`;
}

export function architectureRecord(architecture, version) {
  if (!architecture) return null;
  return {
    version: architecture.version || version,
    status: architecture.status || 'failed',
    stage: architecture.stage || null,
    stageLabel: architecture.stageLabel || null,
    progress: architecture.progress ?? null,
    generatedAt: architecture.generatedAt || null,
    startedAt: architecture.startedAt || null,
    finishedAt: architecture.finishedAt || null,
    durationMs: architecture.durationMs ?? null,
    artifact: architecture.htmlPath ? `${ARTIFACT_DIR}/archify/${architecture.folder}/architecture.html` : null,
    candidate: `${ARTIFACT_DIR}/archify/${architecture.folder}/candidate.json`,
    statusFile: `${ARTIFACT_DIR}/archify/${architecture.folder}/status.json`,
    componentCount: architecture.componentCount ?? null,
    connectionCount: architecture.connectionCount ?? null,
    generator: architecture.generator || 'archify',
    source: architecture.source || null,
    model: architecture.model || null,
    attempts: architecture.attempts ?? null,
    warning: architecture.warning || null,
    stages: Array.isArray(architecture.stages) ? architecture.stages : [],
    error: architecture.error || null,
  };
}

export async function updateSnapshotArchitecture(root, version, architecture) {
  const normalized = normalizeVersion(version);
  const file = path.join(root, ARTIFACT_DIR, 'snapshots', snapshotFileName(normalized));
  let snapshot;
  try {
    snapshot = JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return false;
  }
  if (!snapshot?.payload) return false;
  const meta = architectureRecord(architecture, normalized);
  snapshot.payload.architecture = meta;
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  await rename(tmp, file);
  try {
    const profilePath = path.join(root, ARTIFACT_DIR, 'profile.json');
    const profile = JSON.parse(await readFile(profilePath, 'utf8'));
    profile.architecture = meta;
    const profileTmp = `${profilePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(profileTmp, `${JSON.stringify(profile, null, 2)}\n`, 'utf8');
    await rename(profileTmp, profilePath);
  } catch {
    // The profile is a convenience copy; the snapshot is authoritative.
  }
  return true;
}

export async function writeSnapshot({ root, project, scan, model, version, wiki, architecture = null, moduleAgents = null, partial = false, config = null, process = null, processFiles = [] }) {
  const dir = path.join(root, ARTIFACT_DIR);
  const snapshotsDir = path.join(dir, 'snapshots');
  await mkdir(snapshotsDir, { recursive: true });
  const wikiArtifacts = wiki ? await writeWiki(root, wiki) : { files: [], index: null };
  const normalized = normalizeVersion(version || (await nextVersion(root)));
  const fileName = snapshotFileName(normalized);
  const relativeFile = `${ARTIFACT_DIR}/snapshots/${fileName}`;
  const architectureMeta = architectureRecord(architecture, normalized);
  const snapshot = {
    version: normalized,
    projectId: project.id,
    slug: project.id,
    name: project.name,
    kind: model?.kind || scan.kind,
    commit: scan.git?.commit || null,
    branch: scan.git?.branch || null,
    file: relativeFile,
    health: scan.health,
    endpointCount: scan.counts.endpoints,
    moduleCount: scan.counts.modules,
    riskCount: scan.counts.risks,
    coverage: scan.coverage,
    createdAt: new Date().toISOString(),
    partial,
    summary: model?.summary || scan.summary,
    analysis: {
      model: model?.meta || { used: false, provider: null, model: null, status: 'deterministic' },
      confidence: model?.confidence || scan.confidence,
      deterministic: !model?.summary,
    },
    payload: {
      units: scan.units,
      kindCounts: scan.kindCounts,
      modules: scan.modules,
      endpoints: scan.endpoints,
      map: scan.map,
      codeGraph: scan.codeGraph || null,
      requirements: scan.requirements || [],
      conventions: scan.conventions,
      ddd: scan.ddd,
      comet: scan.comet,
      workflow: scan.workflow || null,
      risks: scan.risks,
      signals: scan.signals,
      frameworks: scan.frameworks,
      readme: scan.readme,
      git: scan.git,
      scan: scan.scan,
      wiki: wiki || null,
      architecture: architectureMeta,
      process: process || null,
      moduleAgents: moduleAgents || undefined,
      config: config || null,
    },
  };

  const profile = {
    project: { id: project.id, name: project.name, path: project.path, kind: snapshot.kind, config: config || null },
    snapshot: {
      version: snapshot.version,
      file: relativeFile,
      commit: snapshot.commit,
      health: snapshot.health,
      coverage: snapshot.coverage,
      createdAt: snapshot.createdAt,
    },
    scan,
    model: model?.meta || null,
    wiki: wiki ? { count: wiki.count, generatedAt: wiki.generatedAt, index: '.arcvista/wiki/index.json' } : null,
    architecture: architectureMeta,
  };
  const architectureFiles = architectureMeta ? [
    architectureMeta.candidate,
    architectureMeta.statusFile,
    ...(architectureMeta.artifact ? [architectureMeta.artifact] : []),
  ] : [];
  const manifest = {
    version: 1,
    project: project.id,
    snapshot: snapshot.version,
    generatedAt: snapshot.createdAt,
    files: [relativeFile, `${ARTIFACT_DIR}/profile.json`, `${ARTIFACT_DIR}/manifest.json`, ...wikiArtifacts.files, ...architectureFiles, ...(Array.isArray(processFiles) ? processFiles : [])],
  };

  await writeFile(path.join(root, relativeFile), `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  await writeFile(path.join(dir, 'profile.json'), `${JSON.stringify(profile, null, 2)}\n`, 'utf8');
  await writeFile(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { snapshot, profile, manifest, file: relativeFile, dir };
}
