# Tigr Files

Trình duyệt tệp chỉ đọc cho Windows x64 và Debian x64. Cửa sổ chính dùng DaoMaiUI native, với tab ở mép trên, thư mục và ZIP bung ngay trong danh sách, thanh vị trí, mục ghim trong phiên, thanh đường dẫn, hai khung duyệt và khu vực xem trước. Bản Web cục bộ dùng cùng lõi tệp, hữu ích khi chạy Linux không có X11.

## Chạy

**Windows** giải nén ZIP rồi chạy PowerShell trong thư mục gói.

```powershell
.\tigr-files.exe 'E:\Documents'
.\tigr-files-web.exe 'E:\Documents'
```

**Debian** giải nén tar.gz rồi chạy từ cùng thư mục. Cửa sổ native dùng X11 hoặc XWayland và cần `libX11.so.6` cùng phiên đồ họa có `DISPLAY`.

```sh
./tigr-files "$HOME/Documents"
./tigr-files-web "$HOME/Documents"
```

Bản Web in URL phiên ra terminal. Mở nguyên URL, gồm cả phần sau dấu `#`. Chương trình chỉ lắng nghe trên `127.0.0.1`. Giữ thư mục `assets`, `web` và thư viện X11 đi cùng gói.

Bấm dấu mũi tên để bung hoặc thu thư mục ngay tại hàng. Bấm đúp tên thư mục để chuyển vị trí tab. Bấm `+` để mở tab mới. Nút **Hai khung** mở danh sách thứ hai có điều hướng riêng. Dùng **Ghim / bỏ ghim** để lưu đường dẫn trong phiên. Nút **Xem trước** bật hoặc tắt khung bên phải.

## Phạm vi hỗ trợ

- Đọc văn bản UTF-8 và duyệt ZIP stored hoặc DEFLATE, kể cả tên tệp UTF-8. Nội dung ZIP được đọc tại chỗ.
- Ảnh PNG trong cửa sổ native. Bản Web thêm JPEG, GIF và WebP. Xem trước ảnh tối đa 8 MiB. Native còn giới hạn 2 triệu điểm ảnh.
- Mỗi lần chỉ đọc một cấp thư mục. Nhánh chưa bung chưa được đọc. Mỗi cấp giới hạn 5.000 hàng và báo khi bị cắt.
- Bản này giới hạn trong thư mục gốc được truyền lúc chạy. Liên kết và tệp đặc biệt được hiển thị dưới dạng mục chỉ đọc, không mở qua ứng dụng.
- Gói Linux đã kiểm trên Debian 13 x64. Native trên Linux cần X11 hoặc XWayland. Thao tác ghi, giải nén ra đĩa, 7z và RAR nằm ngoài bản 0.1.

## Build và kiểm thử

`dependencies.json` pin các checkout nguồn, gồm nhánh `codex/loopback-http` của `tigr_http`. Module này chưa phát hành. Script dùng các bản nguồn theo SHA qua `--path`, không tạo lockfile registry giả. Trên Windows, cần DaoMai 0.2.29, các repo module đặt cạnh project, Git, PowerShell 7 và WSL Debian có `cc` cùng gói phát triển X11.

```powershell
./build.ps1
Get-Content out/dist/SHA256SUMS
```

Nếu checkout module nằm ở vị trí khác, truyền `-ModuleRoot` và `-HttpRepo`. Script tạo hai gói portable, kèm tài sản giao diện, font DejaVu và thông báo giấy phép. Mỗi gói ghi phiên bản compiler, commit, target và thời điểm build trong `build.json`.

`tests/fixture.ps1` tạo dữ liệu mẫu. `tests/smoke.mjs` kiểm API trên Windows và Debian, và có thể dùng Playwright để kiểm dải tab, mở nhánh và bố cục hẹp của bản Web. Cửa sổ DaoMaiUI native có chế độ `--smoke OUTPUT_PREFIX` cho fixture, lưu ảnh framebuffer và JSON cây widget.

### Inspector DaoMaiUI

Chạy `tigr-files ROOT --inspect 8765` để bật endpoint đọc cây widget, cây trợ năng và ảnh cắt màn hình. Chương trình in token phiên. Endpoint chỉ nhận kết nối loopback có token. DaoMaiUI MCP trên Windows có thể dùng cặp cổng và token này qua cấu hình stdio của module. Chế độ chạy thường không mở cổng inspector.
