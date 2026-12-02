# Laptop demo (Windows): history load, platform API + dashboard on one port, gateways.
# Ports come from .env.production. For the server use pm2 (see DEPLOY.md).
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Test-Path ".venv\Scripts\python.exe")) {
    python -m venv .venv
    .\.venv\Scripts\python.exe -m pip install -r requirements.txt
}
Push-Location frontend
if (-not (Test-Path "node_modules")) { npm install }
npm run build:local
Pop-Location
.\.venv\Scripts\python.exe run.py @args
