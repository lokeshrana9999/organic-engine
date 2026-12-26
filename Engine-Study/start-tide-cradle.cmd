@echo off
rem Serves the sculpture on this machine only: http://127.0.0.1:4318/
node "%~dp0app\serve.mjs" %*
