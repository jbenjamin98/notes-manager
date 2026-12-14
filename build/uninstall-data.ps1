# Removes Note Manager's data. Used by the uninstaller (see installer.nsh) and can be run by hand:
#   powershell -ExecutionPolicy Bypass -File build\uninstall-data.ps1 -AppData -Notes
#   -AppData  settings, saved sign-ins and keys, search index and its backups, logs (permanent)
#   -Notes    the notes, inbox, attachments and system folders in the notes folder (to the Recycle Bin)
# Nothing is removed unless a switch asks for it. Keep this file ASCII (Windows PowerShell 5.1).
param(
  [switch]$AppData,
  [switch]$Notes,
  [switch]$PrintVault,
  [string]$DataDir = (Join-Path $env:APPDATA 'notes-manager')
)
$ErrorActionPreference = 'Stop'

# Read this before anything is deleted: settings.json says where the notes are.
$vault = $null
$settings = Join-Path $DataDir 'settings.json'
if (Test-Path -LiteralPath $settings) {
  try { $vault = (Get-Content -LiteralPath $settings -Raw -Encoding UTF8 | ConvertFrom-Json).vaultPath } catch {}
}
if (-not $vault) { $vault = Join-Path ([Environment]::GetFolderPath('Desktop')) 'NotesManager' }

if ($PrintVault) { [Console]::Out.Write($vault); exit 0 }

$isRealProfile = $DataDir -eq (Join-Path $env:APPDATA 'notes-manager')
if ($isRealProfile -and (Get-Process -Name 'note-manager' -ErrorAction SilentlyContinue)) {
  Write-Output 'Note Manager is still running. Quit it (also from the tray) and try again.'
  exit 1
}

if ($Notes -and (Test-Path -LiteralPath $vault)) {
  Add-Type -AssemblyName Microsoft.VisualBasic
  # Only the folders the app creates. Anything else in there is not ours.
  foreach ($name in 'notes', 'inbox', 'attachments', 'system') {
    $dir = Join-Path $vault $name
    if (Test-Path -LiteralPath $dir) {
      [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($dir, 'OnlyErrorDialogs', 'SendToRecycleBin')
      Write-Output "Moved to Recycle Bin: $dir"
    }
  }
  if (-not (Get-ChildItem -LiteralPath $vault -Force)) {
    Remove-Item -LiteralPath $vault
    Write-Output "Removed empty folder: $vault"
  } else {
    Write-Output "Kept (it holds other files): $vault"
  }
}

if ($AppData) {
  if (Test-Path -LiteralPath $DataDir) {
    Remove-Item -LiteralPath $DataDir -Recurse -Force
    Write-Output "Deleted: $DataDir"
  }
  if ($isRealProfile) {
    $cache = Join-Path $env:LOCALAPPDATA 'notes-manager-updater'
    if (Test-Path -LiteralPath $cache) { Remove-Item -LiteralPath $cache -Recurse -Force }
    # "Start with Windows" entry
    $run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
    foreach ($value in 'com.notesmanager.app', 'electron.app.Note Manager') {
      Remove-ItemProperty -Path $run -Name $value -ErrorAction SilentlyContinue
    }
  }
}
exit 0
