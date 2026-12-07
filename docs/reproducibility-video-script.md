# Kịch bản video Reproducibility — Deploy FitTrack AI lên VPS trống

Mục tiêu: máy VPS Ubuntu mới tinh → chạy được `https://<domain>` với đủ 5 service (frontend, backend, queue-worker, pose-worker, postgres).

**Tiền đề (nói ở đầu video, hiện trên slide):**
- VPS Ubuntu 22.04/24.04, tối thiểu 2 vCPU / 2 GB RAM / 20 GB disk, quyền root.
- Domain đã trỏ **A record** (`@` và `www`) về IP VPS. Kiểm tra: `nslookup myfittrack.io.vn`. Chưa trỏ thì bước 10 (certbot) sẽ lỗi.
- Có sẵn: Gemini API key (AI Planner), Gmail App Password (gửi mail), email + mật khẩu admin muốn tạo.
- Trong video thay `myfittrack.io.vn` / email bằng giá trị của bạn. Che mật khẩu khi quay.

---

## 1. SSH vào server
```bash
ssh root@<IP_VPS>
```
Nhập mật khẩu (che khi quay).

## 2. Cập nhật hệ điều hành và cài công cụ cơ bản
```bash
apt update && apt upgrade -y
apt install -y git curl ufw nginx certbot python3-certbot-nginx
```
> Mở firewall **sau cùng** (bước 11) để tránh tự khóa SSH.

## 3. Cài Docker Engine & Docker Compose
```bash
curl -fsSL https://get.docker.com | sh
docker --version
docker compose version
```

## 4. Tạo 2 GB swap (chống tràn RAM khi build Next.js / PHP / MediaPipe)
```bash
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' | tee -a /etc/fstab
free -h        # dòng Swap phải hiện 2.0Gi
```

## 5. Tải mã nguồn
```bash
git clone https://github.com/Quanchan-tr/fittrack-AI.git
cd fittrack-AI
```
> Repo hiện tại tên `fittrack-AI` (kịch bản cũ dùng `fitness-leveling`).

## 6. Cấu hình biến môi trường
```bash
cp backend/.env.example backend/.env
nano backend/.env
```
Sửa các dòng sau (Ctrl+O → Enter → Ctrl+X để lưu):

| Biến | Giá trị |
|---|---|
| `APP_ENV` | `production` |
| `APP_DEBUG` | `false` |
| `APP_URL` | `https://myfittrack.io.vn` |
| `CORS_ALLOWED_ORIGINS` | `https://myfittrack.io.vn` |
| `APP_KEY` | chuỗi sinh ở lệnh dưới |
| `DB_PASSWORD` | mật khẩu mạnh tự đặt (**bắt buộc**, để trống compose sẽ báo lỗi) |
| `AI_API_KEY` | Gemini API key |
| `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS` | Gmail + App Password 16 ký tự |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | tài khoản admin (khi đặt 2 biến này, `db:seed` tạo tài khoản admin kèm **đầy đủ dữ liệu demo 90 ngày cho cả User & Admin Dashboard**) |

Sinh `APP_KEY` (dán vào `.env`):
```bash
echo "base64:$(openssl rand -base64 32)"
```
> Sinh key **trước** khi `up`, vì container đọc `.env` lúc khởi động. Không dùng `artisan key:generate` trong container như kịch bản cũ: nó ghi vào file trong container, không vào `.env` trên host.

Lưu ý: xóa các comment cuối dòng (`# Production: ...`) trên `APP_ENV`, `APP_DEBUG`, `APP_URL`.

Cho `docker compose` đọc cùng file này (compose chỉ nội suy `${DB_PASSWORD}` từ `.env` ở thư mục gốc, không đọc `backend/.env`):
```bash
ln -s backend/.env .env
```

## 7. Build và chạy container
```bash
docker compose up -d --build        # ~10-20 phút lần đầu; cắt/tua trong video
docker compose ps                   # 5 service: frontend, backend, queue-worker, pose-worker, postgres đều Up
```

