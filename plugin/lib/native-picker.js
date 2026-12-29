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

/** Escape a value for an AppleScript double-quoted string literal. */
export function escapeAppleScriptString(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
}

function powerShellQuote(value) {
  return `'${String(value ?? '').replaceAll("'", "''")}'`;
}

/**
 * macOS: `choose folder` is the native Cocoa open panel in folder mode.
 * It already localizes its own chrome, so the prompt is the only custom text.
 */
export function buildAppleScript(prompt = '选择 ArcVista 项目目录') {
  return `POSIX path of (choose folder with prompt "${escapeAppleScriptString(prompt)}")`;
}

/**
 * Windows: Vista-style IFileOpenDialog with FOS_PICKFOLDERS. If the COM interop
 * cannot be compiled (locked-down PowerShell), fall back to the modern
 * OpenFileDialog in "choose folder" mode and derive the containing directory.
 * Output is UTF-8 base64 so paths survive any console code page.
 */
export function buildWindowsPickerScript(prompt = '选择 ArcVista 项目目录', okLabel = '选择此文件夹') {
  return String.raw`
$ErrorActionPreference = 'Stop'
$picked = $null
$pickerError = $null
$fallbackRan = $false
try {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IFileDialog {
  [PreserveSig] int Show(IntPtr parent);
  void SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);
  void SetFileTypeIndex(uint iFileType);
  void GetFileTypeIndex(out uint piFileType);
  void Advise(IntPtr pfde, out uint pdwCookie);
  void Unadvise(uint dwCookie);
  void SetOptions(uint fos);
  void GetOptions(out uint pfos);
  void SetDefaultFolder(IShellItem psi);
  void SetFolder(IShellItem psi);
  void GetFolder(out IShellItem ppsi);
  void GetCurrentSelection(out IShellItem ppsi);
  void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
  void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
  void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
  void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
  void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
  void GetResult(out IShellItem ppsi);
  void AddPlace(IShellItem psi, uint fdap);
  void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string pszDefaultExtension);
  void Close(int hr);
  void SetClientGuid(ref Guid guid);
  void ClearClientData();
  void SetFilter(IntPtr pFilter);
}

[ComImport, Guid("d57c7288-d4ad-4768-be02-9d969532d960"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IFileOpenDialog : IFileDialog {
  void GetResults(out IntPtr ppenum);
  void GetSelectedItems(out IntPtr ppsai);
}

[ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IShellItem {
  void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
  void GetParent(out IShellItem ppsi);
  void GetDisplayName(uint sigdnName, out IntPtr ppszName);
  void GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
  void Compare(IShellItem psi, uint hint, out int piOrder);
}

public static class NativeFolderPicker {
  [DllImport("user32.dll")]
  private static extern IntPtr GetForegroundWindow();

  public static string Pick(string title, string okLabel) {
    var type = Type.GetTypeFromCLSID(new Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7"));
    var dialog = (IFileOpenDialog)Activator.CreateInstance(type);
    uint options;
    dialog.GetOptions(out options);
    // PICKFOLDERS | FORCEFILESYSTEM | PATHMUSTEXIST | NOCHANGEDIR
    dialog.SetOptions(options | 0x20u | 0x40u | 0x800u | 0x8u);
    dialog.SetTitle(title);
    dialog.SetOkButtonLabel(okLabel);
    int hr = dialog.Show(GetForegroundWindow());
    if (hr != 0) {
      if (unchecked((uint)hr) == 0x800704C7u) return null; // ERROR_CANCELLED
      Marshal.ThrowExceptionForHR(hr);
    }
    IShellItem item;
    dialog.GetResult(out item);
    IntPtr ptr;
    item.GetDisplayName(0x80058000u, out ptr); // SIGDN_FILESYSPATH
    try { return Marshal.PtrToStringUni(ptr); } finally { Marshal.FreeCoTaskMem(ptr); }
  }
}
"@
  $picked = [NativeFolderPicker]::Pick(${powerShellQuote(prompt)}, ${powerShellQuote(okLabel)})
} catch {
  $pickerError = $_.Exception.Message
}
if (-not $picked -and $pickerError) {
  try {
    Add-Type -AssemblyName System.Windows.Forms
    $owner = New-Object System.Windows.Forms.Form
    $owner.TopMost = $true
    $owner.ShowInTaskbar = $false
    $owner.Opacity = 0
    $owner.StartPosition = 'CenterScreen'
    $owner.Show()
    $d = New-Object System.Windows.Forms.OpenFileDialog
    $d.Title = ${powerShellQuote(prompt)}
    $d.CheckFileExists = $false
    $d.CheckPathExists = $true
    $d.ValidateNames = $false
    $d.FileName = ${powerShellQuote(okLabel)}
    $d.Filter = '文件夹|*.*'
    $d.RestoreDirectory = $true
    $result = $d.ShowDialog($owner)
    $fallbackRan = $true
    if ($result -eq [System.Windows.Forms.DialogResult]::OK -and $d.FileName) {
      if ([System.IO.Directory]::Exists($d.FileName)) { $picked = $d.FileName }
      else { $picked = [System.IO.Path]::GetDirectoryName($d.FileName) }
    }
    $owner.Close()
  } catch {
    $pickerError = "$pickerError; $($_.Exception.Message)"
  }
}
if ($picked) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($picked)
  [Console]::Out.Write([Convert]::ToBase64String($bytes))
  exit 0
}
if ($pickerError -and -not $fallbackRan) {
  [Console]::Error.WriteLine($pickerError)
  exit 2
}
exit 0
`;
}

