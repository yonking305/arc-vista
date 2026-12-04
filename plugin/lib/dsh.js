/**
 * Thin bridge to the DSH plugin manager. Mutations here touch the running
 * profile, so the HTTP layer keeps the surface explicit and local-only.
 */
function localized(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value.zh || value['zh-CN'] || value.en || Object.values(value)[0] || '';
}

function normalizeBundle(bundle) {
  return {
    name: bundle.name,
    version: bundle.version || null,
    installed: Boolean(bundle.installed),
    enabled: Boolean(bundle.enabled),
    removable: Boolean(bundle.removable),
    official: Boolean(bundle.official),
    availability: bundle.availability,
    description: localized(bundle.meta?.description || bundle.description),
    update: bundle.update || null,
    readOnlyReason: bundle.readOnlyReason || null,
  };
}

export function createDshBridge(ctx) {
  const service = () => {
    try {
      return ctx.get('pluginManager') || null;
    } catch {
      return null;
    }
  };

  return {
    available() {
      return Boolean(service());
    },

    async listBundles() {
      const manager = service();
      if (!manager) throw new Error('DSH plugin manager is not available');
      const bundles = await manager.listBundles();
      return bundles
        .filter((bundle) => bundle.installed || bundle.availability === 'installation')
        .map(normalizeBundle)
        .sort((a, b) => Number(b.installed) - Number(a.installed) || a.name.localeCompare(b.name));
    },

    async listVersions(name) {
      const manager = service();
      if (!manager) throw new Error('DSH plugin manager is not available');
      const result = await manager.listVersions(name);
      if (result.status !== 'listed') return { status: result.status, problem: result.problem, reason: result.reason, versions: [] };
      return {
        status: 'listed',
        installed: result.installed,
        versions: result.versions.map((version) => ({
          version: version.version,
          tags: version.tags,
          deprecated: version.deprecated || null,
          bundle: version.bundle,
        })),
      };
    },

    async setEnabled(name, enabled) {
      const manager = service();
      if (!manager) throw new Error('DSH plugin manager is not available');
      if (typeof name !== 'string' || !name) throw new Error('bundle name is required');
      return manager.setBundleEnabled(name, Boolean(enabled));
    },

    async update(name, version) {
      const manager = service();
      if (!manager) throw new Error('DSH plugin manager is not available');
      if (typeof name !== 'string' || !name) throw new Error('bundle name is required');
      if (typeof version !== 'string' || !version) throw new Error('target version is required');
      const result = await manager.updateBundle(name, version);
      return {
        from: result.from,
        to: result.to,
        step: result.step,
        result: result.result,
        restore: result.restore || null,
      };
    },

    async install(spec, options = {}) {
      const manager = service();
      if (!manager) throw new Error('DSH plugin manager is not available');
      if (typeof spec !== 'string' || !spec.trim()) throw new Error('install spec is required');
      if (!options.allowLocal) {
        const allowAny = process.env.ARCVISTA_DSH_ALLOW_INSTALL === '1';
        const allowlist = (process.env.ARCVISTA_DSH_ALLOWLIST || '')
          .split(',')
          .map((entry) => entry.trim())
          .filter(Boolean);
        const allowed = allowAny || allowlist.some((entry) => spec === entry || spec.startsWith(`${entry}@`));
        if (!allowed) throw new Error('install spec is not allowed; set ARCVISTA_DSH_ALLOWLIST or ARCVISTA_DSH_ALLOW_INSTALL=1');
      }
      return manager.installBundle(spec);
    },

    async remove(name) {
      const manager = service();
      if (!manager) throw new Error('DSH plugin manager is not available');
      if (typeof name !== 'string' || !name) throw new Error('bundle name is required');
      if (typeof manager.removeBundle !== 'function') throw new Error('DSH plugin manager does not expose removeBundle');
      return manager.removeBundle(name);
    },
  };
}
