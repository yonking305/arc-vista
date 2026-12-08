/**
 * Process store: the project-local, user-editable source of truth for business
 * domains and their flow graphs.
 *
 * `.arcvista/process/index.json` keeps candidates, summaries and the identify
 * job state; every business lives in its own file so a save touches one small
 * document and never rewrites the whole set.
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  LIMITS,
  emptyGraph,
  graphSummary,
  layoutGraph,
  normalizeGraph,
  normalizeOrphans,
  remapRequirements,
  safeRelativePath,
  validateGraph,
} from './flow.js';

export const PROCESS_DIR = '.arcvista/process';
const INDEX_FILE = 'index.json';
const BUSINESS_DIR = 'businesses';
const BUSINESS_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

export class ProcessError extends Error {
  constructor(code, message, statusCode = 400) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

const now = () => new Date().toISOString();

function idleIdentify() {
  return {
    status: 'idle',
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    model: null,
    stages: [],
    error: null,
    candidateCount: 0,
  };
}

export function emptyIndex() {
  return {
    schema: 1,
    updatedAt: now(),
    identifiedAt: null,
    identify: idleIdentify(),
    candidates: [],
    businesses: [],
  };
}

export function processRoot(projectRoot) {
  return path.join(path.resolve(projectRoot), '.arcvista', 'process');
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

async function writeJsonAtomic(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await rename(tmp, file);
}

export function slugifyBusinessId(name) {
  const ascii = String(name ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '');
  if (ascii) return ascii;
  const hash = createHash('sha256').update(String(name ?? '')).digest('hex').slice(0, 8);
  return `biz-${hash}`;
}

function cleanName(value) {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.name);
  return name;
}

function cleanSummary(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.summary);
}

function cleanDomainPaths(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const seen = new Set();
  for (const item of value) {
    const cleaned = safeRelativePath(item, 240);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= 8) break;
  }
  return out;
}

export function businessSummary(record) {
  const summary = graphSummary(record?.graph);
  return {
    id: record.id,
    name: record.name,
    summary: record.summary || '',
    source: record.source || 'manual',
    flowStatus: record.flow?.status || 'idle',
    revision: record.flow?.revision || 0,
    nodeCount: summary.nodeCount,
    edgeCount: summary.edgeCount,
    requirementCount: summary.requirementCount,
    orphanCount: Array.isArray(record.orphanRequirements) ? record.orphanRequirements.length : 0,
    createdAt: record.createdAt || null,
    updatedAt: record.updatedAt || null,
  };
}

export class ProcessStore {
  constructor(projectRoot) {
    this.root = path.resolve(projectRoot);
    this.dir = processRoot(this.root);
    this.indexFile = path.join(this.dir, INDEX_FILE);
    this.businessDir = path.join(this.dir, BUSINESS_DIR);
  }

  businessFile(id) {
    if (!BUSINESS_ID_PATTERN.test(String(id || ''))) throw new ProcessError('invalid_business_id', '业务 id 不合法。', 400);
    return path.join(this.businessDir, `${id}.json`);
  }

  async readIndex() {
    const raw = await readJson(this.indexFile);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyIndex();
    return {
      schema: 1,
      updatedAt: raw.updatedAt || now(),
      identifiedAt: raw.identifiedAt || null,
      identify: { ...idleIdentify(), ...(raw.identify && typeof raw.identify === 'object' ? raw.identify : {}) },
      candidates: Array.isArray(raw.candidates) ? raw.candidates : [],
      businesses: Array.isArray(raw.businesses) ? raw.businesses : [],
    };
  }

  async writeIndex(index) {
    const next = { ...index, schema: 1, updatedAt: now() };
    await writeJsonAtomic(this.indexFile, next);
    return next;
  }

  async listBusinessIds() {
    try {
      const names = await readdir(this.businessDir);
      return names.filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5)).filter((id) => BUSINESS_ID_PATTERN.test(id));
    } catch {
      return [];
    }
  }

  /**
   * The index is a cache: summaries are rebuilt from the business files on
   * every read so an edited or externally deleted file can never leave stale
   * counts behind.
   */
  async list() {
    const index = await this.readIndex();
    const ids = await this.listBusinessIds();
    const businesses = [];
    const keptCandidates = [];
    for (const item of index.candidates) {
      if (!item || typeof item !== 'object') continue;
      keptCandidates.push(item);
    }
    for (const id of ids) {
      const record = await this.read(id);
      if (record) businesses.push(businessSummary(record));
    }
    businesses.sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-Hans-CN'));
    const nextIndex = { ...index, candidates: keptCandidates, businesses };
    const changed = JSON.stringify(nextIndex.businesses) !== JSON.stringify(index.businesses);
    if (changed) {
      try { await this.writeIndex(nextIndex); } catch { /* cache only */ }
    }
    return nextIndex;
  }

  async read(id) {
    if (!BUSINESS_ID_PATTERN.test(String(id || ''))) return null;
    let raw = await readJson(this.businessFile(id));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    return this.#normalizeRecord(raw, id);
  }

  #normalizeRecord(raw, id) {
    const normalized = normalizeGraph(raw.graph);
    const valid = validateGraph(normalized);
    // An empty graph is a legal "not generated yet" state; only a graph that
    // claims to have content but fails validation is treated as damaged.
    const damaged = !valid.ok && normalized.nodes.length > 0;
    return {
      schema: 1,
      id,
      name: cleanName(raw.name) || id,
      summary: cleanSummary(raw.summary),
      source: raw.source === 'model' ? 'model' : 'manual',
      domainPaths: cleanDomainPaths(raw.domainPaths),
      evidence: Array.isArray(raw.evidence)
        ? raw.evidence
          .filter((item) => item && typeof item === 'object' && safeRelativePath(item.path))
          .slice(0, 6)
          .map((item) => ({ path: safeRelativePath(item.path), label: String(item.label || '').slice(0, 80) }))
        : [],
      createdAt: raw.createdAt || now(),
      updatedAt: raw.updatedAt || now(),
      flow: {
        status: damaged ? 'failed' : (['idle', 'queued', 'running', 'ready', 'failed', 'interrupted'].includes(raw.flow?.status) ? raw.flow.status : 'idle'),
        revision: Number.isFinite(Number(raw.flow?.revision)) ? Math.max(0, Math.floor(Number(raw.flow.revision))) : 0,
        editedAt: raw.flow?.editedAt || null,
        generatedAt: raw.flow?.generatedAt || null,
        generator: ['model', 'manual', 'archify'].includes(raw.flow?.generator) ? raw.flow.generator : null,
        artifact: typeof raw.flow?.artifact === 'string' ? safeRelativePath(raw.flow.artifact) || null : null,
        candidateFile: typeof raw.flow?.candidateFile === 'string' ? safeRelativePath(raw.flow.candidateFile) || null : null,
        warning: typeof raw.flow?.warning === 'string' ? raw.flow.warning.slice(0, 600) : null,
        model: raw.flow?.model && typeof raw.flow.model === 'object'
          ? { provider: raw.flow.model.provider || null, model: raw.flow.model.model || null }
          : null,
        durationMs: Number.isFinite(Number(raw.flow?.durationMs)) ? Number(raw.flow.durationMs) : null,
        attempts: Number.isFinite(Number(raw.flow?.attempts)) ? Number(raw.flow.attempts) : 0,
        error: typeof raw.flow?.error === 'string' ? raw.flow.error.slice(0, 2000) : null,
        stages: Array.isArray(raw.flow?.stages) ? raw.flow.stages.slice(0, 40) : [],
      },
      graph: { nodes: normalized.nodes, edges: normalized.edges },
      orphanRequirements: normalizeOrphans(raw.orphanRequirements),
    };
  }

  async save(record) {
    const normalized = this.#normalizeRecord(record, record.id);
    normalized.updatedAt = now();
    await writeJsonAtomic(this.businessFile(normalized.id), normalized);
    return normalized;
  }

  async uniqueBusinessId(base, extraTaken = null) {
    const taken = new Set([...(extraTaken || []), ...(await this.listBusinessIds())]);
    let candidate = BUSINESS_ID_PATTERN.test(base) ? base : slugifyBusinessId(base);
    if (!BUSINESS_ID_PATTERN.test(candidate)) candidate = 'biz';
    if (!taken.has(candidate)) return candidate;
    let index = 2;
    while (taken.has(`${candidate}-${index}`)) index += 1;
    return `${candidate}-${index}`.slice(0, 40);
  }

  async add(input = {}) {
    const name = cleanName(input.name);
    if (!name) throw new ProcessError('name_required', '业务名称不能为空。');
    const id = await this.uniqueBusinessId(slugifyBusinessId(name));
    const timestamp = now();
    const record = {
      schema: 1,
      id,
      name,
      summary: cleanSummary(input.summary),
      source: input.source === 'model' ? 'model' : 'manual',
      domainPaths: cleanDomainPaths(input.domainPaths),
      evidence: [],
      createdAt: timestamp,
      updatedAt: timestamp,
      flow: {
        status: 'idle',
        revision: 0,
        editedAt: null,
        generatedAt: null,
        generator: null,
        model: null,
        durationMs: null,
        attempts: 0,
        error: null,
        stages: [],
      },
      graph: emptyGraph(),
      orphanRequirements: [],
    };
    const saved = await this.save(record);
    await this.#syncIndexSummary(saved);
    return saved;
  }

  async update(id, patch = {}) {
    const record = await this.read(id);
    if (!record) throw new ProcessError('business_not_found', '业务不存在。', 404);
    if (Object.prototype.hasOwnProperty.call(patch, 'name')) {
      const name = cleanName(patch.name);
      if (!name) throw new ProcessError('name_required', '业务名称不能为空。');
      record.name = name;
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'summary')) record.summary = cleanSummary(patch.summary);
    if (Object.prototype.hasOwnProperty.call(patch, 'domainPaths')) record.domainPaths = cleanDomainPaths(patch.domainPaths);
    const saved = await this.save(record);
    await this.#syncIndexSummary(saved);
    return saved;
  }

  async remove(id) {
    const record = await this.read(id);
    if (!record) return false;
    await rm(this.businessFile(id), { force: true });
    const index = await this.readIndex();
    index.businesses = index.businesses.filter((item) => item.id !== id);
    for (const candidate of index.candidates) if (candidate.businessId === id) candidate.businessId = null;
    await this.writeIndex(index);
    return true;
  }

  async #syncIndexSummary(record) {
    try {
      const index = await this.readIndex();
      const summary = businessSummary(record);
      index.businesses = [...index.businesses.filter((item) => item.id !== summary.id), summary]
        .sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-Hans-CN'));
      await this.writeIndex(index);
    } catch { /* the summary is a cache; business file is authoritative */ }
  }

  async setIdentify(patch = {}) {
    const index = await this.readIndex();
    index.identify = { ...index.identify, ...patch };
    return this.writeIndex(index);
  }

  /**
   * Merge a fresh identification result. Adopted and dismissed candidates keep
   * their state; stale `new` ones disappear; an adopted candidate whose flow is
   * already created can never be re-suggested as new.
   */
  async applyIdentified(candidates = [], meta = {}) {
    const index = await this.readIndex();
    const existing = new Map(index.candidates.map((item) => [item.key, item]));
    const timestamp = now();
    const merged = [];
    const seen = new Set();
    for (const candidate of candidates) {
      const key = String(candidate.key || '').slice(0, 60);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const previous = existing.get(key);
      const state = previous ? (['adopted', 'dismissed'].includes(previous.state) ? previous.state : 'new') : 'new';
      merged.push({
        ...candidate,
        key,
        state,
        businessId: previous?.businessId || null,
        createdAt: previous?.createdAt || timestamp,
        updatedAt: state === 'new' ? timestamp : (previous?.updatedAt || timestamp),
      });
    }
    for (const previous of index.candidates) {
      if (seen.has(previous.key)) continue;
      if (previous.state === 'adopted' || previous.state === 'dismissed') merged.push({ ...previous, updatedAt: timestamp });
    }
    index.candidates = merged;
    index.identifiedAt = timestamp;
    index.identify = { ...index.identify, ...meta, candidateCount: merged.filter((item) => item.state === 'new').length };
    await this.writeIndex(index);
    return index;
  }

  async adoptCandidate(key, patch = {}) {
    const index = await this.readIndex();
    const candidate = index.candidates.find((item) => item.key === key);
    if (!candidate) throw new ProcessError('candidate_not_found', '候选业务不存在。', 404);
    if (candidate.state === 'adopted' && candidate.businessId) {
      const existing = await this.read(candidate.businessId);
      if (existing) return existing;
    }
    const record = await this.add({
      name: cleanName(patch.name) || candidate.name,
      summary: cleanSummary(patch.summary) || candidate.summary,
      domainPaths: cleanDomainPaths(patch.domainPaths?.length ? patch.domainPaths : candidate.domainPaths),
      source: 'model',
    });
    const withEvidence = { ...record, evidence: Array.isArray(candidate.evidence) ? candidate.evidence.slice(0, 6) : [] };
    const saved = await this.save(withEvidence);
    const next = await this.readIndex();
    const target = next.candidates.find((item) => item.key === key);
    if (target) {
      target.state = 'adopted';
      target.businessId = saved.id;
      target.updatedAt = now();
    }
    await this.writeIndex(next);
    await this.#syncIndexSummary(saved);
    return saved;
  }

  async dismissCandidate(key) {
    const index = await this.readIndex();
    const candidate = index.candidates.find((item) => item.key === key);
    if (!candidate) throw new ProcessError('candidate_not_found', '候选业务不存在。', 404);
    candidate.state = 'dismissed';
    candidate.updatedAt = now();
    await this.writeIndex(index);
    return candidate;
  }

  /** User save from the editor. */
  async saveGraph(id, payload = {}) {
    const record = await this.read(id);
    if (!record) throw new ProcessError('business_not_found', '业务不存在。', 404);
    const normalized = normalizeGraph({ nodes: payload.nodes, edges: payload.edges });
    const validation = validateGraph(normalized);
    if (!validation.ok) {
      throw new ProcessError('invalid_graph', validation.errors.join(' '), 400);
    }
    record.graph = { nodes: normalized.nodes, edges: normalized.edges };
    if (Object.prototype.hasOwnProperty.call(payload, 'orphanRequirements')) {
      record.orphanRequirements = normalizeOrphans(payload.orphanRequirements);
    }
    record.flow.status = 'ready';
    record.flow.generator = record.flow.generator || 'manual';
    record.flow.revision += 1;
    record.flow.editedAt = now();
    record.flow.error = null;
    const saved = await this.save(record);
    await this.#syncIndexSummary(saved);
    return saved;
  }

  /** Model generation result: replace the structure, keep user requirements. */
  async applyGeneratedGraph(id, rawGraph, meta = {}) {
    const record = await this.read(id);
    if (!record) throw new ProcessError('business_not_found', '业务不存在。', 404);
    const normalized = normalizeGraph(rawGraph);
    const validation = validateGraph(normalized);
    if (!validation.ok) throw new ProcessError('invalid_graph', validation.errors.join(' '), 400);
    const remapped = remapRequirements(record.graph, { nodes: normalized.nodes, edges: normalized.edges });
    const removedOrphans = remapped.orphanRequirements.filter(
      (item) => !record.orphanRequirements.some((existing) => existing.text.toLowerCase() === item.text.toLowerCase()),
    );
    record.graph = remapped.graph;
    record.orphanRequirements = [...record.orphanRequirements, ...removedOrphans].slice(0, LIMITS.orphanRequirements);
    record.flow = {
      ...record.flow,
      status: 'ready',
      generator: meta.generator === 'archify' ? 'archify' : 'model',
      artifact: meta.artifact ? safeRelativePath(meta.artifact) || null : record.flow.artifact || null,
      candidateFile: meta.candidateFile ? safeRelativePath(meta.candidateFile) || null : record.flow.candidateFile || null,
      warning: typeof meta.warning === 'string' && meta.warning ? meta.warning.slice(0, 600) : null,
      generatedAt: meta.generatedAt || now(),
      editedAt: null,
      durationMs: meta.durationMs ?? null,
      model: meta.model || null,
      attempts: (record.flow.attempts || 0) + 1,
      error: null,
      stages: Array.isArray(meta.stages) ? meta.stages.slice(0, 40) : record.flow.stages,
    };
    record.flow.revision += 1;
    const saved = await this.save(record);
    await this.#syncIndexSummary(saved);
    return saved;
  }

  async setFlowState(id, patch = {}) {
    const record = await this.read(id);
    if (!record) return null;
    record.flow = { ...record.flow, ...patch };
    return this.save(record);
  }

  /**
   * Snapshot/payload projection. Graphs are included so the platform can render
   * a read-only diagram without a second call.
   */
  async payload() {
    const index = await this.list();
    const businesses = [];
    for (const summary of index.businesses.slice(0, 30)) {
      const record = await this.read(summary.id);
      if (!record) continue;
      businesses.push({
        ...summary,
        domainPaths: record.domainPaths,
        graph: record.graph,
      });
    }
    return {
      schema: 1,
      identifiedAt: index.identifiedAt,
      businessCount: index.businesses.length,
      candidateCount: index.candidates.filter((item) => item.state === 'new').length,
      businesses,
    };
  }

  /** Relative artifact paths, for the snapshot manifest. */
  async artifactFiles() {
    const files = [];
    if (await readJson(this.indexFile)) files.push(`${PROCESS_DIR}/${INDEX_FILE}`);
    for (const id of await this.listBusinessIds()) files.push(`${PROCESS_DIR}/${BUSINESS_DIR}/${id}.json`);
    return files;
  }
}

/** Layout for the renderer: geometry is derived, never stored. */
export function withLayout(record) {
  return { business: record, layout: layoutGraph(record.graph) };
}
