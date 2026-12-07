# Kịch bản quay video Reproducibility — Triển khai FitTrack AI từ VPS trống

**Mục tiêu:** Chứng minh khả năng tái lập toàn bộ hệ thống **FitTrack AI** từ một máy chủ VPS Ubuntu hoàn toàn trống cho đến khi chạy ổn định qua HTTPS (`https://<domain>`) với đủ 5 container (`frontend`, `backend`, `queue-worker`, `pose-worker`, `postgres`), kiểm thử API bằng Postman và kết nối ứng dụng di động Android.

---

## 0. Chuẩn bị trước khi bấm quay (Pre-recording Checklist)

* **Hạ tầng & tài nguyên sẵn sàng:**
  * VPS Ubuntu 22.04 / 24.04 mới cài lại (tối thiểu **2 vCPU / 2 GB RAM / 20 GB ổ cứng**, quyền `root`).
  * Tên miền (ví dụ `myfittrack.io.vn`) đã trỏ **A record** (`@` và `www`) về IP VPS. Kiểm tra trước bằng `nslookup myfittrack.io.vn`.
  * Chuẩn bị sẵn trong file ghi chú ngoài màn hình quay: `AI_API_KEY` (Gemini), Gmail + App Password 16 ký tự, `ADMIN_EMAIL` & `ADMIN_PASSWORD`.
* **Thiết lập quay màn hình:**
  * Phóng to cỡ chữ Terminal (`14–16pt`), dùng theme độ tương phản cao.
  * Che/làm mờ (blur) khi nhập mật khẩu SSH, `DB_PASSWORD`, `AI_API_KEY`, `MAIL_PASSWORD`.
  * Mở sẵn: Terminal, trình duyệt (1 cửa sổ thường + 1 ẩn danh), Postman, Android Studio (đã tải sẵn SDK 35 & Emulator).

---

## Tổng quan bố cục video (Dự kiến ~10–12 phút sau dựng)

| Phần | Nội dung | Thời lượng sau dựng |
|---|---|---|
| **Mở đầu** | Giới thiệu mục tiêu, kiến trúc 5 service & yêu cầu môi trường | ~0:45 |
| **Phần 1 (Bước 1–4)** | SSH vào VPS trống, cài gói hệ thống, Docker & tạo Swap 2 GB | ~1:30 |
| **Phần 2 (Bước 5–8)** | Clone repo, cấu hình `.env`, build 5 container & seed dữ liệu | ~2:30 *(tua đoạn build)* |
| **Phần 3 (Bước 9–11)** | Cấu hình Nginx reverse proxy, cấp SSL Let's Encrypt & bật UFW | ~1:30 |
| **Phần 4 (Bước 12–13)** | Nghiệm thu Web (User + Admin + AI Coach) & kiểm thử API Postman | ~2:30 |
| **Phần 5 (Bước 14–15)** | Build Mobile App (Android Studio), chứng minh Logcat & chốt bằng `deploy.sh` | ~2:30 |

---

## Mở đầu — Giới thiệu & Tiền đề

* **Màn hình:** Slide giới thiệu sơ đồ hệ thống (Nginx HTTPS → Frontend `:3000`, Backend `:8000`, Pose Worker WebSocket `:8001`; nội bộ có Queue Worker & PostgreSQL 16) + lệnh `nslookup myfittrack.io.vn` đã trỏ về IP VPS.
* **Lời thoại gợi ý:**
  > "Trong video này, mình sẽ triển khai toàn bộ hệ thống FitTrack AI từ một máy chủ VPS Ubuntu trống trơn, không cài sẵn bất kỳ thành phần nào. Sau khi hoàn tất, hệ thống sẽ chạy 5 container Docker sau Nginx HTTPS, kèm kiểm thử Web, API trên Postman và kết nối từ ứng dụng Android."

---

## Phần 1 — Thiết lập môi trường VPS trống

### Bước 1: SSH vào VPS
* **Màn hình:** Terminal trên máy cá nhân. *(Che mật khẩu khi nhập).*
* **Lời thoại:** *"Đầu tiên, mình SSH vào VPS Ubuntu vừa cài mới bằng quyền root."*
```bash
ssh root@<IP_VPS>
```

