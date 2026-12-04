# Vendored npm packages

These tarballs are required because some internal group-npm mirrors do not
contain the exact versions. `pnpm.overrides` in the root `package.json` points
at these local files:

- `@deepseek-ai/schemastery@3.18.1`
- `@deepseek-ai/cosmokit@1.8.2`
- `sql-escaper@1.9.0`

The project packaging script adds this directory to the zip explicitly, so an
offline handoff can run `pnpm install` without resolving these three packages
from the registry.
