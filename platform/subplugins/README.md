# Subplugin build sources

These directories are the sources used by `pnpm build:subplugins` to build the
self-contained packages served from `platform/web/public/plugins/`.

- `comet/` — `comet-dsh-plugin`
- `superpowers/` — `dsh-superpowers`
- `openspec/` — `dsh-openspec-opsx`
- `archify/` — Archify skill
- `graphify/` — Graphify runtime

They are not part of the `dsh-arcvista` npm package. The platform build copies
the generated tgz files into `platform/web/public/plugins/`.

## Dependencies

A `dsh-bundle` archive must carry its own `node_modules`: ArcVista installs the
extracted directory as a `link:` dependency, and pnpm does not install a linked
package's dependencies. Install each bundle's production dependencies in its
source directory before packing:

```bash
cd platform/subplugins/comet
npm install --omit=dev --ignore-scripts --no-package-lock
```

`plugin/scripts/build-subplugins.mjs` fails with the missing package names when a
declared dependency is absent. The root `.gitignore` keeps these
`node_modules` directories trackable, so the vendored dependencies ship with the
source.
