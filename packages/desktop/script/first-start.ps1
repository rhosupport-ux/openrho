# first-start.ps1 -Installer <exe> -Machine <letter> [-Out <dir>]
# Four first starts of OpenRho on this Windows computer: quiet, busy, quiet, busy. Each one begins with nothing of
# OpenRho on the computer, installs it, opens it and watches until 45 s after the engine is ready (5 min at most). Busy
# means four endless loops per processor. One line per start goes to <Out>\results.jsonl, judged by
# first-start-verdict.ts, with the logs and pictures of that start beside it.
# For throwaway CI computers only: it removes OpenRho WITH its data, and turns the virus scanner's exclusions off.
param([Parameter(Mandatory)][string]$Installer, [Parameter(Mandatory)][string]$Machine, [string]$Out = 'out')
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'This removes OpenRho and all its data. It runs on GitHub-hosted runners only.' }
$ErrorActionPreference = 'Continue'; $ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing

$Installer = (Resolve-Path $Installer -ErrorAction Stop).Path
$Out = (New-Item $Out -ItemType Directory -Force).FullName
$app = "$env:LOCALAPPDATA\Programs\ai.rhobear.openrho"
$logs = "$env:APPDATA\ai.rhobear.openrho\logs"
$home_ = $env:USERPROFILE
$registration = "$home_\.local\state\rho\service.json"
$data = $app, "$env:LOCALAPPDATA\Programs\ai.rhobear.engine", "$env:APPDATA\ai.rhobear.openrho", "$env:LOCALAPPDATA\ai.rhobear.openrho", "$env:LOCALAPPDATA\openrho-updater",
  "$home_\.local\share\rho", "$home_\.local\state\rho", "$home_\.config\rho", "$home_\.cache\rho", "$home_\.rho"

