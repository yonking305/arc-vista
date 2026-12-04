#!/usr/bin/env node
/**
 * Cross-platform platform build: subplugin packages, then the web app.
 * Avoids cmd/PowerShell-specific `&&` chaining in launch configurations.
 */
import { spawn } from 'node:child_process';

function run(script) {
  return new Promise((resolve, reject) => {
    const child = spawn('pnpm', ['run', script], { stdio: 'inherit', shell: true });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${script} exited with code ${code}`));
    });
  });
}

try {
  await run('build:subplugins');
  await run('build:web');
} catch (error) {
  console.error(error?.message || error);
  process.exitCode = 1;
}
