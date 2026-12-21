# Tigr Files

Trình duyệt tệp cho Windows x64 và Debian x64. Launcher mặc định chạy ứng dụng DaoMaiUI native, dùng raster CPU qua Win32 hoặc X11. Cửa sổ có tab ở mép trên, thư mục và ZIP bung ngay trong danh sách, thanh vị trí, mục ghim và thư mục gần đây, thanh đường dẫn, hai khung duyệt và khu vực xem trước. Launcher Web chạy máy chủ HTTP cục bộ riêng và dùng chung lõi tệp.

## Chạy

**Windows** giải nén ZIP rồi mở `tigr-files.exe`. Khi cần đầu ra dòng lệnh, chạy `tigr-files-cli.exe` trong PowerShell.

```powershell
.\tigr-files.exe 'E:\Documents'
.\tigr-files-cli.exe --version
.\tigr-files-web.exe 'E:\Documents'
```

**Debian** giải nén tar.gz rồi chạy từ cùng thư mục. Cửa sổ native dùng X11 hoặc XWayland và cần `libX11.so.6` cùng phiên đồ họa có `DISPLAY`.

```sh
./tigr-files "$HOME/Documents"
./tigr-files-web "$HOME/Documents"
```

Bản Web in URL phiên ra terminal. Mở nguyên URL, gồm cả phần sau dấu `#`. Chương trình chỉ lắng nghe trên `127.0.0.1`. Giữ thư mục `assets`, `web` và thư viện X11 đi cùng gói.

Bấm dấu mũi tên để bung hoặc thu thư mục ngay tại hàng. Bấm đúp tên thư mục để chuyển vị trí tab. Bấm `+` để mở tab mới. Nút **Hai khung** mở danh sách thứ hai có điều hướng riêng. Dùng **Ghim / bỏ ghim** để lưu đường dẫn cho thư mục gốc đang mở. Nút **Xem trước** bật hoặc tắt khung bên phải.

## Cập nhật

Mở **Settings → Update** để kiểm tra ngay hoặc đổi hai tùy chọn của tài khoản. Theo mặc định, Tigr Files kiểm tra khi mở và hỏi trước khi tải. Bật **Automatically install updates** để chuẩn bị bản mới tự động khi tìm thấy. Mở lại ứng dụng để dùng bản mới. Các cửa sổ đang mở tiếp tục dùng bản đã khởi chạy.

