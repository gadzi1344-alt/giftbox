@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist token.txt (set /p TOKEN=Вставь токен бота: ) 
if not exist token.txt >token.txt echo %TOKEN%
node server.js
pause
