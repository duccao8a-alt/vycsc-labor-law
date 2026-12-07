# Hướng dẫn đưa trang web lên mạng 100% MIỄN PHÍ (có tên miền HTTPS miễn phí)

Làm theo 4 bước dưới đây (khoảng 10 phút, **không cần thẻ tín dụng, 0đ/tháng**) để mọi người có thể truy cập trang web từ điện thoại và máy tính ở bất kỳ đâu qua địa chỉ dạng:
`https://vycsc-lao-dong.onrender.com` (hoặc tên bạn tự chọn).

---

## Bước 1: Đưa mã nguồn lên GitHub (miễn phí)

1. Tạo tài khoản tại https://github.com (nếu chưa có).
2. Bấm dấu **+** (góc trên bên phải) → **New repository** → đặt tên ví dụ `vycsc-web` → chọn **Public** hoặc **Private** → bấm **Create repository**.
3. Trong trang repo vừa tạo, bấm **uploading an existing file** (nếu làm trực tiếp trên trình duyệt, không cần cài Git):
   - Mở thư mục `vycsc-web` trên máy tính.
   - Chọn toàn bộ file và thư mục bên trong **TRỪ 2 thư mục `node_modules` và `data`** (không kéo 2 thư mục này lên).
   - Kéo thả vào trình duyệt, chờ tải xong rồi bấm **Commit changes**.

---

## Bước 2: Tạo web chạy miễn phí trên Render (nhận link tên miền miễn phí)

1. Truy cập https://dashboard.render.com và đăng nhập bằng tài khoản **GitHub** vừa tạo.
2. Bấm **New +** → chọn **Web Service**.
3. Chọn repo `vycsc-web` vừa tải lên.
4. Điền thông tin:
   - **Name**: `vycsc-lao-dong` *(tên này sẽ thành đường dẫn web `https://vycsc-lao-dong.onrender.com`, mọi người gõ tên này là vào được ngay)*.
   - **Region**: chọn `Singapore` (gần Việt Nam nhất, tốc độ nhanh).
   - **Runtime**: `Node`
   - **Build Command**: `npm ci --omit=dev`
   - **Start Command**: `npm start`
   - **Instance Type**: chọn **Free ($0 / month)**.
5. Ở mục **Environment Variables**, thêm các biến sau:
   - `NODE_ENV` = `production`
   - `TRUST_PROXY` = `true`
   - `ADMIN_PASSWORD` = `<mật khẩu quản trị mạnh của bạn>`
6. Bấm **Deploy Web Service** (hoặc **Create Web Service**) và chờ khoảng 2–3 phút.
7. Khi thấy chữ **Live** màu xanh, bấm vào link `https://vycsc-lao-dong.onrender.com` để sử dụng ngay!

---

## Bước 3: Giữ dữ liệu vĩnh viễn miễn phí (QUAN TRỌNG)

Gói **Free** của Render sẽ xoá ổ đĩa tạm mỗi khi máy chủ khởi động lại. Để văn bản luật, câu hỏi, ảnh logo và kết quả thi **không bao giờ bị mất**, hãy chọn **1 trong 2 cách miễn phí** dưới đây:

### Cách 1 (Khuyên dùng – Upstash Redis miễn phí)
1. Vào https://upstash.com → đăng nhập (bằng GitHub/Google) → bấm **Create Database** (chọn gói **Free**, vùng `ap-southeast-1` Singapore).
2. Trong trang chi tiết database, kéo xuống mục **REST API**, copy 2 dòng:
   - `UPSTASH_REDIS_REST_URL`
   - `UPSTASH_REDIS_REST_TOKEN`
3. Quay lại **Render** → vào dịch vụ `vycsc-lao-dong` → mục **Environment** → thêm 2 biến môi trường trên → bấm **Save, rebuild, and deploy**.

### Cách 2 (Dùng luôn GitHub Gist miễn phí, không cần thêm tài khoản)
1. Vào https://gist.github.com → tạo một **Secret Gist** mới:
   - **Filename including extension**: `vycsc-db.json`
   - **Nội dung**: `{}`
   - Bấm **Create secret gist**.
   - Copy mã ID trên thanh địa chỉ trình duyệt (phần cuối URL sau tên tài khoản, ví dụ `https://gist.github.com/tenban/abc123...` thì ID là `abc123...`).
2. Vào https://github.com/settings/tokens → **Generate new token (classic)** → tích chọn quyền **`gist`** → tạo và copy token.
3. Vào **Render** → **Environment** → thêm 2 biến:
   - `GITHUB_GIST_ID` = `<mã ID gist>`
   - `GITHUB_GIST_TOKEN` = `<token vừa tạo>`
   - Bấm **Save, rebuild, and deploy**.

> **Mẹo kiểm tra:** Sau khi vào trang quản trị `/admin` → tab **Tài khoản**, phần **Trạng thái lưu trữ** sẽ báo *"Đang lưu tự động trên đám mây (...)"*. Bạn cũng có thể bấm **Tải bản sao lưu toàn bộ (.json)** bất cứ lúc nào để lưu thêm một bản về máy tính.

---

## Bước 4: Giữ web luôn mở nhanh 24/7 (miễn phí)

Gói Render Free sẽ tự "ngủ" nếu không có ai truy cập trong 15 phút (lần mở đầu sau khi ngủ sẽ chờ ~30 giây). Để web luôn thức 24/7:
1. Vào https://uptimerobot.com → đăng ký tài khoản **Free**.
2. Bấm **Add New Monitor**:
   - **Monitor Type**: `HTTP(s)`
   - **URL (or IP)**: `https://vycsc-lao-dong.onrender.com/healthz` *(thay bằng link web của bạn)*
   - **Monitoring Interval**: `5 minutes`
3. Bấm **Create Monitor**. Từ nay trang web luôn hoạt động liên tục và mở tức thì!