### Bước 2: Cập nhật hệ điều hành và cài công cụ nền
* **Màn hình:** Terminal VPS. *(Tua nhanh đoạn `apt upgrade`).*
* **Lời thoại:** *"Cập nhật hệ thống và cài đặt các gói cần thiết gồm Git, Curl, tường lửa UFW, Nginx và Certbot để cấp SSL. Mình sẽ bật UFW ở bước cuối để tránh tự khóa SSH."*
```bash
apt update && apt upgrade -y
apt install -y git curl ufw nginx certbot python3-certbot-nginx
```

### Bước 3: Cài đặt Docker Engine & Docker Compose
* **Màn hình:** Terminal VPS, dừng 2 giây ở kết quả version.
* **Lời thoại:** *"Cài Docker và Docker Compose plugin bằng script chính thức, sau đó kiểm tra phiên bản."*
```bash
curl -fsSL https://get.docker.com | sh
docker --version
docker compose version
```

### Bước 4: Tạo 2 GB Swap chống tràn RAM khi build
* **Màn hình:** Terminal VPS, highlight dòng `Swap: 2.0Gi` trong `free -h`.
* **Lời thoại:** *"Với VPS 2 GB RAM, mình tạo thêm 2 GB swap để quá trình build Next.js, PHP và MediaPipe không bị hết bộ nhớ."*
```bash
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' | tee -a /etc/fstab
free -h
```

---

## Phần 2 — Tải mã nguồn, cấu hình & khởi chạy Docker

### Bước 5: Clone mã nguồn từ GitHub
* **Màn hình:** Terminal VPS.
* **Lời thoại:** *"Tải mã nguồn dự án FitTrack AI từ GitHub và di chuyển vào thư mục dự án."*
```bash
git clone https://github.com/Quanchan-tr/fittrack-AI.git
cd fittrack-AI
```

### Bước 6: Cấu hình biến môi trường (`.env`)
* **Màn hình:** Terminal VPS. *(Cắt/che màn hình khi dán các khóa bí mật vào `nano`).*
* **Lời thoại:** *"Tạo file cấu hình từ `.env.example`, sinh `APP_KEY` trước khi khởi chạy container, điền thông tin database, Gemini API, SMTP Gmail và tài khoản Admin. Cuối cùng tạo symlink `.env` ở thư mục gốc để Docker Compose đọc chung các biến cấu hình."*

Sinh `APP_KEY` trước:
```bash
echo "base64:$(openssl rand -base64 32)"
```

Tạo và chỉnh sửa `backend/.env`:
```bash
cp backend/.env.example backend/.env
nano backend/.env
```

Các biến cần cập nhật trong `backend/.env` *(nhớ xóa comment `# ...` ở cuối dòng `APP_ENV`, `APP_DEBUG`, `APP_URL`)*:

| Biến | Giá trị |
|---|---|
| `APP_ENV` | `production` |
| `APP_DEBUG` | `false` |
| `APP_URL` | `https://myfittrack.io.vn` |
| `CORS_ALLOWED_ORIGINS` | `https://myfittrack.io.vn` |
| `APP_KEY` | Chuỗi `base64:...` vừa sinh ở trên |
| `DB_PASSWORD` | Mật khẩu mạnh tự đặt *(bắt buộc — để trống Compose sẽ báo lỗi)* |
| `AI_API_KEY` | Gemini API key |
| `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS` | Gmail + App Password 16 ký tự |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Tài khoản admin muốn khởi tạo |

> **Lưu ý nếu dùng domain khác `myfittrack.io.vn`:** Thêm 2 dòng sau vào `backend/.env` để Next.js nhận đúng domain khi build:
> ```env
> NEXT_PUBLIC_API_BASE_URL=https://<DOMAIN_CUA_BAN>/api/v1
> NEXT_PUBLIC_POSE_WS_URL=wss://<DOMAIN_CUA_BAN>
> ```

