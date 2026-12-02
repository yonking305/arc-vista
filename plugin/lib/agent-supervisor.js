import { randomUUID } from 'node:crypto';

export function createAgentSupervisor({ agents, sessions, tools = () => [], logger = console }) {
  async function ensure(project) {
    const record = await sessions.get(project.id);
    if (record?.supervisorSessionId) {
      const live = agents.get(record.supervisorSessionId);
      if (live) return { agent: live, sessionId: record.supervisorSessionId, resumed: false };
      try {
        const handle = await agents.resume({ resumeSessionId: record.supervisorSessionId });
        return { agent: handle.agent, sessionId: handle.agent.id, resumed: true, handle };
      } catch (error) {
        logger.warn?.('arcvista supervisor resume failed: %s', error?.message || error);
      }
    }
    const sessionId = `arcvista-${project.id}-${randomUUID()}`;
    const handle = await agents.create({
      sessionId,
      meta: { cwd: project.path },
      setup: (agentCtx, agent) => {
        for (const definition of tools(project, agent)) agentCtx.tools.register(definition);
      },
    });
    await sessions.setSupervisor(project.id, sessionId);
    return { agent: handle.agent, sessionId, resumed: false, handle };
  }

  async function send(project, text) {
    const supervisor = await ensure(project);
    supervisor.agent.followup({ content: [{ type: 'text', text }], source: { kind: 'user' } });
    return supervisor;
  }

  return { ensure, send };
}
