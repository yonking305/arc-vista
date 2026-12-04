import { execFile } from 'node:child_process';
import path from 'node:path';

const TIMEOUT_MS = 180_000;

function run(command, args, options = {}) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: TIMEOUT_MS, maxBuffer: 1024 * 1024, ...options }, (error, stdout, stderr) => {
      resolve({ error, stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() });
    });
  });
}

/**
 * Opens the operating system's native folder chooser from the local host.
 * Returns a POSIX/Windows absolute path, or null when the user cancels.
 */
export async function pickNativeDirectory(prompt = '选择 ArcVista 项目目录') {
  if (process.platform === 'darwin') {
    const result = await run('osascript', ['-e', `POSIX path of (choose folder with prompt "${prompt.replaceAll('"', '\\"')}")`]);
    if (result.error) {
      const cancelled = result.error.code === 1 || /User canceled|(-128)/i.test(`${result.stderr}`);
      return { path: null, cancelled, available: true, error: cancelled ? null : (result.stderr || result.error.message) };
    }
    return { path: result.stdout || null, cancelled: false, available: true, error: null };
  }

  if (process.platform === 'win32') {
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms',
      // A hidden top-most owner keeps the folder dialog in front of Electron.
      '$owner = New-Object System.Windows.Forms.Form',
      '$owner.TopMost = $true',
      '$owner.ShowInTaskbar = $false',
      '$owner.Opacity = 0',
      '$owner.StartPosition = \'CenterScreen\'',
      '$owner.Show()',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
      `$d.Description = '${prompt.replaceAll("'", "''")}'`,
      '$d.ShowNewFolderButton = $true',
      '$result = $d.ShowDialog($owner)',
      "if ($result -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $d.SelectedPath }",
      '$owner.Close()',
    ].join('; ');
    const result = await run('powershell.exe', ['-NoProfile', '-Sta', '-Command', script]);
    if (result.error) return { path: null, cancelled: false, available: true, error: result.stderr || result.error.message };
    return { path: result.stdout || null, cancelled: !result.stdout, available: true, error: null };
  }

  // Linux/BSD: prefer zenity, then kdialog.
  let result = await run('zenity', ['--file-selection', '--directory', `--title=${prompt}`]);
  if (!result.error) return { path: result.stdout || null, cancelled: !result.stdout, available: true, error: null };
  if (result.error.code === 'ENOENT') {
    result = await run('kdialog', ['--getexistingdirectory', path.posix.sep, '--title', prompt]);
    if (!result.error) return { path: result.stdout || null, cancelled: !result.stdout, available: true, error: null };
  }
  if (result.error.code === 1 || /cancel/i.test(result.stderr)) return { path: null, cancelled: true, available: true, error: null };
  return { path: null, cancelled: false, available: result.error.code !== 'ENOENT', error: result.stderr || result.error.message };
}