Tạo symlink `.env` ở thư mục gốc cho Docker Compose:
```bash
ln -s backend/.env .env
```

### Bước 7: Build image và khởi động 5 container
* **Màn hình:** Terminal VPS. *(Cắt/tua nhanh quá trình build 10–20 phút lần đầu; dừng lại ở bảng `docker compose ps` hiện đủ 5 service `Up`).*
* **Lời thoại:** *"Chạy `docker compose up -d --build` để build và khởi động toàn bộ 5 service. Sau khi build xong, kiểm tra trạng thái: frontend, backend, queue-worker, pose-worker và postgres đều đã Up."*
```bash
docker compose up -d --build
docker compose ps
```

### Bước 8: Khởi tạo Database, Seed dữ liệu & Optimize Laravel
* **Màn hình:** Terminal VPS, quay rõ output `migrate`, `db:seed`, `optimize` và `logs`.
* **Lời thoại:** *"Chạy migration để tạo bảng trên PostgreSQL, nạp dữ liệu danh mục cùng bộ dữ liệu demo 90 ngày cho tài khoản Admin, và chạy `php artisan optimize` để cache cấu hình."*
```bash
docker compose exec backend php artisan migrate --force
docker compose exec backend php artisan db:seed --force
docker compose exec backend php artisan optimize
```
*(Nếu `migrate` báo chưa kết nối được DB, đợi 10 giây cho Postgres khởi động hoàn tất rồi chạy lại. `storage:link` và quyền thư mục `storage` đã được tự động xử lý trong Dockerfile và entrypoint của container).*

Dữ liệu được nạp bởi `db:seed`:
* Tài khoản Admin (`ADMIN_EMAIL` / `ADMIN_PASSWORD`).
* Danh mục nền: **1.324 bài tập**, **4.575 món ăn Việt**, **66 vật phẩm avatar**.
* **Dữ liệu demo 90 ngày** gắn với tài khoản Admin: lịch sử tập luyện, dinh dưỡng, chỉ số cơ thể, XP/level/streak, avatar, 18 tài khoản cộng đồng mẫu, bài viết/tương tác, AI Planner logs, Pose Check sessions, bài tập chờ duyệt và báo cáo lỗi cho trang `/admin`.

Kiểm tra nhanh log các service backend:
```bash
docker compose logs --tail=20 backend queue-worker pose-worker
```

---

## Phần 3 — Nginx Reverse Proxy, HTTPS & Tường lửa

### Bước 9: Cấu hình Nginx Reverse Proxy
* **Màn hình:** Terminal VPS, quay kết quả `nginx -t` báo `syntax is ok` và `test is successful`.
* **Lời thoại:** *"Cấu hình Nginx làm reverse proxy với 3 nhóm đường dẫn: `/api` và `/storage` trỏ vào Laravel cổng 8000, `/ws/` nâng cấp WebSocket trỏ vào Pose Worker cổng 8001 cho tính năng chấm tư thế realtime, và mọi đường dẫn còn lại trỏ vào Next.js cổng 3000."*
```bash
cat << 'EOF' > /etc/nginx/sites-available/fittrack
server {
    listen 80;
    server_name myfittrack.io.vn www.myfittrack.io.vn;
    client_max_body_size 100M;

    location ~ ^/(api|storage) {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 180s;
    }

    # Pose Check realtime: wss://<domain>/ws/pose-stream/{exercise}
    location /ws/ {
        proxy_pass http://127.0.0.1:8001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "Upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
EOF

ln -sf /etc/nginx/sites-available/fittrack /etc/nginx/sites-enabled/fittrack && \
rm -f /etc/nginx/sites-enabled/default && \
nginx -t && systemctl reload nginx
```

### Bước 10: Cấp chứng chỉ HTTPS với Let's Encrypt
* **Màn hình:** Terminal VPS, quay thông báo `Successfully deployed certificate`.
* **Lời thoại:** *"Cấp chứng chỉ SSL miễn phí bằng Certbot và tự động chuyển hướng HTTP sang HTTPS."*
```bash
certbot --nginx -d myfittrack.io.vn -d www.myfittrack.io.vn \
  --non-interactive --agree-tos -m <EMAIL_CUA_BAN> --redirect
```

