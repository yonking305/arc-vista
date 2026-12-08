import crypto from 'node:crypto';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { pool } from './db.js';

const projectColumns = `
  p.id, p.slug, p.name, p.kind, p.owner_name AS ownerName,
  p.status, p.repo_url AS repoUrl, p.stack,
  p.project_type AS projectType, p.tags, p.enabled_modules AS enabledModules,
  p.updated_at AS updatedAt,
  (SELECT COUNT(*) FROM requirements r WHERE r.project_id = p.id) AS requirementCount,
  (SELECT COUNT(*) FROM project_plugins pp WHERE pp.project_id = p.id) AS pluginCount,
  (SELECT COUNT(*) FROM project_plugins pp WHERE pp.project_id = p.id AND pp.state = 'enabled') AS enabledPluginCount,
  s.version AS latestVersion, s.health AS health,
  s.endpoint_count AS endpointCount, s.module_count AS moduleCount,
  s.risk_count AS riskCount, s.coverage AS coverage,
  s.created_at AS lastSnapshotAt
`;

const DAY = 24 * 60 * 60 * 1000;

function dbDate(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

const workflowMonthFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
});

const WORKFLOW_STATUSES = ['active', 'archived', 'all'];

// dateStrings: true returns "YYYY-MM-DD HH:MM:SS"; ingest writes UTC wall time,
// so parse those values as UTC to keep monthly aggregation timezone-stable.
function toDate(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const text = String(value);
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text)
    ? `${text.replace(' ', 'T')}Z`
    : text;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toIso(value) {
  const date = toDate(value);
  return date ? date.toISOString() : null;
}

function workflowMonthKey(value) {
  const date = toDate(value);
  return date ? workflowMonthFormatter.format(date) : null;
}

function shiftMonth(key, offset) {
  const [year, month] = key.split('-').map(Number);
  return workflowMonthFormatter.format(new Date(Date.UTC(year, month - 1 + offset, 1)));
}

function lastMonths(now, count) {
  const current = workflowMonthKey(now);
  if (!current) return [];
  const keys = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) keys.push(shiftMonth(current, -offset));
  return keys;
}

function roundTenth(value) {
  return Math.round(value * 10) / 10;
}

function percentChange(current, previous) {
  return previous === 0 ? null : Math.round(((current - previous) / previous) * 1000) / 10;
}

function clampInt(value, min, max) {
  const number = Math.trunc(Number(value));
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, number));
}

function clipText(value, max) {
  if (value == null) return null;
  const text = String(value);
  return text.length > max ? text.slice(0, max) : text;
}

function parseLimit(value, fallback, max) {
  const number = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(number) || number <= 0) return fallback;
  return Math.min(number, max);
}

function parseMonths(value) {
  const number = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(number)) return 6;
  return Math.min(24, Math.max(1, number));
}

function parseCapabilities(value) {
  let parsed = value;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { parsed = []; }
  }
  return Array.isArray(parsed)
    ? parsed.filter((item) => typeof item === 'string' && item)
    : [];
}

function timeValue(value) {
  const date = toDate(value);
  return date ? date.getTime() : -Infinity;
}

const workflowSelect = `
  SELECT wc.id, wc.project_id AS projectId, wc.change_key AS changeKey,
         wc.requirement_id AS requirementId, wc.name, wc.title, wc.summary,
         wc.workflow, wc.status, wc.phase, wc.owner_name AS owner,
         wc.started_at AS startedAt, wc.target_at AS targetAt,
         wc.estimated_finish_at AS estimatedFinishAt, wc.completed_at AS completedAt,
         wc.last_activity_at AS lastActivityAt, wc.progress,
         wc.acceptance_total AS acceptanceTotal, wc.acceptance_passed AS acceptancePassed,
         wc.blocked_reason AS blockedReason, wc.capabilities,
         wc.progress_source AS progressSource,
         p.slug AS projectSlug, p.name AS projectName
  FROM workflow_changes wc
  JOIN projects p ON p.id = wc.project_id
`;

function normalizeWorkflowChange(row) {
  const started = toDate(row.startedAt);
  const completed = toDate(row.completedAt);
  return {
    key: row.changeKey,
    requirementId: row.requirementId,
    name: row.name,
    title: row.title,
    summary: row.summary ?? null,
    workflow: row.workflow,
    status: row.status,
    phase: row.phase,
    owner: row.owner ?? '',
    startedAt: toIso(started),
    targetAt: toIso(row.targetAt),
    estimatedFinishAt: toIso(row.estimatedFinishAt),
    completedAt: toIso(completed),
    lastActivityAt: toIso(row.lastActivityAt),
    progress: clampInt(row.progress, 0, 100),
    acceptance: {
      total: Math.max(0, Number(row.acceptanceTotal) || 0),
      passed: Math.max(0, Number(row.acceptancePassed) || 0),
    },
    blockedReason: row.blockedReason ?? null,
    capabilities: parseCapabilities(row.capabilities),
    progressSource: row.progressSource ?? null,
    project: { slug: row.projectSlug, name: row.projectName },
    cycleDays: started && completed
      ? roundTenth(Math.max(0, completed.getTime() - started.getTime()) / DAY)
      : null,
  };
}

