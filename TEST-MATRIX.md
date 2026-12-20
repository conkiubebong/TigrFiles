# Ma trận kiểm thử Tigr Files

Mỗi lần phát hành dùng hai gói x64 được tạo từ cùng revision sạch. Ghi revision, phiên bản DaoMai, SHA-256, bản hệ điều hành, độ phân giải, độ co giãn, ngôn ngữ, fixture và kết quả từng ca. Chạy binary đã giải nén từ gói. Dùng DaoMaiUI MCP để xác nhận cây widget, trạng thái, vị trí và nội dung hiển thị. Kiểm kết quả ghi tệp bằng dữ liệu fixture trên đĩa. Các ca cần thiết bị thật ghi rõ loại ổ, máy hoặc thiết bị dùng để kiểm.

## Cổng kiểm thử trước phát hành

| ID | Khi chạy | Tổ hợp tối thiểu | Điều kiện đạt |
| --- | --- | --- | --- |
| PKG-01 | Mọi bản | Windows x64 và Debian x64 | Đủ hai gói, SHA-256 khớp manifest, metadata và executable báo cùng revision sạch. Khởi động được từ bản giải nén trên cả hai nền tảng. |
| VIEW-01 | Sửa giao diện hoặc cơ chế duyệt | Mỗi hệ điều hành × Details, List, Grid, Tiles, Content, Columns với fixture chung gồm tệp, thư mục, mục ẩn, Unicode và ZIP | Mỗi chế độ hiển thị đúng tên và dữ liệu. Chọn, mở, lọc và bung nhánh trả đúng mục, thanh cuộn giữ trong khung. |
| VIEW-02 | Sửa bố cục hoặc DaoMaiUI | Mỗi hệ điều hành × một khung và hai khung. Bổ sung cửa sổ hẹp, DPI 100% và DPI cao theo tổ hợp bên dưới. | Nút và tiêu đề có nhãn đọc được, vùng bấm đúng vị trí, hàng và cột nằm trong khung. Thu hẹp rồi mở rộng khôi phục phần đã tự thu. |
| VIEW-03 | Sửa cột hoặc cấu hình hiển thị | Mỗi hệ điều hành × chuột và bàn phím. Kiểm hiện, ẩn, đổi thứ tự, đổi chiều rộng, tự chỉnh vừa và đặt lại. | Header, ô dữ liệu và vị trí tương tác cùng cột. Name giữ cây thư mục. Sau mở lại, cấu hình đúng theo thư mục. Ẩn rồi hiện lại giữ thứ tự đã lưu. Phiên vẫn mở được khi bản ghi cột mất trường hoặc có giá trị sai. |
| VIEW-04 | Sửa chọn mục, nhóm hoặc ô đánh dấu | Mỗi hệ điều hành × Details và List, có mục ẩn, nhánh đang bung, bộ lọc, nhóm chọn một phần và hai khung | Ô nhóm chọn đúng mục cấp đầu đã tải và khớp bộ lọc. Nhánh con vẫn chọn riêng được. Thay đổi một nhóm giữ lựa chọn ở nhóm khác. Thao tác tệp nhận đúng tập mục đã chọn. |
| VIEW-05 | Sửa cuộn hoặc nhập liệu native | Windows Win32 và Debian X11 × Details, Grid và Columns, danh sách dài, cuộn lên/xuống, đổi chiều, hai khung, Ctrl+cuộn | Hướng cuộn đúng, khung dưới con trỏ nhận cuộn, vị trí trung gian xuất hiện trước khi dừng ở đích. Gói Windows giữ bước cuộn nhỏ hơn một nấc. Kiểm thao tác vuốt trên touchpad thật khi có thiết bị. |
| VIEW-06 | Sửa cuộn ngang cột Miller | Windows Win32 và Debian X11 × cây sâu hơn chiều rộng khung, sự kiện ngang native, Shift+cuộn và kéo thanh cuộn | Cuộn tiến lùi có vị trí trung gian. Chọn nhánh mới vẫn đưa cột con vào vùng xem. Đổi tab giữ vị trí cuộn của tab cũ. Cuộn dọc và zoom giữ đúng trục. |
| VIEW-07 | Sửa cách tính hoặc lưu dung lượng thư mục | Windows x64 và Debian X11 × thư mục Unicode, mở lại ứng dụng, đổi mục cấp đầu trong cùng một giây, sửa tệp ở nhánh con | `tests/folder-size-mcp.mjs` kiểm dùng lại số đo mới, đổi dung lượng sau khi dấu nhận dạng thay đổi, đo lại khi hết hạn và khi làm mới thủ công. |
| STATE-01 | Sửa lưu phiên, kéo tab hoặc bố cục | Mỗi hệ điều hành × phiên mới, phiên bản trước, phiên thiếu trường hoặc chứa trường lỗi, tách và gộp tab | Bản mới đọc được trạng thái hợp lệ, mở lại đúng tab và hai khung. Chỉ bỏ phần dữ liệu lỗi. Tab cũ còn nguyên nếu cửa sổ nhận thất bại. |
| STATE-02 | Sửa menu hoặc thao tác nhóm tab | Mỗi hệ điều hành × menu tab đang mở và tab nền, hai khung khác vị trí, chế độ Tiles/Content và đường Cột trong ZIP | Bản sao ngay bên phải và điều hướng độc lập. Đóng giữ đúng tab và mở lại theo vị trí. Chạy `node tests/tab-actions-mcp.mjs BINARY INPUT_HELPER MCP_ADAPTER OUTPUT_DIR` với bộ nhập native và DaoMaiUI MCP. |
| STATE-03 | Sửa ghim tab hoặc dải tab | Mỗi hệ điều hành × ghim tab nền, kéo qua ranh giới hai nhóm, đóng hàng loạt, khôi phục phiên, tách và gộp cửa sổ | Ghim thu gọn tab và giữ lựa chọn hiện tại. Đóng hàng loạt giữ tab ghim. Thứ tự và trạng thái ghim đúng khi mở lại, tách hoặc gộp. Kiểm qua `tab-actions-mcp.mjs`. |
| STATE-04 | Sửa giao thức chuyển tab giữa các thư mục gốc | Mỗi hệ điều hành × hai gốc lồng nhau theo hai chiều và gốc có tên chung tiền tố nhưng tách biệt | Chuyển tới đúng thư mục và tệp ở hai khung, giữ ghim, lựa chọn và lịch sử. Từ chối nếu đường dẫn của tab vượt phạm vi đích và giữ tab nguồn. Chạy `node tests/tab-cross-root-mcp.mjs BINARY INPUT_HELPER MCP_ADAPTER OUTPUT_DIR`. |
| FILE-01 | Sửa thao tác tệp | Mỗi hệ điều hành × cùng ổ và qua ổ, tệp và thư mục, trùng tên, tên Unicode, hủy, mất quyền, nguồn đổi giữa chừng | Nội dung và tên đích khớp fixture. Nguồn chỉ bị xóa sau khi đích được xác minh. Hủy và thử lại không làm mất dữ liệu. Undo chỉ sửa mục vẫn khớp lịch sử. |
| FILE-02 | Sửa tác vụ nền hoặc hiệu suất | Lô nhỏ, tệp lớn, nhiều tệp nhỏ, hai lô đồng thời, hủy lô và khởi động lại | Tiến độ nhất quán theo từng lô, thứ tự hàng đợi đúng, giao diện phản hồi và dữ liệu đúng. Chạy cùng workload và cấu hình máy khi so sánh tốc độ. |
| ZIP-01 | Sửa thư mục ảo hoặc nén | Mỗi hệ điều hành × ZIP thường, Unicode, trùng tên, lỗi CRC, lối thoát khỏi thư mục, giới hạn kích thước | Duyệt, nén và giải nén đúng nội dung. Dữ liệu lỗi không tạo tệp ở ngoài đích hoặc để lại kết quả dở dang. |
| ZIP-02 | Sửa metadata nguồn khi giải nén | Windows NTFS × ZIP có và không có `Zone.Identifier`, ZIP lồng nhau, trùng tên và dấu vượt giới hạn. Debian × cùng nội dung ZIP và ca từ chối đường dẫn | `tests/archive-zone.mjs` đối chiếu dấu nguồn nguyên văn trên các tệp đầu ra, kiểm sao chép ZIP, giải nén tầng tiếp theo và bảo đảm lỗi không để lại đích dở dang. |
| ZIP-03 | Sửa vùng nguồn khi tạo ZIP | Windows NTFS × một nguồn, nhiều URL, nguồn Restricted, dấu có vùng không hợp lệ và tệp không có dấu. Debian × cùng nội dung tệp | `tests/archive-zone.mjs` kiểm dấu tổng hợp trên ZIP mới, đối chiếu dấu sau giải nén lại, và kiểm ZIP tệp cục bộ không nhận dấu tự động. |
| MEDIA-01 | Sửa preview, thumbnail hoặc gói runtime | Mỗi hệ điều hành × ảnh tĩnh, ảnh động, video, âm thanh, PDF, văn bản, mục trong ZIP và tệp lỗi | Preview đúng mục. Chuyển chọn nhanh không hiển thị kết quả cũ. Kiểm phát, tua, tạm dừng, trang hoặc khung ảnh và việc dọn tiến trình khi đóng. |
| OS-01 | Sửa tích hợp hệ điều hành | Shell Windows và XDG/GIO Debian × ổ cục bộ, USB, SMB có hoặc không có thông tin xác thực, từng trường hợp có thể dựng lại | This PC, Network và Linux hiển thị đúng. Hủy đăng nhập không giữ kết nối ngoài ý muốn. Cắm rút và làm mới không để lại nhánh treo. |
| OS-02 | Sửa đăng ký trình mở thư mục | Debian XDG × cấu hình người dùng, cấu hình kế thừa, desktop có mặc định ghi đè, gỡ cài đặt sau khi đổi lựa chọn | Chỉ áp dụng khi người dùng yêu cầu, `xdg-mime` và GIO chọn đúng ứng dụng, giữ mặc định ZIP, phục hồi khi desktop từ chối và giữ lựa chọn mới lúc gỡ. Chạy `node tests/default-folder.mjs` với `xdg-utils`, `desktop-file-utils` và `libglib2.0-bin`. |
| OS-03 | Sửa đăng ký Shell trên Windows | Windows x64 × tài khoản kiểm thử, thư mục Unicode, giá trị mặc định đang có hoặc kế thừa, gỡ khi Tigr đang được chọn hoặc khi người dùng đã chọn trình khác | `ShellExecute` gọi đúng executable; khôi phục giá trị và kiểu lưu trong registry; gỡ đăng ký giữ lựa chọn mới. Chạy `tests/default-folder-windows.ps1 -Binary PATH` trong tài khoản chưa đăng ký Tigr. Kiểm Win+E và namespace của Explorer riêng với thư mục hệ thống tệp. |
| OS-04 | Sửa hộp Thuộc tính hoặc cầu nối metadata | Windows x64 và Debian x64 × tệp và thư mục với đường dẫn Unicode dài, dung lượng cấp phát, mốc thời gian khác nhau, cờ Windows và UID/GID hoặc liên kết cứng trên Debian | `tests/shell.mjs` kiểm metadata hệ thống. `tests/properties-mcp.mjs` kiểm giờ địa phương, đường dẫn xuống dòng, và đối chiếu nội dung clipboard nguyên văn qua PowerShell trên Windows hoặc `xclip` trên Debian X11. |
| OS-05 | Sửa nút thuộc tính gốc của Windows | Windows x64 × tệp Unicode, thư mục Unicode, thư mục vừa bị xóa. Debian x64 × kiểm hộp Thuộc tính riêng của ứng dụng | `tests/properties-mcp.mjs` kích hoạt nút qua DaoMaiUI MCP. Kiểm thử Win32 xác nhận đúng hộp thoại theo đối tượng, đóng được và báo lỗi với mục đã mất. |
| OS-06 | Sửa menu lệnh Windows Shell | Windows x64 × mục Unicode, lệnh thử nghiệm đã đăng ký, hủy menu và chạy lệnh làm thay đổi thư mục. Debian x64 × Open with | `tests/shell-menu-mcp.mjs` mở menu từ DaoMaiUI, kiểm mục Win32 qua Microsoft Active Accessibility, xác nhận hủy không gọi lệnh, rồi kiểm đường dẫn trả về và danh sách đã làm mới. |
| OS-07 | Sửa ghim lệnh Windows Shell | Windows x64 × ghim và bỏ ghim qua phiên, chạy trên mục Unicode, đổi sang loại mục không hỗ trợ. Debian x64 × cài đặt không xuất hiện | `tests/shell-menu-mcp.mjs` kiểm lệnh đã ghim truyền đúng đường dẫn, từ chối mục không còn lệnh phù hợp, và trạng thái bỏ ghim được lưu. |
| EXT4-01 | Sửa ext4 hoặc phát hành có thay đổi thư viện | Cả hai nền tảng × ảnh ext4, GPT, MBR, chỉ đọc, ghi, lỗi giữa chừng và cây thư mục. Thiết bị thật kiểm trên đĩa riêng. | Đối chiếu nội dung trước và sau ghi, vẫn đọc được ảnh sau mở lại, ảnh ngoài vùng đích không đổi. Windows kiểm không dùng WSL. |
| EXT4-02 | Sửa thao tác di chuyển trong ảnh ext4 | Windows x64 và Debian x64 × tệp và thư mục Unicode, trùng tên, ảnh bị sửa sau khi chọn mục, di chuyển vào chính thư mục và hủy | `tests/ext4-move-mcp.mjs` kiểm luồng mặc định chỉ đọc, ảnh không đổi khi từ chối hoặc hủy, và nội dung đã chuyển khớp khi đọc lại. Kiểm ảnh kết quả bằng `e2fsck -fn` trên Debian. |
| SEARCH-01 | Sửa lọc, chỉ mục hoặc phím tắt | EN và VI, tên Unicode, nhiều thư mục, đổi tên trong lúc chỉ mục chạy, phím mặc định và tùy chỉnh | Điểm đến đúng tệp và workspace. Kết quả cập nhật sau thay đổi, phím không trùng lệnh hoặc ghi đè thao tác nhập liệu. |
| SEARCH-02 | Sửa cập nhật chỉ mục theo hệ điều hành | Windows x64 và Debian X11 × vị trí bổ sung, thư mục cấp sâu, thư mục con vừa tạo, đổi tên và xóa từ ngoài ứng dụng | `tests/search-watch-mcp.mjs` kiểm chỉ mục riêng không kích hoạt vòng lặp và kết quả của cùng truy vấn tự cập nhật trước chu kỳ dự phòng. |

