param(
    [Parameter(Mandatory)] [ValidateSet("windows", "debian")] [string]$Platform,
    [Parameter(Mandatory)] [string]$Binary
)
$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $true
$tag = (New-Guid).ToString()

function Assert-True($Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

if ($Platform -eq "windows") {
    $Binary = (Resolve-Path -LiteralPath $Binary).Path
    $qa = (New-Item -ItemType Directory "out/trash-win-$tag").FullName
    $root = (New-Item -ItemType Directory "$qa/workspace").FullName
    $state = (New-Item -ItemType Directory "$qa/state").FullName
    $file = Join-Path $root "Ghi chú bỏ.txt"
    $dir = (New-Item -ItemType Directory "$root/Thư mục bỏ").FullName
    Set-Content -LiteralPath $file -NoNewline -Value "một tệp"
    Set-Content -LiteralPath (Join-Path $dir "Bản đồ.txt") -NoNewline -Value "một thư mục"
    $outside = Join-Path $qa "ngoài gốc.txt"
    Set-Content -LiteralPath $outside -NoNewline -Value "giữ nguyên"
    $reply = & $Binary --file-op $root trash "../ngoài gốc.txt" "" "" ask
    Assert-True ($reply[0] -eq "error" -and (Test-Path -LiteralPath $outside)) "Out-of-root recycle must fail"
    $reply = & $Binary --file-op $root trash "" "" "" ask
    Assert-True ($reply[0] -eq "error" -and (Test-Path -LiteralPath $root)) "Workspace root recycle must fail"
    & $Binary $root --smoke-trash "$qa/smoke" $state
    Assert-True ($LASTEXITCODE -eq 0) "Native Trash replay must complete"
    $bin = (New-Object -ComObject Shell.Application).NameSpace(10)
    Assert-True ($null -ne $bin) "Recycle Bin is required for verification"
    $found = @($bin.Items() | Where-Object { $_.ExtendedProperty("System.Recycle.DeletedFrom") -eq $root })
    Assert-True ($found.Count -eq 2) "Both fixture items must be in the Recycle Bin"
    $found | ForEach-Object { $_.InvokeVerb("undelete") }
    $nested = Join-Path $dir "Bản đồ.txt"
    for ($i = 0; $i -lt 50 -and -not ((Test-Path -LiteralPath $file) -and (Test-Path -LiteralPath $nested)); $i++) {
        Start-Sleep -Milliseconds 100
    }
    Assert-True ((Get-Content -LiteralPath $file -Raw) -eq "một tệp") "Restored file contents mismatch"
    Assert-True ((Get-Content -LiteralPath $nested -Raw) -eq "một thư mục") "Restored directory contents mismatch"
    $history = @(Get-ChildItem -LiteralPath $state -Recurse -File -Filter "*.entry")
    Assert-True ($history.Count -eq 2) "Expected a persistent history entry per item"
    foreach ($entry in $history) { Assert-True ((Get-Content -LiteralPath $entry.FullName)[1] -eq "trash") "Unexpected history entry" }
    Write-Output "Windows native Recycle Bin, restored contents and durable history passed"
    Write-Output $qa
} else {
    $local = (New-Item -ItemType Directory "out/trash-deb-$tag").FullName
    $capture = (wsl -d Debian --exec wslpath -a $local).Trim()
    $qa = (wsl -d Debian --exec mktemp -d).Trim()
    $ld = (wsl -d Debian --exec wslpath -a (Resolve-Path -LiteralPath out).Path).Trim()
    $script = @'
set -eu
qa=$1
binary=$2
capture=$3
root="$qa/workspace"
data="$qa/data"
config="$qa/config"
state="$qa/state"
export XDG_DATA_HOME="$data" XDG_CONFIG_HOME="$config" XDG_DATA_DIRS=/usr/local/share:/usr/share
mkdir -p "$root/Thư mục bỏ" "$data/applications" "$config" "$state"
printf 'một tệp' > "$root/Ghi chú bỏ.txt"
printf 'một thư mục' > "$root/Thư mục bỏ/Bản đồ.txt"
printf 'giữ nguyên' > "$qa/ngoài gốc.txt"
{
  printf '%s\n' '#!/bin/sh'
  printf 'printf "%%s" "$1" > "%s/opened-uri"\n' "$qa"
} > "$qa/trash-view"
chmod +x "$qa/trash-view"
{
  printf '%s\n' '[Desktop Entry]' 'Type=Application' 'Name=Thùng rác kiểm thử'
  printf 'Exec=%s/trash-view %%u\n' "$qa"
  printf '%s\n' 'MimeType=x-scheme-handler/trash;'
} > "$data/applications/tigr-trash-test.desktop"
printf '%s\n' '[Default Applications]' 'x-scheme-handler/trash=tigr-trash-test.desktop;' > "$config/mimeapps.list"
"$binary" --file-op "$root" trash '../ngoài gốc.txt' '' '' ask > "$qa/refused"
test "$(head -n 1 "$qa/refused")" = error
test -f "$qa/ngoài gốc.txt"
"$binary" --file-op "$root" trash '' '' '' ask > "$qa/refused"
test "$(head -n 1 "$qa/refused")" = error
xvfb-run -a "$binary" "$root" --smoke-trash "$capture/smoke" "$state"
for i in 1 2 3 4 5 6 7 8 9 10; do
  test ! -f "$qa/opened-uri" || break
  sleep 0.2
done
test "$(cat "$qa/opened-uri")" = trash:///
test "$(cat "$data/Trash/files/Ghi chú bỏ.txt")" = 'một tệp'
test "$(cat "$data/Trash/files/Thư mục bỏ/Bản đồ.txt")" = 'một thư mục'
test "$(find "$state" -name '*.entry' | wc -l)" = 2
grep -q '^Path=' "$data/Trash/info/Ghi chú bỏ.txt.trashinfo"
grep -q '^Path=' "$data/Trash/info/Thư mục bỏ.trashinfo"
printf '%s\n' 'Debian freedesktop Trash payload, metadata, open handler and durable history passed'
'@
    # Send a UTF-8 script file through the shared volume instead of a Windows shell pipeline.
    Set-Content -LiteralPath "$local/check.sh" -Value ($script -replace "`r", "") -Encoding utf8NoBOM
    wsl -d Debian --exec env "LD_LIBRARY_PATH=$ld" sh "$capture/check.sh" $qa $Binary $capture
    Write-Output $local
}

