@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  py -3.12 -m venv .venv || py -3.11 -m venv .venv || goto fail
)
if not exist ".venv\ready" (
  .venv\Scripts\python.exe -m pip install --only-binary=:all: -r requirements.txt || goto fail
  echo OK>.venv\ready
)
.venv\Scripts\python.exe scanner.py || goto fail
exit /b 0
:fail
echo Please install 64-bit Python 3.12 with Python Launcher and Tk, check the network, and retry.
pause
exit /b 1
