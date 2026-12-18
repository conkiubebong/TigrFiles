$ErrorActionPreference = "Stop"
$fixture = Join-Path $PSScriptRoot "../out/fixture"
New-Item -ItemType Directory -Force -Path (Join-Path $fixture "Tài liệu/Ghi chú") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $fixture "Mã nguồn"), (Join-Path $fixture "Hình ảnh") | Out-Null
Set-Content -LiteralPath (Join-Path $fixture "Tài liệu/đọc tôi.txt") -Value "Xin chào từ Tigr." -NoNewline -Encoding utf8
Set-Content -LiteralPath (Join-Path $fixture "Tài liệu/Ghi chú/thiết kế.md") -Value "# Thiết kế" -NoNewline -Encoding utf8
Set-Content -LiteralPath (Join-Path $fixture "README.md") -Value "# Thư mục mẫu" -NoNewline -Encoding utf8
Add-Type -AssemblyName System.IO.Compression
$zipPath = Join-Path $fixture "sample.zip"
$zipStream = [IO.File]::Create($zipPath)
$archive = [System.IO.Compression.ZipArchive]::new($zipStream, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    $entry = $archive.CreateEntry("Ghi chú/hướng dẫn.txt", [System.IO.Compression.CompressionLevel]::Optimal)
    $stream = [System.IO.StreamWriter]::new($entry.Open())
    try {
                $stream.Write(@"
Hướng dẫn dự án
================

Nội dung trong ZIP được đọc ngay trong ứng dụng.

Cấu trúc hồ sơ
• Tài liệu — bản ghi và ghi chú.
• Mã nguồn — tệp triển khai.
• Hình ảnh — tài sản giao diện.

Bấm mũi tên cạnh thư mục để xem nhánh con.
Mở thêm tab để giữ hai vị trí đang làm việc.
"@)
    } finally { $stream.Dispose() }
} finally { $archive.Dispose() }
