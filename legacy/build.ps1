$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Test-Path "build\icon.ico")) {
    python app\make_icon.py
}

python -m PyInstaller --noconfirm --clean --onefile --windowed `
    --name DotaKeyKeeper `
    --icon "build\icon.ico" `
    --add-data "ui;ui" `
    --collect-all webview `
    --collect-all clr `
    run.py

Write-Host "Готово: $PSScriptRoot\dist\DotaKeyKeeper.exe"
