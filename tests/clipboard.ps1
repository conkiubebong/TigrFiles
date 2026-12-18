param(
    [Parameter(Mandatory)] [ValidateSet("windows", "debian")] [string]$Platform,
    [Parameter(Mandatory)] [string]$Binary,
    [string]$LibraryDirectory = ""
)
$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $true
$name = "Bản đồ đến #%.txt"
$payload = "nội dung clipboard"
$qa = (New-Item -ItemType Directory ("out/clipboard-" + $Platform + "-" + (New-Guid))).FullName
$root = (New-Item -ItemType Directory "$qa/workspace").FullName
$sourceFolder = (New-Item -ItemType Directory "$qa/source").FullName
$source = Join-Path $sourceFolder $name
$destination = Join-Path $root $name
Set-Content -LiteralPath $source -NoNewline -Value $payload
if ($Platform -eq "windows") {
    Add-Type -AssemblyName System.Windows.Forms
    $clip = [Windows.Forms.Clipboard]
    $saved = $clip::GetDataObject()
    $offer = [Windows.Forms.DataObject]::new()
    $list = [Collections.Specialized.StringCollection]::new()
    $null = $list.Add($source)
    $offer.SetFileDropList($list)
    $offer.SetData("Preferred DropEffect", [IO.MemoryStream]::new([BitConverter]::GetBytes([uint32]2)))
    $binary = (Resolve-Path -LiteralPath $Binary).Path
    $test = $null
    try {
        $clip::SetDataObject($offer, $true)
        $arguments = @(('"' + $root + '"'), '--smoke-clipboard', ('"' + "$qa/smoke" + '"'))
        $test = Start-Process -FilePath $binary -ArgumentList $arguments -PassThru -WindowStyle Hidden
        $until = [DateTime]::UtcNow.AddSeconds(35)
        while (-not (Test-Path -LiteralPath "$qa/smoke.ready") -and -not $test.HasExited -and [DateTime]::UtcNow -lt $until) {
            Start-Sleep -Milliseconds 100
        }
        if (-not (Test-Path -LiteralPath "$qa/smoke.ready")) { throw "Clipboard replay did not publish a file list at $qa" }
        $actual = $clip::GetFileDropList()
        if ($actual.Count -ne 1 -or $actual[0] -ne $destination) { throw "Wrong outgoing CF_HDROP" }
        $effect = $clip::GetDataObject().GetData("Preferred DropEffect")
        if ($effect -isnot [IO.Stream] -or $effect.ReadByte() -ne 1) { throw "Wrong outgoing copy hint" }
        Set-Content -LiteralPath "$qa/smoke.read" -Value "read"
        if (-not $test.WaitForExit(10000) -or $test.ExitCode -ne 0) { throw "Clipboard replay did not exit cleanly" }
        Write-Output "Windows: external CF_HDROP cut and outgoing CF_HDROP copy passed"
    } finally {
        if ($null -ne $test -and -not $test.HasExited) { $test.Kill(); $test.WaitForExit() }
        # Restore the previous clipboard only if the current payload is still this test's.
        $current = $clip::GetFileDropList()
        if ($current.Count -eq 1 -and $current[0] -in @($source, $destination)) {
            if ($null -ne $saved) { $clip::SetDataObject($saved, $true) } else { $clip::Clear() }
        }
    }
} else {
    $wsl = (wsl -d Debian --exec wslpath -a $qa).Trim()
    $linuxRoot = (wsl -d Debian --exec mktemp -d).Trim()
    wsl -d Debian --exec mkdir "$linuxRoot/source" "$linuxRoot/workspace"
    wsl -d Debian --exec cp "$wsl/source/$name" "$linuxRoot/source/$name"
    $from = "file://$linuxRoot/source/" + [uri]::EscapeDataString($name)
    $to = "file://$linuxRoot/workspace/" + [uri]::EscapeDataString($name)
    wsl -d Debian --exec cc -std=c11 -Wall -Wextra -Werror -O2 tests/clipboard_x11.c -lX11 -o "$wsl/clip-peer"
    $library = @()
    if ($LibraryDirectory) {
        $library = @("LD_LIBRARY_PATH=" + (wsl -d Debian --exec wslpath -a (Resolve-Path -LiteralPath $LibraryDirectory).Path).Trim())
    }
    wsl -d Debian --exec env @library xvfb-run -a "$wsl/clip-peer" $Binary "$linuxRoot/workspace" "$wsl/smoke" "$from" "$to" "$linuxRoot/source/$name"
    $actual = wsl -d Debian --exec cat "$linuxRoot/workspace/$name"
    if ($actual -ne $payload) { throw "The Debian file contents changed" }
}
if ($Platform -eq "windows") {
    if (Test-Path -LiteralPath $source) { throw "The original cut file is still present" }
    if ((Get-Content -LiteralPath $destination -Raw) -ne $payload) { throw "The pasted file contents changed" }
}
Write-Output $qa
