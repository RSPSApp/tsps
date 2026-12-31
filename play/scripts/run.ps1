# Runs one of the double-click files: finds this folder's private Node (Setup downloads it) and starts cli.cjs.
# Everything else is in cli.cjs and lib/, in JavaScript.
param([string]$Command, [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$tools = Join-Path $root '.tsps\tools'
$code = 1

function Wait-ForEnter {
  if (-not [Console]::IsInputRedirected) { Write-Host ''; [void](Read-Host 'Press Enter to close this window') }
}

function Get-PrivateNode([bool]$MayDownload) {
  $pinned = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'tools.json') -Raw | ConvertFrom-Json).node
  $entry = $pinned.'win32-x64'
  $home_ = Join-Path $tools "node-$($pinned.version)-win32-x64"
  $exe = Join-Path $home_ $entry.exe
  if (Test-Path -LiteralPath $exe) { return $exe }
  if (-not $MayDownload) {
    # An older private Node still runs everything until Setup or Update fetches the new one.
    $older = Get-ChildItem -LiteralPath $tools -Directory -Filter 'node-*-win32-x64' -ErrorAction SilentlyContinue |
      ForEach-Object { Join-Path $_.FullName 'node.exe' } | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -Last 1
    if ($older) { return $older }
    throw 'TSPS is not set up yet. Double-click Setup.cmd first.'
  }
  if (-not [Environment]::Is64BitOperatingSystem -or $env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { throw 'TSPS needs 64-bit Windows on an Intel or AMD processor.' }
  $tar = Join-Path $env:SystemRoot 'System32\tar.exe'
  if (-not (Test-Path -LiteralPath $tar)) { throw 'This version of Windows is too old. TSPS needs Windows 10 (22H2) or Windows 11.' }
  Write-Host 'Getting Node, which runs the game...'
  [void](New-Item -ItemType Directory -Force -Path $tools)
  $partial = Join-Path $tools 'node.partial'
  $unpacked = Join-Path $tools 'node.unpacking'
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    # Not Invoke-WebRequest: its -OutFile reads [ ] in a folder name as a wildcard.
    (New-Object Net.WebClient).DownloadFile($entry.url, $partial)
  } catch { throw "Node could not be downloaded. Check your internet connection, then run Setup again. ($($_.Exception.Message))" }
  # Not Get-FileHash: started from PowerShell 7, this older PowerShell looks for it in the newer one's modules.
  $stream = [IO.File]::OpenRead($partial)
  try { $sum = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($stream)).Replace('-', '') } finally { $stream.Dispose() }
  if ($sum -ne $entry.sha256) {
    Remove-Item -LiteralPath $partial -Force
    throw 'The Node download did not match what was expected, so it was deleted. If you are on public Wi-Fi, sign in to it in your browser, then run Setup again.'
  }
  if (Test-Path -LiteralPath $unpacked) { Remove-Item -LiteralPath $unpacked -Recurse -Force }
  [void](New-Item -ItemType Directory -Path $unpacked)
  # From inside the folder: tar can't read a full path with letters from another alphabet.
  Push-Location -LiteralPath $tools
  try { & $tar -xf node.partial -C node.unpacking } finally { Pop-Location }
  if ($LASTEXITCODE -ne 0) { throw 'Node could not be unpacked. Check that the disk is not full, then run Setup again.' }
  if (Test-Path -LiteralPath $home_) { Remove-Item -LiteralPath $home_ -Recurse -Force } # Its program is gone.
  Move-Item -LiteralPath (Join-Path $unpacked $entry.folder) -Destination $home_
  Remove-Item -LiteralPath $partial, $unpacked -Recurse -Force
  return $exe
}

try {
  $node = Get-PrivateNode ($Command -eq 'setup')
  & $node (Join-Path $PSScriptRoot 'cli.cjs') $Command @Rest
  $code = $LASTEXITCODE
} catch {
  Write-Host ''
  Write-Host $_.Exception.Message
}
# Play closes by itself once the game is open; the others leave their result on screen.
if ($code -ne 0 -or $Command -notin 'play', 'world-settings') { Wait-ForEnter }
exit $code
