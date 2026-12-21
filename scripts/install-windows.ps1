param(
  [switch]$NoLaunch,
  [switch]$Force
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$PackageName = "antigravity-zh-cn-pack"
$SidecarKey = "$PackageName/ui-localizer"
$GeminiConfigDir = Join-Path $env:USERPROFILE ".gemini\config"
$GeminiConfigFile = Join-Path $GeminiConfigDir "config.json"
$PluginsDir = Join-Path $GeminiConfigDir "plugins"
$InstallDir = Join-Path $PluginsDir $PackageName
$RuntimeDir = Join-Path $env:USERPROFILE ".gemini\antigravity\$PackageName"

Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "  Antigravity 简体中文汉化包 - Windows 一键安装" -ForegroundColor Cyan
Write-Host "==================================================" -ForegroundColor Cyan
Write-Host "项目目录: $Root"
Write-Host ""

function Write-Utf8NoBomFile {
  param([string]$FilePath, [string]$Content)
  $dir = Split-Path -Parent $FilePath
  if ($dir -and -not (Test-Path -LiteralPath $dir)) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
  }
  [System.IO.File]::WriteAllText($FilePath, $Content, $Utf8NoBom)
}

function Invoke-ProcessCaptured {
  param(
    [string]$FilePath,
    [string[]]$Arguments,
    [hashtable]$EnvOverrides = @{},
    [int]$TimeoutMs = 15000
  )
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
    $v = $EnvOverrides[$k]
    if ($null -eq $v) {
      $psi.EnvironmentVariables.Remove($k)
    } else {
      $psi.EnvironmentVariables[$k] = [string]$v
    }
  }

  $proc = [System.Diagnostics.Process]::Start($psi)
  $stderrTask = $proc.StandardError.ReadToEndAsync()
  $stdout = $proc.StandardOutput.ReadToEnd()
  $stderr = $stderrTask.GetAwaiter().GetResult()
  if (-not $proc.WaitForExit($TimeoutMs)) {
    try { $proc.Kill() } catch {}
    return @{ ExitCode = -1; Stdout = $stdout; Stderr = "Process timed out" }
  }
  return @{ ExitCode = $proc.ExitCode; Stdout = $stdout; Stderr = $stderr }
}

function Find-AntigravityExe {
  if ($env:ANTIGRAVITY_EXE -and (Test-Path -LiteralPath $env:ANTIGRAVITY_EXE)) {
    return $env:ANTIGRAVITY_EXE
  }

  $running = Get-CimInstance Win32_Process -Filter "Name = 'Antigravity.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.ExecutablePath -and ($_.CommandLine -notlike "*--type=*") -and ($_.CommandLine -notlike "*sidecar.mjs*") } |
    Select-Object -First 1
  if ($running -and (Test-Path -LiteralPath $running.ExecutablePath)) {
    return $running.ExecutablePath
  }

  $agyNodeCmd = Join-Path $env:APPDATA "Antigravity\bin\agy-node.cmd"
  if (Test-Path -LiteralPath $agyNodeCmd) {
    try {
      $raw = Get-Content -LiteralPath $agyNodeCmd -Raw -ErrorAction SilentlyContinue
      if ($raw -match '"([^"]*Antigravity\.exe)"') {
        if (Test-Path -LiteralPath $Matches[1]) { return $Matches[1] }
      }
    } catch {}
  }

  $candidates = @(
    (Join-Path $env:LOCALAPPDATA "Programs\Antigravity\Antigravity.exe"),
    (Join-Path $env:LOCALAPPDATA "Antigravity\Antigravity.exe"),
    (Join-Path $env:ProgramFiles "Antigravity\Antigravity.exe")
  )
  $pf86 = [Environment]::GetEnvironmentVariable("ProgramFiles(x86)")
  if ($pf86) {
    $candidates += (Join-Path $pf86 "Antigravity\Antigravity.exe")
  }
  foreach ($c in $candidates) {
    if ($c -and (Test-Path -LiteralPath $c)) {
      return $c
    }
  }

  $uninstallKeys = @(
    "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*",
    "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*",
    "HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*"
  )
  foreach ($key in $uninstallKeys) {
    $items = Get-ItemProperty $key -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like "*Antigravity*" }
    foreach ($item in $items) {
      if ($item.InstallLocation) {
        $probe = Join-Path $item.InstallLocation "Antigravity.exe"
        if (Test-Path -LiteralPath $probe) { return $probe }
      }
      if ($item.DisplayIcon) {
        $iconPath = ($item.DisplayIcon -split ",")[0].Trim('"')
        if ($iconPath -like "*Antigravity.exe" -and (Test-Path -LiteralPath $iconPath)) { return $iconPath }
      }
    }
  }

  return $null
}

