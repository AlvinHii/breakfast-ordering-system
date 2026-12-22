@echo off
chcp 65001 >nul
title 北寧路早餐店系統（使用時請不要關閉這個視窗）
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%PATH%"
echo 系統啟動中，瀏覽器會自動打開。使用時請不要關閉這個視窗，關掉就會停止點餐系統。
echo.
node --disable-warning=ExperimentalWarning server.js --open
echo.
echo 這個視窗可以關閉了。
pause
