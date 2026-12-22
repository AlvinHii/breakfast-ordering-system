@echo off
chcp 65001 >nul
title 北寧路早餐店系統（使用時請不要關閉這個視窗）
cd /d "%~dp0"
if not exist server.js (
  echo 請先把壓縮檔解壓縮：在下載的檔案上按右鍵，選「解壓縮全部」，再到解壓縮後的資料夾裡點這個檔案。
  pause
  exit /b 1
)
set "PATH=%ProgramFiles%\nodejs;%PATH%"
echo 系統啟動中，瀏覽器會自動打開。使用時請不要關閉這個視窗，關掉就會停止點餐系統。
echo.
node --disable-warning=ExperimentalWarning server.js --open
echo.
echo 這個視窗可以關閉了。
pause
