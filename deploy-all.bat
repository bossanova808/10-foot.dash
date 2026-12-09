@echo off
rem Build once, then deploy to kodidash, dash.bossanova808.net and dashdev.bossanova808.net
rem (works from any folder - runs from this script's own folder)
cd /d "%~dp0"
call "%~dp0build.bat"
if errorlevel 1 exit /b 1

echo Deploying to: local kodidash
robocopy /MIR "dist" "C:\mnt\kodidash\home\appdata\nginx\www" /xd ".git"
if errorlevel 8 (
    echo Robocopy to kodidash failed!
    exit /b 1
)

echo Deploying to: dash.bossanova808.net
robocopy /MIR "dist" "C:\mnt\bossanova808-public-hs14\home\appdata\nginx\www" /xd ".git"
if errorlevel 8 (
    echo Robocopy to dash.bossanova808.net failed!
    exit /b 1
)

echo Deploying to: dashdev.bossanova808.net
robocopy /MIR "dist" "C:\mnt\bossanova808-public-hs14\home\appdata\nginx-dev\www" /xd ".git"
if errorlevel 8 (
    echo Robocopy to dashdev.bossanova808.net failed!
    exit /b 1
)

echo Deployed to all.
exit /b 0
