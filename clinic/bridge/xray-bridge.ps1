# Dental OS X-ray bridge
#
# Runs on the Windows PC that the X-ray sensor (RVG) software is installed on.
# Point the RVG software's "export" or "auto-save" folder at $Folder. Every new
# image saved there is sent to Dental OS and appears on the doctor's tablet for
# the patient in the chair.
#
# Setup (once, by the clinic admin):
#   1. Copy this file to C:\DentalOS\xray-bridge.ps1
#   2. Edit the three values below.
#   3. Run:  powershell -ExecutionPolicy Bypass -File C:\DentalOS\xray-bridge.ps1
#      To start it with Windows, add that command to Task Scheduler ("At log on").

$Server = "https://YOUR-DENTAL-OS-ADDRESS"   # the clinic's Dental OS address
$Key    = "PASTE-THE-BRIDGE-KEY-HERE"        # same value as BRIDGE_KEY on the server
$Folder = "C:\DentalOS\xray-export"          # where the X-ray software saves images

Add-Type -AssemblyName System.Net.Http
New-Item -ItemType Directory -Force -Path $Folder | Out-Null
$sent = Join-Path $Folder "sent"
New-Item -ItemType Directory -Force -Path $sent | Out-Null

function Send-Xray([string]$path) {
  # Wait until the X-ray software has finished writing the file.
  for ($i = 0; $i -lt 20; $i++) {
    try { $s = [IO.File]::Open($path, 'Open', 'Read', 'None'); $s.Close(); break } catch { Start-Sleep -Milliseconds 300 }
  }
  $ext = [IO.Path]::GetExtension($path).ToLower()
  $mime = @{ ".jpg" = "image/jpeg"; ".jpeg" = "image/jpeg"; ".png" = "image/png"; ".bmp" = "image/bmp"; ".tif" = "image/tiff"; ".tiff" = "image/tiff" }[$ext]
  if (-not $mime) { return }
  $client = New-Object System.Net.Http.HttpClient
  $client.DefaultRequestHeaders.Add("X-Bridge-Key", $Key)
  $form = New-Object System.Net.Http.MultipartFormDataContent
  $bytes = New-Object System.Net.Http.ByteArrayContent(,[IO.File]::ReadAllBytes($path))
  $bytes.Headers.ContentType = [System.Net.Http.Headers.MediaTypeHeaderValue]::Parse($mime)
  $form.Add($bytes, "file", [IO.Path]::GetFileName($path))
  $form.Add((New-Object System.Net.Http.StringContent("IOPA")), "label")
  $res = $client.PostAsync("$Server/api/bridge/upload", $form).Result
  $msg = $res.Content.ReadAsStringAsync().Result
  if ($res.IsSuccessStatusCode) {
    Move-Item -Force $path (Join-Path $sent ([IO.Path]::GetFileName($path)))
    Write-Host "$(Get-Date -Format T)  Sent $([IO.Path]::GetFileName($path))"
  } else {
    Write-Host "$(Get-Date -Format T)  Not sent ($([int]$res.StatusCode)): $msg" -ForegroundColor Yellow
  }
  $client.Dispose()
}

Write-Host "Watching $Folder for new X-rays. Leave this window open."
$watcher = New-Object IO.FileSystemWatcher $Folder
$watcher.IncludeSubdirectories = $false
$watcher.EnableRaisingEvents = $true
while ($true) {
  $change = $watcher.WaitForChanged([IO.WatcherChangeTypes]::Created, 5000)
  if (-not $change.TimedOut) { Send-Xray (Join-Path $Folder $change.Name) }
}