function groupWorkflowMetrics(changes, current, keyOf, makeEntry) {
  const groups = new Map();
  for (const change of changes) {
    const key = keyOf(change);
    if (key == null) continue;
    let entry = groups.get(key);
    if (!entry) {
      entry = makeEntry(key);
      groups.set(key, entry);
    }
    if (change.status === 'active') entry.active += 1;
    else if (change.status === 'archived') entry.archived += 1;
    if (workflowMonthKey(change.startedAt) === current) entry.startedThisMonth += 1;
    if (workflowMonthKey(change.completedAt) === current) entry.completedThisMonth += 1;
  }
  return [...groups.values()];
}

function buildWorkflowMetrics(changes, { now = new Date(), months = 6 } = {}) {
  const at = toDate(now) || new Date();
  const current = workflowMonthKey(at);
  const previous = current ? shiftMonth(current, -1) : null;
  const monthKeys = lastMonths(at, months);

  const startedByMonth = new Map();
  const completedByMonth = new Map();
  for (const change of changes) {
    const startedKey = workflowMonthKey(change.startedAt);
    if (startedKey) startedByMonth.set(startedKey, (startedByMonth.get(startedKey) || 0) + 1);
    const completedKey = workflowMonthKey(change.completedAt);
    if (completedKey) completedByMonth.set(completedKey, (completedByMonth.get(completedKey) || 0) + 1);
  }

  const startedThisMonth = current ? startedByMonth.get(current) || 0 : 0;
  const completedThisMonth = current ? completedByMonth.get(current) || 0 : 0;
  const previousStarted = previous ? startedByMonth.get(previous) || 0 : 0;
  const previousCompleted = previous ? completedByMonth.get(previous) || 0 : 0;

  const active = changes.filter((change) => change.status === 'active');
  const archived = changes.filter((change) => change.status === 'archived');

  const cycles = archived
    .map((change) => {
      const start = toDate(change.startedAt);
      const end = toDate(change.completedAt);
      return start && end ? (end.getTime() - start.getTime()) / DAY : null;
    })
    .filter((value) => value != null && value >= 0);
  const avgCycleDays = cycles.length
    ? roundTenth(cycles.reduce((sum, value) => sum + value, 0) / cycles.length)
    : null;
  const sortedCycles = [...cycles].sort((left, right) => left - right);
  const medianCycleDays = sortedCycles.length
    ? roundTenth(sortedCycles.length % 2 === 1
      ? sortedCycles[(sortedCycles.length - 1) / 2]
      : (sortedCycles[sortedCycles.length / 2 - 1] + sortedCycles[sortedCycles.length / 2]) / 2)
    : null;

  const targeted = archived.filter((change) => change.targetAt && change.completedAt);
  const onTimeRate = targeted.length
    ? Math.round((targeted.filter((change) => new Date(change.completedAt) <= new Date(change.targetAt)).length / targeted.length) * 100)
    : null;

  const nowTime = at.getTime();
  const blocked = active.filter((change) => Boolean(change.blockedReason)).length;
  const overdue = active.filter((change) => {
    const target = toDate(change.targetAt);
    return target ? target.getTime() < nowTime : false;
  }).length;

  const byWorkflow = groupWorkflowMetrics(
    changes,
    current,
    (change) => change.workflow || null,
    (workflow) => ({ workflow, active: 0, archived: 0, startedThisMonth: 0, completedThisMonth: 0 }),
  ).sort((left, right) => (right.active + right.archived) - (left.active + left.archived)
    || left.workflow.localeCompare(right.workflow));

  const byProject = groupWorkflowMetrics(
    changes,
    current,
    (change) => change.project?.slug || null,
    (slug) => ({
      slug,
      name: changes.find((change) => change.project?.slug === slug)?.project?.name ?? slug,
      active: 0,
      archived: 0,
      startedThisMonth: 0,
      completedThisMonth: 0,
    }),
  ).sort((left, right) => (right.active + right.archived) - (left.active + left.archived)
    || left.slug.localeCompare(right.slug));

  const byOwner = groupWorkflowMetrics(
    changes,
    current,
    (change) => change.owner || null,
    (owner) => ({ owner, active: 0, archived: 0, startedThisMonth: 0, completedThisMonth: 0 }),
  ).sort((left, right) => (right.active + right.archived) - (left.active + left.archived)
    || left.owner.localeCompare(right.owner));

  const recentCompleted = archived
    .filter((change) => change.completedAt)
    .sort((left, right) => timeValue(right.completedAt) - timeValue(left.completedAt))
    .slice(0, 10);

  const activeChanges = [...active]
    .sort((left, right) => timeValue(right.lastActivityAt) - timeValue(left.lastActivityAt)
      || timeValue(right.startedAt) - timeValue(left.startedAt))
    .slice(0, 50);

  return {
    summary: {
      activeChanges: active.length,
      activeProjects: new Set(active.map((change) => change.project?.slug).filter(Boolean)).size,
      startedThisMonth,
      completedThisMonth,
      netThisMonth: startedThisMonth - completedThisMonth,
      previousMonth: { started: previousStarted, completed: previousCompleted },
      delta: {
        started: startedThisMonth - previousStarted,
        completed: completedThisMonth - previousCompleted,
        startedPercent: percentChange(startedThisMonth, previousStarted),
        completedPercent: percentChange(completedThisMonth, previousCompleted),
      },
      avgCycleDays,
      medianCycleDays,
      onTimeRate,
      blocked,
      overdue,
    },
    monthly: monthKeys.map((month) => ({
      month,
      label: `${Number(month.slice(5, 7))} 月`,
      started: startedByMonth.get(month) || 0,
      completed: completedByMonth.get(month) || 0,
    })),
    byWorkflow,
    byProject,
    byOwner,
    recentCompleted,
    activeChanges,
  };
}

