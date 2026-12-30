@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
node bridge\main.mjs --guide
if errorlevel 1 pause
