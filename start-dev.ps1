# DRAINSENTINEL AI — Local Development Launcher (Windows PowerShell)
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Write-Host "Starting DRAINSENTINEL AI Backend (http://127.0.0.1:8000)..." -ForegroundColor Cyan
$backendJob = Start-Process -FilePath "$root\backend\.venv\Scripts\python.exe" `
  -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000" `
  -WorkingDirectory "$root\backend" -PassThru

Write-Host "Starting DRAINSENTINEL AI Frontend (http://localhost:5173)..." -ForegroundColor Green
try {
  Push-Location "$root\frontend"
  npm run dev
} finally {
  Pop-Location
  if ($backendJob -and !$backendJob.HasExited) {
    Stop-Process -Id $backendJob.Id -Force
  }
}
