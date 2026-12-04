/**
 * The single tool exposed to ArcVista's scoped Archify authoring agent.
 *
 * The agent authors the candidate; this tool persists it, runs the official
 * Archify CLI (validate → deliver/finalize) and returns compact diagnostics.
 * ArcVista never re-lays-out or repairs geometry on its own.
 */
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { compactDiagnostics, parseReceipt, runArchifyCli } from './archify-cli.js';
import { prepareCandidate, sanitizeDetail } from './portrait.js';

export const ARCHIFY_TOOL_NAME = 'archify';

const COMMANDS = new Set(['validate', 'deliver', 'finalize']);
const QUALITIES = new Set(['standard', 'showcase']);

function compactError(receipt, result) {
  const message = receipt?.error || (result?.error && String(result.error.message || result.error)) || result?.stderr || 'Archify 校验未通过';
  return String(message).replace(/\s+/g, ' ').trim().slice(0, 800);
}

export function createArchifyAuthoringTool({
  dir,
  project,
  repository = null,
  quality = 'showcase',
  title = null,
  subtitle = null,
  detailPath = null,
  maxCalls = 10,
  deadline = Date.now() + 900_000,
  run = runArchifyCli,
  onAttempt = async () => {},
  onAttemptEnd = async () => {},
}) {
  const state = { calls: 0, lastSuccess: null, lastError: '', validated: false };

  const definition = {
    name: ARCHIFY_TOOL_NAME,
    description: 'Write the current Archify architecture candidate to the version artifact directory, validate it with the official Archify CLI, and return compact schema/layout/browser diagnostics. Call repeatedly with a revised candidate until ok=true, then stop.',
    parameters: {
      type: 'object',
      properties: {
        candidate: { type: 'object', description: 'A complete Archify architecture candidate JSON object.' },
        command: { type: 'string', enum: ['validate', 'deliver', 'finalize'], description: 'validate for fast diagnostics; deliver/finalize to render the HTML.' },
        quality: { type: 'string', enum: ['standard', 'showcase'], description: 'Archify quality profile; defaults to showcase.' },
        detail: { type: 'object', description: 'Drilldown only: the node detail object matching the candidate.' },
      },
      required: ['candidate'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value).slice(0, 6000) }],
    },
    async execute(args) {
      state.calls += 1;
      const call = state.calls;
      if (state.lastSuccess) return { ok: true, alreadyReady: true, message: '架构图已生成，不需要再调用工具。' };
      if (call > maxCalls) return { ok: false, error: 'tool_call_budget_exhausted', message: `最多调用 ${maxCalls} 次 ${ARCHIFY_TOOL_NAME}` };
      if (Date.now() >= deadline) return { ok: false, error: 'agent_timeout', message: 'Archify 工具总时长已用完' };

      const command = args?.command === undefined ? 'deliver' : String(args.command);
      if (!COMMANDS.has(command)) {
        return { ok: false, error: `invalid_command: ${command}`, message: 'command 只能是 validate / deliver / finalize。' };
      }
      const chosenQuality = QUALITIES.has(String(args?.quality)) ? String(args.quality) : quality;
      const raw = args?.candidate;
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.components)) {
        return { ok: false, error: 'candidate_invalid', message: 'candidate 必须包含 components 数组。' };
      }
      if (detailPath && (!args?.detail || typeof args.detail !== 'object')) {
        return { ok: false, error: 'detail_required', message: '下钻必须同时提供 detail 对象。' };
      }

      let candidate;
      try {
        candidate = prepareCandidate(JSON.parse(JSON.stringify(raw)), {
          project,
          repository,
          quality: chosenQuality,
          title,
          subtitle,
        });
      } catch (error) {
        return { ok: false, error: 'candidate_unserializable', message: String(error?.message || error) };
      }
      if (!candidate?.components?.length) {
        return { ok: false, error: 'candidate_empty', message: 'candidate.components 为空。' };
      }

      const components = candidate.components.length;
      const connections = candidate.connections?.length || 0;
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, 'candidate.json'), `${JSON.stringify(candidate, null, 2)}\n`, 'utf8');

      await onAttempt({ call, command, quality: chosenQuality, components, connections });

      const hasSources = candidate.components.some((component) => component.sources?.length);
      const repoRoot = hasSources && repository?.url ? project.path : null;
      const remaining = Math.max(5_000, deadline - Date.now());
      const timeoutMs = command === 'validate'
        ? Math.min(120_000, remaining)
        : command === 'finalize'
          ? Math.min(900_000, remaining)
          : Math.min(240_000, remaining);
      const argsForCli = command === 'validate'
        ? ['validate', 'architecture', 'candidate.json', '--json', '--layout-json', '--quality', chosenQuality]
        : command === 'finalize'
          ? ['finalize', 'architecture', 'candidate.json', 'architecture.html', '--json', '--quality', chosenQuality, '--out-dir', 'review']
          : ['deliver', 'architecture', 'candidate.json', 'architecture.html', '--json', '--quality', chosenQuality];
      if (repoRoot) argsForCli.push('--repo-root', repoRoot);

      let result;
      try {
        result = await run({ cwd: dir, args: argsForCli, timeoutMs });
      } catch (error) {
        result = { error, stdout: '', stderr: String(error?.message || error) };
      }
      const receipt = parseReceipt(result.stdout);
      const htmlPath = path.join(dir, 'architecture.html');
      const rendered = command !== 'validate' && existsSync(htmlPath);
      const ok = !result.error && receipt?.ok !== false && (command === 'validate' || rendered);

      if (!ok) {
        state.lastError = compactError(receipt, result);
        const diagnostics = compactDiagnostics(receipt);
        await onAttemptEnd({
          call,
          command,
          ok: false,
          error: state.lastError,
          details: {
            input: `${components} 组件 / ${connections} 关系 · ${command} · quality ${chosenQuality}`,
            output: `校验未通过：${state.lastError}`,
          },
        });
        return {
          ok: false,
          command,
          error: state.lastError,
          diagnostics: diagnostics.length ? diagnostics : undefined,
          components,
          connections,
        };
      }

      if (command === 'validate') {
        state.validated = true;
        await onAttemptEnd({
          call,
          command,
          ok: true,
          error: null,
          details: {
            input: `${components} 组件 / ${connections} 关系 · validate · quality ${chosenQuality}`,
            output: 'schema 与布局校验通过；继续调用 deliver 或 finalize 生成 HTML。',
          },
        });
        return { ok: true, command, valid: true, components, connections };
      }

      let detail = null;
      if (detailPath) {
        detail = sanitizeDetail(args.detail, project, repository);
        await mkdir(path.dirname(detailPath), { recursive: true });
        await writeFile(detailPath, `${JSON.stringify(detail, null, 2)}\n`, 'utf8');
      }
      state.lastSuccess = { candidate, command, componentCount: components, connectionCount: connections, htmlPath, detail };
      await onAttemptEnd({
        call,
        command,
        ok: true,
        error: null,
        details: {
          input: `${components} 组件 / ${connections} 关系 · ${command} · quality ${chosenQuality}`,
          output: `渲染通过 · ${components} 组件 / ${connections} 关系 · architecture.html 已生成`,
        },
      });
      return { ok: true, command, componentCount: components, connectionCount: connections, artifact: 'architecture.html' };
    },
  };

  return { definition, state };
}
