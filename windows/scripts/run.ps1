# Runs one of the double-click files: finds this folder's private Node (Setup downloads it) and starts cli.cjs.
# Everything else is in cli.cjs and lib/, in JavaScript.
param([string]$Command, [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # The progress bar makes Windows PowerShell downloads many times slower.
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$tools = Join-Path $root '.windows\tools'
$code = 1

function Wait-ForEnter {
  if (-not [Console]::IsInputRedirected) { Write-Host ''; [void](Read-Host 'Press Enter to close this window') }
}

function Get-PrivateNode([bool]$MayDownload) {
  $entry = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'tools.json') -Raw | ConvertFrom-Json).node
  $home_ = Join-Path $tools "node-$($entry.version)"
  $exe = Join-Path $home_ $entry.exe
  if (Test-Path -LiteralPath $exe) { return $exe }
  if (-not $MayDownload) {
    # An older private Node still runs everything until Setup or Update fetches the new one.
    $older = Get-ChildItem -LiteralPath $tools -Directory -Filter 'node-*' -ErrorAction SilentlyContinue |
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
    Invoke-WebRequest -UseBasicParsing -Uri $entry.url -OutFile $partial -TimeoutSec 900
  } catch { throw "Node could not be downloaded. Check your internet connection, then run Setup.cmd again. ($($_.Exception.Message))" }
  if ((Get-FileHash -LiteralPath $partial -Algorithm SHA256).Hash -ne $entry.sha256) {
    Remove-Item -LiteralPath $partial -Force
    throw 'The Node download did not match what was expected, so it was deleted. If you are on public Wi-Fi, sign in to it in your browser, then run Setup.cmd again.'
  }
  if (Test-Path -LiteralPath $unpacked) { Remove-Item -LiteralPath $unpacked -Recurse -Force }
  [void](New-Item -ItemType Directory -Path $unpacked)
  & $tar -xf $partial -C $unpacked
  if ($LASTEXITCODE -ne 0) { throw 'Node could not be unpacked. Check that the disk is not full, then run Setup.cmd again.' }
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