## Tổ hợp giao diện cần phủ

Chạy một cấu hình chuẩn cho mọi chế độ trên cả hai hệ điều hành. Với thay đổi giao diện, thêm các tổ hợp sau để phủ những điểm giao nhau có rủi ro cao.

| Môi trường | Bố cục | Dữ liệu và thao tác |
| --- | --- | --- |
| Windows, 100%, EN, 1440×900 | Details một khung, preview mở | Kéo cột, chỉnh độ rộng, mở lại từ phiên cũ. |
| Debian X11, 100%, EN, 1440×900 | Details hai khung, preview mở rồi đóng | Thu một khung, đưa lại kích thước, kiểm cột xuất hiện lại và dữ liệu ở đúng khung. |
| Windows, 150%, VI, 1280×800 | Hai khung, thanh bên mở | Bấm tab, kéo vách ngăn, bàn phím, tên Unicode và chuỗi dài. |
| Debian X11, 200%, VI, 1920×1080 | Một khung hẹp, thanh bên thu gọn | Menu View, tiêu đề dài, phím mũi tên, trạng thái thanh cuộn. |
| Cả hai hệ điều hành, viền cửa sổ hẹp | Details, List và Columns | Thư mục rỗng, cây sâu, mục ẩn, tên trùng khi ẩn phần mở rộng, ít nhất một thư mục lớn có phân trang. |

