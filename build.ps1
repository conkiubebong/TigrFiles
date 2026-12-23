[CmdletBinding()]
param(
    [string]$ModuleRoot = (Split-Path $PSScriptRoot -Parent),
    [string]$HttpRepo = (Join-Path $ModuleRoot "tigr_http"),
    [ValidatePattern('^(?:[A-Za-z0-9-]{1,39}/[A-Za-z0-9_.-]{1,100})?$')]
    [string]$ReleaseRepository = ""
)

$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $true

function Set-WindowsDesktopSubsystem([string]$Path) {
    $bytes = [IO.File]::ReadAllBytes($Path)
    if ($bytes.Length -lt 256 -or [BitConverter]::ToUInt16($bytes, 0) -ne 0x5a4d) { throw 'Expected a Windows PE image' }
    $header = [BitConverter]::ToInt32($bytes, 60)
    if ($header -lt 64 -or $header -gt ($bytes.Length - 94) -or [BitConverter]::ToUInt32($bytes, $header) -ne 0x4550 -or
        [BitConverter]::ToUInt16($bytes, $header + 24) -ne 0x20b -or [BitConverter]::ToUInt16($bytes, $header + 92) -ne 3) {
        throw 'Expected a PE32+ console executable from DaoMai'
    }
    # IMAGE_SUBSYSTEM_WINDOWS_GUI. Leave the compiler's executable and imports intact.
    $bytes[$header + 92] = 2
    [IO.File]::WriteAllBytes($Path, $bytes)
}

