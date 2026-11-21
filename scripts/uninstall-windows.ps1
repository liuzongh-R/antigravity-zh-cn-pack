$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$PackageName = "antigravity-zh-cn-pack"
$SidecarKey = "$PackageName/ui-localizer"
$GeminiConfigFile = Join-Path $env:USERPROFILE ".gemini\config\config.json"
$PluginDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\$PackageName"
$RuntimeDir = Join-Path $env:USERPROFILE ".gemini\antigravity\$PackageName"

Write-Host "==================================================" -ForegroundColor Yellow
Write-Host "  Antigravity 简体中文汉化包 - Windows 一键卸载" -ForegroundColor Yellow
Write-Host "==================================================" -ForegroundColor Yellow

try {
  if (Test-Path -LiteralPath $GeminiConfigFile) {
    $raw = [System.IO.File]::ReadAllText($GeminiConfigFile, [System.Text.Encoding]::UTF8)
    if ($raw.Trim().Length -gt 0) {
      $cfg = $raw | ConvertFrom-Json
      $prop = if ($cfg.sidecars) { $cfg.sidecars.PSObject.Properties[$SidecarKey] } else { $null }
      if ($prop -and $prop.Value) {
        $prop.Value.enabled = $false
        [System.IO.File]::WriteAllText($GeminiConfigFile, (($cfg | ConvertTo-Json -Depth 20) + [Environment]::NewLine), $Utf8NoBom)
        Write-Host "[1/3] 已在 config.json 中停用自动加载。" -ForegroundColor Green
      }
    }
  }

  $procs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like "*antigravity-zh-cn-pack*sidecar.mjs*" }
  foreach ($p in $procs) {
    try { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } catch {}
  }
  Write-Host "[2/3] 已停止本地汉化边车进程。" -ForegroundColor Green

  if (Test-Path -LiteralPath $PluginDir) { Remove-Item -LiteralPath $PluginDir -Recurse -Force }
  if (Test-Path -LiteralPath $RuntimeDir) { Remove-Item -LiteralPath $RuntimeDir -Recurse -Force }
  Write-Host "[3/3] 已清理插件与运行状态目录。" -ForegroundColor Green

  Write-Host ""
  Write-Host "[完成] 已卸载 Antigravity 简体中文汉化包。请正常退出并重开 Antigravity 恢复英文界面。" -ForegroundColor Green
  exit 0
} catch {
  Write-Host "[失败] 卸载时出错: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