## 8. Khởi tạo dữ liệu Laravel
```bash
docker compose exec backend php artisan migrate --force
docker compose exec backend php artisan db:seed --force
docker compose exec backend php artisan optimize
```
- `db:seed` nạp:
  - Tài khoản admin (từ `ADMIN_EMAIL` / `ADMIN_PASSWORD`).
  - Dữ liệu danh mục nền: **1.324 bài tập**, **4.575 món ăn Việt**, **66 vật phẩm avatar**.
  - **Dữ liệu demo 90 ngày cho cả User Dashboard & Admin Dashboard** (gắn trực tiếp vào tài khoản `ADMIN_EMAIL`): lịch sử tập (`workout_logs`, `workout_routines`), dinh dưỡng (`nutrition_logs`), chỉ số cơ thể (`body_metrics`), XP/level/streak, avatar inventory & config, 18 user cộng đồng mẫu, bài viết/like/comment/follow, AI Planner audit logs, Pose Check sessions, bài tập chờ duyệt & báo cáo lỗi để test ngay trên `/admin`.
- Nếu sau này muốn dọn sạch dữ liệu demo để dùng thật (giữ nguyên tài khoản admin và dữ liệu thật):
  ```bash
  docker compose exec backend php artisan app:clear-showcase-data
  ```
- `storage:link` đã chạy tự động trong entrypoint của container, không cần chạy tay.
- Nếu `migrate` báo không kết nối được DB: đợi 10 giây cho Postgres khởi động rồi chạy lại.

Kiểm tra backend và worker:
```bash
docker compose logs --tail=20 backend queue-worker pose-worker
```

## 9. Cấu hình Nginx (reverse proxy)
Ba nhóm route: `/api`, `/storage` → backend :8000; `/ws/` → pose-worker :8001 (WebSocket cho Pose Check realtime); còn lại → frontend :3000.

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

    # Pose Check realtime: frontend gọi wss://<domain>/ws/pose-stream/{exercise}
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
> Khác kịch bản cũ: block `/pose/` được thay bằng `/ws/`, vì code frontend (`usePoseDetection.ts`) kết nối tới `/ws/pose-stream/...`; giữ `/pose/` thì WebSocket rơi vào frontend và Pose Check realtime không chạy.

## 10. HTTPS (Let's Encrypt)
```bash
certbot --nginx -d myfittrack.io.vn -d www.myfittrack.io.vn \
  --non-interactive --agree-tos -m <EMAIL_CUA_BAN> --redirect
```

## 11. Bật tường lửa
```bash
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable
ufw status
```
Cổng 3000/8000/8001 chỉ bind `127.0.0.1`, Postgres không publish → chỉ Nginx ra Internet.

## 12. Nghiệm thu (quay màn hình trình duyệt)
```bash
curl -I https://myfittrack.io.vn            # HTTP/2 200
docker compose ps                           # tất cả Up
```
Trên trình duyệt:
1. Đăng nhập bằng `ADMIN_EMAIL` / `ADMIN_PASSWORD`:
   - Kiểm tra **Dashboard User** đã có sẵn dữ liệu demo 90 ngày (XP, cân nặng, lịch sử tập, dinh dưỡng, cộng đồng, avatar).
   - Vào `/admin`: kiểm tra **Admin Dashboard** (KPIs, biểu đồ user/workout, AI Planner & Pose observability logs, bài tập chờ duyệt, báo cáo lỗi) đều đã có dữ liệu.
2. Mở tab ẩn danh, đăng ký một tài khoản mới, kiểm tra nhận mail xác thực (xác nhận SMTP Gmail hoạt động).
3. Trang `/exercises` hiển thị thư viện bài tập kèm GIF.
4. `/ai-coach` → chọn bài ngoài Squat/Push-up/Plank (vd. Lunge), bật camera: khung xương và đếm rep chạy (xác nhận WebSocket `/ws/` hoạt động).
5. Tạo lịch tập bằng AI Planner (xác nhận `AI_API_KEY` + queue-worker).

## 13. Kiểm thử API bằng Postman (chứng minh Backend VPS hoạt động)
Mở **Postman** trên máy cá nhân và thực hiện 3 request sau tới domain VPS:

1. **Test Public Catalog (`GET`):**
   - URL: `https://myfittrack.io.vn/api/v1/exercises?per_page=5`
   - Kỳ vọng: `200 OK`, trả về JSON danh sách bài tập đã seed.
