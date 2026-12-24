# Packt Zweitbild mit Electron in eine ZIP-Datei für Windows. Aufruf: build.ps1 -Electron <Ordner> -Out <Datei.zip>
param([string]$Electron = "$PSScriptRoot\electron", [string]$Out = "$PSScriptRoot\build\Zweitbild-PC.zip")
$ErrorActionPreference = 'Stop'
$work = Join-Path (Split-Path $Out) 'Zweitbild'
if (Test-Path $work) { Remove-Item $work -Recurse -Force }
New-Item -ItemType Directory -Force "$work\resources\app" | Out-Null
Copy-Item "$Electron\*" $work -Recurse -Force
Remove-Item "$work\resources\default_app.asar"
Get-ChildItem "$work\locales" | Where-Object Name -notin 'de.pak', 'en-US.pak' | Remove-Item
Rename-Item "$work\electron.exe" 'Zweitbild.exe'
Copy-Item (@('package.json', 'main.js', 'preload.js', 'host.html', 'host.js', 'qr.js', 'relay.js', 'usage.js', 'arrange.js', 'deck.js', 'sound.js', 'display.ps1', 'tool.cs', 'docs') | ForEach-Object { "$PSScriptRoot\$_" }) "$work\resources\app" -Recurse
if (Test-Path $Out) { Remove-Item $Out }
& "$env:SystemRoot\System32\tar.exe" -a -c -f $Out -C (Split-Path $Out) Zweitbild
if ($LASTEXITCODE) { throw 'Packen fehlgeschlagen' }
Get-Item $Out | Select-Object Name, Length
