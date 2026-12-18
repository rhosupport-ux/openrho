# Checks Windows signatures with `signtool verify /pa /v`: each file must verify (exit 0), be timestamped, and its
# signing certificate (the last "Issued to:" of the signing chain, before the timestamp chain) must be the expected
# publisher. Prints that line as the proof. Every -Path (a file or a wildcard) must match at least one file.
# -ReportOnly prints the same result and never fails: for builds that are unsigned by design (not main, not a v* tag).
# -SignTool replaces the Windows SDK's signtool.exe (tests).
param(
    [Parameter(Mandatory = $true)][string[]]$Path,
    [string]$Publisher = 'Sun Sponge, LLC',
    [switch]$ReportOnly,
    [string]$SignTool
)
$ErrorActionPreference = 'Stop'
if (-not $SignTool) {
    $SignTool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\signtool.exe" |
        Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1 -ExpandProperty FullName
    if (-not $SignTool) { throw 'signtool.exe not found under Windows Kits\10\bin' }
}
$files = foreach ($p in $Path) {
    $found = @(Get-Item -Path $p -ErrorAction SilentlyContinue)
    if ($found.Count -eq 0) { throw "no file matches $p" }
    $found
}
$bad = @()
foreach ($file in $files) {
    $out = & $SignTool verify /pa /v $file.FullName 2>&1 | Out-String
    $code = $LASTEXITCODE
    $lines = $out -split "`r?`n"
    $start = [array]::FindIndex($lines, [Predicate[string]] { param($l) $l -match '^\s*Signing Certificate Chain:' })
    $signer = ''
    if ($start -ge 0) {
        foreach ($l in $lines[($start + 1)..($lines.Count - 1)]) {
            # The signing chain ends where the timestamp (its own chain follows) or the results begin.
            if ($l -match '^\s*(The signature is timestamped|File is not timestamped|Timestamp Verified by|Successfully verified|Number of |SignTool Error)') { break }
            if ($l -match '^\s*Issued to:\s*(.+?)\s*$') { $signer = $Matches[1] }
        }
    }
    $stamped = $out -match 'The signature is timestamped'
    $ok = $code -eq 0 -and $signer -eq $Publisher -and $stamped
    "{0}: signtool exit {1}, signer '{2}', timestamped {3} -> {4}" -f $file.Name, $code, $signer, $stamped, ($(if ($ok) { 'SIGNED' } else { 'NOT SIGNED' }))
    if ($signer) { "  Signing certificate: Issued to: $signer" }
    if (-not $ok) { $bad += $file.Name; if (-not $ReportOnly) { $out } }
}
if ($bad.Count -and -not $ReportOnly) { throw "not validly signed by ${Publisher}: $($bad -join ', ')" }
if ($bad.Count) { "report only (this build is not signed by design): $($bad -join ', ')" }
$global:LASTEXITCODE = 0   # GitHub's pwsh step exits with the last native exit code (signtool's), not this script's