Bản đóng gói đọc `update.json` từ GitHub Releases của Tigr Files. Lệnh build tạo manifest này từ tên, kích thước và SHA-256 của các gói. Khi phát hành, tải manifest lên cùng hai gói và `SHA256SUMS`. Tham số `-ReleaseRepository owner/repo` chọn nguồn cập nhật khác. Trên Debian, luồng cập nhật dùng `curl` và `tar` từ hệ thống. Trên Windows, luồng này dùng `curl.exe` và `tar.exe` đi kèm hệ điều hành. [GitHub Releases](https://github.com/conkiubebong/TigrFiles/releases)

## Mở tệp từ hệ điều hành

Truyền đường dẫn tệp cho chương trình native để mở thư mục chứa và chọn tệp. Với ZIP, Tigr Files mở nội dung ở cột Miller kế bên. Có thể gọi rõ bằng `--browse-zip -- PATH`. Dùng `--select` để chọn tệp ZIP hoặc thư mục trong thư mục cha. Truyền riêng đường dẫn thư mục để dùng nó làm gốc. Dấu `--` đứng ngay trước đường dẫn cho phép dùng tên giống cờ dòng lệnh.

**Windows** dùng lệnh đăng ký để thêm **Show in Tigr Files** cho tệp và thư mục. Lệnh mở thư mục cha và chọn mục tương ứng. **Open in Tigr Files** mở chính thư mục được chọn. **Browse ZIP in Tigr Files** mở nội dung ZIP. Trên Windows 11, tìm các mục này trong **Show more options**.

```powershell
.\register-launcher.ps1 -Action Install
.\register-launcher.ps1 -Action SetDefault
.\register-launcher.ps1 -Action RestoreDefault
.\register-launcher.ps1 -Action Remove
```

Trên Windows, `SetDefault` là tùy chọn sau `Install` để dùng Tigr Files cho thư mục khi ứng dụng gọi lệnh mặc định của Shell. `RestoreDefault` trả lại lựa chọn trước đó của tài khoản. `Remove` cũng khôi phục lựa chọn đó nếu Tigr vẫn là trình mở đang được chọn. Phím hệ thống `Win+E` tiếp tục mở File Explorer. [Lệnh mặc định của Windows Shell](https://learn.microsoft.com/en-us/windows/win32/api/shellapi/nf-shellapi-shellexecutew)

**Debian** đăng ký mục **Tigr Files** trong menu ứng dụng và cho ứng dụng xuất hiện trong **Mở bằng** của tệp ZIP ở trình quản lý tệp hỗ trợ XDG. Khi mở từ menu, Tigr Files dùng thư mục nhà.

```sh
sh ./register-launcher.sh install
sh ./register-launcher.sh set-default
sh ./register-launcher.sh restore-default
sh ./register-launcher.sh remove
```

`set-default` là tùy chọn trên Debian. Chạy sau `install` trong phiên desktop có `xdg-mime` để dùng Tigr Files mở thư mục theo liên kết `inode/directory`. `restore-default` gỡ ưu tiên Tigr và giữ thứ tự các trình mở còn lại. `remove` cũng thực hiện bước này khi gỡ mục ứng dụng. Nếu desktop có thiết lập ưu tiên riêng, lệnh báo lỗi và khôi phục cấu hình trước lần thử. Liên kết ZIP giữ nguyên. [Đặc tả ứng dụng mặc định XDG](https://specifications.freedesktop.org/mime-apps/latest/default.html)

Chạy `sh ./register-launcher.sh enable-reveal` để đăng ký dịch vụ `org.freedesktop.FileManager1` cho tài khoản. Các ứng dụng dùng giao diện này có thể mở thư mục, chọn mục trong thư mục cha và mở Thuộc tính của mục cục bộ. Mỗi URI mở một cửa sổ. Phiên đang chạy của trình quản lý tệp khác giữ quyền nhận yêu cầu cho đến khi nhường tên D-Bus. `disable-reveal` gỡ kích hoạt dịch vụ, còn `remove` cũng gỡ nếu dịch vụ thuộc Tigr. [Đặc tả FileManager1](https://wiki.freedesktop.org/Specifications/file-manager-interface/)

Cả hai lệnh đăng ký chỉ áp dụng cho tài khoản đang dùng. Hãy đăng ký lại nếu chuyển gói sang đường dẫn mới. Bộ kiểm thử `node tests/launch.mjs` chạy qua các đối số thật của chương trình và kiểm hàng đích trên cửa sổ native.

Chọn **Properties…** trong menu tệp để xem dung lượng cấp phát, thời điểm tạo, sửa, truy cập và thay đổi metadata theo giờ địa phương. Windows hiển thị các thuộc tính tệp đã đọc được. Debian hiển thị quyền Unix, UID/GID và dùng thời điểm tạo khi hệ thống tệp cung cấp.

## Không gian làm việc 0.3

Thanh trên cùng có tab với nút mở, đóng, kéo đổi thứ tự và danh sách tab thu gọn. Dùng Ctrl+T để mở tab, Ctrl+W để đóng, Ctrl+Shift+T để khôi phục và Ctrl+Tab để chuyển tab. Ctrl+L mở ô nhập đường dẫn trong thư mục gốc.

Ô đường dẫn gợi ý tối đa sáu thư mục đã ghé khi bạn nhập một phần tên hoặc đường dẫn. Dùng nút mũi tên ở cuối ô để xem lịch sử. Chọn bằng chuột hoặc dùng **↑**, **↓** và **Enter**. Tigr kiểm lại vị trí trước khi mở.

Bấm chuột phải vào tab để ghim nó ở đầu dải hoặc bỏ ghim. Tab ghim dùng ô gọn, giữ trạng thái khi khôi phục phiên hoặc chuyển sang cửa sổ khác, và được giữ lại khi đóng hàng loạt. Bản sao của tab ghim nằm ở đầu nhóm tab thường. Bản sao của tab thường nằm ngay bên phải tab gốc. Tab nhân bản giữ đường dẫn, chế độ xem, lịch sử điều hướng và bố cục hai khung. Trong chế độ Cột, bản sao mở lại cả đường đang duyệt trong ZIP. Tigr giữ lịch sử tám tab vừa đóng trong cửa sổ và mở lại gần vị trí cũ.

Khi có từ hai tab, kéo một tab ra khỏi dải tab hoặc chọn **Move tab to new window** từ menu chuột phải của tab. Cửa sổ mới giữ thư mục, chế độ xem, hai khung, đường Cột và lịch sử điều hướng gần đây của tab. Tigr Files chỉ gỡ tab khỏi cửa sổ cũ sau khi cửa sổ mới hiển thị. Cửa sổ mới dùng chung lịch sử thao tác tệp và giữ bố cục riêng trong phiên đang mở.

Để gộp vào cửa sổ Tigr Files đang mở, thả tab lên dải tab của cửa sổ đó hoặc chọn **Move tab to open window…**. Hai cửa sổ có thể dùng cùng thư mục gốc hoặc hai thư mục gốc lồng nhau. Với hai gốc lồng nhau, tab thư mục giữ cả hai khung, chế độ xem và lịch sử điều hướng khi các đường dẫn còn dùng được trong phạm vi đích. Tab nguồn chỉ được gỡ sau khi đích nhận và hiển thị tab. Nếu đích đóng, đầy tab hoặc phạm vi đích thiếu thư mục cần thiết, tab nguồn vẫn còn.

Khi cửa sổ nguồn chỉ còn một tab, kéo tab đó lên cửa sổ tương thích hoặc chuyển qua menu để gộp hai cửa sổ. Cửa sổ nguồn đóng sau khi đích hiển thị tab. Một bản nháp hay thao tác chưa kết thúc sẽ giữ cửa sổ nguồn mở.

Bật **Split view**, rồi chọn **View → Stack panes** để đặt hai khung trên/dưới. Kéo đường phân cách để chỉnh chiều cao hai khung. Có thể dùng phím mũi tên lên/xuống khi đường phân cách có tiêu điểm. Chọn **View → Place panes side by side** để quay về bố cục ngang. Mỗi tab lưu riêng vị trí vách của từng bố cục. Khi cửa sổ quá thấp, khung thứ hai tạm thu lại và xuất hiện trở lại khi có đủ chỗ.

Chọn **View → Swap panes** để đổi chỗ hai thư mục trong cả hai bố cục. Mỗi khung mang theo chế độ xem, mục được chọn và lịch sử điều hướng. Vị trí vách và ghim tab được giữ.

Chọn **Details**, **Grid** hoặc **Columns** ở đầu khung tệp. Menu **View** có thêm **List**, **Tiles** và **Content**. Details và List đều bung thư mục tại chỗ. Khi hàng con xuất hiện, các hàng bên dưới trượt xuống theo. List dành nhiều chỗ cho tên và dùng hàng thấp hơn. Tiles đặt tên và dung lượng cạnh hình thu nhỏ, còn Content thêm ngày sửa trong một cột. Chế độ Cột mở từng cấp sang bên phải. Khi các cột vượt chiều rộng khung, vuốt ngang, Shift+cuộn hoặc kéo thanh cuộn dưới các cột để quay lại nhánh trước. Phiên native lưu đường đang duyệt trong Cột của từng tab và từng khung, kể cả mục trong ZIP. Khi mở lại, Tigr Files dừng ở cấp gần nhất còn tồn tại nếu một mục trên đường đã đổi tên hoặc bị xóa. Grid dùng hình thu nhỏ khi có và biểu tượng theo loại cho các mục còn lại. **Trang chủ** mở thư mục gốc và các vị trí ghim. Có thể thu thanh vị trí thành dải hẹp, hoặc chọn nền sáng/tối trong menu tab. Bản Web dùng giao diện dự phòng chỉ đọc.

Khi một mục tệp có tiêu điểm, dùng **↑** và **↓** để duyệt hoặc thêm **Shift** để chọn một dải. **Home**, **End**, **Page Up** và **Page Down** chuyển tới đầu, cuối hoặc cuộn theo trang trong phần đã tải. Trong Details và List, **→** bung thư mục hoặc đi vào hàng con, còn **←** thu nhánh hoặc chọn hàng cha. Trong Grid, Tiles và Content, các mũi tên di chuyển theo bố trí ô. **Enter** mở mục đang có tiêu điểm. Khi mở thư mục, tiêu điểm chuyển sang mục đầu để bạn tiếp tục duyệt bằng bàn phím.

Khi danh sách, lưới hoặc cột có tiêu điểm, gõ đầu tên để chọn và cuộn tới mục khớp. Các ký tự gõ liên tiếp trong 900 ms tạo thành một tiền tố. Tigr Files tìm trong các mục đang hiển thị hoặc đã tải của khung có tiêu điểm. **Filter by name** vẫn dùng để lọc danh sách.

Con lăn và thao tác vuốt hai ngón cuộn khung dưới con trỏ tại thời điểm phát sinh từng sự kiện. Danh sách, lưới và các cột chuyển dần tới vị trí mới. Trên Windows, các chuyển động nhỏ hơn một pixel được cộng dồn. Trên Debian X11, độ mịn của đầu vào phụ thuộc cách trình điều khiển gửi sự kiện nút cuộn.

Mỗi khung native tự tải lại danh sách thư mục đang mở khi hệ điều hành báo tệp được thêm, xóa, đổi tên hoặc chỉnh sửa. Tigr giữ danh sách cũ trong khi đọc lại đủ số mục đã tải, kể cả sau khi bấm **Load more**. Khi cập nhật xong, khung giữ vị trí cuộn dọc trong giới hạn danh sách mới và giữ những mục được chọn còn nằm trong phần đã đọc. Có thể bấm **↻** để làm mới khi ổ đĩa không gửi thông báo.

Tigr dùng lại ảnh thu nhỏ của Grid, Tiles, Content và kết quả tìm kiếm sau khi mở lại ứng dụng. Tiến trình nền mở tệp để kiểm quyền đọc, rồi đối chiếu ổ đĩa, định danh tệp, dung lượng, thời điểm ghi và thời điểm đổi metadata ở độ phân giải hệ thống tệp cung cấp. Cách này phát hiện cả sửa tại chỗ rồi phục hồi ngày sửa. Cache lưu tối đa 256 ảnh, tới khoảng 11 MiB, trong `tigr-files/thumbnails-v1` dưới `%LOCALAPPDATA%` trên Windows hoặc dưới `$XDG_CACHE_HOME` (mặc định `~/.cache`) trên Debian. Khi cache thiếu, bị hỏng, không ghi được hoặc hệ thống tệp thiếu metadata cần thiết, ảnh được tạo lại từ tệp nguồn.

`--smoke-layout OUTPUT_PREFIX` kiểm điều hướng ba cấp bằng cột Miller, giữ cột khi chuyển tab, đóng và khôi phục tab, Lưới, Trang chủ, thao tác tệp từ chế độ Cột kéo đổi thứ tự tab, tìm kiếm theo tên Unicode và sao chép qua clipboard nội bộ. Chạy trên bản sao fixture vì kiểm thử tạo một bản sao tệp.
## Tìm nhanh bằng bàn phím

Trong cửa sổ Tigr Files, nhấn **Ctrl+Space** hoặc bấm **Tìm** trên dải tab. Hộp tìm hiển thị cả ứng dụng đã đăng ký và tệp từ chỉ mục của các vị trí đang bật. Ứng dụng được lấy từ AppsFolder của Windows hoặc danh mục GIO của Debian. Dùng **Enter** để mở ứng dụng. **Hiện trong thư mục** áp dụng cho tệp và thư mục. Dùng **↑/↓** để chọn, **Enter** để vào thư mục hoặc mở tệp bằng ứng dụng mặc định, **Ctrl+Enter** để chọn và xem mục trong thư mục chứa, và **Esc** để đóng.

Trong **Home**, bật **Local drives** để tìm trong không gian làm việc, các ổ cục bộ Windows và các điểm gắn lưu trữ Debian. Trong khung hẹp, dùng **Drives and folders… → Search local drives**. Tùy chọn mặc định tắt và được lưu theo không gian làm việc. Tìm nhanh dùng cùng phạm vi. Ổ mạng ánh xạ dùng phạm vi **Include additional locations** khi được thêm thủ công.

Chỉ mục ổ cục bộ chạy trong nền, bỏ qua cây hệ thống, bộ nhớ đệm và các điểm gắn đã được lập chỉ mục riêng. Tigr ghi từng ổ thành các khối tối đa 1 MiB và đọc từng khối khi tìm. Mỗi gốc có ngân sách tối đa 600.000 mục và 32 MiB. Tổng ngân sách một lượt là 1,2 triệu mục và 256 MiB, chia cho các gốc đang dùng. Kết quả báo khi chạm giới hạn. Tigr dùng lại chỉ mục khi mở lại, làm mới theo chu kỳ năm phút khi tìm kiếm đang hoạt động và hỗ trợ **Refresh index** để quét ngay.

Khi lập chỉ mục ổ cục bộ, Tigr đọc từng tên từ bộ liệt kê của hệ điều hành. Thư mục có nhiều nhánh con được duyệt theo từng nhánh với bộ đệm giới hạn. Mỗi lần quét đóng các bộ liệt kê còn mở khi đã đọc hết, gặp lỗi hoặc chạm ngân sách.

Khi **Local drives** đang bật, mở **Index controls** trong Home để tạm dừng, tiếp tục hoặc làm mới chỉ mục. Tạm dừng hủy lượt quét đang chạy và giữ bản chỉ mục hoàn chỉnh gần nhất cho Home và Quick search. Khi tiếp tục, Tigr bắt đầu một lượt quét mới. Trạng thái tạm dừng được lưu theo không gian làm việc.

Chọn **Index controls → Excluded folders…** để nhập đường dẫn tuyệt đối của thư mục cần loại trừ. Quy tắc áp dụng cho cả cây con và riêng phạm vi **Local drives**. Khi sửa danh sách, kết quả cũ được bỏ khỏi giao diện và chỉ mục được làm mới khi lập chỉ mục đang bật. Có thể bỏ từng quy tắc trong cùng hộp thoại.

Trong **Tìm nhanh**, chọn **Ghim** để đưa mục lên đầu và hiện mục khi chưa nhập từ khóa. Chọn **Ẩn kết quả** để loại một mục khỏi các truy vấn sau. Mở **Mục đã ẩn** để hiện lại. Có thể dùng **Ctrl+P** để ghim hoặc bỏ ghim và **Ctrl+H** để ẩn hoặc hiện lại. Trong cùng không gian làm việc, các kết quả khớp được ưu tiên theo thứ tự ghim rồi số lần mở qua Tìm nhanh.

Chọn **Sao chép đường dẫn** hoặc nhấn **Ctrl+Shift+C** để đưa đường dẫn tệp hay thư mục vào clipboard dưới dạng văn bản. Trong danh sách tệp, thao tác hỗ trợ nhiều mục và đặt mỗi đường dẫn trên một dòng. Hộp **Thuộc tính** cũng có nút **Sao chép đường dẫn** và vùng cuộn để đọc đường dẫn dài. **Ctrl+C** trong danh sách vẫn dùng định dạng chuyển tệp của hệ điều hành.

Trên Windows, nút **Windows Properties…** trong hộp **Thuộc tính** mở các trang do Windows Shell cung cấp cho tệp hoặc thư mục đang chọn.

Trong menu **Actions**, chọn **Windows Shell menu…** để mở các lệnh Windows đã đăng ký cho mục đang chọn. Tigr tải lại danh sách sau khi chạy lệnh. Các thao tác trong menu này do Windows hoặc tiện ích Shell xử lý.

Chọn **Manage Shell pins…** để ghim tối đa bốn lệnh vào **Actions** cho mỗi không gian làm việc. Windows hoặc tiện ích Shell phải cung cấp tên lệnh chuẩn để Tigr lưu và đối chiếu. Khi lệnh đã ghim không còn khả dụng cho mục đang chọn, Tigr báo lỗi và bạn vẫn có thể bỏ ghim.

Khi liệt kê thư mục, Tigr Files lấy dung lượng tệp từ metadata hệ thống. Trên Windows, tệp thông thường được liệt kê mà không cần mở từng tệp. Trong **Settings → File browsing**, đặt **Folder information bar** ở đầu hoặc cuối khung tệp. Thanh hiện số mục đã tải, trạng thái bộ lọc và tổng dung lượng thư mục khi có số đo. Khung đủ rộng có nút Cut, Copy, Paste, Rename và Trash. Mỗi khung trong bố cục hai khung có thông tin và lệnh riêng.

Chọn **Assign or remove tags…** trong menu tệp để tạo thẻ màu hoặc cập nhật các mục đang chọn. **File tags** trong thanh bên mở danh sách thẻ. Chọn một mục trong bảng thẻ để hiện nó trong thư mục chứa. Dùng **Open in this pane**, **Open tag in new tab** hoặc **Open in other pane** để duyệt cả bộ sưu tập. Nhập `tag:tên` trong thanh địa chỉ để mở bộ sưu tập trong khung có tiêu điểm. Tab thẻ được khôi phục cùng phiên làm việc. Kéo tệp hoặc thư mục lên tên thẻ ở thanh bên, tab thẻ hoặc nền bộ sưu tập để thêm chúng vào thẻ. Chỉ các mục trong cùng không gian làm việc mới được gắn thẻ qua thao tác kéo thả. Dấu màu xuất hiện cạnh tên trong Details, List, Grid, Tiles, Content và Columns. Thẻ được lưu riêng theo không gian làm việc. Khi Tigr đổi tên hoặc di chuyển mục trong cùng ổ, thẻ đi theo đường dẫn mới. Nếu đường dẫn cũ đã bị thay bằng mục khác, Tigr báo mục gốc không còn truy cập được. Người dùng có thể gỡ tham chiếu trong bảng thẻ.

Bật **Calculate folder sizes** trong menu **Sort** để đo dung lượng các thư mục đang thấy. Tigr lưu kết quả gần đây theo không gian làm việc. Kết quả quá 30 giây có dấu `~` trong lúc đo lại ở nền. Nút làm mới yêu cầu đo lại ngay. Kết quả lưu hết hạn sau bảy ngày.

Để mở thẳng hộp tìm khi khởi động, dùng `tigr-files --launcher PATH` với đường dẫn đến thư mục gốc. Bật tổ hợp toàn hệ thống từ menu tab, hoặc khởi động bằng `tigr-files --global-shortcut PATH` để đăng ký tổ hợp đã lưu. Mặc định là **Ctrl+Space**. Cửa sổ Tigr đang chạy sẽ nhận phím khi bạn làm việc trong ứng dụng khác. Tùy chọn áp dụng đến khi tắt trong menu hoặc thoát. Trên Debian, đăng ký trực tiếp dùng X11. Trong phiên Wayland, có thể gán lệnh `tigr-files --launcher PATH` trong cài đặt phím tắt của desktop.

## Ngôn ngữ

Tigr Files mặc định tiếng Anh. Trong bản native, đổi ở **Settings → Appearance → Language**. Bản web đổi qua bộ chọn **Language** và dùng chung lựa chọn đã lưu của bản native. Tên tệp và đường dẫn giữ nguyên theo hệ thống.

## Cài đặt

Mở **Cài đặt** trong menu trên dải tab. Mục **Giao diện** đổi nền sáng hoặc tối, ẩn hiện khung xem trước và đưa các vách ngăn về kích thước mặc định. Mục **Duyệt tệp** đặt mật độ hàng và cỡ biểu tượng chung, cùng chế độ xem và số khung cho tab mới. Trong **Sắp xếp**, chọn **Theo cài đặt chung** để một thư mục dùng lại mặc định của không gian làm việc.

Mục **Phím tắt** chọn **Ctrl+Space**, **Ctrl+K** hoặc **Tắt** cho Tìm nhanh trong cửa sổ. Chọn **Đổi tổ hợp toàn hệ thống**, nhập phím chính và chọn phím bổ trợ, hoặc dùng **Nhận phím bấm**. Có thể chọn Ctrl hoặc Alt cùng một chữ, số, Space hoặc F1–F12 và thêm Shift. Tổ hợp được lưu theo không gian làm việc. **Bật phím tắt toàn hệ thống** áp dụng cho phiên chạy hiện tại. Nếu tổ hợp mới đang bận, ứng dụng giữ tổ hợp đang hoạt động.

Vào **Settings → Shortcuts → Command shortcuts…** để gán phím cho 18 lệnh trong cửa sổ. Chọn lệnh, nhập tổ hợp như **Ctrl+J** hoặc **F2**, rồi chọn **Save shortcut**. Có thể tắt hoặc đặt lại từng phím. Các phím được lưu theo không gian làm việc, hiện trong menu tệp khi áp dụng và được kiểm tra trùng với lệnh khác hoặc với Tìm nhanh.

## Cách hiển thị theo thư mục

Trong menu **Sắp xếp**, chọn một trong năm cỡ hàng cho Details, List và Columns. Hàng Details và Columns cao 24, 28, 30, 40 hoặc 48 px. Hàng List cao 20, 22, 24, 32 hoặc 40 px. Chữ và biểu tượng đổi cỡ theo hàng. Giữ **Ctrl** và cuộn trong khung tệp để đổi cỡ hàng hoặc chọn một trong bốn cỡ biểu tượng từ **Small icons** tới **Extra large icons**. Cỡ biểu tượng cũng điều chỉnh Tiles và Content. Tigr Files lưu cỡ theo thư mục. Nút mũi tên vẫn mở cây thư mục tại chỗ.

Trong **View**, bật hoặc tắt **File name extensions** cho thư mục đang mở. Thay đổi này áp dụng cho tên hiển thị trong khung đang duyệt, còn đường dẫn, tìm kiếm, bản xem trước và thao tác sửa tên dùng tên đầy đủ. Trong **Details**, dùng cùng menu để chọn các cột **Size**, **Date modified** và **Type**. Kéo tiêu đề cột thông tin để đổi thứ tự, hoặc kéo vạch phân cách để đổi chiều rộng. Cũng có thể đưa tiêu điểm tới tiêu đề hoặc vạch phân cách rồi dùng phím mũi tên trái và phải. Cột **Name** luôn ở đầu để giữ cây thư mục. Các cột thông tin tự thu bớt khi khung hẹp và hiện lại khi đủ chỗ. Chọn **Fit columns to visible items** để lấy kích thước theo các hàng đang thấy. **Reset columns and file names** đưa thư mục hiện tại về cách hiển thị ban đầu.

Chọn **Settings → Row density** cho mặc định chung, hoặc chọn **Extra compact** trong menu **Sort** của thư mục hiện tại. **Ctrl** + lăn chuột đổi mật độ và giữ vùng tệp đang xem. **Extra compact** dùng hàng 20 px ở Details và Columns, 18 px ở List. Bật **View → Alternating row backgrounds** để tô nền xen kẽ cho Details và List của thư mục đó.

Trên Debian X11, Tigr giữ lại bộ đệm ảnh và vẽ lại những vùng thay đổi. Trên Windows, Tigr dùng timer chính xác hơn trong lúc chạy hoạt ảnh để giữ khoảng cách giữa các khung ổn định. Khi kiểm thử, đặt `TIGR_FILES_FRAME_TRACE` thành đường dẫn CSV để ghi thời gian chuẩn bị, hiển thị và khoảng cách khung hình. Luồng `TIGR_TEST_ANIMATION_TRACE=1` kiểm cuộn, bung thư mục và đổi tab. Đặt thêm `TIGR_TEST_ANIMATION_INDEX=1` để kiểm khi chỉ mục chạy nền.

Trong **Columns**, dung lượng và ngày sửa xuất hiện cạnh tên khi đủ chỗ. Khi khung hẹp, Tigr Files dành chỗ cho tên và nút mở thư mục trước. **View → Size column** và **View → Date modified column** áp dụng cho cả Columns và Details của thư mục đang mở. Bật **Settings → File browsing → Calculate folder sizes** để tính dung lượng thư mục ở tiến trình nền và dùng lại kết quả đã lưu.

Mở **This PC** ở thanh bên trái để xem thanh dung lượng của từng ổ. Phần tô màu biểu thị dung lượng đã dùng và chuyển đỏ khi còn dưới 10% trống. Dòng dưới thanh cho biết dung lượng còn trống. Di chuột lên ổ để xem số đã dùng, còn trống và tổng dung lượng. Tigr chỉ hỏi dung lượng của các ổ đang hiện và làm mới ở tiến trình nền.

Trong **Split view**, bấm đường dẫn ngay trên khung muốn điều hướng. Nút cạnh đường dẫn mở menu về thư mục gốc, thư mục cha, vị trí đã ghim và thư mục vừa mở. Chọn **Drives and folders…** để chọn ổ hoặc nhập một thư mục. Vị trí trong cùng không gian làm việc mở ở khung đang thao tác. Đường dẫn tuyệt đối ngoài không gian làm việc mở trong cửa sổ mới và giữ nguyên cả hai khung cũ.

Trong **Settings → Appearance**, chọn **Light**, **Dark** hoặc **System**. Mục **Motion** cũng có lựa chọn theo hệ thống hoặc ghi đè cho workspace. **Reduced motion** đưa danh sách thẳng đến vị trí cuộn đích và hiện các mục con ngay khi bung cây. Windows dùng thiết lập của hệ điều hành. Debian đọc XDG Settings Portal và dùng GSettings GNOME khi portal thiếu thiết lập.

Menu **Sort** cũng có **Hiện mục ẩn** và **Tính kích thước thư mục**. Details, Grid, Tiles và Content tính kích thước logic của thư mục hiển thị trong tiến trình nền, dùng lại kết quả trong 30 giây. Nút làm mới và các thao tác thay đổi tệp trong Tigr xóa cache. Phép tính bỏ qua liên kết và điểm gắn ổ bên trong thư mục, giới hạn 25.000 mục mỗi phép đo.

Trong hộp thoại **Sao chép** hoặc **Di chuyển**, chọn **Tiêu chuẩn** để tính tổng dung lượng trước, hoặc **Ưu tiên tốc độ** để bắt đầu sao chép cây ngay và dùng đường sao chép của hệ điều hành khi phù hợp. Di chuyển qua ổ vẫn kiểm tra nguồn trước khi xóa. Vào **Settings → Transfers** để lưu chế độ mặc định theo từng không gian làm việc. Dán và kéo thả dùng mặc định này, còn lựa chọn trong hộp thoại chỉ áp dụng cho tác vụ đang mở. Khi có đủ mẫu tiến độ, hộp thoại hiển thị tốc độ truyền. Nếu biết tổng dung lượng, hộp thoại cũng ước tính thời gian còn lại của mục hiện tại.

Chọn **Continue in background** để tiếp tục duyệt tệp. Có thể thêm lô bằng dán, kéo thả hoặc **Copy to…** và **Move to…**. **Transfer queue** ở chân danh sách mở lại lô đang chạy hoặc bỏ từng lô đang chờ. Các lô chạy theo thứ tự thêm. Nếu lô hiện tại gặp lỗi hoặc tên trùng cần quyết định, các lô sau chờ đến khi lô đó kết thúc. Hàng đợi giữ tối đa 24 lô chờ trong cửa sổ hiện tại. Khi đóng cửa sổ, tác vụ đang ghi hoàn tất mục hiện tại và những lô chờ chưa chạy được bỏ.

## Sắp xếp và nhóm

Trong khung duyệt, chọn **Sắp xếp** để đổi thứ tự theo tên, dung lượng, ngày sửa hoặc phần mở rộng. Có thể đảo chiều sắp xếp. Các thư mục và ZIP bung tại chỗ vẫn đứng trước tệp thông thường khi sắp xếp.

Chọn **Theo ngày sửa** để xem các nhóm **Hôm nay**, **Hôm qua** và các khoảng ngày cũ hơn theo múi giờ hệ thống. Chọn **Theo loại** để nhóm thư mục, tệp nén, tệp và mục đặc biệt. Hai cách nhóm dùng Details và List, giữ các nhánh con dưới mục cha. Trong **View**, bật **Item check boxes** để chọn từng mục hoặc chọn cả nhóm. Ô nhóm phản ánh trạng thái chọn một phần. Ô nhóm áp dụng cho mục cấp đầu đã tải và khớp bộ lọc đang dùng. Có thể chọn riêng từng mục con trong nhánh đang bung. Tigr Files lưu các tùy chọn này theo thư mục.

## Khôi phục phiên

Khi đóng cửa sổ native, Tigr Files lưu tab đang mở, tab đang dùng, kiểu xem, vị trí ghim và thư mục gần đây theo từng thư mục gốc. **Hai khung** nhớ vị trí và độ rộng riêng ở từng tab. Nền sáng/tối và độ rộng thanh bên, khung xem trước cũng được lưu. Nếu thư mục của một tab đã bị xóa hoặc đổi tên khi ứng dụng đóng, tab mở tại thư mục cha gần nhất còn tồn tại.

Dữ liệu phiên nằm trong bộ nhớ cục bộ của tài khoản, ở %LOCALAPPDATA% trên Windows và XDG_STATE_HOME (mặc định ~/.local/state) trên Debian, dưới tigr-files/workspaces. Tigr Files lưu phiên khi cửa sổ đóng bình thường.

## Tìm kiếm và clipboard nội bộ

Từ **Trang chủ**, nhập một phần tên tệp hoặc thư mục. Tiến trình nền lập chỉ mục tên và dùng lại chỉ mục khi bạn đổi truy vấn. Tigr giữ một bản chỉ mục trong dữ liệu cục bộ của mỗi không gian làm việc. Khi mở lại cùng phạm vi tìm kiếm, Tigr kiểm tra từng kết quả từ bản đã lưu trong lúc quét lại ở nền. Tệp mới xuất hiện sau khi lượt quét hoàn tất. Tên trùng khớp hoàn toàn và tên bắt đầu bằng cụm tìm xuất hiện trước. Bấm kết quả trong thư mục gốc để xem trước hoặc bấm đúp để mở thư mục chứa.

Trang chủ và Tìm nhanh dùng chung mười truy vấn gần nhất cho mỗi không gian làm việc. Nhấn **Enter** trong ô Trang chủ, chọn một kết quả, hoặc mở một kết quả Tìm nhanh để lưu truy vấn. Khi nhập, các truy vấn khớp xuất hiện dưới ô. Bấm nút mũi tên khi ô trống để xem lịch sử. Các truy vấn được khôi phục khi mở lại không gian làm việc.

Trong **Trang chủ** và phần tệp của **Tìm nhanh**, dùng `report, invoice` hoặc `report | invoice` để tìm tên chứa một trong các cụm. Mẫu `IMG_????.jpg` và `*.pdf` khớp toàn bộ tên, với `?` thay một ký tự Unicode và `*` thay một chuỗi ký tự. Dùng `re:` hoặc `regex:` trước mẫu regex, ví dụ `re:^(report|invoice)-[0-9]+\.pdf$`. Regex mặc định bỏ qua hoa thường. Dùng `literal:Budget, revised` khi dấu phẩy là một phần của tên.

Mở **Vị trí trên máy** để nhập đường dẫn tuyệt đối, chọn lối tắt hệ thống hoặc thêm tối đa bốn thư mục vào tìm kiếm. Windows gợi ý thư mục người dùng và các ổ có ký tự. Debian gợi ý thư mục người dùng, gốc hệ thống và các điểm gắn ổ lưu trữ đang hiện diện. Nhấn **Cập nhật ổ đĩa** nếu vừa gắn hoặc tháo ổ. Dùng **Gồm vị trí đã thêm** trên Trang chủ để bật hoặc tắt tìm kiếm mở rộng. Các vị trí thêm và lựa chọn phạm vi được lưu theo từng thư mục gốc.

Kết quả từ vị trí bổ sung hiển thị đường dẫn đầy đủ và ảnh thu nhỏ khi có. Bấm tên kết quả để xem trước trong Trang chủ. Bản xem trước ngoài thư mục gốc dùng chế độ chỉ đọc. Bấm mũi tên hoặc bấm đúp kết quả để mở thư mục chứa và chọn sẵn tệp. Tigr Files lưu phiên trước khi chuyển không gian làm việc và khôi phục các tab khi bạn quay lại. Bạn cũng có thể mở trực tiếp một thư mục bằng nút **Mở vị trí**.

Chỉ mục cập nhật sau thao tác trong ứng dụng và khi hệ điều hành báo tệp hoặc thư mục được tạo, đổi tên hay xóa trong phạm vi tìm kiếm. Tigr gom thay đổi gần nhau và giữ kết quả hiện tại trong lúc lập chỉ mục mới. Có lượt quét dự phòng khoảng 30 giây khi Trang chủ hoặc hộp Tìm nhanh đang mở. Dùng **Cập nhật chỉ mục** để quét lại ngay.

Chỉ mục dùng thư mục tạm theo phiên và được dọn khi đóng bình thường. Phạm vi không gian làm việc và các vị trí thêm thủ công dùng tối đa 120.000 mục và 16 MiB, chia đều cho các thư mục gốc đang bật. Mỗi gốc được duyệt tối đa 32 cấp. Debian đăng ký tối đa 4.096 lượt theo dõi thư mục cho mỗi lượt lập chỉ mục phạm vi này. Mỗi truy vấn hiển thị tối đa 250 tệp hoặc thư mục, với mỗi đường dẫn vật lý xuất hiện một lần.

Chọn một mục rồi dùng Ctrl+C để sao chép hoặc Ctrl+X để cắt. Chuyển đến thư mục đích và nhấn Ctrl+V. Clipboard này dùng trong Tigr Files. Khi tên bị trùng, hộp thoại cho phép giữ cả hai hoặc bỏ qua.

## Sao chép, di chuyển, đổi tên và ZIP

Chọn các mục rồi dùng **New folder with selection…** trong menu chuột phải để tạo thư mục trong khung hiện tại và đưa các mục vào đó. Khi tên thư mục đã có, **Keep both** tạo tên có hậu tố và chuyển vào thư mục mới. **Skip** bỏ qua thao tác tạo và di chuyển. Tigr ghi lần tạo thư mục và từng lần di chuyển vào lịch sử. Có thể hoàn tác từng lần di chuyển khi mục vẫn khớp với bản ghi.

Chọn một hàng rồi mở **Thao tác** hoặc bấm chuột phải. Chọn **Sao chép đến…**, **Di chuyển đến…**, **Đổi tên…**, **Nén ZIP…** hoặc **Giải nén ZIP…**. Với hai khung đang mở, thao tác sao chép hoặc di chuyển đề xuất thư mục ở khung còn lại. Chọn **Tạo thư mục…** hoặc nhấn Ctrl+Shift+N để tạo bên trong vị trí đang duyệt.

Chọn thư mục đích trong hộp thoại hoặc nhập đường dẫn tuyệt đối để chọn một ổ đĩa khác. Khi trùng tên, chọn **Giữ cả hai** để thêm `(2)`, `(3)` trước phần mở rộng, hoặc **Bỏ qua** để giữ nguyên cả hai vị trí. Nén tạo một ZIP từ cả vùng chọn. Đặt tên tệp ZIP trong hộp thoại và theo dõi số mục cùng số byte nguồn đã nén. Nếu hai mục ở các thư mục khác nhau có chung tên, các mục trong ZIP được thêm hậu tố để giữ đủ nội dung. Giải nén tạo một thư mục cùng tên với mỗi ZIP. Các thao tác chạy trong một tiến trình riêng để cửa sổ vẫn phản hồi.

Trong lô nhiều mục, bật **Apply to remaining name conflicts in this batch** để dùng lựa chọn **Keep both** hoặc **Skip** cho các tên trùng còn lại. Mục có tên đích còn trống tiếp tục chạy. Lô mới sẽ hỏi lại nếu gặp xung đột.

## Chọn nhiều mục và chạy theo lô

Khi sao chép hoặc di chuyển qua hai ổ, hộp thoại hiện số byte dữ liệu đã ghi và tổng dung lượng mục đang xử lý. Di chuyển trong cùng ổ dùng thao tác đổi tên của hệ thống. Windows giữ cách sao chép thuộc tính và luồng dữ liệu của hệ thống. [CopyFileExW](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-copyfileexw)

Giữ **Ctrl** khi bấm để thêm hoặc bỏ từng mục. Giữ **Shift** khi bấm để chọn một dải theo thứ tự hiển thị. Đặt tiêu điểm vào một mục rồi nhấn **Ctrl+A** để chọn tất cả mục đã tải khớp bộ lọc. Trong chế độ Cột, Shift và Ctrl+A áp dụng trong cột đang có tiêu điểm. Dùng **Sao chép đến…**, **Di chuyển đến…** hoặc Ctrl+C/X/V để đưa những mục đã chọn vào cùng một tác vụ. Nếu chọn một thư mục và cả tệp bên trong, thao tác xử lý cả thư mục một lần.

Hộp thoại hiển thị số thứ tự mục đang xử lý. Tên bị trùng có thể giữ cả hai, bỏ qua hoặc dừng lô. Nút **Dừng sau mục này** để mục đang chạy kết thúc trước khi dừng. Những mục được xử lý thành công vẫn nằm tại đích. Khi chọn nhiều ZIP, lệnh **Giải nén ZIP…** đưa từng tệp vào cùng hàng đợi, nên có thể tiếp tục sau một ZIP lỗi. Trong lúc nén hoặc giải nén, **Hủy tác vụ ZIP** dừng mục đang chạy, dọn kết quả tạm và dừng các mục còn lại trong lô. Mục đã đến bước xuất bản sẽ hoàn tất. Giải nén báo byte đã xử lý và tổng byte đầu ra. Lệnh đổi tên xử lý từng mục.

Trên Windows, Tigr giữ luồng `Zone.Identifier` của ZIP trên từng tệp được giải nén. Nếu đích không ghi được dấu này, Tigr báo lỗi trước khi đưa thư mục kết quả ra đích. [Luồng dữ liệu trên Windows](https://learn.microsoft.com/en-us/windows/win32/fileio/file-streams) · [Thông tin vùng nguồn trên Windows](https://learn.microsoft.com/en-us/previous-versions/windows/internet-explorer/ie-developer/platform-apis/ms537029%28v%3Dvs.85%29)

ZIP mới tạo cũng giữ dấu nguồn của các tệp đầu vào. Khi các dấu giống nhau, Tigr giữ nguyên nội dung dấu. Khi các dấu khác nhau, ZIP nhận vùng Internet hoặc Restricted và bỏ URL riêng của từng tệp khỏi dấu tổng hợp. Vùng Restricted được dùng nếu có nguồn thuộc vùng này hoặc có dấu không đọc được vùng hợp lệ. [Các vùng bảo mật Windows](https://learn.microsoft.com/en-us/deployedge/per-site-configuration-by-policy)

## Mở bằng ứng dụng hệ thống và xem thuộc tính

Chọn một mục vật lý rồi mở menu **Thao tác**. **Mở** dùng ứng dụng mặc định của Windows hoặc Debian. Bấm đúp tệp thường trong các chế độ xem để mở. Bấm đúp thư mục vẫn điều hướng trong Tigr Files.

**Mở bằng…** gọi hộp thoại hệ thống trên Windows. Trên Debian, Tigr Files liệt kê các ứng dụng mà GIO đăng ký cho loại tệp và dùng lựa chọn đó cho lần mở hiện tại.

### Kéo thả tệp

Bật **Hai khung** để kéo tệp hoặc thư mục từ một khung sang khung kia. Bạn cũng có thể thả vào thư mục đang hiển thị, tab khác trong cùng không gian làm việc hoặc vị trí đã ghim. Vùng đích có viền màu và nhãn dưới con trỏ cho biết thao tác sẽ thực hiện. Kéo một mục đã chọn để mang theo cả nhóm.

Windows nhận tệp và thư mục kéo từ Explorer qua OLE. Debian nhận danh sách tệp cục bộ qua Xdnd trên X11. Thả vào khung hoặc thư mục đích để sao chép. Trường hợp trùng tên dùng hộp thoại **Giữ cả hai** hoặc **Bỏ qua**.

Để gửi tệp hoặc thư mục sang ứng dụng khác, kéo mục qua mép cửa sổ rồi thả vào ứng dụng nhận. Tigr Files chỉ cung cấp thao tác **sao chép** qua OLE trên Windows và Xdnd trên Debian X11. Ứng dụng nhận xử lý thao tác tại đích.

Khi kéo trong cùng cửa sổ, thả để **di chuyển**, giữ **Ctrl** để **sao chép**, hoặc nhấn **Esc** để hủy. Nếu đích đã có tên trùng, dùng **Giữ cả hai** hoặc **Bỏ qua** trong hộp thoại thao tác. Các thao tác thành công dùng cùng lịch sử và điều kiện hoàn tác với lệnh sao chép hoặc di chuyển từ menu.

### Máy tính này

Bung **This PC** ở thanh bên để mở các thư mục chuẩn, ổ đĩa đã gắn và thiết bị di động theo tên. Windows dùng đường dẫn thư mục do Shell cấu hình và hiển thị nhãn của ổ cố định khi có. Debian dùng cấu hình XDG và bảng điểm gắn ổ hiện hành. Danh sách cập nhật khi cắm, tháo hoặc đổi điểm gắn ổ, đồng thời giữ các nhánh của ổ còn truy cập được. Nút **↻** làm mới danh sách thủ công. Nhóm **Network** và **Linux** ngang cấp với **This PC**. Bung **Network** để xem điểm gắn mạng hoặc mở **Browse network…**. Bung **Linux** rồi chọn **ext4 images and devices…** để mở công cụ ext4 trên Windows hoặc Debian.

Bấm mũi tên cạnh từng vị trí để bung thư mục con ngay trong thanh bên. Bấm tên để mở thư mục, hoặc **Ctrl+bấm** để mở tab mới nếu thư mục nằm trong không gian hiện tại. Cây chỉ đọc nhánh đã bung, dùng lại các trang đã tải nếu dấu phiên bản thư mục còn khớp, và áp dụng tùy chọn **Show hidden items**. Dùng **Load more** khi một nhánh có nhiều thư mục con.

Mở **Network** để tìm máy chủ SMB từ phiên desktop hoặc nhập tên máy chủ hay địa chỉ IPv4. Chọn máy chủ để xem tài nguyên chia sẻ dạng thư mục, rồi chọn thư mục để duyệt trong Tigr Files. Nếu đã biết địa chỉ, bạn có thể mở trực tiếp bằng đường dẫn UNC trên Windows hoặc URL `smb://` trên Debian. Windows dùng Windows Shell để phát hiện máy và có thể dùng lại phiên SMB hiện có. Bật **Sign in through Windows** rồi chọn xem các chia sẻ hoặc mở một UNC đã biết. Hộp thoại Windows nhận tên tài khoản và mật khẩu cho kết nối tạm, không gán ký tự ổ. Nếu phiên Windows đang dùng tài khoản khác cho cùng máy chủ, Tigr Files báo xung đột và giữ kết nối đang có. Debian dùng GIO, cùng các gói `gvfs-backends` và `gvfs-fuse` để hiện điểm gắn cho Tigr Files. Bật **Sign in to SMB** trên Debian khi máy chủ yêu cầu tài khoản. Tigr Files chỉ dùng thông tin đăng nhập cho máy chủ đang chọn trong hộp thoại, rồi xóa các trường khi đóng hộp thoại hoặc chuyển máy chủ.

### Thiết bị di động

Chọn tên thiết bị trong **This PC** để mở trực tiếp. **Portable devices** trong **This PC** và menu tab mở danh sách thiết bị và cho phép quét lại. Mở khóa điện thoại và bật **File transfer** trước khi chọn thiết bị. Trên Windows, Tigr Files dùng Windows Portable Devices để duyệt bộ nhớ và lưu bản sao từng tệp vào một thư mục trên máy tính. **Save this folder…** sao chép thư mục đang mở và các mục con, tối đa 10.000 mục và 64 cấp. Tigr Files kiểm tra dung lượng từng tệp và danh sách trên thiết bị trước khi đưa bản sao vào đích. Trong bộ nhớ hoặc thư mục thiết bị, **Copy a file or folder…** nhận đường dẫn tuyệt đối tới tệp hoặc thư mục trên máy tính. Tigr Files chụp bản sao tạm của cây nguồn, rồi đọc lại từng tệp từ thiết bị để đối chiếu nội dung. **New folder…** tạo thư mục ngay tại vị trí đang mở. **Keep both** thêm hậu tố số khi tên tệp hoặc thư mục đã có. Trên Debian, Tigr Files mở bộ nhớ MTP qua phiên GVfs và chuyển tới điểm gắn FUSE để duyệt bằng giao diện tệp thông thường. Trên Debian, dùng **Copy to…** để sao chép tệp hoặc thư mục từ MTP về máy. Tigr Files tải dữ liệu qua GIO và đối chiếu dung lượng. Dùng thao tác **Copy** để chép tệp và cây thư mục từ máy tính lên MTP và **New folder…** để tạo thư mục. Tigr Files dùng GIO để tránh ghi đè và đọc lại bản sao lên thiết bị để so từng byte. Nếu bị gián đoạn khi chép cây thư mục, phần đã chép vẫn nằm trong thư mục đích và nguồn được giữ nguyên. Dùng **Move to…** để chuyển tệp hoặc thư mục trong cùng một bộ nhớ MTP khi thiết bị hỗ trợ lệnh di chuyển. Tigr giữ nguyên tên và báo xung đột nếu đích đã có mục trùng tên. Dùng **Rename…** để đổi tên tệp hoặc thư mục khi thiết bị hỗ trợ. Tigr kiểm tra tên trước khi gửi lệnh, hỗ trợ **Keep both** và đọc lại danh sách để xác minh. Thiết bị có thể thay tên yêu cầu hoặc nhận thay đổi tên đồng thời từ ứng dụng khác. Khi không xác minh được kết quả, Tigr báo kiểm tra lại danh sách. Chuyển sang bộ nhớ khác hoặc giữa điện thoại và máy tính, và hoàn tác thay đổi MTP chưa được hỗ trợ. Luồng Debian cần các gói `gvfs-backends` và `gvfs-fuse`.

### Xem PDF

Chọn một PDF trong danh sách, lưới, kết quả tìm kiếm hoặc bên trong ZIP để xem ở khung bên phải. Dùng hai mũi tên cạnh số trang để chuyển trang. Nhấn **+**, **−** hoặc dùng **Ctrl+cuộn** để đổi mức phóng đến 300%. Kéo trang để xem phần ngoài khung. Chọn **Vừa trang** để trở về mức vừa khung. Lưới và kết quả tìm kiếm dùng trang đầu làm ảnh thu nhỏ. Tệp có mật khẩu hiện thông báo khóa và có thể mở qua ứng dụng đọc PDF của hệ điều hành.

Bản xem trước nhận PDF tối đa 8 MiB và vẽ trang vừa khung ở độ phân giải tối đa 512 px mỗi cạnh và tăng dần đến 1.280 px khi phóng. PDFium chạy trong tiến trình xem trước với bản dựng tắt V8 và XFA. Hai gói chứa thư viện và thông báo giấy phép tương ứng. [Bản dựng PDFium](https://github.com/bblanchon/pdfium-binaries/releases/tag/chromium%2F8206)

### Clipboard tệp

Dùng **Ctrl+C**, **Ctrl+X** và **Ctrl+V** hoặc menu **Thao tác** để chuyển tệp giữa Tigr Files và các ứng dụng quản lý tệp. Clipboard Windows dùng danh sách tệp Unicode và cờ sao chép/di chuyển của Shell. Trên Debian X11, clipboard dùng danh sách URI tệp cục bộ và định dạng hành động của GNOME/KDE. Giữ cửa sổ Tigr mở cho đến khi ứng dụng đích đọc xong clipboard trên X11.

Dán dùng hàng đợi thao tác tệp hiện có, gồm xử lý từng mục trùng tên. Mỗi lượt nhận hoặc gửi tối đa 256 mục trong một gói đường dẫn có giới hạn. Clipboard tệp dùng đường dẫn tệp hoặc thư mục thật. Di chuyển vào những hệ thống tệp không hỗ trợ đổi tên an toàn có thể bị từ chối. Khi đang gõ trong ô tìm kiếm, lọc hoặc địa chỉ, các phím tắt vẫn dùng cho văn bản.

### Thùng rác

Chọn một hoặc nhiều mục, mở **Thao tác → Chuyển vào Thùng rác…** hoặc nhấn **Delete** khi đang ở danh sách tệp, rồi xác nhận. Mỗi mục chuyển thành công được ghi vào **Lịch sử thao tác**. Nếu có lỗi giữa lô, bạn có thể thử lại mục đó, tiếp tục với mục sau hoặc dừng.

Chọn **Mở Thùng rác** trong menu tab, hoặc **Khôi phục trong Thùng rác…** ở lịch sử, để mở giao diện khôi phục của hệ điều hành. Windows dùng Recycle Bin. Debian dùng Thùng rác tương thích freedesktop qua GIO và cần trình quản lý tệp có hỗ trợ URI để mở. Nếu hệ điều hành từ chối chuyển một mục vào Thùng rác, tác vụ báo lỗi và giữ mục tại nguồn.

Chọn **Duyệt Thùng rác** trong menu tab để xem đường dẫn gốc, ngày xóa và khôi phục từng mục ngay trong Tigr. Khi đã có một mục tại tên gốc, Tigr báo trùng tên. Dùng **Làm mới** để cập nhật danh sách sau khi thay đổi Thùng rác ở nơi khác.


**Thuộc tính…** hoặc **Alt+Enter** hiển thị tên, đường dẫn, loại, dung lượng tệp và ngày sửa. Hộp thoại còn hiển thị thuộc tính chỉ đọc trên Windows hoặc các bit quyền Unix trên Debian.

## Lịch sử thao tác và hoàn tác

Mở **Lịch sử thao tác** từ menu ở đầu cửa sổ hoặc nhấn Ctrl+H. Lịch sử ghi từng mục đã xử lý xong hoặc xử lý một phần và được lưu riêng theo thư mục gốc. Chọn **Hoàn tác mục này** ở một mục đủ điều kiện, hoặc nhấn Ctrl+Z để hoàn tác mục đủ điều kiện gần nhất.

Với di chuyển hoặc đổi tên, Tigr trả mục về tên và vị trí cũ bên trong thư mục gốc. Khi hoàn tác di chuyển qua hai ổ, Tigr kiểm tra bản sao khôi phục trước khi dọn mục ở ổ đích. Với sao chép, tạo thư mục, nén hoặc giải nén ZIP bên trong thư mục gốc, hộp thoại yêu cầu xác nhận trước khi xóa vĩnh viễn kết quả đã tạo. Tigr kiểm tra định danh, cây thư mục và SHA-256 của dữ liệu trước khi hoàn tác. Tên gốc đã được dùng hoặc kết quả bị sửa sẽ làm thao tác dừng. Giới hạn kiểm tra là 2.048 mục, 32 cấp con và 32 MiB dữ liệu.

## Ảnh phân vùng ext4

Mở **Ảnh phân vùng ext4** từ menu tab hoặc chọn **Duyệt ảnh ext4** ở khung xem trước của tệp `.img` hay `.ext4`. Dùng ảnh phân vùng ext4 hoặc ảnh toàn ổ ngoại tuyến có GPT hoặc các phân vùng chính MBR. Với GPT, Tigr nhận sector 512 hoặc 4096 byte và kiểm CRC của cả bản chính lẫn bản dự phòng. Nếu có nhiều phân vùng ext4, chọn đúng phân vùng trước khi mở. Trình trợ giúp giới hạn I/O trong khoảng byte của phân vùng được chọn. Trình duyệt ảnh chạy trên Windows và Debian. Một ảnh mới mở ở chế độ chỉ đọc. Chọn tệp và bấm **Xem trước tệp ext4** để xem ảnh, PDF hoặc văn bản, hoặc phát âm thanh và video với libmpv. Tigr đọc một bản sao tạm đã đối chiếu, tối đa 256 MiB, và dọn bản sao sau khi đóng cửa sổ xem trước. Bật **Cho phép ghi vào ảnh** để tạo thư mục, đổi tên, nhập tệp hoặc **Sửa văn bản ext4**. Trình sửa hỗ trợ UTF-8 tối đa 64 KiB, giữ BOM và kiểu xuống dòng. Tigr kiểm tra lại tệp trước khi ghi qua journal của ext4 và giữ bản nháp nếu phát hiện xung đột. Nhập và xuất kiểm dữ liệu sau khi sao chép và từ chối tên đích đã có. Chọn một thư mục và bấm **Export ext4 folder** để xuất cả cây vào đường dẫn tuyệt đối mới. Tigr giới hạn 10.000 mục và 64 cấp, kiểm từng tệp trước khi đặt cây vào đích, và từ chối liên kết hoặc tên không thể tạo an toàn. Để nhập cả cây, bật **Allow writing to image**, điền đường dẫn thư mục nguồn rồi bấm **Import folder into image**. Ảnh phải có journal. Tigr Files kiểm từng tệp, dùng thư mục tạm trong ảnh và chỉ đổi sang tên đích khi cả cây đã được ghi.

Để di chuyển tệp hoặc thư mục trong cùng phân vùng, bật **Allow writes to the image**, chọn mục rồi bấm **Move ext4 item…**. Duyệt đến thư mục đích và bấm **Move here**. Nếu trùng tên, điền tên mới trong **Destination name in image** rồi thử lại.

Để xóa tệp, liên kết tượng trưng hoặc thư mục trống trong ảnh, bật **Allow writes to the image**, chọn **Delete ext4 item…**, kiểm tra đường dẫn rồi bấm **Permanently delete**. Tigr kiểm tra lại ảnh trước khi ghi. Nếu ảnh đã thay đổi, dùng **Reload image** rồi chọn lại mục.

Tigr đóng gói trình trợ giúp [rust-fs-ext4 0.9.0](https://github.com/antimatter-studios/rust-fs-ext4/releases/tag/v0.9.0). Build trên Debian cần thêm Rust 1.95.0 và đích `x86_64-pc-windows-gnu`.

## Sửa văn bản

Chọn **Sửa văn bản** ở khung xem trước để sửa tệp UTF-8 tối đa 64 KiB. Tigr giữ BOM và kiểu xuống dòng LF hoặc CRLF của tệp. Nếu nội dung hoặc danh tính của tệp thay đổi trong lúc sửa, Tigr giữ bản nháp để bạn có thể sao chép lại. Sau khi dùng Esc, mở menu tab và chọn **Tiếp tục sửa văn bản** để trở về bản nháp của phiên hiện tại.

## Ảnh thu nhỏ và xem trước

Trong vùng xem trước văn bản UTF-8, kéo chuột hoặc giữ **Shift** khi di chuyển con trỏ để chọn một đoạn. Dùng **Ctrl+A** để chọn toàn bộ phần đang hiển thị và **Ctrl+C** để sao chép văn bản vào clipboard hệ thống. Vùng chỉ đọc này dùng được cho tệp thường và thành viên ZIP. Với tệp dài, thông báo giới hạn xem trước nằm ngoài vùng có thể sao chép.

Chế độ Lưới và kết quả tìm kiếm hiện ảnh thu nhỏ PNG, APNG, JPEG, WebP, GIF và TIFF ở các mục đang hiển thị. Khung **Xem trước** hỗ trợ JPEG baseline và progressive, tự xoay JPEG và WebP theo EXIF, phát ảnh động và mở từng trang TIFF. Việc đọc văn bản, ảnh và thành viên ZIP chạy ở một tiến trình riêng. Đổi mục hoặc đóng khung xem trước sẽ hủy lượt tải đang chờ, và giao diện chỉ nhận kết quả khớp với mục đang chọn.

Chọn một tệp rồi nhấn **Space** để mở hộp thoại xem nhanh, kể cả khi khung **Preview** đang ẩn. Trong chế độ chia đôi, hộp thoại dùng tệp ở khung có tiêu điểm. Có thể xem trực tiếp từ kết quả tìm kiếm hoặc xem thành viên ZIP trong **Columns**. Nhấn **Space** lần nữa hoặc **Esc** để đóng và trở về mục đang chọn.

### Xem video và nghe âm thanh

Chọn một tệp cục bộ rồi nhấn **Phát** trong khung **Xem trước**. Có thể tạm dừng, lùi hoặc tới 10 giây, và tắt hoặc bật tiếng. Bấm một vị trí trên thanh thời gian để tua đến đó, hoặc chọn thanh rồi dùng phím mũi tên để tua từng 5 giây. Chuyển mục hoặc đóng khung xem trước sẽ dừng phát.

Hỗ trợ video MP4, M4V, MOV, MKV, WebM, AVI, TS, M2TS, OGV, OGG và FLV tùy codec bên trong. DaoMaiUI vẽ khung hình có kích thước tối đa 320 × 180 bằng CPU. Các tệp âm thanh WAV, MP3, FLAC, AAC, M4A, MKA, WebA, OGA và Opus dùng cùng bộ điều khiển.

Có thể bung ZIP rồi chọn một tệp âm thanh hoặc video bên trong để phát. Bộ phát chuẩn bị riêng mục được chọn ở thư mục tạm, hỗ trợ tua sau khi kiểm xong CRC và dọn dữ liệu tạm khi dừng. Có thể hủy trong lúc chuẩn bị. Mỗi mục được phép có tối đa 512 MiB sau giải nén.

Tigr Files dùng DMIV để tạo ảnh thu nhỏ và ảnh tĩnh trong khung xem trước cho MP4, M4V và MOV chứa H.264 tương thích, kể cả khi tệp nằm trong ZIP. Tiến trình nền đọc tối đa 8 MiB và giải mã một mẫu đồng bộ. DMIV cũng phát trực tiếp một số video H.264 không có âm thanh trong MP4, M4V và MOV, kể cả trong ZIP. Clip cần có một track hình, tốc độ khung hình cố định và timeline tương thích. Giới hạn là 8 MiB đầu vào, 12 MiB dữ liệu giải mã, 30 giây, 900 khung và 60 fps. Tiến trình nền chuẩn bị toàn bộ khung trước khi phát.

WAV PCM 16-bit mono hoặc stereo tối đa 8 MiB và FLAC mono hoặc stereo từ 4 đến 192 kHz có thể phát trực tiếp. DMIV giải mã trong tiến trình nền. Với FLAC, đầu vào tối đa 64 MiB và mẫu PCM16 ghi theo khối vào tệp tạm tối đa 128 MiB. miniaudio đưa mẫu tới đầu ra âm thanh hệ điều hành. Có thể phát FLAC từ tệp thường, mục ZIP hoặc ảnh ext4.

Trình phát dùng libmpv cho video có tiếng, nội dung ngoài giới hạn giải mã trực tiếp, các định dạng như MP3 và các trường hợp thiết bị âm thanh native không mở được. Trên Debian 13, cài gói `libmpv2`. Trên Windows x64, đặt `libmpv-2.dll` từ bản libmpv LGPL x86-64 cùng thư mục với `tigr-files.exe`. [Gói Debian](https://packages.debian.org/trixie/amd64/libmpv2) · [Bản phát hành libmpv Windows](https://github.com/mpv-player/mpv/releases/tag/v0.42.0)

## Phạm vi hỗ trợ

- Đọc văn bản UTF-8 và duyệt ZIP stored hoặc DEFLATE, kể cả tên tệp UTF-8. Nội dung ZIP được đọc tại chỗ.
- Native giới hạn nguồn ảnh ở 8 MiB. Giới hạn điểm ảnh là 16.777.216 cho JPEG và WebP tĩnh, 4.194.304 cho WebP động, và 2.000.000 cho PNG tĩnh, GIF và TIFF. Với APNG, tổng điểm ảnh nguồn của cả chu kỳ tối đa 2.000.000. Bản Web hiển thị PNG, APNG, JPEG, GIF và WebP qua trình duyệt.
- Khi duyệt tệp, tab và khung được khôi phục chỉ đọc nội dung khi hiển thị. Thư mục đang mở, lối tắt gốc, nhánh bung tại chỗ và cột con được đọc trong tiến trình nền. Danh sách, Lưới và cột đầu dùng chung dữ liệu thư mục. Khi còn mục chưa đọc, nút **Tải thêm** nằm ở chân khung, trên hàng cha hoặc ở đầu cột con. Mỗi lượt đọc native truyền tối đa 32.000 mục hoặc 8,2 MB. Khung duyệt thư mục giữ kết quả liệt kê giữa các trang nếu thông báo hệ thống xác nhận thư mục vẫn ổn định. Khi nhận thấy thay đổi, khung đọc lại số hàng đang hiển thị và giữ các mục chọn còn tồn tại. Với ZIP, làm mới nếu kho thay đổi giữa hai lượt đọc. Bản web có giới hạn 5.000 mục mỗi cấp.
- Danh sách và nguồn thao tác nằm trong thư mục gốc. Đích ngoài thư mục gốc chỉ được dùng khi bạn nhập đường dẫn tuyệt đối. Không sao chép hoặc di chuyển cây thư mục chứa liên kết hay tệp đặc biệt qua hai ổ đĩa. Tệp ZIP bị giới hạn 10.000 mục và 512 MiB sau giải nén.
- Native trên Debian 13 x64 cần X11 hoặc XWayland. Thao tác ghi chỉ có ở bản native. 7z và RAR chưa được hỗ trợ. Ổ Linux phải hỗ trợ đổi tên không ghi đè.

## Build và kiểm thử

`dependencies.json` pin các checkout nguồn, gồm nhánh `codex/loopback-http` của `tigr_http` và nhánh `codex/close-failed-extract` của `tigr_zip`. Script dùng các bản nguồn theo SHA qua `--path`. Đóng gói cả hai bản trên Debian 13 x64 chạy trực tiếp hoặc trong máy ảo. Cần DaoMai 0.2.29, các repo module đặt cạnh project, PowerShell 7, Git, CMake, Make, `gcc`, `libc6-dev`, `gcc-mingw-w64-x86-64`, `libx11-dev`, `pkgconf` và `libgio-2.0-dev`.

```powershell
pwsh -File ./build.ps1
Get-Content out/dist/SHA256SUMS-0.153.0
```

Nếu checkout module nằm ở vị trí khác, truyền `-ModuleRoot` và `-HttpRepo`. Script kiểm SHA-256 của nguồn libwebp trước khi biên dịch bộ giải mã CPU đi kèm. Hai gói portable chứa bộ giải mã, tài sản giao diện, font DejaVu và thông báo giấy phép. Mỗi gói ghi phiên bản compiler, commit, target và thời điểm build trong `build.json`.

Để kiểm ZIP và thao tác tệp, trỏ `TIGR_NATIVE_BIN` vào `tigr-files.exe` trên Windows hoặc `tigr-files` trên Debian rồi chạy `node tests/archive.mjs`, `node tests/archive_control.mjs` và `node tests/operations.mjs` tại thư mục dự án. Debian cần `xvfb` và `xauth` để replay giao diện từ terminal.

Khi kiểm một ảnh ext4 dùng riêng cho kiểm thử, đặt `TIGR_TEST_VOLUME` thành đường dẫn tuyệt đối đến điểm gắn. Các bài `operations.mjs`, `media.mjs`, `pdf.mjs` và `video.mjs` sẽ tạo thư mục thử ngay trên ổ đó. Với chế độ chỉ đọc, đặt tệp `tigr-volume-fixture.txt` chứa đúng dòng `Tigr volume fixture` kết thúc bằng LF trước khi gắn lại, rồi chạy `node tests/volume-read-only.mjs`.

`node tests/avc-playback.mjs` kiểm dữ liệu khung và điều kiện chọn đường phát DMIV. `node tests/video.mjs` dùng video và âm thanh tổng hợp để kiểm phát từ ổ đĩa và ZIP, khung hình, tua, tắt tiếng, xử lý ZIP hỏng hoặc quá giới hạn và dọn dẹp khi chuyển mục. Bài kiểm cần libmpv tại vị trí nêu ở phần xem video.

Khung xem trước phát GIF, WebP động và APNG trên đĩa hoặc trong ZIP theo thời lượng từng khung và số vòng của tệp. Có thể tạm dừng, tiếp tục hoặc phát lại. WebP áp dụng hướng EXIF cho cả chu kỳ. Ảnh thu nhỏ GIF và WebP dùng khung đầu. APNG dùng ảnh PNG mặc định làm thumbnail, hoặc làm bản xem tĩnh nếu chu kỳ vượt giới hạn hay không giải mã được. Cả đuôi `.png` và `.apng` đều được nhận diện. Chạy `node tests/animated-gif.mjs`, `node tests/animated-webp.mjs` và `node tests/animated-png.mjs` để kiểm gói trả về từ bộ giải mã.

TIFF và BigTIFF có thể chuyển trang, phóng, kéo và trở về vừa khung, kể cả khi ảnh nằm trong ZIP. Thumbnail dùng trang đầu. Mỗi trang áp dụng hướng lưu trong tệp. Nếu một trang không giải mã được, khung xem trước vẫn cho phép chọn trang khác. Chạy `node tests/tiff-pages.mjs` để kiểm thứ tự, màu, hướng và lỗi của các trang.

`tests/fixture.ps1` tạo dữ liệu mẫu. `tests/smoke.mjs` kiểm API trên Windows và Debian, và có thể dùng Playwright để kiểm dải tab, mở nhánh và bố cục hẹp của bản Web. `tests/operations.mjs` kiểm lỗi trùng tên, hai tác vụ đồng thời, ZIP lỗi và di chuyển qua phân vùng. "tests/media.mjs" kiểm gói ảnh trong pipe, thumbnail Lưới và tìm kiếm, lỗi giải mã và việc đổi ảnh đang chọn. Cửa sổ DaoMaiUI native có chế độ `--smoke OUTPUT_PREFIX` cho fixture, lưu ảnh framebuffer và JSON cây widget. `--smoke-ops OUTPUT_PREFIX` thao tác qua các nút thật của cửa sổ và kiểm tra kết quả trên ổ đĩa. Chạy chế độ này trên bản sao fixture riêng.

### Inspector DaoMaiUI

Chạy `tigr-files ROOT --inspect 8765` để bật endpoint đọc cây widget, cây trợ năng và ảnh cắt màn hình. Chương trình in token phiên. Endpoint chỉ nhận kết nối loopback có token. DaoMaiUI MCP trên Windows có thể dùng cặp cổng và token này qua cấu hình stdio của module. Chế độ chạy thường không mở cổng inspector.
