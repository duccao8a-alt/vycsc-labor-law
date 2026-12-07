# Website Nội quy lao động – VYCSC

Trang web gồm 2 chức năng chính cho mọi người dùng chung, và một trang quản trị riêng cho admin:

| Chức năng | Địa chỉ |
|---|---|
| Trang chủ | `/` |
| **Tra cứu** văn bản luật lao động (chia theo chương/phần, có ô tìm kiếm) | `/#/tra-cuu` |
| **Bài kiểm tra** (nhập họ tên, ngày sinh 1950–2010, giới tính → làm bài 3 đáp án A/B/C → xem kết quả) | `/#/kiem-tra` |
| **Bảng xếp hạng** | `/#/bang-xep-hang` |
| **Quản trị** (đăng nhập admin) | `/admin` |

Admin có thể: đổi logo/banner/chữ/màu, tải văn bản luật lên từ máy tính, tải câu hỏi lên (Excel/CSV/Word/TXT/PDF/JSON), nhập tay từng câu, **tự động đọc nội dung văn bản để sinh câu hỏi A/B/C**, chỉnh số câu – thời gian – điểm đạt, xem và xuất Excel kết quả, đổi mật khẩu.

## 1. Chạy thử trên máy tính (5 phút)

Cần cài [Node.js](https://nodejs.org) bản 18 trở lên (khuyên dùng bản LTS).

```powershell
cd vycsc-web
npm install
npm start
```

- Mở trình duyệt: http://localhost:3000
- Lần chạy đầu tiên, **mật khẩu admin được tạo ngẫu nhiên**, hiện trong cửa sổ lệnh và lưu ở `data/MAT_KHAU_ADMIN_LAN_DAU.txt`. Đăng nhập tại `/admin`, vào tab **Tài khoản** để đổi.
- Muốn tự đặt mật khẩu ngay từ đầu: `set ADMIN_PASSWORD=MatKhauCuaBan` (PowerShell: `$env:ADMIN_PASSWORD='MatKhauCuaBan'`) rồi `npm start`.
- Quên mật khẩu: `npm run reset-admin` (hoặc `node scripts/reset-admin.js MatKhauMoi`).
- Trang web khởi tạo trống hoàn toàn; admin đăng nhập vào `/admin` để tự tải lên văn bản tra cứu và ngân hàng câu hỏi.
- Kiểm tra tự động: `npm test`.

Dữ liệu (văn bản, câu hỏi, kết quả, ảnh) lưu trong thư mục `data/`. **Hãy sao lưu thư mục này định kỳ.**

## 2. Chuẩn bị file để tải lên

### Văn bản luật (tab *Văn bản tra cứu*)
- File Word `.docx`, PDF (có chữ, không phải ảnh scan), `.txt`, hoặc JSON.
- Hệ thống tự nhận các dòng “Chương I / Phần 1 / Mục 1” làm **mục** và “Điều 1. …” làm **điều**. Sau khi tải lên có thể bấm *Xem / sửa nội dung* để chỉnh tên mục, sửa chữ, thêm/xoá điều.
- Trong nội dung: dòng bắt đầu bằng `- ` là gạch đầu dòng; dòng bắt đầu bằng `|` (ví dụ `| Cột 1 | Cột 2 |`) là bảng.

### Câu hỏi (tab *Ngân hàng câu hỏi*)
Mỗi câu có **đúng 3 đáp án A, B, C**.
- **Excel / CSV** (dễ nhất): bấm *Tải file Excel mẫu*. Các cột: `Câu hỏi | A | B | C | Đáp án đúng | Giải thích | Căn cứ` (2 cột cuối không bắt buộc).
- **Word / TXT / PDF**:
  ```
  Câu 1. Một năm được nghỉ phép bao nhiêu ngày?
  A. 10 ngày
  B. 12 ngày
  C. 15 ngày
  Đáp án: B
  Giải thích: Theo Điều 113 (không bắt buộc)
  ```
  (hoặc đánh dấu `*` trước đáp án đúng, ví dụ `*B. 12 ngày`).
- **JSON**: mảng các câu `{cau_hoi, phuong_an:[...], dap_an_dung, giai_thich}`.
- Nhập tay từng câu hoặc dán nhiều câu ngay trên trang quản trị.
- **Tự động đọc nội dung & tạo câu hỏi**: chọn văn bản đã tải lên, tải file mới hoặc dán đoạn nội dung, chọn số câu muốn tạo rồi xem trước / chỉnh sửa và lưu ngay với 3 đáp án A, B, C.
- Câu trùng nội dung sẽ tự bỏ qua; dòng lỗi được báo rõ lý do.
- Có sẵn 2 file mẫu để thử nhanh trong thư mục `samples/`: `samples/mau-luat-lao-dong.txt` và `samples/mau-cau-hoi.csv`.

## 3. Đưa lên mạng công khai (Miễn phí hoặc tên miền riêng)

### Chạy 100% MIỄN PHÍ với tên miền HTTPS công khai (0đ/tháng)
Xem hướng dẫn từng bước tại **[DEPLOY_FREE.md](DEPLOY_FREE.md)** để đưa web lên mạng với địa chỉ dạng `https://vycsc-lao-dong.onrender.com` (gói Free của Render + lưu dữ liệu miễn phí qua Upstash Redis hoặc GitHub Gist, không mất dữ liệu khi khởi động lại).

### Dùng tên miền riêng (ví dụ `https://noiquy.vycsc.vn`)
Để dùng tên miền `.vn` / `.com` của cơ quan, cần 3 thứ: **máy chủ chạy 24/7**, **tên miền**, **chứng chỉ HTTPS**.

### Cách A – Dịch vụ đám mây (dễ nhất, không cần quản trị máy chủ)
Dùng Render (đã có sẵn file cấu hình `render.yaml` cho gói Free + biến môi trường Upstash/Gist), Railway, Fly.io…:
1. Đưa thư mục `vycsc-web` lên GitHub (đã có `.gitignore`, thư mục `data/` không bị đẩy lên).
2. Tạo *Web Service* từ repo; lệnh build `npm ci --omit=dev`, lệnh chạy `npm start`.
3. Cấu hình lưu dữ liệu đám mây miễn phí (`UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`, hoặc `GITHUB_GIST_TOKEN` + `GITHUB_GIST_ID`), hoặc gắn **Disk/Volume** (mount tại `/data` và đặt `DATA_DIR=/data` nếu dùng gói trả phí).
4. Đặt biến môi trường `ADMIN_PASSWORD=<mật khẩu mạnh>` và `TRUST_PROXY=true`.
5. Vào mục *Custom Domain* của dịch vụ, nhập tên miền; làm theo hướng dẫn trỏ DNS. HTTPS được cấp tự động.

### Cách B – Máy chủ riêng (VPS) hoặc máy chủ của cơ quan
```bash
# Ubuntu 22.04+, đã cài Node 20+, nginx, certbot
git clone <repo> /opt/vycsc-web && cd /opt/vycsc-web && npm ci --omit=dev
sudo npm i -g pm2
ADMIN_PASSWORD='MatKhauManh' TRUST_PROXY=true PORT=3000 pm2 start server/index.js --name vycsc
pm2 save && pm2 startup
```
Cấu hình nginx (`/etc/nginx/sites-available/vycsc`):
```nginx
server {
  server_name noiquy.vycsc.vn;
  client_max_body_size 30m;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```
Rồi `sudo ln -s /etc/nginx/sites-available/vycsc /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx && sudo certbot --nginx -d noiquy.vycsc.vn` để bật HTTPS miễn phí (Let's Encrypt).

Hoặc dùng Docker: `docker build -t vycsc . && docker run -d -p 3000:3000 -v vycsc-data:/data -e ADMIN_PASSWORD=MatKhauManh --restart unless-stopped vycsc`.

### Tên miền
- Mua tại nhà đăng ký tên miền (PA Vietnam, Mắt Bão, Tenten, Nhân Hòa, hoặc quốc tế như Namecheap, Cloudflare…). Tên miền `.vn` cần giấy tờ của tổ chức; `.com`/`.org` mua nhanh hơn.
- Trong phần quản lý DNS, tạo bản ghi **A** trỏ `noiquy` (hoặc `@`) về **địa chỉ IP** máy chủ (Cách B), hoặc bản ghi **CNAME** theo hướng dẫn của dịch vụ đám mây (Cách A). Chờ vài phút đến vài giờ để có hiệu lực.

## 4. Bảo mật đã có sẵn
- Trang quản trị cần đăng nhập, mật khẩu băm bcrypt, cookie HttpOnly + SameSite=Strict, giới hạn số lần đăng nhập sai.
- **Đáp án đúng không được gửi xuống trình duyệt** khi đang làm bài; chấm điểm trên máy chủ; thời gian được tính phía máy chủ.
- Họ tên, ngày tháng năm sinh (1950–2010) và giới tính (Nam/Nữ) được kiểm tra lại ở máy chủ, không chỉ ở trình duyệt.
- Ảnh tải lên được kiểm tra đúng định dạng thật (PNG/JPG/GIF/WEBP).

## 5. Cấu trúc thư mục
```
server/    máy chủ (Express): index.js (API), parsers.js (đọc file), store.js (lưu dữ liệu)
public/    giao diện: index.html (người dùng), admin.html (quản trị), css/, js/, img/
scripts/   reset-admin.js, smoke-test.js
data/      dữ liệu khi chạy (tự tạo) – nhớ sao lưu
```
