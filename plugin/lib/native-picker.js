import { execFile } from 'node:child_process';
import path from 'node:path';

const TIMEOUT_MS = 180_000;

function run(command, args, options = {}) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: TIMEOUT_MS, maxBuffer: 1024 * 1024, windowsHide: true, ...options }, (error, stdout, stderr) => {
      resolve({ error, stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() });
    });
  });
}

/** Decode the Windows picker's UTF-8/base64 payload without using the console code page. */
export function decodeWindowsPickerOutput(raw) {
  const text = String(raw || '').trim();
  if (!text || !/^[A-Za-z0-9+/]+={0,2}$/.test(text) || text.length % 4 !== 0) return null;
  try {
    const decoded = Buffer.from(text, 'base64').toString('utf8').trim();
    // Invalid UTF-8 produces U+FFFD; never return a mangled directory name.
    return decoded && !decoded.includes('\uFFFD') ? decoded : null;
  } catch {
    return null;
  }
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
      // The selected path is written as base64 UTF-8. Windows console output
      // encoding (OEM code page) cannot represent every path and would turn
      // non-ASCII directory names into '?' before the host can read them.
      "if ($result -eq [System.Windows.Forms.DialogResult]::OK) { $bytes = [System.Text.Encoding]::UTF8.GetBytes($d.SelectedPath); [Console]::Out.Write([Convert]::ToBase64String($bytes)) }",
      '$owner.Close()',
    ].join('; ');
    // -EncodedCommand carries the script (including a non-ASCII prompt) as
    // UTF-16LE, avoiding a second command-line code-page conversion.
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const result = await run('powershell.exe', ['-NoProfile', '-Sta', '-EncodedCommand', encoded], { windowsHide: true });
    if (result.error) return { path: null, cancelled: false, available: true, error: result.stderr || result.error.message };
    const selected = decodeWindowsPickerOutput(result.stdout);
    return { path: selected, cancelled: !selected, available: true, error: null };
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
