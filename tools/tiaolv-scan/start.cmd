@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  where py >nul 2>&1 && (
    py -3.12 -m venv .venv || py -3.11 -m venv .venv
  )
)
if not exist ".venv\Scripts\python.exe" (
  where uv >nul 2>&1 || goto fail
  uv venv --python 3.12 .venv || goto fail
)
if not exist ".venv\ready" (
  .venv\Scripts\python.exe -m pip --version >nul 2>&1
  if errorlevel 1 (
    uv pip install --python .venv\Scripts\python.exe --only-binary=:all: -r requirements.txt || goto fail
  ) else (
    .venv\Scripts\python.exe -m pip install --only-binary=:all: -r requirements.txt || goto fail
  )
  echo OK>.venv\ready
)
if /i "%~1"=="--check" (
  .venv\Scripts\python.exe -c "import scanner; root=scanner.tk.Tk(); root.withdraw(); scanner.App(root); root.update_idletasks(); root.destroy(); scanner.RapidOCR(intra_op_num_threads=2,inter_op_num_threads=1); print('Scanner and OCR ready')" || goto fail
  exit /b 0
)
.venv\Scripts\python.exe scanner.py || goto fail
exit /b 0
:fail
echo Please install 64-bit Python 3.12 with Python Launcher and Tk or uv, check the network, and retry.
if /i not "%~1"=="--check" pause
exit /b 1
