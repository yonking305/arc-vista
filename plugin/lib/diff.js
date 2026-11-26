function diffItems(beforeItems = [], afterItems = [], keyFn, fields = []) {
  const before = new Map(beforeItems.map((item) => [keyFn(item), item]));
  const after = new Map(afterItems.map((item) => [keyFn(item), item]));
  const added = [];
  const removed = [];
  const changed = [];
  for (const [key, item] of after) {
    if (!before.has(key)) { added.push(item); continue; }
    const old = before.get(key);
    const changedFields = fields.filter((field) => JSON.stringify(old[field] ?? null) !== JSON.stringify(item[field] ?? null));
    if (changedFields.length) changed.push({ key, fields: changedFields, before: old, after: item });
  }
  for (const [key, item] of before) if (!after.has(key)) removed.push(item);
  return { added, removed, changed };
}

export function diffSnapshots(from, to) {
  const base = from?.payload || {};
  const target = to?.payload || {};
  const changes = {
    endpoints: diffItems(base.endpoints, target.endpoints, (item) => `${item.method} ${item.path}`, ['service', 'auth', 'contract']),
    modules: diffItems(base.modules, target.modules, (item) => `${item.name}`, ['type', 'files', 'loc', 'coverage', 'risk']),
    risks: diffItems(base.risks, target.risks, (item) => `${item.title}`, ['severity', 'detail', 'evidence']),
  };
  const delta = (key) => Number(to?.[key] || 0) - Number(from?.[key] || 0);
  return {
    from: from?.version,
    to: to?.version,
    payloadAvailable: Boolean(from?.payload || to?.payload),
    delta: {
      health: delta('health'), endpointCount: delta('endpointCount'), moduleCount: delta('moduleCount'),
      riskCount: delta('riskCount'), coverage: delta('coverage'),
      endpointsAdded: changes.endpoints.added.length, endpointsRemoved: changes.endpoints.removed.length, endpointsChanged: changes.endpoints.changed.length,
      modulesAdded: changes.modules.added.length, modulesRemoved: changes.modules.removed.length, modulesChanged: changes.modules.changed.length,
      risksAdded: changes.risks.added.length, risksRemoved: changes.risks.removed.length,
    },
    changes,
  };
}
