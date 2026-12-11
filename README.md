# Max Proxy

Ứng dụng nhẹ để **gắn proxy riêng cho từng hồ sơ Chrome** trước khi mở trình duyệt. Mỗi hồ sơ là một Chrome riêng (cookie, đăng nhập, lịch sử tách biệt) và luôn đi qua proxy của nó.

## Cài đặt
**Cách 1 – file .exe (khuyên dùng, không cần cài gì thêm):**
1. Cài [Google Chrome](https://www.google.com/chrome/) nếu máy chưa có.
2. Tải [Max-Proxy.exe](https://github.com/alltoolsmax/Max-Proxy/releases/latest/download/Max-Proxy.exe), đặt vào một thư mục riêng (ví dụ `D:\Max Proxy`), bấm đúp để mở.
3. Lần đầu Windows có thể hiện "Windows protected your PC": bấm **More info → Run anyway**.

Hồ sơ được lưu trong thư mục `data` cạnh file .exe (nếu thư mục đó không ghi được thì lưu ở `%LOCALAPPDATA%\Max Proxy`).

**Cách 2 – chạy từ mã nguồn:** cài [Node.js](https://nodejs.org/), tải [Max-Proxy.zip](https://github.com/alltoolsmax/Max-Proxy/releases/latest/download/Max-Proxy.zip), giải nén và bấm đúp **Max Proxy.vbs**.

**Tự build file .exe:** cần Node.js 25.5 trở lên, chạy `powershell -ExecutionPolicy Bypass -File build-exe.ps1` → ra `dist\Max Proxy.exe`.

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
Bản .exe (từ 1.3.0) tự hỏi bản mới khi mở và mỗi 6 giờ. Có bản mới thì hiện thanh **Có bản mới** ở đầu cửa sổ: bấm **Cập nhật ngay**, ứng dụng tự tải, kiểm SHA-256, thay file rồi mở lại (hồ sơ và proxy giữ nguyên). Cần đóng hết Chrome của các hồ sơ trước khi cập nhật. Bấm số phiên bản dưới tên ứng dụng để kiểm tra ngay.

Để đếm số máy đang dùng, ứng dụng gửi về máy chủ cập nhật: mã máy đã băm (không đọc ngược được), phiên bản và hệ điều hành. Không gửi proxy, hồ sơ hay trang đã mở.

© 2026 Huỳnh Xuyên Sơn (Mr. Huỳnh) · mrhuynh.net
