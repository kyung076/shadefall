@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"

:: Read shadefallDir from config.json (falls back to %USERPROFILE%\Documents\Shadefall).
set "SF_DIR="

for /f "usebackq delims=" %%D in (`node -e "try{const c=require('./config.json');if(c.shadefallDir)console.log(c.shadefallDir);}catch{}" 2^>nul`) do (
    set "SF_DIR=%%D"
)

if not defined SF_DIR (
    set "SF_DIR=%USERPROFILE%\Documents\Shadefall"
)

:: Locate the newest shadefall-app-*.exe binary.
set "SF_EXE="
for /f "delims=" %%F in ('dir /b /o-n "%SF_DIR%\shadefall-app-*.exe" 2^>nul') do (
    if not defined SF_EXE set "SF_EXE=%SF_DIR%\%%F"
)

if not defined SF_EXE (
    echo [ERROR] shadefall-app-*.exe not found in "%SF_DIR%"
    echo Check "shadefallDir" in config.json.
    pause
    exit /b 1
)

:: Start Shadefall Companion if it is not already running.
tasklist /NH /FI "IMAGENAME eq shadefall-app*" 2>nul | find /I "shadefall-app" >nul
if errorlevel 1 (
    start "" "%SF_EXE%"
)

:: Run party-helper.js in this console window and exit when Shadefall closes.
node "%~dp0party-helper.js" --follow-shadefall
