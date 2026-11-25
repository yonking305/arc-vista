import Fastify from 'fastify';
import cors from '@fastify/cors';
import { pool } from './db.js';

const projectColumns = `
  p.id, p.slug, p.name, p.kind, p.owner_name AS ownerName,
  p.status, p.repo_url AS repoUrl, p.stack, p.updated_at AS updatedAt,
  (SELECT COUNT(*) FROM requirements r WHERE r.project_id = p.id) AS requirementCount,
  s.version AS latestVersion, s.health AS health,
  s.endpoint_count AS endpointCount, s.module_count AS moduleCount,
  s.risk_count AS riskCount, s.coverage AS coverage,
  s.created_at AS lastSnapshotAt
`;

function normalizeProject(row) {
  let stack = row.stack;
  if (typeof stack === 'string') {
    try { stack = JSON.parse(stack); } catch { stack = []; }
  }
  return { ...row, stack: Array.isArray(stack) ? stack : [] };
}

export async function buildApp() {
  const app = Fastify({ logger: true });
  await app.register(cors, { origin: true });

  app.get('/api/health', async () => ({
    ok: true,
    service: 'arcvista-platform',
    version: '1.0.0',
    storage: 'mysql',
  }));

  app.get('/api/projects', async () => {
    const [rows] = await pool.query(
      `SELECT ${projectColumns}
       FROM projects p
       LEFT JOIN snapshots s ON s.id = p.latest_snapshot_id
       ORDER BY p.updated_at DESC`,
    );
    return { items: rows.map(normalizeProject) };
  });

  app.get('/api/projects/:slug', async (req, reply) => {
    const [rows] = await pool.query(
      `SELECT ${projectColumns}
       FROM projects p
       LEFT JOIN snapshots s ON s.id = p.latest_snapshot_id
       WHERE p.slug = ?
       LIMIT 1`,
      [req.params.slug],
    );
    if (!rows.length) return reply.code(404).send({ error: 'project_not_found' });
    const project = normalizeProject(rows[0]);
    const [requirements] = await pool.query(
      `SELECT id, title, stage, progress, owner_name AS ownerName, updated_at AS updatedAt
       FROM requirements WHERE project_id = ? ORDER BY updated_at DESC`,
      [project.id],
    );
    return { ...project, requirements };
  });

  app.get('/api/projects/:slug/snapshots', async (req, reply) => {
    const [projects] = await pool.query('SELECT id FROM projects WHERE slug = ? LIMIT 1', [req.params.slug]);
    if (!projects.length) return reply.code(404).send({ error: 'project_not_found' });
    const [rows] = await pool.query(
      `SELECT id, version, commit_sha AS commit, file_path AS filePath, health,
              endpoint_count AS endpointCount, module_count AS moduleCount,
              risk_count AS riskCount, coverage, created_at AS createdAt
       FROM snapshots WHERE project_id = ? ORDER BY created_at DESC`,
      [projects[0].id],
    );
    return { items: rows.map(normalizeProject) };
  });

  app.get('/api/projects/:slug/diff', async (req, reply) => {
    const { from, to } = req.query || {};
    if (!from || !to) return reply.code(400).send({ error: 'from_and_to_required' });
    const [projects] = await pool.query('SELECT id FROM projects WHERE slug = ? LIMIT 1', [req.params.slug]);
    if (!projects.length) return reply.code(404).send({ error: 'project_not_found' });
    const [rows] = await pool.query(
      `SELECT version, health, endpoint_count AS endpointCount, module_count AS moduleCount,
              risk_count AS riskCount, coverage, created_at AS createdAt
       FROM snapshots WHERE project_id = ? AND version IN (?, ?)`,
      [projects[0].id, from, to],
    );
    const base = rows.find((row) => row.version === from);
    const target = rows.find((row) => row.version === to);
    if (!base || !target) return reply.code(404).send({ error: 'snapshot_not_found' });

    const delta = (key) => Number(target[key] || 0) - Number(base[key] || 0);
    return {
      project: req.params.slug,
      from: base,
      to: target,
      delta: {
        health: delta('health'),
        endpointCount: delta('endpointCount'),
        moduleCount: delta('moduleCount'),
        riskCount: delta('riskCount'),
        coverage: delta('coverage'),
      },
    };
  });

  app.post('/api/projects/:slug/snapshots', async (req, reply) => {
    const body = req.body || {};
    const required = ['version'];
    if (required.some((key) => !body[key])) {
      return reply.code(400).send({ error: 'version_required' });
    }
    const [projects] = await pool.query('SELECT id FROM projects WHERE slug = ? LIMIT 1', [req.params.slug]);
    if (!projects.length) return reply.code(404).send({ error: 'project_not_found' });
    const projectId = projects[0].id;
    const connection = await pool.getConnection();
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