function normalizeRequirement(row) {
  const progress = Number(row.progress || 0);
  const started = row.startedAt ? new Date(row.startedAt) : null;
  const target = row.targetAt ? new Date(row.targetAt) : null;
  const estimated = row.estimatedFinishAt ? new Date(row.estimatedFinishAt) : null;
  const now = Date.now();
  const elapsedDays = started && !Number.isNaN(started.getTime()) ? Math.max(0, Math.floor((now - started.getTime()) / DAY)) : null;
  const effectiveTarget = target || estimated;
  const remainingDays = effectiveTarget && !Number.isNaN(effectiveTarget.getTime()) ? Math.ceil((effectiveTarget.getTime() - now) / DAY) : null;
  let scheduleStatus = 'unknown';
  if (progress >= 100) scheduleStatus = 'done';
  else if (row.blockedReason) scheduleStatus = 'blocked';
  else if (target && now > target.getTime()) scheduleStatus = 'overdue';
  else if (started && target && target > started) {
    const expected = ((now - started.getTime()) / (target.getTime() - started.getTime())) * 100;
    scheduleStatus = progress + 10 < expected ? 'at_risk' : 'on_track';
  } else if (started && progress > 0) {
    scheduleStatus = 'on_track';
  }
  return {
    ...row,
    progress,
    elapsedDays,
    remainingDays,
    scheduleStatus,
    estimatedBy: !row.targetAt && row.estimatedFinishAt ? 'estimate' : (row.targetAt ? 'target' : null),
  };
}

function normalizeProject(row) {
  const parseList = (value) => {
    let parsed = value;
    if (typeof parsed === 'string') {
      try { parsed = JSON.parse(parsed); } catch { parsed = []; }
    }
    return Array.isArray(parsed) ? parsed : [];
  };
  return {
    ...row,
    stack: parseList(row.stack),
    tags: parseList(row.tags),
    enabledModules: parseList(row.enabledModules),
  };
}

