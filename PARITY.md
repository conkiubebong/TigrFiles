# Đối chiếu Tigr Files với Filesmash

Phạm vi dựa trên [trang sản phẩm Filesmash](https://www.filesmash.app/), [tính năng trong gói beta](https://www.filesmash.app/download) và [ghi chú phát hành](https://www.filesmash.app/whats-new). Danh mục sẽ được cập nhật khi xác minh thêm luồng hoặc bản phát hành. Giao diện của Tigr dùng thành phần và tài sản tự thiết kế. Dải tab nằm trên cùng theo cách dùng quen thuộc của Chrome.

**Kiến trúc đã chọn:** ứng dụng DaoMaiUI native chạy trên Win32 và X11, dùng raster CPU và trình bày framebuffer của từng nền tảng. Bản Web đi kèm là giao diện bổ sung. Bộ đo so sánh với Filesmash sẽ đặt ở repo phối hợp.

| Nhóm | Hiện trạng Tigr | Mốc còn lại |
| --- | --- | --- |
| Trang chủ và vị trí | Trang chủ, thư mục gốc, vị trí ghim và thư mục gần đây được lưu. Cửa sổ Vị trí trên máy nhận diện ký tự ổ Windows và điểm gắn ổ Debian, có thể làm mới danh sách khi đang mở | Kiểm ổ di động và ổ mạng chậm |
| Chế độ hiển thị | Danh sách tệp có cây bung tại chỗ, lưới biểu tượng, cột Miller, nhóm Hôm nay theo giờ địa phương, nhóm loại và sắp xếp theo tên, dung lượng, ngày sửa hoặc phần mở rộng. Lưu cách sắp xếp, nhóm, mật độ hàng Danh sách và Cột, cỡ biểu tượng và ảnh thu nhỏ Lưới theo từng thư mục | Kiểm và bổ sung các tùy chọn hiển thị theo thư mục còn lại |
| Tab và bố cục | Dải tab trên cùng, đóng/mở lại, đổi vị trí, lối tắt, vách kéo, khôi phục phiên và trạng thái hai khung theo từng tab, kéo thả vào khung, thư mục, tab và vị trí đã ghim | Kéo thả giữa các cửa sổ và với trình quản lý tệp hệ điều hành |
| Tìm kiếm | Lọc tại vị trí hiện tại. Chỉ mục tên chạy nền cho thư mục gốc và tối đa bốn vị trí bổ sung, dùng lại giữa các truy vấn, cập nhật thủ công hoặc định kỳ, xếp hạng tên khớp, làm nổi phần khớp và mở đúng không gian làm việc | Kiểm chỉ mục trên nhiều ổ vật lý và với thư mục rất lớn |
| Xem trước | Worker xem văn bản và nội dung ZIP, PNG, JPEG baseline/progressive, WebP, khung đầu GIF/WebP động và trang đầu TIFF. PDF nhiều trang có nút chuyển trang và xem được từ ZIP. JPEG/WebP áp dụng hướng EXIF. Có thumbnail trong lưới và kết quả tìm kiếm thuộc gốc hiện tại. Hai gói 0.20.0 đã qua bài phát video CPU qua libmpv, tạm dừng, tua và tắt tiếng | Kiểm âm thanh trên thiết bị thực và tùy chọn tua theo thời gian. Xem âm thanh riêng, video trong ZIP, phát ảnh động, TIFF nhiều trang và phóng to PDF |
| Thao tác tệp | Sao chép, di chuyển, đổi tên, chọn đích, giữ cả hai hoặc bỏ qua, tạo thư mục, chọn nhiều mục bằng Ctrl/Shift, thử lại khi trùng tên, tiến độ theo số mục trong lô và theo byte của mục đang sao chép hoặc chuyển qua ổ khác, kéo thả theo lô, clipboard tệp qua Windows Shell và Debian X11, lịch sử và hoàn tác di chuyển hoặc đổi tên cùng ổ có kiểm tra | Clipboard Wayland native và tệp ảo của Shell, hàng đợi nhiều lô, hoàn tác các thao tác còn lại |
| Lưu trữ | Duyệt ZIP, tạo một ZIP có tên từ nhiều tệp hoặc thư mục, xử lý trùng tên và giải nén theo lô. Hai gói 0.19.0 đã qua bài tiến độ theo byte và hủy ZIP đang xử lý | Tích hợp mở thư mục nén |
| Thùng rác và thông tin tệp | Thuộc tính tệp từ hệ thống, mở mặc định, Windows Open With, danh sách ứng dụng qua GIO, chuyển nhiều mục vào Thùng rác, ghi lịch sử và mở giao diện khôi phục của hệ điều hành | Duyệt và khôi phục ngay trong Tigr, thử volume di động và mạng, thông tin nâng cao của Windows Shell |
| Tùy chỉnh | Nền sáng/tối, thu gọn thanh bên, lối tắt tab, vách kéo, lưu giao diện theo phiên | Màn hình cài đặt, phím tắt tùy chọn, mật độ hàng và tùy chỉnh bố cục |
| Launcher và tích hợp hệ điều hành | Tìm nhanh trong cửa sổ với Ctrl+Space, tìm theo chỉ mục hiện có, chọn bằng bàn phím, mở mục hoặc chọn sẵn mục trong thư mục chứa. CLI có lệnh mở trực tiếp Tìm nhanh. Đăng ký theo tài khoản bằng menu Explorer hoặc mục ứng dụng XDG, có lệnh gỡ. | Tìm ứng dụng đã cài, xếp hạng theo sử dụng, ghim và ẩn kết quả, sao chép đường dẫn, yêu cầu nâng quyền, phím tắt toàn cục và đổi trình quản lý mặc định có thể khôi phục |
| Mở rộng Shell | Các thao tác tệp nội bộ | Windows Shell extension và thuộc tính Shell kiểm riêng trên Windows. Debian dùng ứng dụng mặc định, XDG và hỗ trợ desktop tương ứng khi có |
| Ổ ext4 | Debian nhận đường dẫn tới điểm gắn ổ. Windows liệt kê ký tự ổ đã gắn trong phiên người dùng | Windows x64 đọc và ghi qua WinFsp, không dùng WSL. Kiểm trên ảnh đĩa trước, rồi ổ USB thử nghiệm |
| Hiệu năng và an toàn | Các thao tác ghi ở worker, thư mục và ZIP được giới hạn | Đọc thư mục theo yêu cầu, kiểm tải thư mục lớn, cô lập quyền của tiến trình xem trước và cài đặt có định danh gói |

Mỗi mục chỉ được đánh dấu hoàn tất khi có luồng dùng được và bằng chứng kiểm thử. Kiểm thử native trên Win32 và Debian X11, bao gồm ổ đĩa chậm, tên Unicode, hủy hoặc lỗi giữa chừng và màn hình nhỏ ở các tính năng liên quan. Kiểm tra lại binary từ hai gói cùng revision và SHA-256 khi chốt từng mốc.

Trình chọn vị trí trên Windows lấy danh sách ký tự ổ qua [GetLogicalDrives](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-getlogicaldrives). Debian tìm ổ lưu trữ qua bảng điểm gắn ổ của tiến trình và hỗ trợ nhập trực tiếp các điểm gắn ổ truy cập được. [Định dạng mountinfo](https://man7.org/linux/man-pages/man5/proc_pid_mountinfo.5.html)

Ứng viên cho Windows là [ext4-win-driver](https://github.com/antimatter-studios/ext4-win-driver) (GPL-3.0), chạy riêng và gắn ổ qua WinFsp. Tigr truy cập ký tự ổ bằng các thao tác tệp Win32 hiện có. Bộ cài upstream chưa ký và khởi động dịch vụ tự động gắn ổ ở chế độ đọc ghi theo mặc định, vì vậy chọn gắn thủ công trong môi trường kiểm thử. Nếu cần xử lý ảnh đĩa ngay trong ứng dụng, đánh giá riêng [rust-fs-ext4](https://github.com/antimatter-studios/rust-fs-ext4) (MIT, C ABI). Ext4 trên Windows vẫn cần xác minh trước khi công bố hỗ trợ.

Nghiệm thu ext4 trên Windows x64 bằng một ảnh đĩa dùng để thử. Kiểm duyệt thư mục, xem ảnh và video, tạo thư mục, chỉnh và lưu nội dung, sao chép, đổi tên và di chuyển. Tháo ổ, gắn lại, đối chiếu SHA-256 và chạy `e2fsck -fn` trên Debian native khi ảnh đã tháo. Lặp lại trên USB thử nghiệm. Kiểm chế độ chỉ đọc trả lỗi rõ ràng khi ghi và xác minh các tính năng ext4 được hỗ trợ theo phiên bản driver đã thử.

Thùng rác trên Windows dùng [IFileOperation với FOFX_RECYCLEONDELETE](https://learn.microsoft.com/en-us/windows/win32/api/shobjidl_core/nf-shobjidl_core-ifileoperation-setoperationflags). Debian dùng GIO với [định dạng Thùng rác của freedesktop.org](https://specifications.freedesktop.org/trash/latest/).

Clipboard Windows dùng [định dạng clipboard của Shell](https://learn.microsoft.com/en-us/windows/win32/shell/clipboard). Debian X11 dùng danh sách URI và [định dạng chuyển tệp GNOME](https://mail.gnome.org/archives/commits-list/2022-January/msg01303.html), cùng chỉ dấu cắt của KDE.

Bản xem trước PDF dùng [PDFium CPU, nhánh chromium/8206](https://github.com/bblanchon/pdfium-binaries/releases/tag/chromium%2F8206), đóng gói cùng thông báo giấy phép. PDF có mật khẩu hiện thông báo trong khung xem trước.