function Now { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
function ReadLogs($name) { (Get-ChildItem $logs -Recurse -Filter $name -ea 0 | Get-Content -Raw -ea 0) -join "`n" }

# Returns what could not be removed.
function Clear-OpenRho {
  Get-Process OpenRho, openrho-cli -ea 0 | Stop-Process -Force -ea 0; Start-Sleep 3
  $uninstaller = Get-ChildItem $app -Filter 'Uninstall*.exe' -ea 0 | Select-Object -First 1
  if ($uninstaller) { Start-Process $uninstaller.FullName -ArgumentList '/S' -Wait; Start-Sleep 8 }
  $data | ForEach-Object { Remove-Item $_ -Recurse -Force -ea 0; if (Test-Path $_) { "left over: $_" } }
}

# A stranger's computer scans every file; the runner image excludes whole drives.
Set-MpPreference -DisableRealtimeMonitoring $false
$excluded = (Get-MpPreference).ExclusionPath
if ($excluded) { Remove-MpPreference -ExclusionPath $excluded }
Start-Sleep 5
"installer sha256 $((Get-FileHash $Installer).Hash.ToLower()), $env:NUMBER_OF_PROCESSORS processors, $([Environment]::OSVersion.VersionString)"

$bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds
$picture = New-Object Drawing.Bitmap $bounds.Width, $bounds.Height
$screen = [Drawing.Graphics]::FromImage($picture)

$number = 0
foreach ($kind in 'quiet', 'busy', 'quiet', 'busy') {
  $number++; $name = "$Machine$number-$kind"; $dir = (New-Item "$Out\$name" -ItemType Directory -Force).FullName
  $setup = @(Clear-OpenRho)
  if (-not (Get-MpComputerStatus).RealTimeProtectionEnabled) { $setup += 'virus scanner off' }
  $install = Start-Process $Installer -ArgumentList '/S' -Wait -PassThru
  if ($install.ExitCode -ne 0) { $setup += "installer ended with code $($install.ExitCode)" }
  $load = @()
  if ($kind -eq 'busy') {
    $load = @(1..(4 * [int]$env:NUMBER_OF_PROCESSORS) | ForEach-Object { Start-Process pwsh -ArgumentList '-NoProfile', '-Command', 'while($true){}' -WindowStyle Hidden -PassThru })
    Start-Sleep 5
  }

  $since = Get-Date; $opened = Now; Start-Process "$app\OpenRho.exe"
  $seen = @{}; $ready = 0; $fatal = 0; $window = 0; $lastPicture = ''; $nextPicture = 0
  while ($true) {
    $at = (Now) - $opened
    foreach ($process in Get-Process openrho-cli -ea 0) {
      if ($seen[$process.Id]) { continue }
      $null = $process.Handle # keeps the exit code readable after the process ends
      $line = (Get-CimInstance Win32_Process -Filter "ProcessId=$($process.Id)" -ea 0).CommandLine
      $seen[$process.Id] = [pscustomobject]@{ process = $process; args = ($line -replace '^.*openrho-cli(\.exe)?"?\s*', ''); served = $false }
    }
    # The file also holds the engine's password: only the pid is ever taken from it.
    $owner = try { (Get-Content $registration -Raw -ea Stop | ConvertFrom-Json).pid } catch { 0 }
    if ($owner -and $seen[[int]$owner]) { $seen[[int]$owner].served = $true }
    if (-not $ready -and (ReadLogs main.log) -match 'background service ready') { $ready = $at }
    if (-not $fatal -and (ReadLogs renderer.log) -match 'fatal renderer error') { $fatal = $at }
    # The boxes over the window ("OpenRho window terminated unexpectedly", "not responding", "did not load"): the engine
    # gets ready behind them, so nothing else here sees them. Without a page yet, "unresponsive" is logged but not shown.
    if (-not $window -and (ReadLogs window.log) -match "renderer process gone|renderer unresponsive \{[^}]*currentURL: '[^']|renderer load failed \{[^}]*errorCode: -(?!3,)[^}]*isMainFrame: true") { $window = $at }
    if ($at -ge $nextPicture) {
      $nextPicture = $at + 1000; $screen.CopyFromScreen(0, 0, 0, 0, $picture.Size)
      $bytes = New-Object IO.MemoryStream; $picture.Save($bytes, [Drawing.Imaging.ImageFormat]::Png)
      $hash = [Convert]::ToHexString([Security.Cryptography.SHA1]::HashData($bytes.ToArray()))
      if ($hash -ne $lastPicture) { [IO.File]::WriteAllBytes("$dir\$('{0:d6}' -f $at).png", $bytes.ToArray()); $lastPicture = $hash }
    }
    if (($ready -and $at -gt $ready + 45000) -or $at -gt 300000) { break }
    Start-Sleep -Milliseconds 200
  }

  $engines = @($seen.Values | ForEach-Object {
      $ended = $_.process.HasExited
      [pscustomobject]@{
        pid = $_.process.Id; args = $_.args; served = $_.served
        left = if ($ended) { ([DateTimeOffset]$_.process.ExitTime).ToUnixTimeMilliseconds() - $opened } else { $null }
        code = if ($ended) { $_.process.ExitCode } else { $null }
      }
    })
  # Without a serving engine on record, a lost one could pass for a spare.
  if ($ready -and -not ($engines | Where-Object served)) { $setup += 'no registered engine seen' }
  if ($load | Where-Object HasExited) { $setup += 'the load stopped early' }
  $load | Stop-Process -Force -ea 0
  [pscustomobject]@{ start = $name; kind = $kind; setup = $setup; readyMs = $ready; fatalMs = $fatal; windowMs = $window; appRunning = [bool](Get-Process OpenRho -ea 0); engines = $engines } |
    ConvertTo-Json -Depth 5 -Compress | Tee-Object "$Out\results.jsonl" -Append

  $picture.Save("$dir\end.png")
  Copy-Item $logs "$dir\app-logs" -Recurse -ea 0; Copy-Item "$home_\.local\share\rho\log" "$dir\engine-logs" -Recurse -ea 0
  Get-WinEvent -FilterHashtable @{ LogName = 'Application'; StartTime = $since } -ea 0 | Where-Object Message -match 'openrho' |
    Format-List TimeCreated, Id, ProviderName, Message | Out-File "$dir\windows-events.txt"
  Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-Windows Defender/Operational'; StartTime = $since } -ea 0 |
    Format-List TimeCreated, Id, Message | Out-File "$dir\defender-events.txt"
}