Một bản đạt cổng khi mọi ca bắt buộc của phần thay đổi đều có kết quả đạt trên hai gói. Ca lỗi phải có fixture hoặc bước tái hiện và kết quả chạy lại. Ghi rõ môi trường hoặc phần cứng thiếu để giữ ca ở trạng thái chưa kiểm. Đối chiếu các luồng còn lại trong PARITY.md trước khi kết luận mục tiêu tổng thể.

Kết quả theo bản được lưu cùng báo cáo xác minh và dữ liệu kiểm thử. Mỗi ca ghi một trong bốn trạng thái **Đạt**, **Lỗi**, **Chưa kiểm** hoặc **Không áp dụng**, kèm revision và đường dẫn bằng chứng.


## Cách chạy và lưu bằng chứng

1. Dùng fixture riêng cho từng ca thao tác ghi. Cố định tên, nội dung và quyền để chạy lại được. Với ca mất nguồn, mất quyền hoặc hết chỗ, tạo điều kiện lỗi trên fixture trước khi khởi chạy.
2. Chạy smoke nhanh trước, rồi chạy các hàng liên quan đến thay đổi. Với các thay đổi nhiều lớp như đóng gói, lưu phiên hoặc công cụ raster, chạy thêm các luồng giao nhau.
3. Gắn log kiểm gói, kết quả DaoMaiUI MCP, trạng thái trước và sau cùng kết quả đọc lại tệp trong báo cáo. Với lỗi giao diện, ghi cả kích thước cửa sổ và tỷ lệ DPI để dựng lại đúng bố cục.
4. Sau khi sửa, chạy lại ca lỗi trên đúng tổ hợp, rồi chạy ca lân cận trên nền tảng còn lại. Lưu lần chạy lại cùng kết quả ban đầu để đối chiếu.

