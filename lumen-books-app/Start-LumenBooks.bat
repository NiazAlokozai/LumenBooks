@echo off
title Afghan Reader
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  py server\app.py --port 8777
) else (
  where python >nul 2>nul
  if %errorlevel%==0 (
    python server\app.py --port 8777
  ) else (
    echo Python is not installed. Please install Python from python.org, then double-click this file again.
    pause
  )
)
