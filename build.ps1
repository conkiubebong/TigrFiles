[CmdletBinding()]
param(
    [string]$ModuleRoot = (Split-Path $PSScriptRoot -Parent),
    [string]$HttpRepo = (Join-Path $ModuleRoot "tigr_http"),
    [string]$WslDistribution = "Debian"
)

$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $true
Push-Location -LiteralPath $PSScriptRoot
try {
    $requested = Get-Content -LiteralPath dependencies.json -Raw | ConvertFrom-Json -AsHashtable
    $toolchain = (daomai --version | Select-Object -First 1).Trim()
    if ($toolchain -ne $requested.toolchain) { throw "Cần $($requested.toolchain). Đang dùng $toolchain" }

    $version = "0.17.0"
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
            git -C $repo archive --format=zip "--output=$zip" $sha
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
    $cacheWsl = (wsl.exe -d $WslDistribution --exec wslpath -a $cache).Trim()
    $projectWsl = (wsl.exe -d $WslDistribution --exec wslpath -a $PSScriptRoot).Trim()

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
        tar.exe -xf $pdfArchive -C $pdfSource
        $pdfWsl = (wsl.exe -d $WslDistribution --exec wslpath -a $pdfSource).Trim()
        $selector = if ($windows) { "platform/windows" } else { "platform/linux" }
        $stage = (New-Item -ItemType Directory -Path (Join-Path $stageRoot "tigr-files-$target") -Force).FullName
        $stamp = (New-Item -ItemType Directory -Path (Join-Path $cache "$target-build-info") -Force).FullName
        "BUILD_INFO: str = `"$version ($source $sourceState) $target $toolchain`"" |
            Set-Content -LiteralPath (Join-Path $stamp "build_info.tg") -Encoding utf8
        $webName = if ($windows) { "tigr-files-web.exe" } else { "tigr-files-web" }
        $desktopName = if ($windows) { "tigr-files.exe" } else { "tigr-files-bin" }
        daomai build src/main.tg --target $target --path $selector --path $stamp @include -o (Join-Path $stage $webName)
        daomai build src/desktop.tg --target $target --path $selector --path $stamp @include -o (Join-Path $stage $desktopName)

        $stageWsl = (wsl.exe -d $WslDistribution --exec wslpath -a $stage).Trim()
        wsl.exe -d $WslDistribution --exec sh "$projectWsl/native/webp/build.sh" "$cacheWsl/$webpName.tar.gz" $webp.version $target $stageWsl

        foreach ($folder in @("assets", "web")) {
            $destination = (New-Item -ItemType Directory -Path (Join-Path $stage $folder) -Force).FullName
            Copy-Item -Path "$folder/*" -Destination $destination -Force
        }
        Copy-Item -LiteralPath README.md, DESIGN.md, PARITY.md, dependencies.json, LICENSE -Destination $stage -Force
        $notices = (New-Item -ItemType Directory -Path (Join-Path $stage "licenses") -Force).FullName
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
            wsl.exe -d $WslDistribution --exec x86_64-w64-mingw32-gcc -std=c11 -O2 -s -shared -I "$pdfWsl/include" "$projectWsl/native/pdf/pdf_bridge.c" "$pdfWsl/lib/pdfium.dll.lib" -o "$stageWsl/tigr_pdf.dll"
            wsl.exe -d $WslDistribution --exec x86_64-w64-mingw32-gcc -std=c11 -O2 -s -shared "$projectWsl/native/shell/recycle_windows.c" "$projectWsl/native/shell/clipboard_windows.c" -luser32 -lole32 -lshell32 -luuid -o "$stageWsl/tigr_shell.dll"
            $asset = Join-Path $output "tigr-files-$version-windows-x64.zip"
            Compress-Archive -LiteralPath $stage -DestinationPath $asset -Force
        } else {
            Copy-Item -LiteralPath (Join-Path $pdfSource "lib/libpdfium.so") -Destination $stage -Force
            wsl.exe -d $WslDistribution --exec cc -std=c11 -O2 -fPIC -shared -I "$pdfWsl/include" "$projectWsl/native/pdf/pdf_bridge.c" -L "$pdfWsl/lib" -lpdfium -o "$stageWsl/libtigr_pdf.so"
            $shimDirectory = Join-Path $sources["tigr_daomaiui"] "native/linux-x11"
            $shim = (wsl.exe -d $WslDistribution --exec wslpath -a $shimDirectory).Trim()
            $stageLinux = (wsl.exe -d $WslDistribution --exec wslpath -a $stage).Trim()
            wsl.exe -d $WslDistribution --exec cc -std=c11 -O2 -fPIC -shared "$projectWsl/native/shell/gio_bridge.c" "$projectWsl/native/shell/clipboard_x11.c" -ldl -lX11 -o "$stageLinux/libtigr_shell.so"
            wsl.exe -d $WslDistribution --exec cc -std=c11 -O2 -fPIC -shared -I $shim "$shim/daomaiui_x11.c" -lX11 -o "$stageLinux/libdaomaiui_x11.so"
            Copy-Item -LiteralPath platform/linux/tigr-files -Destination $stage
            $outputLinux = (wsl.exe -d $WslDistribution --exec wslpath -a $output).Trim()
            wsl.exe -d $WslDistribution --exec chmod +x "$stageLinux/tigr-files" "$stageLinux/tigr-files-bin" "$stageLinux/tigr-files-web"
            $stageRootLinux = (wsl.exe -d $WslDistribution --exec wslpath -a $stageRoot).Trim()
            wsl.exe -d $WslDistribution --exec tar -C $stageRootLinux -czf "$outputLinux/tigr-files-$version-linux-x64.tar.gz" "tigr-files-$target"
        }
    }

    Get-Item -LiteralPath (Join-Path $output "tigr-files-$version-windows-x64.zip"), (Join-Path $output "tigr-files-$version-linux-x64.tar.gz") |
        ForEach-Object { (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() + "  " + $_.Name } |
        Set-Content -LiteralPath (Join-Path $output "SHA256SUMS-$version") -Encoding ascii
} finally {
    Pop-Location
}