export async function buildApp({ db = pool, logger = true, auth = true } = {}) {
  const app = Fastify({ logger });
  const adminUser = process.env.ADMIN_USER || 'admin';
  const adminPassword = process.env.ADMIN_PASSWORD || 'arcvista';
  const authSecret = process.env.AUTH_SECRET || crypto.randomBytes(32).toString('hex');
  const cookieName = 'arcvista_admin';
  const sessionMs = 12 * 60 * 60 * 1000;

  const sign = (value) => crypto.createHmac('sha256', authSecret).update(value).digest('base64url');
  const issueToken = (user) => {
    const payload = Buffer.from(JSON.stringify({ u: user, exp: Date.now() + sessionMs })).toString('base64url');
    return `${payload}.${sign(payload)}`;
  };
  const readCookie = (req, name) => {
    const raw = req.headers.cookie || '';
    for (const part of raw.split(';')) {
      const [key, ...rest] = part.trim().split('=');
      if (key === name) return decodeURIComponent(rest.join('='));
    }
    return null;
  };
  const verifyToken = (token) => {
    if (!token) return null;
    const [payload, signature] = token.split('.');
    if (!payload || !signature) return null;
    const expected = sign(payload);
    if (signature.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      if (!data?.u || !data.exp || data.exp < Date.now()) return null;
      return data.u;
    } catch { return null; }
  };

  await app.register(cors, { origin: true });

  if (auth) {
    app.addHook('preHandler', async (req, reply) => {
      const path = String(req.url || '').split('?')[0];
      if (!path.startsWith('/api/') || path === '/api/health' || path === '/api/auth/login' || path === '/api/auth/logout' || path === '/api/sync/ingest') return;
      const user = verifyToken(readCookie(req, cookieName));
      if (!user) return reply.code(401).send({ error: 'admin_auth_required' });
      req.adminUser = user;
    });
  }

  app.get('/api/health', async () => ({
    ok: true,
    service: 'arcvista-platform',
    version: '1.0.0',
    storage: 'mysql',
  }));

  app.post('/api/auth/login', async (req, reply) => {
    const { username, password } = req.body || {};
    if (username !== adminUser || password !== adminPassword) {
      return reply.code(401).send({ error: 'invalid_credentials' });
    }
    const token = issueToken(username);
    reply.header('set-cookie', `${cookieName}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${sessionMs / 1000}`);
    return { ok: true, user: { username, role: 'admin' } };
  });

  app.get('/api/auth/me', async (req) => ({ ok: true, user: req.adminUser ? { username: req.adminUser, role: 'admin' } : null }));

  app.post('/api/auth/logout', async (_req, reply) => {
    reply.header('set-cookie', `${cookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
    return { ok: true };
  });


  app.get('/api/requirements', async () => {
    const [rows] = await db.query(
      `SELECT r.id, r.title, r.stage, r.progress, r.owner_name AS ownerName,
              r.started_at AS startedAt, r.target_at AS targetAt, r.estimated_finish_at AS estimatedFinishAt,
              r.blocked_reason AS blockedReason, r.source, r.last_activity_at AS lastActivityAt,
              r.updated_at AS updatedAt, p.slug AS projectSlug, p.name AS projectName
       FROM requirements r
       JOIN projects p ON p.id = r.project_id
       ORDER BY r.updated_at DESC`,
    );
    return { items: rows.map(normalizeRequirement) };
  });

  app.get('/api/workflow/metrics', async (req) => {
    const months = parseMonths(req.query?.months);
    const [rows] = await db.query(`${workflowSelect} ORDER BY wc.started_at DESC, wc.id DESC LIMIT 5000`);
    const changes = rows.map(normalizeWorkflowChange);
    return {
      generatedAt: new Date().toISOString(),
      months,
      ...buildWorkflowMetrics(changes, { months }),
    };
  });

  app.get('/api/workflow/changes', async (req, reply) => {
    const status = req.query?.status || 'all';
    if (!WORKFLOW_STATUSES.includes(status)) {
      return reply.code(400).send({ error: 'invalid_status' });
    }
    const limit = parseLimit(req.query?.limit, 100, 500);
    const filters = [];
    const params = [];
    if (status !== 'all') {
      filters.push('wc.status = ?');
      params.push(status);
    }
    const projectSlug = typeof req.query?.project === 'string' ? req.query.project.trim() : '';
    if (projectSlug) {
      filters.push('p.slug = ?');
      params.push(projectSlug);
    }
    params.push(limit);
    const [rows] = await db.query(
      `${workflowSelect}${filters.length ? ` WHERE ${filters.join(' AND ')}` : ''}
       ORDER BY (wc.status = 'active') DESC, wc.last_activity_at DESC, wc.started_at DESC, wc.id DESC
       LIMIT ?`,
      params,
    );
    return { items: rows.map(normalizeWorkflowChange) };
  });

  app.get('/api/projects/:slug/workflow', async (req, reply) => {
    const [projects] = await db.query(
      'SELECT id, slug, name FROM projects WHERE slug = ? LIMIT 1',
      [req.params.slug],
    );
    if (!projects.length) return reply.code(404).send({ error: 'project_not_found' });
    const [rows] = await db.query(
      `${workflowSelect}
       WHERE wc.project_id = ?
       ORDER BY (wc.status = 'active') DESC, wc.last_activity_at DESC, wc.started_at DESC, wc.id DESC
       LIMIT 500`,
      [projects[0].id],
    );
    const changes = rows.map(normalizeWorkflowChange);
    return {
      project: { id: projects[0].id, slug: projects[0].slug, name: projects[0].name },
      changes,
      metrics: buildWorkflowMetrics(changes, { months: 6 }),
    };
  });

  app.get('/api/plugins', async () => {
    const [rows] = await db.query(
      `SELECT c.id, c.name, c.version, c.category, c.description,
              COUNT(pp.project_id) AS projects,
              COALESCE(SUM(pp.state = 'enabled'), 0) AS enabled
       FROM plugin_catalog c
       LEFT JOIN project_plugins pp ON pp.plugin_id = c.id
       GROUP BY c.id, c.name, c.version, c.category, c.description
       ORDER BY FIELD(c.category, 'core', 'workflow', 'analysis'), c.name`,
    );
    return {
      items: rows.map((row) => ({
        ...row,
        projects: Number(row.projects || 0),
        enabled: Number(row.enabled || 0),
        latestVersion: row.version,
      })),
    };
  });

  app.get('/api/projects/:slug/plugins', async (req, reply) => {
    const [projects] = await db.query('SELECT id, slug, name FROM projects WHERE slug = ? LIMIT 1', [req.params.slug]);
    if (!projects.length) return reply.code(404).send({ error: 'project_not_found' });
    const [rows] = await db.query(
      `SELECT c.id, c.name, c.version AS latestVersion, c.category, c.description,
              pp.version AS installedVersion, COALESCE(pp.state, 'missing') AS state,
              pp.config, pp.updated_at AS updatedAt
       FROM plugin_catalog c
       LEFT JOIN project_plugins pp ON pp.plugin_id = c.id AND pp.project_id = ?
       ORDER BY FIELD(c.category, 'core', 'workflow', 'analysis'), c.name`,
      [projects[0].id],
    );
    return { project: projects[0], items: rows };
  });

  app.put('/api/projects/:slug/plugins/:pluginId', async (req, reply) => {
    const states = ['enabled', 'disabled', 'missing', 'config'];
    const body = req.body || {};
    if (body.state && !states.includes(body.state)) return reply.code(400).send({ error: 'invalid_state' });
    const [projects] = await db.query('SELECT id FROM projects WHERE slug = ? LIMIT 1', [req.params.slug]);
    if (!projects.length) return reply.code(404).send({ error: 'project_not_found' });
    const [catalog] = await db.query('SELECT id, version FROM plugin_catalog WHERE id = ? LIMIT 1', [req.params.pluginId]);
    if (!catalog.length) return reply.code(404).send({ error: 'plugin_not_found' });
    const state = body.state || 'enabled';
    const version = state === 'missing' ? null : (body.version || catalog[0].version);
    const config = body.config ? JSON.stringify(body.config) : null;
    await db.query(
      `INSERT INTO project_plugins (project_id, plugin_id, version, state, config)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE version = VALUES(version), state = VALUES(state), config = VALUES(config)`,
      [projects[0].id, req.params.pluginId, version, state, config],
    );
    return { ok: true, plugin: { id: req.params.pluginId, version, state } };
  });

  app.post('/api/projects/:slug/plugins/:pluginId/upgrade', async (req, reply) => {
    const [projects] = await db.query('SELECT id FROM projects WHERE slug = ? LIMIT 1', [req.params.slug]);
    if (!projects.length) return reply.code(404).send({ error: 'project_not_found' });
    const [catalog] = await db.query('SELECT id, version FROM plugin_catalog WHERE id = ? LIMIT 1', [req.params.pluginId]);
    if (!catalog.length) return reply.code(404).send({ error: 'plugin_not_found' });
    await db.query(
      `INSERT INTO project_plugins (project_id, plugin_id, version, state)
       VALUES (?, ?, ?, 'enabled')
       ON DUPLICATE KEY UPDATE version = VALUES(version), state = 'enabled'`,
      [projects[0].id, req.params.pluginId, catalog[0].version],
    );
    return { ok: true, plugin: { id: req.params.pluginId, version: catalog[0].version, state: 'enabled' } };
  });

  app.post('/api/sync/ingest', async (req, reply) => {
    const expected = process.env.SYNC_TOKEN || '';
    if (expected && req.headers['x-arcvista-token'] !== expected) {
      return reply.code(401).send({ error: 'invalid_sync_token' });
    }
    const { project, snapshot, requirements = [], workflow = null } = req.body || {};
    if (!project?.slug || !snapshot?.version) {
      return reply.code(400).send({ error: 'project_slug_and_snapshot_version_required' });
    }

    const projectType = project.projectType || null;
    const projectTags = Array.isArray(project.tags) ? JSON.stringify(project.tags) : null;
    const projectModules = Array.isArray(project.enabledModules) ? JSON.stringify(project.enabledModules) : null;
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      const [existing] = await connection.query('SELECT id FROM projects WHERE slug = ? LIMIT 1', [project.slug]);
      let projectId;
      if (existing.length) {
        projectId = existing[0].id;
        await connection.query(
          `UPDATE projects SET name = ?, kind = ?, status = ?, owner_name = COALESCE(NULLIF(?, ''), owner_name), stack = ?,
             project_type = COALESCE(?, project_type),
             tags = COALESCE(?, tags),
             enabled_modules = COALESCE(?, enabled_modules),
             updated_at = NOW()
           WHERE id = ?`,
          [
            project.name || project.slug,
            project.kind || 'unknown',
            project.status || 'idle',
            project.ownerName || '',
            JSON.stringify(project.stack || []),
            projectType,
            projectTags,
            projectModules,
            projectId,
          ],
        );
      } else {
        const [inserted] = await connection.query(
          `INSERT INTO projects (slug, name, kind, status, owner_name, stack, project_type, tags, enabled_modules) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            project.slug,
            project.name || project.slug,
            project.kind || 'unknown',
            project.status || 'idle',
            project.ownerName || '',
            JSON.stringify(project.stack || []),
            projectType,
            projectTags,
            projectModules,
          ],
        );
        projectId = inserted.insertId;
      }

      await connection.query(
        `INSERT INTO snapshots
          (project_id, version, commit_sha, file_path, health, endpoint_count, module_count, risk_count, coverage, payload, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           commit_sha = VALUES(commit_sha),
           file_path = VALUES(file_path),
           health = VALUES(health),
           endpoint_count = VALUES(endpoint_count),
           module_count = VALUES(module_count),
           risk_count = VALUES(risk_count),
           coverage = VALUES(coverage),
           payload = VALUES(payload),
           created_at = VALUES(created_at)`,
        [
          projectId,
          snapshot.version,
          snapshot.commit || null,
          snapshot.file || null,
          snapshot.health ?? null,
          snapshot.endpointCount ?? null,
          snapshot.moduleCount ?? null,
          snapshot.riskCount ?? null,
          snapshot.coverage ?? null,
          snapshot.payload ? JSON.stringify(snapshot.payload) : null,
          snapshot.createdAt ? new Date(snapshot.createdAt) : new Date(),
        ],
      );
      const [rows] = await connection.query(
        'SELECT id FROM snapshots WHERE project_id = ? AND version = ? LIMIT 1',
        [projectId, snapshot.version],
      );
      await connection.query(
        'UPDATE projects SET latest_snapshot_id = ?, updated_at = NOW() WHERE id = ?',
        [rows[0].id, projectId],
      );

      for (const item of Array.isArray(requirements) ? requirements : []) {
        if (!item?.id || !item?.title) continue;
        await connection.query(
          `INSERT INTO requirements
             (id, project_id, title, stage, progress, owner_name, started_at, target_at, estimated_finish_at, blocked_reason, source, last_activity_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             project_id = VALUES(project_id),
             title = VALUES(title),
             stage = VALUES(stage),
             progress = VALUES(progress),
             owner_name = VALUES(owner_name),
             started_at = VALUES(started_at),
             target_at = VALUES(target_at),
             estimated_finish_at = VALUES(estimated_finish_at),
             blocked_reason = VALUES(blocked_reason),
             source = VALUES(source),
             last_activity_at = VALUES(last_activity_at),
             updated_at = NOW()`,
          [item.id, projectId, item.title, item.stage || '分析', item.progress ?? 0, item.ownerName || item.owner || '',
            dbDate(item.startedAt), dbDate(item.targetAt), dbDate(item.estimatedFinishAt), item.blockedReason || null,
            item.source || 'comet', dbDate(item.lastActivityAt) || dbDate(item.updatedAt)],
        );
      }

      for (const item of Array.isArray(workflow?.changes) ? workflow.changes : []) {
        if (!item?.key) continue;
        const changeKey = clipText(item.key, 200);
        if (!changeKey) continue;
        const name = clipText(item.name, 160) || changeKey;
        const title = clipText(item.title, 240) || name;
        const acceptance = item.acceptance || {};
        const acceptanceTotal = Math.max(0, Math.trunc(Number(acceptance.total) || 0));
        const acceptancePassed = Math.min(
          acceptanceTotal,
          Math.max(0, Math.trunc(Number(acceptance.passed) || 0)),
        );
        const capabilities = Array.isArray(item.capabilities)
          ? item.capabilities.filter((value) => typeof value === 'string' && value)
          : [];
        await connection.query(
          `INSERT INTO workflow_changes
             (project_id, change_key, requirement_id, name, title, summary, workflow, status, phase,
              owner_name, started_at, target_at, estimated_finish_at, completed_at, last_activity_at,
              progress, acceptance_total, acceptance_passed, blocked_reason, capabilities, progress_source)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE
             requirement_id = VALUES(requirement_id),
             name = VALUES(name),
             title = VALUES(title),
             summary = VALUES(summary),
             workflow = VALUES(workflow),
             status = VALUES(status),
             phase = VALUES(phase),
             owner_name = VALUES(owner_name),
             started_at = VALUES(started_at),
             target_at = VALUES(target_at),
             estimated_finish_at = VALUES(estimated_finish_at),
             completed_at = VALUES(completed_at),
             last_activity_at = VALUES(last_activity_at),
             progress = VALUES(progress),
             acceptance_total = VALUES(acceptance_total),
             acceptance_passed = VALUES(acceptance_passed),
             blocked_reason = VALUES(blocked_reason),
             capabilities = VALUES(capabilities),
             progress_source = VALUES(progress_source),
             updated_at = NOW()`,
          [
            projectId,
            changeKey,
            clipText(item.requirementId, 32) || clipText(changeKey, 32),
            name,
            title,
            clipText(item.summary, 500),
            clipText(item.workflow, 32) || 'unknown',
            String(item.status || '').toLowerCase() === 'archived' ? 'archived' : 'active',
            clipText(item.phase, 32) || 'unknown',
            clipText(item.owner, 64) || '',
            dbDate(item.startedAt),
            dbDate(item.targetAt),
            dbDate(item.estimatedFinishAt),
            dbDate(item.completedAt),
            dbDate(item.lastActivityAt),
            clampInt(item.progress, 0, 100),
            acceptanceTotal,
            acceptancePassed,
            clipText(item.blockedReason, 500),
            JSON.stringify(capabilities),
            clipText(item.progressSource, 32),
          ],
        );
      }

      await connection.commit();
      return reply.code(201).send({ ok: true, projectId, snapshotId: rows[0].id, version: snapshot.version });
    } catch (error) {
      await connection.rollback();
      req.log.error(error);
      return reply.code(500).send({ error: 'sync_failed', message: String(error?.message || error) });
    } finally {
      connection.release();
    }
  });

  app.get('/api/projects', async () => {
    const [rows] = await db.query(
      `SELECT ${projectColumns}
       FROM projects p
       LEFT JOIN snapshots s ON s.id = p.latest_snapshot_id
       ORDER BY p.updated_at DESC`,
    );
    return { items: rows.map(normalizeProject) };
  });

  app.get('/api/projects/:slug', async (req, reply) => {
    const [rows] = await db.query(
      `SELECT ${projectColumns}
       FROM projects p
       LEFT JOIN snapshots s ON s.id = p.latest_snapshot_id
       WHERE p.slug = ?
       LIMIT 1`,
      [req.params.slug],
    );
    if (!rows.length) return reply.code(404).send({ error: 'project_not_found' });
    const project = normalizeProject(rows[0]);
    const [requirements] = await db.query(
      `SELECT id, title, stage, progress, owner_name AS ownerName,
              started_at AS startedAt, target_at AS targetAt, estimated_finish_at AS estimatedFinishAt,
              blocked_reason AS blockedReason, source, last_activity_at AS lastActivityAt, updated_at AS updatedAt
       FROM requirements WHERE project_id = ? ORDER BY updated_at DESC`,
      [project.id],
    );
    return { ...project, requirements: requirements.map(normalizeRequirement) };
  });

  app.get('/api/projects/:slug/snapshots', async (req, reply) => {
    const [projects] = await db.query('SELECT id FROM projects WHERE slug = ? LIMIT 1', [req.params.slug]);
    if (!projects.length) return reply.code(404).send({ error: 'project_not_found' });
    const [rows] = await db.query(
      `SELECT id, version, commit_sha AS commit, file_path AS filePath, health,
              endpoint_count AS endpointCount, module_count AS moduleCount,
              risk_count AS riskCount, coverage, created_at AS createdAt
       FROM snapshots WHERE project_id = ? ORDER BY created_at DESC`,
      [projects[0].id],
    );
    return { items: rows.map(normalizeProject) };
  });

  app.get('/api/projects/:slug/snapshots/:version', async (req, reply) => {
    const [projects] = await db.query('SELECT id, slug, name FROM projects WHERE slug = ? LIMIT 1', [req.params.slug]);
    if (!projects.length) return reply.code(404).send({ error: 'project_not_found' });
    const [rows] = await db.query(
      `SELECT id, version, commit_sha AS commit, file_path AS filePath, health,
              endpoint_count AS endpointCount, module_count AS moduleCount,
              risk_count AS riskCount, coverage, payload, created_at AS createdAt
       FROM snapshots WHERE project_id = ? AND version = ? LIMIT 1`,
      [projects[0].id, req.params.version],
    );
    if (!rows.length) return reply.code(404).send({ error: 'snapshot_not_found' });
    const snapshot = rows[0];
    let payload = snapshot.payload;
    if (typeof payload === 'string') {
      try { payload = JSON.parse(payload); } catch { payload = null; }
    }
    return { ...snapshot, payload: payload || null, project: { slug: projects[0].slug, name: projects[0].name } };
  });

  app.get('/api/projects/:slug/diff', async (req, reply) => {
    const { from, to } = req.query || {};
    if (!from || !to) return reply.code(400).send({ error: 'from_and_to_required' });
    const [projects] = await db.query('SELECT id FROM projects WHERE slug = ? LIMIT 1', [req.params.slug]);
    if (!projects.length) return reply.code(404).send({ error: 'project_not_found' });
    const [rows] = await db.query(
      `SELECT version, health, endpoint_count AS endpointCount, module_count AS moduleCount,
              risk_count AS riskCount, coverage, payload, created_at AS createdAt
       FROM snapshots WHERE project_id = ? AND version IN (?, ?)`,
      [projects[0].id, from, to],
    );
    const base = rows.find((row) => row.version === from);
    const target = rows.find((row) => row.version === to);
    if (!base || !target) return reply.code(404).send({ error: 'snapshot_not_found' });

    const parsePayload = (value) => {
      if (!value) return {};
      if (typeof value === 'string') {
        try { return JSON.parse(value); } catch { return {}; }
      }
      return value;
    };
    const diffItems = (baseItems, targetItems, keyFn, fields) => {
      const before = new Map((baseItems || []).map((item) => [keyFn(item), item]));
      const after = new Map((targetItems || []).map((item) => [keyFn(item), item]));
      const added = [];
      const removed = [];
      const changed = [];
      for (const [key, item] of after) {
        if (!before.has(key)) {
          added.push(item);
          continue;
        }
        const old = before.get(key);
        const changedFields = fields.filter((field) => JSON.stringify(old[field] ?? null) !== JSON.stringify(item[field] ?? null));
        if (changedFields.length) changed.push({ key, fields: changedFields, before: old, after: item });
      }
      for (const [key, item] of before) if (!after.has(key)) removed.push(item);
      return { added, removed, changed };
    };
    const basePayload = parsePayload(base.payload);
    const targetPayload = parsePayload(target.payload);
    const delta = (key) => Number(target[key] || 0) - Number(base[key] || 0);
    const changes = {
      endpoints: diffItems(basePayload.endpoints, targetPayload.endpoints, (item) => `${item.method} ${item.path}`, ['service', 'auth', 'contract']),
      modules: diffItems(basePayload.modules, targetPayload.modules, (item) => `${item.name}`, ['type', 'files', 'loc', 'coverage', 'risk']),
      risks: diffItems(basePayload.risks, targetPayload.risks, (item) => `${item.title}`, ['severity', 'detail', 'evidence']),
    };
    return {
      project: req.params.slug,
      from: base,
      to: target,
      payloadAvailable: Boolean(base.payload || target.payload),
      delta: {
        health: delta('health'),
        endpointCount: delta('endpointCount'),
        moduleCount: delta('moduleCount'),
        riskCount: delta('riskCount'),
        coverage: delta('coverage'),
        endpointsAdded: changes.endpoints.added.length,
        endpointsRemoved: changes.endpoints.removed.length,
        endpointsChanged: changes.endpoints.changed.length,
        modulesAdded: changes.modules.added.length,
        modulesRemoved: changes.modules.removed.length,
        modulesChanged: changes.modules.changed.length,
        risksAdded: changes.risks.added.length,
        risksRemoved: changes.risks.removed.length,
      },
      changes,
    };
  });

  app.post('/api/projects/:slug/snapshots', async (req, reply) => {
    const body = req.body || {};
    const required = ['version'];
    if (required.some((key) => !body[key])) {
      return reply.code(400).send({ error: 'version_required' });
    }
    const [projects] = await db.query('SELECT id FROM projects WHERE slug = ? LIMIT 1', [req.params.slug]);
    if (!projects.length) return reply.code(404).send({ error: 'project_not_found' });
    const projectId = projects[0].id;
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      const [result] = await connection.query(
        `INSERT INTO snapshots
          (project_id, version, commit_sha, file_path, health, endpoint_count, module_count, risk_count, coverage, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          projectId,
          body.version,
          body.commit || null,
          body.filePath || null,
          body.health ?? null,
          body.endpointCount ?? null,
          body.moduleCount ?? null,
          body.riskCount ?? null,
          body.coverage ?? null,
          body.payload ? JSON.stringify(body.payload) : null,
        ],
      );
      await connection.query('UPDATE projects SET latest_snapshot_id = ?, updated_at = NOW() WHERE id = ?', [result.insertId, projectId]);
      await connection.commit();
      return reply.code(201).send({ id: result.insertId, version: body.version });
    } catch (error) {
      await connection.rollback();
      if (error.code === 'ER_DUP_ENTRY') return reply.code(409).send({ error: 'snapshot_exists' });
      throw error;
    } finally {
      connection.release();
    }
  });

  return app;
}
