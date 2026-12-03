@echo off
title Handled
start "" http://localhost:5173
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
