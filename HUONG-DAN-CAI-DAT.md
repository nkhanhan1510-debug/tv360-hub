# HƯỚNG DẪN CÀI ĐẶT & CHẠY TV360 SPORTS CONTENT HUB TRÊN MÁY KHÁC

Tài liệu này dành cho người nhận file nén `TV360-Sports-Content-Hub.zip`, kể cả khi không rành lập trình.

---

## 1. Yêu cầu máy

| Thành phần | Yêu cầu |
|---|---|
| Hệ điều hành | Windows 10/11, macOS hoặc Linux |
| Node.js | **Bản 20 trở lên** (khuyên dùng bản LTS) |
| Trình duyệt | Chrome, Edge, Firefox, Safari bản mới |
| Mạng | Cần Internet ở **lần chạy đầu** để tải thư viện (~200 MB) |

### Cài Node.js (chỉ làm 1 lần)
1. Vào https://nodejs.org → tải bản **LTS** → cài đặt, bấm Next cho đến hết.
2. Kiểm tra: mở **Command Prompt** (Windows) hoặc **Terminal** (macOS), gõ:
   ```
   node -v
   ```
   Hiện `v20.x.x` trở lên là được.

---

## 2. Giải nén

Giải nén file `TV360-Sports-Content-Hub.zip` ra một thư mục, ví dụ `D:\TV360Hub`.

> Lưu ý: Đường dẫn nên **không có dấu tiếng Việt** để tránh lỗi.

---

## 3. Chạy web — cách nhanh nhất

### Windows
Nhấp đúp file **`CHAY-WEB.bat`** trong thư mục vừa giải nén.
- Lần đầu sẽ tự cài thư viện (1–3 phút).
- Trình duyệt tự mở địa chỉ **http://localhost:5173**.
- **Không tắt** cửa sổ đen trong lúc dùng web. Muốn dừng: đóng cửa sổ đó (hoặc bấm `Ctrl + C`).

### macOS / Linux
Mở Terminal tại thư mục, chạy:
```bash
chmod +x chay-web.sh
./chay-web.sh
```

---

## 4. Chạy web — cách thủ công (nếu file .bat bị chặn)

Mở Command Prompt / Terminal **trong thư mục dự án** rồi gõ lần lượt:
```bash
npm install
npm run dev
```
Sau đó mở trình duyệt vào **http://localhost:5173**.

> Mẹo Windows: mở thư mục dự án trong File Explorer → bấm vào thanh địa chỉ → gõ `cmd` → Enter.

---

## 5. Đăng nhập lần đầu (chế độ Demo)

- Màn hình đăng nhập hiện **"Chế độ demo"**: chọn một thành viên để vào.
- Chọn **Mai Ngọc Long** để có quyền **Admin** (đầy đủ chức năng).
- Dữ liệu mẫu có sẵn: 6 thành viên, 6 giải đấu, **56 trận UEFA Nations League 2026/27** đã phân công.
- Lịch mẫu bắt đầu từ **25/9/2026** → trên trang Tổng quan bấm **"Đến tuần có lịch gần nhất"**.

**Quan trọng:** Ở chế độ Demo, dữ liệu lưu **trong trình duyệt của từng máy**. Máy khác sẽ không thấy dữ liệu của bạn. Muốn cả team dùng chung → xem Mục 8.

---

## 6. Cho máy khác trong cùng mạng LAN/Wi-Fi xem thử

Khi chạy bằng `CHAY-WEB.bat`, cửa sổ đen sẽ hiện thêm dòng dạng:
```
➜  Network: http://192.168.1.25:5173/
```
Các máy cùng mạng mở địa chỉ đó là xem được.
> Nếu không vào được: cho phép Node.js qua **Windows Firewall** (Windows sẽ hỏi lần đầu → chọn Allow).
> Lưu ý: mỗi máy vẫn có dữ liệu demo riêng.

---

## 7. Đóng gói bản chạy nhanh (không cần chạy chế độ phát triển)