### Bước 11: Bật tường lửa UFW
* **Màn hình:** Terminal VPS, quay bảng `ufw status` chỉ mở `OpenSSH` và `Nginx Full`.
* **Lời thoại:** *"Cuối cùng, bật tường lửa UFW chỉ cho phép cổng SSH và Nginx (80/443). Các cổng nội bộ 3000, 8000, 8001 chỉ bind trên localhost, còn PostgreSQL nằm hoàn toàn trong mạng nội bộ Docker."*
```bash
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable
ufw status
```

---

## Phần 4 — Nghiệm thu Web & Kiểm thử API Postman

### Bước 12: Nghiệm thu trên trình duyệt
* **Màn hình:** Kiểm tra nhanh trên terminal, sau đó chuyển sang trình duyệt.
* **Lời thoại:** *"Kiểm tra phản hồi HTTPS trả về 200 OK và tiến hành nghiệm thu các luồng chính trên giao diện web."*
```bash
curl -I https://myfittrack.io.vn
docker compose ps
```

Các thao tác quay trên trình duyệt:
1. **Đăng nhập Admin (`ADMIN_EMAIL` / `ADMIN_PASSWORD`):**
   * Mở **User Dashboard**: chứng minh dữ liệu 90 ngày (XP, cân nặng, lịch sử tập, dinh dưỡng, cộng đồng, avatar) hiển thị đầy đủ.
   * Truy cập `/admin`: chứng minh **Admin Dashboard** có đầy đủ KPI, biểu đồ, AI Planner & Pose logs, hàng đợi duyệt bài tập và báo cáo lỗi.
2. **Thư viện bài tập (`/exercises`):** lướt danh sách bài tập kèm ảnh GIF minh họa.
3. **AI Coach realtime (`/ai-coach`):** chọn bài tập (ví dụ Lunge), bật camera — quay khung xương và bộ đếm rep hoạt động *(xác nhận WebSocket `/ws/` → Pose Worker chạy tốt)*.
4. **AI Planner:** tạo một lịch tập mới bằng AI *(xác nhận Gemini API + `queue-worker` hoạt động)*.
5. **Đăng ký tài khoản mới (Tab ẩn danh):** đăng ký 1 email mới và mở hộp thư chứng minh nhận được email xác thực *(xác nhận SMTP Gmail hoạt động)*.

### Bước 13: Kiểm thử Backend API bằng Postman
* **Màn hình:** Ứng dụng Postman, gửi lần lượt 3 request tới domain VPS.
* **Lời thoại:** *"Tiếp theo, mình gọi trực tiếp 3 endpoint trên Postman để chứng minh REST API và cơ chế xác thực Sanctum hoạt động chính xác."*

1. **Public Catalog (`GET`):**
   * URL: `https://myfittrack.io.vn/api/v1/exercises?per_page=5`
   * Kỳ vọng: `200 OK`, trả về JSON danh sách bài tập đã seed.
2. **Đăng nhập Admin (`POST`):**
   * URL: `https://myfittrack.io.vn/api/v1/auth/login`
   * Body (`raw` → `JSON`):
     ```json
     {
       "email": "<ADMIN_EMAIL>",
       "password": "<ADMIN_PASSWORD>"
     }
     ```
   * Kỳ vọng: `200 OK`, trả về `token` và `user.role = "admin"`. Copy `token`.
3. **Protected Admin API (`GET`):**
   * URL: `https://myfittrack.io.vn/api/v1/admin/stats?range=30d`
   * Tab **Authorization** → `Bearer Token` → dán `token` vừa lấy.
   * Kỳ vọng: `200 OK`, trả về đầy đủ `kpis`, `ai_exercise_plan`, `ai_pose`, `top_exercises`.

---

## Phần 5 — Build Mobile App (Android) & Cập nhật về sau

