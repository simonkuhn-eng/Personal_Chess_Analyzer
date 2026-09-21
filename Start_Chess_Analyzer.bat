@echo off
title Personal Chess Analyzer
cd /d "%~dp0"

echo ========================================================
echo   Starting Personal Chess Analyzer
echo ========================================================
echo.

IF NOT EXIST "node_modules" (
    echo Installing dependencies...
    call npm install
)

IF NOT EXIST "dist-electron\electron\main.js" (
    echo Building application...
    call npm run build
)

IF NOT EXIST "dist\index.html" (
    echo Building frontend...
    call npm run build:vite
)

echo Launching Desktop Application...
call npx electron .
