@echo off
chcp 65001 >nul
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install-windows.ps1" %*
set EXIT_CODE=%ERRORLEVEL%
echo.
if %EXIT_CODE% EQU 0 (
  echo [完成] 安装流程已结束。
) else (
  echo [提示] 安装未完成，请查看上方提示信息。
)
pause
exit /b %EXIT_CODE%
