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
  Write-Host "[3/4] 已清理插件与运行状态目录。" -ForegroundColor Green

  $shortcutRoots = @(
    (Join-Path $env:USERPROFILE "Desktop"),
    (Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"),
    (Join-Path $env:APPDATA "Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar")
  )
  $restoredShortcuts = 0
  try {
    $wsh = New-Object -ComObject WScript.Shell
    foreach ($dir in $shortcutRoots) {
      if (-not (Test-Path -LiteralPath $dir)) { continue }
      $lnks = Get-ChildItem -Path $dir -Filter "*Antigravity*.lnk" -Recurse -ErrorAction SilentlyContinue
      foreach ($lnk in $lnks) {
        try {
          $sc = $wsh.CreateShortcut($lnk.FullName)
          if ($sc.TargetPath -and ($sc.TargetPath -like "*Antigravity.exe") -and $sc.Arguments) {
            $cleaned = ($sc.Arguments -replace '--remote-debugging-address=127\.0\.0\.1', '' -replace '--remote-debugging-port=\d+', '' -replace '--user-data-dir="[^"]*"', '' -replace '--user-data-dir=\S+', '' -replace '\s+', ' ').Trim()
            if ($cleaned -ne $sc.Arguments.Trim()) {
              $sc.Arguments = $cleaned
              $sc.Save()
              $restoredShortcuts++
            }
          }
        } catch {}
      }
    }
  } catch {}
  Write-Host "[4/4] 已还原 $restoredShortcuts 个快捷方式启动参数。" -ForegroundColor Green

  Write-Host ""
  Write-Host "[完成] 已卸载 Antigravity 简体中文汉化包。请正常退出并重开 Antigravity 恢复英文界面。" -ForegroundColor Green
  exit 0
} catch {
  Write-Host "[失败] 卸载时出错: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