2. **Test Đăng nhập Admin (`POST`):**
   - URL: `https://myfittrack.io.vn/api/v1/auth/login`
   - Body (`raw` → `JSON`):
     ```json
     {
       "email": "<ADMIN_EMAIL>",
       "password": "<ADMIN_PASSWORD>"
     }
     ```
   - Kỳ vọng: `200 OK`, trả về `token` (Sanctum Bearer token) và `user` với `role: "admin"`. Copy giá trị `token`.
3. **Test Protected Admin API (`GET`):**
   - URL: `https://myfittrack.io.vn/api/v1/admin/stats?range=30d`
   - Tab **Authorization** → Type: `Bearer Token` → dán `token` vừa lấy.
   - Kỳ vọng: `200 OK`, trả về đầy đủ `kpis`, `ai_exercise_plan`, `ai_pose`, `top_exercises` từ dữ liệu demo đã seed.

## 14. Mobile App (Android Studio) — Lấy code, build & chứng minh kết nối Backend VPS
App Android nằm ngay trong thư mục `mobile/` của cùng repository (Kotlin + Gradle, `minSdk 26`, `compileSdk 35`).

### 14.1. Lấy code & mở project trong Android Studio
Trên máy cá nhân (nếu chưa clone):
```bash
git clone https://github.com/Quanchan-tr/fittrack-AI.git
```
Mở **Android Studio** → **Open** → chọn thư mục **`fittrack-AI/mobile`** (lưu ý: mở thư mục `mobile/`, **không** mở thư mục gốc `fittrack-AI/`). Đợi Gradle sync lần đầu hoàn tất.

### 14.2. Trỏ Mobile App về domain VPS của bạn
Mở file `mobile/app/build.gradle.kts`, kiểm tra/sửa 2 dòng `buildConfigField` thành domain VPS của bạn:
```kotlin
buildConfigField("String", "API_BASE_URL", "\"https://myfittrack.io.vn/api/v1/\"")
buildConfigField("String", "POSE_WS_URL", "\"wss://myfittrack.io.vn\"")
```
Sau khi sửa, bấm **Sync Now** trên thanh thông báo của Android Studio.

### 14.3. Build & chạy app
- **Chạy trực tiếp trên Android Studio:** Chọn Android Emulator (API 26+, khuyến nghị API 35) hoặc điện thoại Android thật (đã bật *USB Debugging*) → bấm nút **Run** (`Shift + F10`).
- **Hoặc build file APK bằng dòng lệnh:**
  ```bash
  cd mobile
  ./gradlew assembleDebug
  # File APK xuất ra tại: mobile/app/build/outputs/apk/debug/app-debug.apk
  ```

### 14.4. Chứng minh Mobile App đã ping tới Backend VPS
1. Trong Android Studio, mở tab **Logcat** (lọc theo `OkHttp` hoặc `com.fittrack.app`).
2. Trên app Mobile vừa mở, đăng nhập bằng `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
3. Quay màn hình **Logcat** + **màn hình app**:
   - Logcat hiển thị request `POST https://myfittrack.io.vn/api/v1/auth/login` → `200 OK` và các request `GET .../api/v1/...` tiếp theo.
   - App vào thẳng màn hình chính và hiển thị đúng dữ liệu demo 90 ngày (XP, lịch tập, dinh dưỡng, cộng đồng) đồng bộ trực tiếp từ PostgreSQL trên VPS.

## Cập nhật về sau (ghi chú cuối video)
```bash
cd ~/fittrack-AI && ./deploy.sh
```

## Xử lý lỗi thường gặp
| Triệu chứng | Nguyên nhân / cách xử lý |
|---|---|
| `DB_PASSWORD must be set` | Chưa đặt `DB_PASSWORD` hoặc thiếu symlink `.env` (bước 6) |
| Build bị `Killed` | Hết RAM → kiểm tra swap (`free -h`) |
| certbot thất bại | DNS chưa trỏ về VPS, hoặc cổng 80 bị chặn |
| 500 / `No application encryption key` | `APP_KEY` trống; sửa `.env` rồi `docker compose up -d --force-recreate` |
| Pose realtime không kết nối | Thiếu block `/ws/` trong Nginx |
