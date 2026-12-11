# Max Proxy

Ứng dụng nhẹ để **gắn proxy riêng cho từng hồ sơ Chrome** trước khi mở trình duyệt. Mỗi hồ sơ là một Chrome riêng (cookie, đăng nhập, lịch sử tách biệt) và luôn đi qua proxy của nó.

## Cài đặt
1. Cài [Google Chrome](https://www.google.com/chrome/) nếu máy chưa có.
2. Tải bộ cài [Max-Proxy-Setup.zip](https://github.com/alltoolsmax/Max-Proxy/releases/latest/download/Max-Proxy-Setup.zip) (link cố định, luôn là bản mới nhất), giải nén rồi chạy **Max-Proxy-Setup.exe**. Không cần quyền admin.
3. Lần đầu Windows có thể hiện "Windows protected your PC": bấm **More info → Run anyway**.
4. Cài xong có biểu tượng **Max Proxy** trên Desktop và trong Start Menu.

- Ứng dụng được cài vào `%LOCALAPPDATA%\Programs\Max Proxy`, hồ sơ lưu trong thư mục `data` bên trong.
- **Gỡ cài đặt:** Cài đặt Windows › Ứng dụng › Max Proxy › Gỡ cài đặt. Khi gỡ, ứng dụng hỏi có xoá luôn hồ sơ và danh sách proxy không.
- Bản chạy rời không cần cài: [Max-Proxy.exe](https://github.com/alltoolsmax/Max-Proxy/releases/latest/download/Max-Proxy.exe).
- Chạy từ mã nguồn: cài [Node.js](https://nodejs.org/), tải [mã nguồn](https://github.com/alltoolsmax/Max-Proxy/archive/refs/heads/main.zip), bấm đúp **Max Proxy.vbs**.
- **Build:** đẩy tag `vX.Y.Z` (trùng `VERSION` trong `server.js`), GitHub Actions sẽ build bộ cài, bản chạy rời và `latest.json` rồi tạo Release. Build trên máy: `build-setup.ps1` (cần Node.js 25.5+ và Inno Setup 6).

## Cách dùng
- **+ Thêm hồ sơ**: đặt tên, dán proxy vào ô *Dán nhanh* (nhận `host:port`, `host:port:user:pass`, `user:pass@host:port`, `socks5://user:pass@host:port`), bấm *Kiểm tra proxy* rồi *Lưu hồ sơ*.
- **Nhập nhiều proxy**: mỗi dòng một proxy, mỗi proxy thành một hồ sơ.
- **▶ Mở trình duyệt**: mở Chrome riêng của hồ sơ qua proxy. Ứng dụng kiểm tra proxy trước; proxy hỏng thì không mở để tránh lộ IP thật.
- **Kiểm tra / Kiểm tra tất cả**: xem IP mà trang web nhìn thấy, quốc gia và độ trễ.

## Cách hoạt động
- Chrome được mở với `--user-data-dir` riêng và `--proxy-server` trỏ vào một trạm chuyển tiếp trên máy (`127.0.0.1`). Trạm này tự đăng nhập vào proxy thật (HTTP hoặc SOCKS5 có mật khẩu), nên Chrome không bao giờ hỏi mật khẩu proxy.
- Proxy mất kết nối thì trạm trả lỗi, Chrome **không** đi thẳng bằng IP thật. WebRTC bị chặn đi đường UDP ngoài proxy.
- Hồ sơ và proxy lưu trong thư mục `data/` cạnh ứng dụng, chỉ trên máy của bạn. Mật khẩu proxy không hiện lại trên màn hình.
- Ứng dụng tự tắt khi đóng cửa sổ và không còn Chrome hồ sơ nào mở.

## Cập nhật online
Ứng dụng tự hỏi bản mới khi mở và mỗi 6 giờ. Có bản mới thì hiện thanh **Có bản mới** ở đầu cửa sổ: bấm **Cập nhật ngay**, ứng dụng tự tải bộ cài, kiểm SHA-256, cài đè rồi mở lại (hồ sơ và proxy giữ nguyên). Cần đóng hết Chrome của các hồ sơ trước khi cập nhật. Bấm số phiên bản dưới tên ứng dụng để kiểm tra ngay.

Để đếm số máy đang dùng, ứng dụng gửi về máy chủ cập nhật: mã máy đã băm (không đọc ngược được), phiên bản và hệ điều hành. Không gửi proxy, hồ sơ hay trang đã mở.

© 2026 Huỳnh Xuyên Sơn (Mr. Huỳnh) · mrhuynh.net
