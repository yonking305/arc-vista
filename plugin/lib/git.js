import { access } from 'node:fs/promises';
import path from 'node:path';
import { execSafe } from './util.js';

export async function gitInfo(root) {
  const inside = await execSafe('git', ['-C', root, 'rev-parse', '--is-inside-work-tree']);
  if (!inside.ok || inside.stdout !== 'true') {
    return { isRepo: false, branch: null, commit: null, dirty: null };
  }
  const [branch, commit, status, author] = await Promise.all([
    execSafe('git', ['-C', root, 'rev-parse', '--abbrev-ref', 'HEAD']),
    execSafe('git', ['-C', root, 'rev-parse', '--short', 'HEAD']),
    execSafe('git', ['-C', root, 'status', '--porcelain']),
    execSafe('git', ['-C', root, 'log', '-1', '--format=%an']),
  ]);
  return {
    isRepo: true,
    branch: branch.ok ? branch.stdout : null,
    commit: commit.ok ? commit.stdout : null,
    dirty: status.ok ? status.stdout.length > 0 : null,
    author: author.ok ? author.stdout : null,
  };
}

export async function commitSnapshot(root, version, message) {
  const gitDir = path.join(root, '.git');
  try {
    await access(gitDir);
  } catch {
    return { committed: false, reason: 'not-a-git-repo' };
  }
  const status = await execSafe('git', ['-C', root, 'status', '--porcelain', '--', '.arcvista']);
  if (!status.ok) return { committed: false, reason: 'git-status-failed', error: status.stderr };
  if (!status.stdout) return { committed: false, reason: 'nothing-to-commit' };

  const added = await execSafe('git', ['-C', root, 'add', '--', '.arcvista']);
  if (!added.ok) return { committed: false, reason: 'git-add-failed', error: added.stderr };
  const committed = await execSafe(
    'git',
    ['-C', root, 'commit', '-m', message || `chore(arcvista): snapshot ${version}`, '--', '.arcvista'],
    { timeout: 20_000 },
  );
  if (!committed.ok) return { committed: false, reason: 'git-commit-failed', error: committed.stderr };
  const hash = await execSafe('git', ['-C', root, 'rev-parse', '--short', 'HEAD']);
  return { committed: true, hash: hash.ok ? hash.stdout : null, output: committed.stdout };
}