function Find-NodeRuntime {
  param([string]$AntigravityExe)

  $nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($nodeCmd -and (Test-Path -LiteralPath $nodeCmd.Source)) {
    try {
      $res = Invoke-ProcessCaptured -FilePath $nodeCmd.Source -Arguments @("-p", "process.versions.node") -TimeoutMs 5000
      if ($res.ExitCode -eq 0) {
        $verText = $res.Stdout.Trim()
        $major = [int](($verText -split "\.")[0])
        if ($major -ge 22) {
          return @{
            Path = $nodeCmd.Source
            UseElectronAsNode = $false
            Label = "系统 Node.js v$verText ($($nodeCmd.Source))"
          }
        }
      }
    } catch {}
  }

  if ($AntigravityExe -and (Test-Path -LiteralPath $AntigravityExe)) {
    return @{
      Path = $AntigravityExe
      UseElectronAsNode = $true
      Label = "Antigravity 内置 Electron Node 运行时 ($AntigravityExe)"
    }
  }

  return $null
}

try {
  $agExe = Find-AntigravityExe
  if ($agExe) {
    Write-Host "[1/5] 已发现 Antigravity: $agExe" -ForegroundColor Green
  } else {
    Write-Host "[1/5] 未在默认路径检测到 Antigravity.exe（将继续检查 Node.js 并安装配置）" -ForegroundColor Yellow
  }

  $runtime = Find-NodeRuntime -AntigravityExe $agExe
  if (-not $runtime) {
    Write-Host "[错误] 未找到 Node.js 22+，且未检测到已安装的 Antigravity.exe。" -ForegroundColor Red
    Write-Host "请先安装 Antigravity（或安装 Node.js 22+: https://nodejs.org/），然后重新双击 install-windows.bat。" -ForegroundColor Yellow
    exit 1
  }
  Write-Host "[2/5] 已选定运行时: $($runtime.Label)" -ForegroundColor Green

  $dictPath = Join-Path $Root "translations\zh-cn.json"
  if (-not (Test-Path -LiteralPath $dictPath)) {
    throw "找不到词库文件: $dictPath（请先完整解压 ZIP 压缩包再运行安装脚本）"
  }
  if ((Get-Item -LiteralPath $dictPath).Length -lt 100) {
    throw "词库文件内容不完整: $dictPath"
  }

  Write-Host "[3/5] 正在复制插件文件到 $InstallDir ..." -ForegroundColor Cyan
  New-Item -ItemType Directory -Path $PluginsDir -Force | Out-Null
  New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $RuntimeDir "reports") -Force | Out-Null

  $sameDir = ($Root.TrimEnd("\").ToLowerInvariant() -eq $InstallDir.TrimEnd("\").ToLowerInvariant())
  $copyEntries = @(
    "plugin.json",
    "package.json",
    "skills",
    "rules",
    "hooks",
    "sidecars",
    "src",
    "translations",
    "scripts",
    "docs",
    "setup.sh",
    "install.command",
    "doctor.command",
    "uninstall.command",
    "README.md",
    "README-WINDOWS.md"
  )
  $installedFiles = @()
  foreach ($entry in $copyEntries) {
    $srcPath = Join-Path $Root $entry
    if (-not (Test-Path -LiteralPath $srcPath)) { continue }
    $dstPath = Join-Path $InstallDir $entry
    if (-not $sameDir) {
      if (Test-Path -LiteralPath $srcPath -PathType Container) {
        New-Item -ItemType Directory -Path $dstPath -Force | Out-Null
        Copy-Item -Path (Join-Path $srcPath "*") -Destination $dstPath -Recurse -Force
      } else {
        Copy-Item -LiteralPath $srcPath -Destination $dstPath -Force
      }
    }
    $installedFiles += $entry
  }

  Write-Host "[4/5] 正在写入边车配置并启用自动加载..." -ForegroundColor Cyan
  $sidecarScript = Join-Path $InstallDir "src\sidecar.mjs"
  $sidecarEnv = [ordered]@{
    ANTIGRAVITY_ZH_CN_LOCALE = "zh-CN"
    ANTIGRAVITY_ZH_CN_INSTALL_REV = [string][DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  }
  if ($runtime.UseElectronAsNode) {
    $sidecarEnv["ELECTRON_RUN_AS_NODE"] = "1"
  }

  $sidecarObj = [ordered]@{
    name = "ui-localizer"
    display_name = "Antigravity 简体中文界面"
    description = "仅连接本机 Antigravity 的环回 DevTools 端口，加载本地简体中文词库，并在普通启动时自动切换到本地调试会话。"
    command = $runtime.Path
    args = @($sidecarScript, "--watch", "--auto-handoff")
    env = $sidecarEnv
    restart_policy = "on-failure"
    restart = "on-failure"
    capabilities = @("local-network", "devtools")
  }
  $sidecarJsonPath = Join-Path $InstallDir "sidecars\ui-localizer\sidecar.json"
  Write-Utf8NoBomFile -FilePath $sidecarJsonPath -Content (($sidecarObj | ConvertTo-Json -Depth 10) + [Environment]::NewLine)

  New-Item -ItemType Directory -Path $GeminiConfigDir -Force | Out-Null
  $configObj = $null
  $configExisted = Test-Path -LiteralPath $GeminiConfigFile
  if ($configExisted) {
    $rawCfg = [System.IO.File]::ReadAllText($GeminiConfigFile, [System.Text.Encoding]::UTF8)
    if ($rawCfg.Trim().Length -gt 0) {
      $configObj = $rawCfg | ConvertFrom-Json
    }
  }
  if ($null -eq $configObj) {
    $configObj = New-Object PSObject
  }
  if (-not ($configObj.PSObject.Properties.Name -contains "sidecars") -or $null -eq $configObj.sidecars) {
    $configObj | Add-Member -NotePropertyName "sidecars" -NotePropertyValue (New-Object PSObject) -Force
  }

  $existingProp = $configObj.sidecars.PSObject.Properties[$SidecarKey]
  $existingSidecar = if ($existingProp) { $existingProp.Value } else { $null }
  $alreadyEnabled = ($null -ne $existingSidecar -and $existingSidecar.enabled -eq $true)
  if (-not $alreadyEnabled) {
    if ($configExisted) {
      $stamp = (Get-Date).ToString("yyyyMMdd-HHmmss")
      Copy-Item -LiteralPath $GeminiConfigFile -Destination "$GeminiConfigFile.before-zh-cn-$stamp.bak" -Force
    }
    if ($null -eq $existingSidecar) {
      $entryObj = [PSCustomObject]@{ schemaVersion = 1; enabled = $true }
      $configObj.sidecars | Add-Member -NotePropertyName $SidecarKey -NotePropertyValue $entryObj -Force
    } else {
      if ($existingSidecar.PSObject.Properties.Name -contains "enabled") {
        $existingSidecar.enabled = $true
      } else {
        $existingSidecar | Add-Member -NotePropertyName "enabled" -NotePropertyValue $true -Force
      }
      if (-not ($existingSidecar.PSObject.Properties.Name -contains "schemaVersion")) {
        $existingSidecar | Add-Member -NotePropertyName "schemaVersion" -NotePropertyValue 1 -Force
      }
    }
    Write-Utf8NoBomFile -FilePath $GeminiConfigFile -Content (($configObj | ConvertTo-Json -Depth 20) + [Environment]::NewLine)
  }

  foreach ($stale in @("disabled.json", "state.json")) {
    $p = Join-Path $RuntimeDir $stale
    if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue }
  }
  $manifest = [ordered]@{
    package = $PackageName
    installedAt = (Get-Date).ToUniversalTime().ToString("o")
    platform = "win32"
    sourceRoot = $Root
    targetRoot = $InstallDir
    installedFiles = $installedFiles
    sidecarCommand = $runtime.Path
    usesElectronAsNode = $runtime.UseElectronAsNode
  }
  Write-Utf8NoBomFile -FilePath (Join-Path $InstallDir ".install-manifest.json") -Content (($manifest | ConvertTo-Json -Depth 10) + [Environment]::NewLine)

  # Seed a dedicated non-default Electron userData dir required by Electron 44+ / Chromium 136+
  # so that --remote-debugging-port is honored without affecting ~/.gemini data.
  $defaultUserDataDir = Join-Path $env:APPDATA "Antigravity"
  $debugUserDataDir = Join-Path $env:APPDATA "Antigravity-zh-cn"
  New-Item -ItemType Directory -Path $debugUserDataDir -Force | Out-Null
  foreach ($seedFile in @("app-storage.json", "window-state.json", "languagepacks.json")) {
    $seedSrc = Join-Path $defaultUserDataDir $seedFile
    $seedDst = Join-Path $debugUserDataDir $seedFile
    if ((Test-Path -LiteralPath $seedSrc) -and -not (Test-Path -LiteralPath $seedDst)) {
      Copy-Item -LiteralPath $seedSrc -Destination $seedDst -Force -ErrorAction SilentlyContinue
    }
  }

  # Patch Desktop / Start Menu / TaskBar shortcuts so normal launches after PC reboot or app update
  # start directly with loopback debugging + non-default user-data-dir enabled (no flash / relaunch required).
  $debugFlagStr = "--remote-debugging-address=127.0.0.1 --remote-debugging-port=9222 --user-data-dir=`"$debugUserDataDir`""
  $shortcutRoots = @(
    (Join-Path $env:USERPROFILE "Desktop"),
    (Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"),
    (Join-Path $env:APPDATA "Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar")
  )
  $patchedShortcuts = 0
  try {
    $wsh = New-Object -ComObject WScript.Shell
    foreach ($dir in $shortcutRoots) {
      if (-not (Test-Path -LiteralPath $dir)) { continue }
      $lnks = Get-ChildItem -Path $dir -Filter "*Antigravity*.lnk" -Recurse -ErrorAction SilentlyContinue
      foreach ($lnk in $lnks) {
        try {
          $sc = $wsh.CreateShortcut($lnk.FullName)
          if ($sc.TargetPath -and ($sc.TargetPath -like "*Antigravity.exe")) {
            $curArgs = if ($sc.Arguments) { $sc.Arguments.Trim() } else { "" }
            $cleaned = ($curArgs -replace '--remote-debugging-address=127\.0\.0\.1', '' -replace '--remote-debugging-port=\d+', '' -replace '--user-data-dir="[^"]*"', '' -replace '--user-data-dir=\S+', '' -replace '\s+', ' ').Trim()
            $nextArgs = if ($cleaned) { "$cleaned $debugFlagStr" } else { $debugFlagStr }
            if ($nextArgs -ne $curArgs) {
              $sc.Arguments = $nextArgs
              $sc.Save()
              $patchedShortcuts++
            }
          }
        } catch {}
      }
    }
  } catch {}
  if ($patchedShortcuts -gt 0) {
    Write-Host "  - 已为 $patchedShortcuts 个 Antigravity 快捷方式更新本地环回调试参数（适配 Antigravity 2.42+ / Electron 44+）" -ForegroundColor Gray
  }

  Write-Host "[5/5] 安装完成！" -ForegroundColor Green
  Write-Host "  - 插件目录: $InstallDir" -ForegroundColor Gray
  Write-Host "  - 配置文件: $GeminiConfigFile (已启用自动加载)" -ForegroundColor Gray

  if (-not $NoLaunch -and $agExe) {
    $runningMain = Get-CimInstance Win32_Process -Filter "Name = 'Antigravity.exe'" -ErrorAction SilentlyContinue |
      Where-Object { ($_.CommandLine -notlike "*--type=*") -and ($_.CommandLine -notlike "*sidecar.mjs*") } |
      Select-Object -First 1

    if ($runningMain) {
      if (($runningMain.CommandLine -like "*--remote-debugging-port*") -and ($runningMain.CommandLine -like "*--user-data-dir=*")) {
        Write-Host ""
        Write-Host "Antigravity 已在调试模式运行，正在立即注入最新中文界面..." -ForegroundColor Cyan
        $envMap = @{}
        if ($runtime.UseElectronAsNode) { $envMap["ELECTRON_RUN_AS_NODE"] = "1" } else { $envMap["ELECTRON_RUN_AS_NODE"] = $null }
        $inj = Invoke-ProcessCaptured -FilePath $runtime.Path -Arguments @($sidecarScript) -EnvOverrides $envMap -TimeoutMs 10000
        if ($inj.ExitCode -eq 0) {
          Write-Host "[已生效] 最新中文词库已注入到当前窗口。" -ForegroundColor Green
        } else {
          Write-Host "[提示] 即时注入返回码 $($inj.ExitCode)，重启 Antigravity 后将自动生效。" -ForegroundColor Yellow
        }
      } else {
        Write-Host ""
        Write-Host "检测到 Antigravity 当前未以新版调试配置运行（Electron 44+ 需配合独立 user-data-dir）。" -ForegroundColor Yellow
        Write-Host "请先保存当前工作，完全退出 Antigravity 后再从桌面或开始菜单快捷方式重新打开，汉化将立即生效。" -ForegroundColor Yellow
      }
    } else {
      Write-Host ""
      Write-Host "正在启动 Antigravity（首次打开将自动加载中文界面）..." -ForegroundColor Cyan
      $prevElectron = $env:ELECTRON_RUN_AS_NODE
      Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
      try {
        Start-Process -FilePath $agExe -ArgumentList @("--remote-debugging-address=127.0.0.1", "--remote-debugging-port=9222", "--user-data-dir=$debugUserDataDir")
      } finally {
        if ($null -ne $prevElectron) { $env:ELECTRON_RUN_AS_NODE = $prevElectron }
      }
    }
  }

  Write-Host ""
  Write-Host "以后直接从开始菜单、任务栏或桌面图标正常打开 Antigravity 即可自动汉化。" -ForegroundColor Green
  Write-Host "如需状态诊断请双击 doctor-windows.bat；如需卸载回滚请双击 uninstall-windows.bat。" -ForegroundColor Gray
  exit 0
} catch {
  Write-Host ""
  Write-Host "[失败] 插件安装发生错误: $($_.Exception.Message)" -ForegroundColor Red
  if ($_.InvocationInfo -and $_.InvocationInfo.PositionMessage) {
    Write-Host $_.InvocationInfo.PositionMessage -ForegroundColor DarkGray
  }
  exit 1
}
