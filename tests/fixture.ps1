$ErrorActionPreference = "Stop"
$fixture = Join-Path $PSScriptRoot "../out/fixture"
New-Item -ItemType Directory -Force -Path (Join-Path $fixture "Tài liệu/Ghi chú") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $fixture "Mã nguồn"), (Join-Path $fixture "Hình ảnh") | Out-Null
Set-Content -LiteralPath (Join-Path $fixture "Tài liệu/đọc tôi.txt") -Value "Xin chào từ Tigr." -NoNewline -Encoding utf8
Set-Content -LiteralPath (Join-Path $fixture "Tài liệu/Ghi chú/thiết kế.md") -Value "# Thiết kế" -NoNewline -Encoding utf8
Set-Content -LiteralPath (Join-Path $fixture "README.md") -Value "# Thư mục mẫu" -NoNewline -Encoding utf8
Add-Type -AssemblyName System.IO.Compression
$archive = [System.IO.Compression.ZipFile]::Open((Join-Path $fixture "sample.zip"), [System.IO.Compression.ZipArchiveMode]::Create)
try {
    $entry = $archive.CreateEntry("Ghi chú/hướng dẫn.txt", [System.IO.Compression.CompressionLevel]::Optimal)
    $stream = [System.IO.StreamWriter]::new($entry.Open())
    try {
        $stream.Write(("Nội dung trong ZIP. " * 50).Trim())
    } finally { $stream.Dispose() }
} finally { $archive.Dispose() }
