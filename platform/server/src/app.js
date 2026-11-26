import crypto from 'node:crypto';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { pool } from './db.js';

const projectColumns = `
  p.id, p.slug, p.name, p.kind, p.owner_name AS ownerName,
  p.status, p.repo_url AS repoUrl, p.stack, p.updated_at AS updatedAt,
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
  let stack = row.stack;
  if (typeof stack === 'string') {
    try { stack = JSON.parse(stack); } catch { stack = []; }
  }
  return { ...row, stack: Array.isArray(stack) ? stack : [] };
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
    const { project, snapshot, requirements = [] } = req.body || {};
    if (!project?.slug || !snapshot?.version) {
      return reply.code(400).send({ error: 'project_slug_and_snapshot_version_required' });
    }

    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      const [existing] = await connection.query('SELECT id FROM projects WHERE slug = ? LIMIT 1', [project.slug]);
      let projectId;
      if (existing.length) {
        projectId = existing[0].id;
        await connection.query(
          `UPDATE projects SET name = ?, kind = ?, status = ?, owner_name = COALESCE(NULLIF(?, ''), owner_name), stack = ?, updated_at = NOW() WHERE id = ?`,
          [project.name || project.slug, project.kind || 'unknown', project.status || 'idle', project.ownerName || '', JSON.stringify(project.stack || []), projectId],
        );
      } else {
        const [inserted] = await connection.query(
          `INSERT INTO projects (slug, name, kind, status, owner_name, stack) VALUES (?, ?, ?, ?, ?, ?)`,
          [project.slug, project.name || project.slug, project.kind || 'unknown', project.status || 'idle', project.ownerName || '', JSON.stringify(project.stack || [])],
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
