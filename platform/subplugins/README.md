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
