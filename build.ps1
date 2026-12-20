[CmdletBinding()]
param(
    [string]$ModuleRoot = (Split-Path $PSScriptRoot -Parent),
    [string]$HttpRepo = (Join-Path $ModuleRoot "tigr_http")
)

$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $true
Push-Location -LiteralPath $PSScriptRoot
try {
    if (-not $IsLinux -or [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64') {
        throw 'Chạy script bằng PowerShell 7 trên Debian x64. Script dùng MinGW-w64 để tạo gói Windows.'
    }
    $requested = Get-Content -LiteralPath dependencies.json -Raw | ConvertFrom-Json -AsHashtable
    $compilerOnPath = (Get-Command daomai -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
    $compiler = (realpath -- $compilerOnPath).Trim()
    # DaoMai 0.2.29 can resolve support files from an explicit search path.
    $compilerRoot = Split-Path -Parent $compiler
    $toolchain = (& $compiler --version | Select-Object -First 1).Trim()
    if ($toolchain -ne $requested.toolchain) { throw "Cần $($requested.toolchain). Đang dùng $toolchain" }

    $version = "0.124.0"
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
        "BUILD_INFO: str = `"$version ($source $sourceState) $target $toolchain`"" |
            Set-Content -LiteralPath (Join-Path $stamp "build_info.tg") -Encoding utf8
        $webName = if ($windows) { "tigr-files-web.exe" } else { "tigr-files-web" }
        $desktopName = if ($windows) { "tigr-files.exe" } else { "tigr-files-bin" }
        & $compiler build src/main.tg --target $target --path $compilerRoot --path $selector --path $stamp @include -o (Join-Path $stage $webName)
        $desktopInclude = $include
        if ($windows) {
            # Preserve subpixel Win32 wheel travel across precision touchpad messages.
            $winOverlay = Join-Path $cache "daomaiui-win32-overlay"
            $modulePath = "daomaiui/platform/win32.tg"
            $adapter = Get-Content -Raw -LiteralPath (Join-Path $sources["tigr_daomaiui"] $modulePath)
            $vertical = 'inp.push_event(DUI_EV_WHEEL, 0, dui_win32_wheel_px(delta, inp.scale_permille), (delta << 4) | (mods & 15))'
            $horizontal = 'inp.wheel(0 - dui_win32_wheel_px(dui_win32_hi16(wp), inp.scale_permille), 0)'
            if (-not $adapter.Contains($vertical) -or -not $adapter.Contains($horizontal) -or -not $adapter.Contains('    hi_sur: int') -or -not $adapter.Contains('        self.hi_sur = 0')) {
                throw "Review the DaoMaiUI Win32 precision wheel integration for the new pin."
            }
            $adapter = $adapter.Replace('    hi_sur: int', "    wheel_x_remainder: int`n    wheel_y_remainder: int`n    hi_sur: int")
            $adapter = $adapter.Replace('        self.hi_sur = 0', "        self.wheel_x_remainder = 0`n        self.wheel_y_remainder = 0`n        self.hi_sur = 0")
            $adapter = $adapter.Replace($vertical, @'
numerator = st.wheel_y_remainder - delta * ((DUI_W32_WHEEL_PT * inp.scale_permille + 500) // 1000)
        pixels = (abs(numerator) // 120) * (1 if numerator >= 0 else -1)
        st.wheel_y_remainder = numerator - pixels * 120
        inp.push_event(DUI_EV_WHEEL, 0, pixels, (delta << 4) | (mods & 15))
'@)
            $adapter = $adapter.Replace($horizontal, @'
numerator = st.wheel_x_remainder + dui_win32_hi16(wp) * ((DUI_W32_WHEEL_PT * inp.scale_permille + 500) // 1000)
        pixels = (abs(numerator) // 120) * (1 if numerator >= 0 else -1)
        st.wheel_x_remainder = numerator - pixels * 120
        inp.push_event(DUI_EV_WHEEL, pixels, 0, mods & 15)
'@)
            $overlayFile = Join-Path $winOverlay $modulePath
            New-Item -ItemType Directory -Path (Split-Path -Parent $overlayFile) -Force | Out-Null
            Set-Content -LiteralPath $overlayFile -Value $adapter -Encoding utf8 -NoNewline
            $desktopInclude = @("--path", $winOverlay) + $include
        } else {
            # Correct the pinned X11 adapter's Space key and carry wheel position and modifiers.
            $linuxOverlay = Join-Path $cache "daomaiui-x11-overlay"
            $modulePath = "daomaiui/platform/linux_x11.tg"
            $adapter = Get-Content -Raw -LiteralPath (Join-Path $sources["tigr_daomaiui"] $modulePath)
            $oldWheel = 'inp.wheel(int(events[base + 1]), int(events[base + 2]))'
            if (-not $adapter.Contains("0xFF20, DUI_KEY_SPACE") -or -not $adapter.Contains($oldWheel)) {
                throw "Review the DaoMaiUI X11 input corrections for the new pin."
            }
            $adapter = $adapter.Replace("0xFF20, DUI_KEY_SPACE", "0x0020, DUI_KEY_SPACE")
            $adapter = $adapter.Replace("UiInput, DUI_EV_FOCUS", "UiInput, DUI_EV_FOCUS, DUI_EV_WHEEL")
            $wheelLines = @(
                'inp.pointer_move(int(events[base + 4]), int(events[base + 5]))'
                '                inp.modifiers = _x11_modifiers(int(events[base + 3]))'
                '                dx = int(events[base + 1])'
                '                dy = int(events[base + 2])'
                '                notch = max(1, (48 * inp.scale_permille + 500) // 1000)'
                '                inp.push_event(DUI_EV_WHEEL, 0 - dx * notch, 0 - dy * notch, (dy << 4) | inp.modifiers)'
            )
            $adapter = $adapter.Replace($oldWheel, ($wheelLines -join [Environment]::NewLine))
            $overlayFile = Join-Path $linuxOverlay $modulePath
            New-Item -ItemType Directory -Path (Split-Path -Parent $overlayFile) -Force | Out-Null
            $adapter |
                Set-Content -LiteralPath $overlayFile -Encoding utf8 -NoNewline
            $desktopInclude = @("--path", $linuxOverlay) + $include
        }
        & $compiler build src/desktop.tg --target $target --path $compilerRoot --path $selector --path $stamp @desktopInclude -o (Join-Path $stage $desktopName)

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
            cc -std=c11 -O2 -fPIC -shared native/shell/gio_bridge.c native/shell/properties_linux.c native/shell/clipboard_x11.c native/shell/network_linux.c native/shell/places_linux.c native/shell/portable_linux.c -ldl -lX11 -o "$stage/libtigr_shell.so"
            $shim = Get-Content -Raw -LiteralPath (Join-Path $shimDirectory "daomaiui_x11.c")
            $wheelEvent = "count = record_event(events, capacity, count, DM_X11_WHEEL, 0, dy, 0, 0);"
            $nextEvent = "XNextEvent(state->display, &event);"
            $buttonEvent = "count = record_event(events, capacity, count, kind, button,"
            if (-not $shim.Contains($wheelEvent) -or -not $shim.Contains($nextEvent) -or -not $shim.Contains($buttonEvent)) { throw "Review the DaoMaiUI X11 event integration for the new pin." }
            $fixedEvent = @'
if (event.type == ButtonPress) {
                        count = record_event(events, capacity, count, DM_X11_WHEEL, dx, dy, event.xbutton.state, event.xbutton.x);
                        events[(count - 1) * DM_X11_EVENT_STRIDE + 5] = event.xbutton.y;
                    }
'@
            $wheelButtons = "if (event.xbutton.button == Button4 || event.xbutton.button == Button5) {"
            $wheelAxes = "int32_t dy = event.xbutton.button == Button4 ? 1 : -1;"
            if (-not $shim.Contains($wheelButtons) -or -not $shim.Contains($wheelAxes)) { throw "Review the pinned X11 wheel mapping." }
            $shim = $shim.Replace($wheelButtons, "if (event.xbutton.button >= Button4 && event.xbutton.button <= 7) {")
            $shim = $shim.Replace($wheelAxes, "int32_t dx = event.xbutton.button == 6 ? 1 : event.xbutton.button == 7 ? -1 : 0; int32_t dy = event.xbutton.button == Button4 ? 1 : event.xbutton.button == Button5 ? -1 : 0;")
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
            $shim.Replace($wheelEvent, $fixedEvent).Replace($nextEvent, $dropEvent).Replace($buttonEvent, $modifiedButton) |
                Set-Content -LiteralPath (Join-Path $linuxOverlay "daomaiui_x11.c") -Encoding utf8 -NoNewline
            cc -std=c11 -O2 -fPIC -shared -I $linuxOverlay -I $shimDirectory native/shell/hotkey_x11.c native/shell/drop_x11.c -lX11 -o "$stage/libdaomaiui_x11.so"
            cc -std=c11 -O2 -fPIC -shared -I $mpvInclude -I $pcmInclude native/video/mpv_bridge.c native/video/pcm_output.c -pthread -ldl -lm -o "$stage/libtigr_video.so"
            Copy-Item -LiteralPath platform/linux/tigr-files, platform/linux/register-launcher.sh -Destination $stage
            chmod +x "$stage/tigr-files" "$stage/tigr-files-bin" "$stage/tigr-files-web" "$stage/rust-fs-ext4"
            tar -C $stageRoot -czf "$output/tigr-files-$version-linux-x64.tar.gz" "tigr-files-$target"
        }
    }

    Get-Item -LiteralPath (Join-Path $output "tigr-files-$version-windows-x64.zip"), (Join-Path $output "tigr-files-$version-linux-x64.tar.gz") |
        ForEach-Object { (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() + "  " + $_.Name } |
        Set-Content -LiteralPath (Join-Path $output "SHA256SUMS-$version") -Encoding ascii
} finally {
    Pop-Location
}