# Copies the notices a statically linked Rust helper must carry: the license files of every
# crate it links, taken from the crate sources Cargo resolved from Cargo.lock, and the notices
# of the Rust standard library shipped with the toolchain.
function Copy-RustNotices([string]$Manifest, [string]$Toolchain, [string]$Target, [string]$Features, [string]$Destination) {
    $meta = (cargo $Toolchain metadata --manifest-path $Manifest --format-version 1 --locked --features $Features --filter-platform $Target) -join "`n" |
        ConvertFrom-Json -AsHashtable
    $packages = @{}
    foreach ($package in $meta.packages) { $packages[$package.id] = $package }
    $nodes = @{}
    foreach ($node in $meta.resolve.nodes) { $nodes[$node.id] = $node }
    $seen = @{}
    $queue = [System.Collections.Generic.Queue[string]]::new()
    $queue.Enqueue($meta.resolve.root)
    while ($queue.Count -gt 0) {
        $id = $queue.Dequeue()
        if ($seen.ContainsKey($id)) { continue }
        $seen[$id] = $true
        foreach ($dep in $nodes[$id].deps) {
            # Normal dependencies only: build and dev dependencies are not linked in.
            if (@($dep.dep_kinds | Where-Object { $null -eq $_.kind }).Count -gt 0) { $queue.Enqueue($dep.pkg) }
        }
    }
    $seen.Remove($meta.resolve.root)
    $index = foreach ($package in ($seen.Keys | ForEach-Object { $packages[$_] } | Sort-Object { $_.name }, { $_.version })) {
        $label = "$($package.name)-$($package.version)"
        $files = @(Get-ChildItem -LiteralPath (Split-Path -Parent $package.manifest_path) -File |
            Where-Object { $_.Name -match '^(LICEN[CS]E|COPYING|COPYRIGHT|NOTICE|UNLICENSE)' })
        if ($files.Count -gt 0) {
            $folder = (New-Item -ItemType Directory -Force (Join-Path $Destination $label)).FullName
            $files | Copy-Item -Destination $folder -Force
            "$label  $($package.license)"
        } else {
            Write-Warning "No license file in the published crate $label ($($package.license))"
            "$label  $($package.license)  (the published crate has no license file; see $($package.repository))"
        }
    }
    $index | Set-Content -LiteralPath (Join-Path $Destination "CRATES.txt") -Encoding utf8
    $doc = Join-Path (rustc $Toolchain --print sysroot) "share/doc/rust"
    $std = (New-Item -ItemType Directory -Force (Join-Path $Destination "rust-std")).FullName
    Copy-Item -LiteralPath (Join-Path $doc "COPYRIGHT-library.html") -Destination $std -Force
    Copy-Item -LiteralPath (Join-Path $doc "licenses") -Destination $std -Recurse -Force
}
Push-Location -LiteralPath $PSScriptRoot
try {
    if (-not $IsLinux -or [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64') {
        throw 'Chạy script bằng PowerShell 7 trên Debian x64. Script dùng MinGW-w64 để tạo gói Windows.'
    }
    $requested = Get-Content -LiteralPath dependencies.json -Raw | ConvertFrom-Json -AsHashtable
    if (-not $PSBoundParameters.ContainsKey('ReleaseRepository')) {
        $ReleaseRepository = [string]$requested.releaseRepository
    }
    $compilerOnPath = (Get-Command daomai -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
    $compiler = (realpath -- $compilerOnPath).Trim()
    # DaoMai 0.2.29 can resolve support files from an explicit search path.
    $compilerRoot = Split-Path -Parent $compiler
    $toolchain = (& $compiler --version | Select-Object -First 1).Trim()
    if ($toolchain -ne $requested.toolchain) { throw "Cần $($requested.toolchain). Đang dùng $toolchain" }

    $version = "0.153.0"
    $output = (New-Item -ItemType Directory -Path out/dist -Force).FullName
    $stageRoot = (New-Item -ItemType Directory -Path "out/stage/$version" -Force).FullName
    $cache = (New-Item -ItemType Directory -Path out/sources -Force).FullName
    $source = (git rev-parse HEAD).Trim()
    $sourceState = if (git status --porcelain) { "dirty" } else { "clean" }
    $sources = @{}
    $include = foreach ($name in $requested.dependencies.Keys) {
        $sha = $requested.dependencies[$name]
        $repo = if ($name -eq "tigr_http") { $HttpRepo } else { Join-Path $ModuleRoot $name }
        $path = Join-Path $cache "$name-$sha"
        if (-not (Test-Path -LiteralPath (Join-Path $path ".ready"))) {
            $zip = Join-Path $cache "$name-$sha.zip"
            $asset = $requested.moduleAssets[$name]
            if ($asset) {
                if (-not (Test-Path -LiteralPath $zip)) {
                    Invoke-WebRequest -Uri $asset.url -OutFile "$zip.download"
                    Move-Item -LiteralPath "$zip.download" -Destination $zip
                }
                if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant() -ne $asset.sha256) {
                    throw "SHA-256 mismatch for $zip"
                }
            } else {
                git -C $repo archive --format=zip "--output=$zip" $sha
            }
            New-Item -ItemType Directory -Path $path -Force | Out-Null
            Expand-Archive -LiteralPath $zip -DestinationPath $path -Force
            New-Item -ItemType File -Path (Join-Path $path ".ready") -Force | Out-Null
        }
        $sources[$name] = $path
        "--path"
        $path
    }

    $webp = $requested.native.libwebp
    $webpName = "libwebp-$($webp.version)"
    $webpArchive = Join-Path $cache "$webpName.tar.gz"
    if (-not (Test-Path -LiteralPath $webpArchive)) {
        Invoke-WebRequest -Uri $webp.url -OutFile $webpArchive
    }
    $digest = (Get-FileHash -LiteralPath $webpArchive -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($digest -ne $webp.sha256) { throw "SHA-256 mismatch for $webpArchive" }
    $mpv = $requested.native.mpvHeaders
    $mpvInclude = (New-Item -ItemType Directory -Force (Join-Path $cache "libmpv-$($mpv.version)-headers")).FullName
    New-Item -ItemType Directory -Force (Join-Path $mpvInclude "mpv") | Out-Null
    foreach ($name in $mpv.sha256.Keys) {
        $header = Join-Path $mpvInclude "mpv/$name"
        if (-not (Test-Path -LiteralPath $header)) {
            Invoke-WebRequest -Uri "$($mpv.baseUrl)/$name" -OutFile "$header.download"
            Move-Item -LiteralPath "$header.download" -Destination $header
        }
        if ((Get-FileHash -LiteralPath $header -Algorithm SHA256).Hash.ToLowerInvariant() -ne $mpv.sha256[$name]) {
            throw "SHA-256 mismatch for $header"
        }
    }
    $pcm = $requested.native.miniaudio
    $pcmInclude = (New-Item -ItemType Directory -Force (Join-Path $cache "miniaudio-$($pcm.version)")).FullName
    foreach ($name in $pcm.sha256.Keys) {
        $file = Join-Path $pcmInclude $name
        if (-not (Test-Path -LiteralPath $file)) {
            Invoke-WebRequest -Uri "$($pcm.baseUrl)/$name" -OutFile "$file.download"
            Move-Item -LiteralPath "$file.download" -Destination $file
        }
        if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -ne $pcm.sha256[$name]) {
            throw "SHA-256 mismatch for $file"
        }
    }
    $ext4 = $requested.native.rustFsExt4
    $ext4Name = "rust-fs-ext4-$($ext4.revision)"
    $ext4Archive = Join-Path $cache "$ext4Name.tar.gz"
    if (-not (Test-Path -LiteralPath $ext4Archive)) {
        Invoke-WebRequest -Uri $ext4.url -OutFile "$ext4Archive.download"
        Move-Item -LiteralPath "$ext4Archive.download" -Destination $ext4Archive
    }
    if ((Get-FileHash -LiteralPath $ext4Archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $ext4.sha256) {
        throw "SHA-256 mismatch for $ext4Archive"
    }
    $ext4Patch = Join-Path $PSScriptRoot "native/ext4/partition-bounds.patch"
    $patchHash = (Get-FileHash -LiteralPath $ext4Patch -Algorithm SHA256).Hash.ToLowerInvariant()
    $ext4Patched = Join-Path $cache "$ext4Name-$patchHash"
    $ext4Source = Join-Path $ext4Patched $ext4Name
    if (-not (Test-Path -LiteralPath (Join-Path $ext4Patched ".ready"))) {
        New-Item -ItemType Directory -Path $ext4Patched -Force | Out-Null
        tar -xf $ext4Archive -C $ext4Patched
        git -C $ext4Source apply --no-index $ext4Patch
        New-Item -ItemType File -Path (Join-Path $ext4Patched ".ready") -Force | Out-Null
    }
    $ext4Build = (New-Item -ItemType Directory -Path (Join-Path $cache "$ext4Name-target") -Force).FullName
    $rust = "+" + $ext4.toolchain
    foreach ($target in @("windows-x64", "linux-x64")) {
        $windows = $target -eq "windows-x64"
        $pdf = $requested.native.pdfium
        $pdfPin = $pdf[$target]
        $pdfPlatform = if ($windows) { "win" } else { "linux" }
        $pdfCache = (New-Item -ItemType Directory -Force (Join-Path $cache "pdfium-$($pdf.version)")).FullName
        $pdfArchive = Join-Path $pdfCache "pdfium-$pdfPlatform-x64.tgz"
        if (-not (Test-Path -LiteralPath $pdfArchive)) {
            Invoke-WebRequest -Uri $pdfPin.url -OutFile "$pdfArchive.download"
            Move-Item -LiteralPath "$pdfArchive.download" -Destination $pdfArchive -Force
        }
        $pdfHash = (Get-FileHash -LiteralPath $pdfArchive -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($pdfHash -ne $pdfPin.sha256) { throw "SHA-256 mismatch for $pdfArchive" }
        $pdfSource = (New-Item -ItemType Directory -Force (Join-Path $pdfCache $pdfHash)).FullName
        tar -xf $pdfArchive -C $pdfSource
        $selector = if ($windows) { "platform/windows" } else { "platform/linux" }
        $stage = (New-Item -ItemType Directory -Path (Join-Path $stageRoot "tigr-files-$target") -Force).FullName
        $rustTarget = if ($windows) { "x86_64-pc-windows-gnu" } else { "x86_64-unknown-linux-gnu" }
        if ($windows) { $env:CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER = "x86_64-w64-mingw32-gcc" }
        cargo $rust build --manifest-path (Join-Path $ext4Source "Cargo.toml") --release --locked --features cli --bin rust-fs-ext4 --target $rustTarget --target-dir $ext4Build
        $ext4Binary = if ($windows) { "rust-fs-ext4.exe" } else { "rust-fs-ext4" }
        Copy-Item -LiteralPath (Join-Path $ext4Build "$rustTarget/release/$ext4Binary") -Destination $stage -Force
        $stamp = (New-Item -ItemType Directory -Path (Join-Path $cache "$target-build-info") -Force).FullName
        @("BUILD_INFO: str = `"$version ($source $sourceState) $target $toolchain`"", "UPDATE_REPOSITORY: str = `"$ReleaseRepository`"") |
            Set-Content -LiteralPath (Join-Path $stamp "build_info.tg") -Encoding utf8
        $webName = if ($windows) { "tigr-files-web.exe" } else { "tigr-files-web" }
        $desktopName = if ($windows) { "tigr-files.exe" } else { "tigr-files-bin" }
        & $compiler build src/main.tg --target $target --path $compilerRoot --path $selector --path $stamp @include -o (Join-Path $stage $webName)
        & $compiler build src/desktop.tg --target $target --path $compilerRoot --path $selector --path $stamp @include -o (Join-Path $stage $desktopName)
        if ($windows) {
            Copy-Item -LiteralPath (Join-Path $stage $desktopName) -Destination (Join-Path $stage 'tigr-files-cli.exe') -Force
            Set-WindowsDesktopSubsystem (Join-Path $stage $desktopName)
        }

        sh "$PSScriptRoot/native/webp/build.sh" $webpArchive $webp.version $target $stage

        foreach ($folder in @("assets", "web")) {
            $destination = (New-Item -ItemType Directory -Path (Join-Path $stage $folder) -Force).FullName
            Copy-Item -Path "$folder/*" -Destination $destination -Force
        }
        Copy-Item -LiteralPath README.md, DESIGN.md, PARITY.md, dependencies.json, LICENSE -Destination $stage -Force
        Copy-Item -LiteralPath (Join-Path $pcmInclude "LICENSE") -Destination (Join-Path $stage "LICENSE-miniaudio") -Force
        $notices = (New-Item -ItemType Directory -Path (Join-Path $stage "licenses") -Force).FullName
        $ext4Notices = (New-Item -ItemType Directory -Force (Join-Path $stage "licenses/rust-fs-ext4")).FullName
        Copy-Item -LiteralPath (Join-Path $ext4Source "LICENSE") -Destination $ext4Notices -Force
        Copy-RustNotices (Join-Path $ext4Source "Cargo.toml") $rust $rustTarget "cli" $ext4Notices
        if ($windows) {
            # The Windows helper and bridge DLLs link the MinGW-w64 runtime.
            $mingwNotices = (New-Item -ItemType Directory -Force (Join-Path $notices "mingw-w64")).FullName
            Copy-Item -LiteralPath native/licenses/COPYING.MinGW-w64-runtime.txt -Destination $mingwNotices -Force
        }
        $pdfNotices = (New-Item -ItemType Directory -Path (Join-Path $notices "pdfium") -Force).FullName
        Copy-Item -LiteralPath (Join-Path $pdfSource "LICENSE"), (Join-Path $pdfSource "VERSION") -Destination $pdfNotices -Force
        Copy-Item -Path "$pdfSource/licenses/*" -Destination $pdfNotices -Force
        foreach ($name in $sources.Keys) {
            $dependencyNotices = (New-Item -ItemType Directory -Path (Join-Path $notices $name) -Force).FullName
            Get-ChildItem -LiteralPath $sources[$name] -Recurse -File -Filter 'LICENSE*' |
                Where-Object { $_.DirectoryName -notmatch '[\\/](tests|examples)[\\/]' } |
                ForEach-Object {
                    $relative = [IO.Path]::GetRelativePath($sources[$name], $_.FullName) -replace '[\\/]', '-'
                    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $dependencyNotices $relative) -Force
                }
        }
        @{
            version = $version
            revision = $source
            state = $sourceState
            target = $target
            compiler = $toolchain
            builtUtc = (Get-Date).ToUniversalTime().ToString("o")
        } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $stage "build.json") -Encoding utf8

        if ($windows) {
            Copy-Item -LiteralPath (Join-Path $pdfSource "bin/pdfium.dll") -Destination $stage -Force
            x86_64-w64-mingw32-gcc -std=c11 -O2 -s -shared -I "$pdfSource/include" native/pdf/pdf_bridge.c "$pdfSource/lib/pdfium.dll.lib" -o "$stage/tigr_pdf.dll"
            x86_64-w64-mingw32-gcc -std=c11 -O2 -s -shared native/shell/recycle_windows.c native/shell/clipboard_windows.c native/shell/apps_windows.c native/shell/properties_windows.c native/shell/context_windows.c native/shell/hotkey_windows.c native/shell/drop_windows.c native/shell/places_windows.c native/shell/network_windows.c native/shell/portable_windows.c native/shell/search_watch_windows.c -lcomctl32 -luser32 -lole32 -lshell32 -luuid -lnetapi32 -lportabledeviceguids -lcredui -lmpr -o "$stage/tigr_shell.dll"
            x86_64-w64-mingw32-gcc -std=c11 -O2 -s -shared -I $mpvInclude -I $pcmInclude native/video/mpv_bridge.c native/video/pcm_output.c -o "$stage/tigr_video.dll"
            Copy-Item -LiteralPath platform/windows/register-launcher.ps1 -Destination $stage
            $asset = Join-Path $output "tigr-files-$version-windows-x64.zip"
            Compress-Archive -LiteralPath $stage -DestinationPath $asset -Force
        } else {
            Copy-Item -LiteralPath (Join-Path $pdfSource "lib/libpdfium.so") -Destination $stage -Force
            cc -std=c11 -O2 -fPIC -shared -I "$pdfSource/include" native/pdf/pdf_bridge.c -L "$pdfSource/lib" -lpdfium -o "$stage/libtigr_pdf.so"
            $shimDirectory = Join-Path $sources["tigr_daomaiui"] "native/linux-x11"
            $gioFlags = ((pkg-config --cflags --libs gio-2.0) -join " ").Split(" ", [StringSplitOptions]::RemoveEmptyEntries)
            cc -std=c11 -O2 -fPIC -shared native/shell/gio_bridge.c native/shell/properties_linux.c native/shell/clipboard_x11.c native/shell/network_linux.c native/shell/places_linux.c native/shell/portable_linux.c -ldl -lX11 -o "$stage/libtigr_shell.so"
            cc -std=c11 -O2 -Wall -Wextra native/shell/appearance_linux.c @gioFlags -o "$stage/tigr-files-appearance"
            $shim = Get-Content -Raw -LiteralPath (Join-Path $shimDirectory "daomaiui_x11.c")
            $linuxOverlay = (New-Item -ItemType Directory -Force -Path (Join-Path $cache "daomaiui-x11-overlay")).FullName
            $nextEvent = "XNextEvent(state->display, &event);"
            $buttonEvent = "count = record_event(events, capacity, count, kind, button,"
            if (-not $shim.Contains($nextEvent) -or -not $shim.Contains($buttonEvent)) {
                throw "Review the DaoMaiUI X11 drop and button integration."
            }
            $dropEvent = $nextEvent + [Environment]::NewLine + "        if (tigr_x11_drop_event(state->display, &event)) continue;"
            # A key record with no keysym updates DaoMaiUI's modifier state without issuing a keystroke.
            $modifiedButton = @"
if (capacity > 1 && count + 1 == capacity) {
                        XPutBackEvent(state->display, &event);
                        return count;
                    }
                    if (capacity > 1)
                        count = record_event(events, capacity, count, DM_X11_KEY_DOWN, NoSymbol, event.xbutton.state, 0, 0);
                    $buttonEvent
"@
            $shim.Replace($nextEvent, $dropEvent).Replace($buttonEvent, $modifiedButton) |
                Set-Content -LiteralPath (Join-Path $linuxOverlay "daomaiui_x11.c") -Encoding utf8 -NoNewline
            cc -std=c11 -O2 -fPIC -shared -I $linuxOverlay -I $shimDirectory native/shell/hotkey_x11.c native/shell/drop_x11.c -lX11 -o "$stage/libdaomaiui_x11.so"
            cc -std=c11 -O2 -fPIC -shared -I $mpvInclude -I $pcmInclude native/video/mpv_bridge.c native/video/pcm_output.c -pthread -ldl -lm -o "$stage/libtigr_video.so"
            cc -std=c11 -O2 -Wall -Wextra native/shell/file_manager_dbus.c @gioFlags -o "$stage/tigr-files-dbus"
            Copy-Item -LiteralPath platform/linux/tigr-files, platform/linux/register-launcher.sh -Destination $stage
            chmod +x "$stage/tigr-files" "$stage/tigr-files-bin" "$stage/tigr-files-web" "$stage/rust-fs-ext4"
            tar -C $stageRoot -czf "$output/tigr-files-$version-linux-x64.tar.gz" "tigr-files-$target"
        }
    }

    $packages = Get-Item -LiteralPath (Join-Path $output "tigr-files-$version-windows-x64.zip"), (Join-Path $output "tigr-files-$version-linux-x64.tar.gz")
    $tag = "v$version"
    $releaseAssets = foreach ($package in $packages) {
        $hash = (Get-FileHash -LiteralPath $package.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        @{
            name = $package.Name
            state = 'uploaded'
            size = $package.Length
            digest = "sha256:$hash"
            browser_download_url = "https://github.com/$ReleaseRepository/releases/download/$tag/$($package.Name)"
        }
    }
    $releaseAssets | ForEach-Object { $_.digest.Substring(7) + "  " + $_.name } |
        Set-Content -LiteralPath (Join-Path $output "SHA256SUMS-$version") -Encoding ascii
    if ($ReleaseRepository -ne '') {
        @{tag_name = $tag; draft = $false; prerelease = $false; assets = @($releaseAssets)} | ConvertTo-Json -Depth 4 |
            Set-Content -LiteralPath (Join-Path $output 'update.json') -Encoding utf8
    }
} finally {
    Pop-Location
}
