@echo off
chcp 65001 >nul
title 北寧路早餐店系統｜安裝
cd /d "%~dp0"
if not exist server.js (
  echo 請先把壓縮檔解壓縮：在下載的檔案上按右鍵，選「解壓縮全部」，再到解壓縮後的資料夾裡點這個檔案。
  pause
  exit /b 1
)

node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" >nul 2>nul
if errorlevel 1 (
  echo 這台電腦還沒有需要的程式 Node.js 24，要先安裝。它是免費的，需要連上網路，大約幾分鐘。
  echo 如果 Windows 詢問是否允許變更，請按「是」。
  echo.
  pause
  winget install --id OpenJS.NodeJS.24 --exact --source winget --accept-source-agreements --accept-package-agreements
)
set "PATH=%ProgramFiles%\nodejs;%PATH%"
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js 沒有安裝成功。請到 https://nodejs.org 下載 24 版，裝好後再點一次「安裝.bat」。
  pause
  exit /b 1
)

node database\setup.js
if errorlevel 1 (
  echo.
  echo 設定還沒完成，請再點一次「安裝.bat」。
  pause
  exit /b 1
)
echo.
call "%~dp0啟動.bat"