Các bộ kiểm sẵn có nằm trong `tests/`, gồm `machine-tree.mjs`, `operations.mjs`, `transfer.mjs`, `archive.mjs`, `media.mjs`, `video.mjs`, `network.mjs`, `portable.mjs` và `ext4-tree.mjs`. Đặt `TIGR_NATIVE_BIN` tới bản giải nén trước khi chạy các bộ kiểm executable. Các ca cần màn hình ảo trên Debian dùng Xvfb. Các ca DPI cao phải ghi lại tỷ lệ thực tế mà ứng dụng nhận được.

### Kiểm media theo gói

- Chạy `animated-gif.mjs`, `animated-webp.mjs` và `tiff-pages.mjs` để kiểm dữ liệu ảnh, thumbnail và tệp ZIP. Chạy `video-poster.mjs` để kiểm ảnh tĩnh AVC bằng DMIV, dữ liệu trong ZIP và các định dạng ngoài phạm vi. Chạy `avc-playback.mjs` để kiểm khung H.264, thời lượng và từ chối video có tiếng, có chỉnh timeline hoặc ngoài giới hạn. Kiểm qua MCP việc phát, tạm dừng, tua, phát lại và rời khung xem trước trên cả hai hệ điều hành. Chạy `video.mjs` để kiểm phát, tua, tắt tiếng, chuyển sang mục khác, tệp lỗi và giới hạn ZIP.
- Trên Windows, đặt `libmpv-2.dll` cạnh executable trong thư mục kiểm riêng. Trên Debian, dùng `libmpv2`. Trong báo cáo, ghi nguồn hoặc phiên bản runtime ngoài gói và đối chiếu binary kiểm với binary trong gói.
- Chạy `node tests/video-preview-mcp.mjs BINARY INPUT_HELPER MCP_ADAPTER OUTPUT_DIR` từ thư mục repo. Dùng bộ nhập native biết các thao tác `id`, `click`, `close` và adapter hỗ trợ `ui.inspect_tree`. Ca dùng giao diện tiếng Anh, tạm dừng và tua mục ZIP, rồi kiểm tệp tạm khi đổi tab, ẩn preview và đóng cửa sổ đang phát. Trên Debian chạy lệnh trong Xvfb.
