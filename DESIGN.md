# Thiết kế trình duyệt tệp Tigr

Ứng dụng mở một thư mục do người dùng chọn khi khởi động. DaoMai build cùng nguồn cho Windows x64 và Linux x64. Bản chính dùng một giao diện DaoMaiUI và hai backend Win32/X11. Mỗi gói có thêm bản Web phục vụ trên loopback, dùng chung lõi tệp.

## Tham chiếu

- [Manifold](https://github.com/dimitribellini/manifold/tree/54e88890bff5a9b4bb06d22cb81ad85dd5f9bc1b) tổ chức các tab và vị trí riêng trong `crates/ui/src/gui/mod.rs`, xử lý archive riêng trong `archive.rs`. Dùng ý tưởng trạng thái riêng từng tab.
- [OpenXplorer](https://github.com/AKolenda/openxplorer/blob/246f2e3de4fa1d13067521b4a57ff43a796113a4/native/crates/ox-app/src/folder_view/tree.rs) chỉ đọc thư mục khi mở nhánh. Dùng hành vi mở ngay trong bảng, giữ đường dẫn của tab.
- [rustyfiles](https://github.com/gelenmedya/rustyfiles/blob/c27d71c2c2ff21b3e9edfce2765a4999ffa08e77/crates/rf-app/src/archive_view.rs) tách truy cập archive khỏi hiển thị. Dùng hành vi xem thành viên ZIP theo yêu cầu. Mã và giao diện của ứng dụng được viết mới.

## Bố cục

```text
  ◇  [ Workspace × ] [ Documents × ] [+]
     [←] [→] [↑]  Workspace › Documents      [Tìm trong thư mục]
  Vị trí │ Tên                  Dung lượng     │ Xem trước
  Đã ghim│ ▾ Notes              —             │ readme.txt
        readme.txt                 2 KB          │ Nội dung văn bản…
     ▸  Sources                    —             │
        archive.zip                45 KB         │
```

Tab ở sát mép trên. Dải tab cuộn ngang nếu hết chỗ. Nút mũi tên bung nhánh độc lập với mở thư mục. Mỗi tab giữ vị trí, mục được chọn, bộ lọc và nhánh đã mở. Khung bên phải đọc văn bản, hiển thị ảnh và duyệt các mục ZIP. Ở khung hẹp, khung xem trước chuyển xuống dưới.

## Các bước triển khai

1. Lõi Tigr đọc một thư mục theo yêu cầu, trả metadata, đọc preview có giới hạn và định tuyến các mục ZIP chỉ đọc.
2. Giao diện DaoMaiUI native cho Win32 và X11, với dải tab ở trên, thanh bên, đường dẫn, danh sách thụt cấp, khung thứ hai và xem trước. Giữ giao diện Web loopback làm lựa chọn bổ sung.
3. Build hai gói native và Web, kiểm thử DaoMaiUI trên Win32 và X11, kiểm HTTP trên Windows và Debian, và kiểm tương tác Web bằng Chromium.
4. Rà module theo API. Dùng module filesystem, HTTP, ZIP và codec đã có. Tách module riêng khi có một API độc lập với trình duyệt tệp và kiểm được trên cả hai hệ.

Mở rộng sau mốc đầu gồm thao tác ghi có xác nhận, thêm TAR, chọn thư mục gốc từ giao diện và mở thêm định dạng nén sau khi có bộ đọc đã kiểm thử.

## Bản 0.2

Thêm nút **Thao tác** trong đầu danh sách và menu chuột phải tại hàng được chọn. Một hộp thoại DaoMaiUI giữ các màu, viền và bo góc của bản 0.1. Người dùng nhập tên mới hoặc chọn đích từ danh sách thư mục trong phạm vi đang duyệt. Khung xem trước và danh sách không đổi bố cục.

Khi đích trùng tên, giữ nguyên mục hiện có và mở hộp thoại với lựa chọn **Giữ cả hai** hoặc **Bỏ qua**. Bản sao dùng hậu tố `(2)`, `(3)` trước phần mở rộng. Thao tác ghi qua vùng tạm, sau đó chuyển vào vị trí đích bằng lệnh hệ điều hành từ chối ghi đè. ZIP bung vào một thư mục mới và kiểm tổng dung lượng, số mục, tên đường dẫn, mục đặc biệt và nội dung trước khi đưa thư mục ra danh sách.

Mốc bàn giao là thử từ gói giải nén trên Windows và Debian, gồm tệp, thư mục, Unicode, trùng tên, đích con, lỗi giải nén và di chuyển qua phân vùng khi môi trường kiểm thử có hai phân vùng.

## Hướng bản 0.3

[Filesmash](https://www.filesmash.app/) là tham chiếu cho cách duyệt theo cột Miller, xem trước theo mục đang chọn và mở song song hai vị trí. Dùng những hành vi đó trong hệ giao diện DaoMaiUI hiện tại.

- **Duyệt theo cột.** Thêm nút **Danh sách · Cột** trong thanh điều hướng. Ở chế độ cột, chọn thư mục sẽ hiện cấp tiếp theo bên phải. Đổi lựa chọn ở một cấp làm mới các cột bên phải. Mỗi tab lưu chế độ xem, lựa chọn và vị trí cuộn riêng. DaoMaiUI đã có widget `DvwColumns` để thử nghiệm.
- **Xem trước liền mạch.** Chọn tệp trong chế độ cột đưa nội dung sang khung xem trước hiện tại. Đưa việc đọc thư mục và tạo preview ra khỏi vòng vẽ, hủy yêu cầu cũ khi người dùng chuyển tab hoặc chọn mục khác. Kết quả trả về chỉ cập nhật đúng tab và mục đã yêu cầu.
- **Bố cục nhất quán.** Giữ dải tab trên cùng, nút bung nhánh ở chế độ danh sách, khung hai vị trí và màu tím của Tigr. Cho phép thu gọn thanh vị trí để nhường chiều ngang cho cột. Dùng cùng quy tắc viền, bo góc và trạng thái focus cho cả hai chế độ.

Mốc nghiệm thu trên Windows x64 và Debian x64 gồm duyệt ít nhất ba cấp thư mục, chuyển tab mà vẫn giữ cột đang mở, chọn liên tiếp nhiều mục và chỉ thấy preview của mục cuối, cùng kiểm tra thao tác tệp 0.2 từ cả hai chế độ. Chạy lại smoke UI trên hai gói giải nén. Các bộ đo so sánh với ứng dụng khác thuộc repo phối hợp.

Bố cục 0.3 thêm Trang chủ, ba chế độ xem, dải vị trí thu gọn, hai bảng màu và điều khiển bằng bàn phím ở dải tab. Chế độ Lưới dùng biểu tượng và phần xem trước bên cạnh. Gói thử nghiệm chưa có bộ lập chỉ mục toàn ổ hoặc các tích hợp riêng của Windows Shell. Cột cache theo tab và nhánh. Việc chuyển phần đọc preview sang worker vẫn là một mốc hiệu năng riêng.
