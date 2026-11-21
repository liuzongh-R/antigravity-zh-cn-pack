$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path

function Invoke-ProcessCaptured {
  param([string]$FilePath, [string[]]$Arguments, [hashtable]$EnvOverrides = @{}, [switch]$Silent)
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $FilePath
  $escaped = $Arguments | ForEach-Object {
    if ($_ -match '[\s"]') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ }
  }
  $psi.Arguments = ($escaped -join " ")
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
  $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8
  foreach ($k in $EnvOverrides.Keys) {
    if ($null -eq $EnvOverrides[$k]) { $psi.EnvironmentVariables.Remove($k) }
    else { $psi.EnvironmentVariables[$k] = [string]$EnvOverrides[$k] }
  }
  $proc = [System.Diagnostics.Process]::Start($psi)
  $stderrTask = $proc.StandardError.ReadToEndAsync()
  $stdout = $proc.StandardOutput.ReadToEnd()
  $stderr = $stderrTask.GetAwaiter().GetResult()
  $proc.WaitForExit()
  if (-not $Silent) {
    if ($stdout) { Write-Host $stdout }
    if ($stderr) { Write-Host $stderr -ForegroundColor Yellow }
  }
  return @{ ExitCode = $proc.ExitCode; Stdout = $stdout; Stderr = $stderr }
}

$runtimePath = $null
$useElectron = $false
$nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue
if ($nodeCmd -and (Test-Path -LiteralPath $nodeCmd.Source)) {
  try {
    $res = Invoke-ProcessCaptured -FilePath $nodeCmd.Source -Arguments @("-p", "process.versions.node") -Silent
    if ($res.ExitCode -eq 0) {
      $major = [int](($res.Stdout.Trim() -split "\.")[0])
      if ($major -ge 22) { $runtimePath = $nodeCmd.Source }
    }
  } catch {}
}

if (-not $runtimePath) {
  $candidates = @(
    $env:ANTIGRAVITY_EXE,
    (Join-Path $env:LOCALAPPDATA "Programs\Antigravity\Antigravity.exe"),
    (Join-Path $env:LOCALAPPDATA "Antigravity\Antigravity.exe"),
    (Join-Path $env:ProgramFiles "Antigravity\Antigravity.exe")
  )
  foreach ($c in $candidates) {
    if ($c -and (Test-Path -LiteralPath $c)) {
      $runtimePath = $c
      $useElectron = $true
      break
    }
  }
}

if (-not $runtimePath) {
  Write-Host "[错误] 未找到 Node.js 22+ 或 Antigravity.exe。" -ForegroundColor Red
  exit 1
}

$envMap = @{}
if ($useElectron) { $envMap["ELECTRON_RUN_AS_NODE"] = "1" } else { $envMap["ELECTRON_RUN_AS_NODE"] = $null }
$result = Invoke-ProcessCaptured -FilePath $runtimePath -Arguments @((Join-Path $Root "scripts\doctor.mjs"), "--strict") -EnvOverrides $envMap
exit $result.ExitCode