```bash
npm run build      # tạo thư mục dist/
npm run preview    # chạy bản đã build tại http://localhost:4173
```
Thư mục `dist/` có thể đưa lên bất kỳ hosting tĩnh nào (Vercel, Netlify, máy chủ nội bộ IIS/Nginx).
Cấu hình chuyển hướng đã có sẵn: `vercel.json` và `public/_redirects`.

---

## 8. Dùng chung dữ liệu cho cả team (Supabase — miễn phí)

1. Tạo tài khoản và project tại https://supabase.com.
2. Vào **SQL Editor**, chạy lần lượt nội dung các file:
   - `supabase/migrations/0001_schema.sql`
   - `supabase/migrations/0002_rls.sql`
   - `supabase/migrations/0003_realtime_and_audit.sql`
   - `supabase/seed.sql` (dữ liệu mẫu)
3. Trong bảng **staff**, sửa cột `email` của từng người thành **email thật họ dùng để đăng nhập**.
4. Vào **Project Settings → API**, copy **Project URL** và **anon public key**.
5. Trong thư mục dự án, copy file `.env.example` thành `.env.local`, điền:
   ```
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJhbGciOi...
   ```
6. Chạy lại web. Màn hình đăng nhập chuyển sang Email/Mật khẩu hoặc Google.

Chi tiết đầy đủ (đăng nhập Google, nhắc lịch Telegram/Email, deploy Vercel, sao lưu): xem **`docs/DEPLOY.md`**.

---

## 9. Các lệnh hữu ích

| Lệnh | Tác dụng |
|---|---|
| `npm run dev` | Chạy web chế độ phát triển (http://localhost:5173) |
| `npm run build` | Đóng gói bản chính thức vào `dist/` |
| `npm run preview` | Chạy thử bản đã đóng gói |
| `npm test` | Chạy 102 bài kiểm thử tự động |

---

## 10. Xử lý lỗi thường gặp

| Hiện tượng | Cách xử lý |
|---|---|
| `'node' is not recognized` / `command not found: node` | Chưa cài Node.js hoặc chưa khởi động lại máy sau khi cài → xem Mục 1 |
| `npm install` báo lỗi mạng | Kiểm tra Internet / tắt VPN, rồi chạy lại. Có thể thử `npm cache clean --force` |
| `Port 5173 is already in use` | Đã có một cửa sổ web đang chạy → đóng nó, hoặc chạy `npm run dev -- --port 5174` |
| Trang trắng / lỗi lạ sau khi cập nhật code | Xóa thư mục `node_modules` và chạy lại `CHAY-WEB.bat` |
| Muốn xóa dữ liệu demo về như ban đầu | Vào **Cài đặt → Dữ liệu → Reset dữ liệu mẫu** (gõ `RESET` để xác nhận) |
| Muốn chuyển dữ liệu demo sang máy khác | **Cài đặt → Dữ liệu → Xuất bản sao lưu (JSON)** → mang file sang máy kia → **Nhập bản sao lưu** |
| Windows chặn file `.bat` ("Windows protected your PC") | Bấm **More info → Run anyway**, hoặc dùng cách thủ công ở Mục 4 |

---

## 11. Cấu trúc thư mục (tham khảo)

```
TV360Hub/
├── CHAY-WEB.bat              ← nhấp đúp để chạy (Windows)
├── chay-web.sh               ← chạy trên macOS/Linux
├── HUONG-DAN-CAI-DAT.md      ← tài liệu này
├── README.md                 ← tổng quan tính năng
├── PROMPT_TV360_SPORTS_CONTENT_HUB.md  ← đặc tả dự án đầy đủ
├── docs/DEPLOY.md            ← hướng dẫn triển khai Supabase + Vercel
├── src/                      ← mã nguồn web
├── supabase/                 ← cơ sở dữ liệu, phân quyền, hàm nhắc lịch
├── package.json              ← danh sách thư viện
└── .env.example              ← mẫu cấu hình kết nối Supabase
```
