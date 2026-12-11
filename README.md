# Max Proxy

Ứng dụng nhẹ để **gắn proxy riêng cho từng hồ sơ Chrome** trước khi mở trình duyệt. Mỗi hồ sơ là một Chrome riêng (cookie, đăng nhập, lịch sử tách biệt) và luôn đi qua proxy của nó.

## Cài đặt
1. Cài [Google Chrome](https://www.google.com/chrome/) và [Node.js](https://nodejs.org/) (bản LTS).
2. Tải bản mới nhất: [Max-Proxy.zip](https://github.com/alltoolsmax/Max-Proxy/releases/latest/download/Max-Proxy.zip), giải nén ra một thư mục.
3. Bấm đúp **Max Proxy.vbs** để mở ứng dụng.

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

© 2026 Huỳnh Xuyên Sơn (Mr. Huỳnh) · mrhuynh.net