### Bước 14: Build & kết nối Android App với Backend VPS
* **Màn hình:** Android Studio + Emulator (hoặc điện thoại thật chiếu màn hình) + tab Logcat.
* **Lời thoại:** *"Ứng dụng Android nằm ngay trong thư mục `mobile/` của cùng repository. Mình mở project trong Android Studio, kiểm tra URL trỏ về VPS, chạy app và đối chiếu trực tiếp Logcat khi đăng nhập."*

1. **Mở project:** Nếu chưa có code trên máy cá nhân, chạy `git clone https://github.com/Quanchan-tr/fittrack-AI.git`. Trong **Android Studio** → **Open** → chọn thư mục **`fittrack-AI/mobile`** *(chọn đúng thư mục `mobile/`, không mở thư mục gốc)*. Đợi Gradle sync xong.
2. **Kiểm tra domain trong `mobile/app/build.gradle.kts`:**
   ```kotlin
   buildConfigField("String", "API_BASE_URL", "\"https://myfittrack.io.vn/api/v1/\"")
   buildConfigField("String", "POSE_WS_URL", "\"wss://myfittrack.io.vn\"")
   ```
   *(Nếu đổi sang domain khác, bấm **Sync Now**).*
3. **Chạy app:** Chọn Emulator (API 26+, khuyến nghị API 35) hoặc điện thoại bật *USB Debugging* → bấm **Run** (`Shift + F10`).
   *(Hoặc build APK bằng lệnh: `cd mobile && ./gradlew assembleDebug` → xuất tại `mobile/app/build/outputs/apk/debug/app-debug.apk`).*
4. **Chứng minh kết nối:**
   * Mở tab **Logcat**, lọc theo `OkHttp` hoặc `com.fittrack.app`.
   * Đăng nhập trên app bằng `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
   * Quay song song **Logcat** (hiện `POST https://myfittrack.io.vn/api/v1/auth/login` → `200 OK`) và **màn hình app** (hiển thị đúng dữ liệu 90 ngày đồng bộ từ PostgreSQL trên VPS).

### Bước 15: Kết video — Quy trình cập nhật code & dọn dữ liệu demo
* **Màn hình:** Terminal VPS, giới thiệu nhanh script `deploy.sh` (4 bước: kéo code từ `origin/main`, build/restart container, migrate DB, `php artisan optimize`).
* **Lời thoại:** *"Sau này mỗi khi có code mới trên GitHub, mình chỉ cần chạy một lệnh `./deploy.sh` trên VPS để cập nhật tự động. Còn khi muốn xóa dữ liệu demo để sử dụng thật mà vẫn giữ tài khoản admin, chỉ cần chạy `app:clear-showcase-data`. Cảm ơn các bạn đã theo dõi."*

```bash
# Cập nhật code về sau
cd ~/fittrack-AI && chmod +x deploy.sh && ./deploy.sh

# Dọn dữ liệu demo khi đưa vào sử dụng thật (tùy chọn)
docker compose exec backend php artisan app:clear-showcase-data
```

---

## Phụ lục: Xử lý lỗi thường gặp khi quay

| Triệu chứng | Nguyên nhân / Cách xử lý |
|---|---|
| `DB_PASSWORD must be set` | Chưa đặt `DB_PASSWORD` trong `backend/.env` hoặc thiếu symlink `.env` ở thư mục gốc (Bước 6) |
| Build bị `Killed` | Hết RAM → kiểm tra lại swap bằng `free -h` (Bước 4) |
| `certbot` thất bại | DNS chưa trỏ về IP VPS, hoặc tường lửa đang chặn cổng 80 |
| Lỗi `500` / `No application encryption key` | `APP_KEY` trống → cập nhật `backend/.env` rồi chạy `docker compose up -d --force-recreate` |
| Pose Check realtime không kết nối | Thiếu block `location /ws/` trong cấu hình Nginx (Bước 9) |
| SSH báo lỗi `REMOTE HOST IDENTIFICATION HAS CHANGED` sau khi reinstall VPS | Chạy `ssh-keygen -R <IP_VPS>` trên máy cá nhân trước khi SSH lại |