function isAppleScriptCancel(result) {
  return result.error?.code === 1 && /User canceled|\(-128\)/i.test(`${result.stderr} ${result.error.message}`);
}

/**
 * Opens the operating system's native folder chooser from the local host.
 * Returns { path, cancelled, available, error }.
 *
 * `options` exists for unit tests; production calls use the current platform
 * and execFile directly.
 */
export async function pickNativeDirectory(prompt = '选择 ArcVista 项目目录', options = {}) {
  const platform = options.platform || process.platform;
  const runCommand = options.runCommand || run;
  const okLabel = options.okLabel || '选择此文件夹';

  if (platform === 'darwin') {
    const result = await runCommand('osascript', ['-e', buildAppleScript(prompt)]);
    if (result.error) {
      if (isAppleScriptCancel(result)) return { path: null, cancelled: true, available: true, error: null };
      return { path: null, cancelled: false, available: false, error: result.stderr || result.error.message };
    }
    const picked = String(result.stdout || '').trim();
    return { path: picked || null, cancelled: !picked, available: true, error: null };
  }

  if (platform === 'win32') {
    // -EncodedCommand carries the script (including non-ASCII labels) as
    // UTF-16LE, avoiding a second command-line code-page conversion.
    const encoded = Buffer.from(buildWindowsPickerScript(prompt, okLabel), 'utf16le').toString('base64');
    const result = await runCommand('powershell.exe', ['-NoProfile', '-Sta', '-EncodedCommand', encoded], { windowsHide: true });
    if (result.error) return { path: null, cancelled: false, available: false, error: result.stderr || result.error.message };
    const selected = decodeWindowsPickerOutput(result.stdout);
    return { path: selected, cancelled: !selected, available: true, error: null };
  }

  // Linux/BSD: prefer zenity, then kdialog. The host picker is used as a
  // fallback by the HTTP layer when neither is installed.
  let result = await runCommand('zenity', ['--file-selection', '--directory', `--title=${prompt}`]);
  if (!result.error) {
    const picked = String(result.stdout || '').trim();
    return { path: picked || null, cancelled: !picked, available: true, error: null };
  }
  if (result.error.code === 'ENOENT') {
    result = await runCommand('kdialog', ['--getexistingdirectory', path.posix.sep, '--title', prompt]);
    if (!result.error) {
      const picked = String(result.stdout || '').trim();
      return { path: picked || null, cancelled: !picked, available: true, error: null };
    }
    if (result.error.code === 'ENOENT') return { path: null, cancelled: false, available: false, error: null };
  }
  if (result.error.code === 1 || /cancel/i.test(result.stderr)) return { path: null, cancelled: true, available: true, error: null };
  return { path: null, cancelled: false, available: false, error: result.stderr || result.error.message };
}
