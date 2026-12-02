import { randomUUID } from 'node:crypto';

export function createAgentSupervisor({ agents, sessions, tools = () => [], logger = console }) {
  const inflight = new Map();

  function setupFor(project) {
    return (agentCtx, agent) => {
      for (const definition of tools(project, agent)) agentCtx.tools.register(definition);
    };
  }

  async function createSupervisor(project) {
    const sessionId = `arcvista-${project.id}-${randomUUID()}`;
    const handle = await agents.create({
      sessionId,
      meta: { cwd: project.path },
      setup: setupFor(project),
    });
    try {
      await sessions.setSupervisor(project.id, sessionId);
    } catch (error) {
      try {
        await handle.dispose?.();
      } catch {
        // best effort: the persistence failure below is the actionable error
      }
      throw error;
    }
    return { agent: handle.agent, sessionId, resumed: false, handle };
  }

  async function runEnsure(project) {
    const record = await sessions.get(project.id);
    if (record?.supervisorSessionId) {
      const live = agents.get(record.supervisorSessionId);
      if (live) return { agent: live, sessionId: record.supervisorSessionId, resumed: false };
      try {
        const handle = await agents.resume({
          resumeSessionId: record.supervisorSessionId,
          setup: setupFor(project),
        });
        return { agent: handle.agent, sessionId: handle.agent.id, resumed: true, handle };
      } catch (error) {
        logger.warn?.('arcvista supervisor resume failed: %s', error?.message || error);
      }
    }
    return createSupervisor(project);
  }

  function ensure(project) {
    const running = inflight.get(project.id);
    if (running) return running;
    const task = runEnsure(project).finally(() => {
      if (inflight.get(project.id) === task) inflight.delete(project.id);
    });
    inflight.set(project.id, task);
    return task;
  }

  async function send(project, text) {
    const supervisor = await ensure(project);
    supervisor.agent.followup({
      id: randomUUID(),
      role: 'user',
      content: [{ type: 'text', text }],
      source: { kind: 'user' },
    });
    return supervisor;
  }

  return { ensure, send };
}
