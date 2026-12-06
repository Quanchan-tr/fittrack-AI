# FitTrack AI — Nền tảng Theo dõi Thể hình 3D, AI Workout Planner & Pose Check

<div align="center">

![FitTrack AI](https://img.shields.io/badge/FitTrack%20AI-Full--Stack_Web_%26_Android-FF5722?style=for-the-badge&logo=flame&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js%2014-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-000000?style=for-the-badge&logo=threedotjs&logoColor=white)
![Android](https://img.shields.io/badge/Android%20Kotlin-3DDC84?style=for-the-badge&logo=android&logoColor=black)
![Laravel](https://img.shields.io/badge/Laravel%2011-FF2D20?style=for-the-badge&logo=laravel&logoColor=white)
![Python](https://img.shields.io/badge/FastAPI%20%2B%20MediaPipe-3776AB?style=for-the-badge&logo=python&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL%2016-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker%20Compose-2496ED?style=for-the-badge&logo=docker&logoColor=white)

**Nền tảng theo dõi luyện tập, dinh dưỡng và chỉ số cơ thể đa nền tảng (Web + Android), tích hợp nhân vật 3D Modular RPG, AI Workout Planner và chấm điểm kỹ thuật 13 bài tập qua Computer Vision (MediaPipe).**

[Tính năng](#-tính-năng-cốt-lõi) • [Kiến trúc hệ thống](#-kiến-trúc-hệ-thống) • [Cài đặt & Chạy](#-hướng-dẫn-cài-đặt--khởi-chạy) • [API Endpoints](#-api-endpoints-apiv1) • [Cấu trúc dự án](#-cấu-trúc-thư-mục-dự-án)

</div>

---

## 📖 Giới thiệu

**FitTrack AI** (mã nguồn `fitness-leveling`) là đồ án ứng dụng Web & Mobile kết hợp quản lý tập luyện, dinh dưỡng, chỉ số cơ thể, mạng xã hội thể hình và hai phân hệ thông minh:
- **AI Workout Planner**: Sinh lịch tập tuần cá nhân hóa bằng LLM (Gemini / OpenAI-compatible) kết hợp validator chuẩn hóa (`Baseline v2.0.1`), hàng đợi bất đồng bộ (`GenerateWorkoutPlanJob`) và rule-engine dự phòng (`WorkoutPlanRuleEngine`).
- **Pose Check (Computer Vision)**: Nhận diện 33 khớp xương qua **MediaPipe BlazePose** kết hợp bộ luật góc khớp hình học để đếm rep, chấm điểm form và phản hồi lỗi kỹ thuật cho **13 bài tập** qua Camera thời gian thực (WebAssembly trên trình duyệt + WebSocket trên `pose-worker`) và phân tích video tải lên bất đồng bộ.

Hạ tầng được tối giản để dễ triển khai thực tế: **PostgreSQL 16 làm Single Source of Truth** (dữ liệu nghiệp vụ, `jobs` queue, `cache` & atomic locks, `idempotency_records`) và Docker Named Volume (`private_storage`, `public_storage`) dùng chung giữa Backend, Queue Worker và Python Pose Worker — không cần Redis hay S3/MinIO.

---

## ✨ Tính năng cốt lõi

### 1. 🧍 Nhân vật 3D Modular & Gamification (Web Three.js + Android)
- **Nhân vật 3D Voxel tùy biến** (`CharacterCanvas`, `ModularVoxelCharacter`, `WardrobeModal`, `CharacterViewerActivity`) trang bị theo 7 slot: `headwear`, `hair`, `top`, `bottom`, `shoes`, `accessory`, `special`.
- Hệ thống RPG: tích lũy **XP**, lên **Level**, chỉ số **STR / END / AGI**, chuỗi **Streak** và nhiệm vụ hằng ngày (**Daily Quests**).

### 2. 🏋️ Luyện tập, Lịch tuần & Thư viện 1.300+ Bài tập
- Kho bài tập kèm GIF minh họa, lọc theo nhóm cơ, dụng cụ và bài tập hỗ trợ Pose Check (`/exercises` trên Web, tab **Thư viện bài tập** trên Android).
- Quản lý **Lịch tập (Routines)** gắn theo các ngày trong tuần (`T2`–`CN`), tạo/chỉnh sửa routine, phân trang danh sách lịch tập trên Android (hiển thị 3 lịch đầu + nút *Xem thêm*).
- Theo dõi buổi tập trực tiếp (`/workout`, `/workout/live`, `ActiveWorkoutActivity`): đếm giờ nghỉ, ghi nhận từng hiệp (kg, reps, hoàn thành) và tự cộng XP khi kết thúc.

### 3. 🦴 Pose Check — 13 Bài tập (Camera Realtime & Upload Video)
Hỗ trợ đầy đủ **13 bài tập** với bộ rule chuẩn hóa:
`Squat` • `Push-up` • `Plank` • `Lunge` • `Glute Bridge` • `Jumping Jack` • `Mountain Climber` • `Wall Sit` • `Bicep Curl` • `Shoulder Press` • `Deadlift` • `Sit-up` • `Lateral Raise`

- **Web (`/ai-coach`)**:
  - 3 bài cơ bản (`Squat`, `Push-up`, `Plank`) chạy **MediaPipe cục bộ** ngay trên trình duyệt (WebAssembly/WebGL).
  - 10 bài mở rộng stream khung hình qua **WebSocket** `/ws/pose-stream/{exercise_type}` tới `pose-worker`.
  - Hỗ trợ tải video lên phân tích trực tiếp và đồng bộ phiên về server.
- **Android (`AiPoseCoachActivity` & `AiPoseActiveSessionActivity`)**:
  - **Camera trực tiếp (CameraX → WebSocket)**: Vẽ khung xương realtime (`PoseOverlayView`), hiển thị số rep, góc khớp, trạng thái, đọc phản hồi bằng giọng nói (TTS) và nút kết nối lại khi rớt mạng.
  - **Tải video lên để kiểm tra**: Chọn video `MP4`/`MOV` (≤ 100 MB) gửi lên `POST /api/v1/pose-check/upload`, tự động poll `GET /api/v1/pose-check/sessions/{id}` để hiển thị điểm số, số rep chuẩn/cần chỉnh, xếp loại và góp ý kỹ thuật.

### 4. ✨ AI Workout Planner
- Sinh lịch tập theo mục tiêu, kinh nghiệm, số buổi/tuần và dụng cụ hiện có qua endpoint `/api/v1/ai/exercise-plan` (đồng bộ) hoặc `/api/v1/ai/exercise-plan/async` (qua Queue Job).
- Chuẩn hóa kết quả bằng `WorkoutPlanValidator` (Baseline v2.0.1), fallback qua `WorkoutPlanRuleEngine` khi LLM lỗi/timeout, và áp dụng trực tiếp thành lịch tuần bằng `POST /api/v1/routines/apply-ai-schedule`.

### 5. 🥗 Dinh dưỡng & Chỉ số Cơ thể (`/nutrition`, `/metrics`)
- Nhật ký bữa ăn (Sáng, Trưa, Tối, Bữa phụ) với bộ dữ liệu món ăn Việt Nam (`nutrition_dataset`), tự tính tổng Calo, Protein, Carbs, Fat.
- Theo dõi chỉ số cơ thể: Cân nặng, Chiều cao, BMI, tỷ lệ mỡ cơ thể (Deurenberg) và biểu đồ tiến độ.

### 6. 🌐 Cộng đồng (`/community`)
- Đăng bài kèm nhiều ảnh/video, đính kèm snapshot buổi tập hoặc bữa ăn.
- Thả tim, bình luận, thả tim bình luận, theo dõi (Follow) và gợi ý vận động viên.

### 7. 🛡️ Admin Console & AI Observability (`/admin` trên Web & Mobile Admin)
- Thống kê KPI hệ thống, quản trị Users (ban/unban, restore), Exercises & Exercise Reports, Foods, Community Posts/Comments.
- Trang **AI & Pose Check Observability** (`/admin/ai`): theo dõi telemetry, judge metrics và audit log chi tiết của các phiên AI Planner & Pose Check.

---

## 🏗️ Kiến trúc hệ thống

```text
+--------------------------------------+      +--------------------------------------+
|      WEB CLIENT (Next.js 14)         |      |    MOBILE CLIENT (Android Kotlin)    |
|  - Three.js / R3F (3D Character)     |      |  - CameraX + PoseOverlayView         |
|  - Edge MediaPipe (Squat/Push/Plank) |      |  - Retrofit + OkHttp + Coroutines    |
+------------------+-------------------+      +------------------+-------------------+
                   |                                             |
                   |  HTTPS REST (/api/v1) + WSS (/ws/pose-stream)
                   v                                             v
+------------------------------------------------------------------------------------+
|                          LARAVEL 11 MONOLITH API (:8000)                           |
|  - Sanctum Auth + Email OTP/Reset + Ban Check                                      |
|  - Idempotency Middleware (DB Locks) & Rate Throttling                             |
|  - AiOrchestrationService (Gemini/OpenAI + Baseline v2.0.1 + Rule Engine Fallback) |
|  - PrivateVideoStorageService (storage/app/private)                                |
+----------+-----------------------+--------------------------+----------------------+
           |                       |                          |
    (SQL + Queue + Locks)   (Shared Volumes)          (LLM API / OpenAI-compat)
           v                       v                          v
+-----------------------------+  +------------------+  +-----------------------------+
|       POSTGRESQL 16         |  |  Docker Volumes  |  |  Gemini / OpenAI-compat API |
|  - Domain Tables (UUID)     |  | - private_storage|  +-----------------------------+
|  - Queue (`jobs`)           |  | - public_storage |
|  - Cache & Idempotency      |  +--------+---------+
+--------------+--------------+           ^
               |                          | (Direct file read)
               v                          |
+-----------------------------+           |    +-------------------------------------+
|    LARAVEL QUEUE WORKER     +-----------)--->|    PYTHON POSE WORKER (:8001)       |
|  pose_processing, default   |  POST /v1/     |  - FastAPI + MediaPipe + OpenCV     |
+-----------------------------+  process-video |  - REST /v1/process-video           |
                                               |  - WS   /ws/pose-stream/{exercise}  |
                                               +-------------------------------------+
```

### Tech Stack
- **Web Frontend**: Next.js 14 (`14.2.24`), React 18, TypeScript 5, Tailwind CSS 3, Three.js + `@react-three/fiber`, `@mediapipe/tasks-vision`, Zustand, Lucide React.
- **Android App**: Kotlin, ViewBinding, Material Components, Jetpack Navigation, Retrofit `2.11.0`, OkHttp `4.12.0`, CameraX `1.4.1`, Kotlin Coroutines (`minSdk 26`, `targetSdk 35`).
- **Backend API**: PHP 8.3+, Laravel 11, Laravel Sanctum 4, `opis/json-schema`, PostgreSQL Database Queue & Cache Driver.
- **Pose Worker**: Python 3.11+, FastAPI, Uvicorn, MediaPipe `0.10.14`, OpenCV Headless, NumPy, Pydantic v2.
- **Database**: PostgreSQL 16 (UUID primary keys, JSONB, Soft Deletes).

---

## 🚀 Hướng dẫn Cài đặt & Khởi chạy

### Cách 1: Chạy toàn bộ hệ thống với Docker Compose (Khuyến nghị)

**Yêu cầu**: Đã cài đặt và bật **Docker Desktop**.

1. **Chuẩn bị biến môi trường**:
   ```bash
   cp backend/.env.example backend/.env
   cp frontend/.env.example frontend/.env.local
   ```
   *(Nếu dùng AI Workout Planner live, cập nhật `AI_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL_NAME` trong `backend/.env`.)*

2. **Khởi chạy các container**:
   - Chạy production build:
     ```bash
     docker compose up -d --build
     ```
   - Hoặc chạy môi trường dev có hot-reload và mở cổng Postgres `5432`:
     ```bash
     docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
     ```

3. **Chạy Migration & Seed dữ liệu**:
   - **Khởi tạo đầy đủ dữ liệu mẫu 90 ngày (User + Admin)**:
     ```bash
     docker compose exec backend php artisan migrate
     docker compose exec backend php artisan app:seed-demo
     ```
     Tài khoản demo (dùng được cả User App và Admin Console `/admin`):
     - Email: `demo@fittrack.vn` | Mật khẩu: `123123123`
     - Các tùy chọn khác: `php artisan app:seed-demo --fresh` (reset sạch DB trước khi seed) hoặc `php artisan app:clear-showcase-data` (xóa riêng dữ liệu mẫu).
   - **Hoặc chỉ nạp dữ liệu nền (danh mục bài tập, thực phẩm, vật phẩm 3D)**:
     ```bash
     docker compose exec backend php artisan migrate --seed
     ```

4. **Truy cập dịch vụ**:
   - 🌐 **Web App**: [http://localhost:3000](http://localhost:3000)
   - 🔌 **Laravel API**: [http://localhost:8000/api/v1](http://localhost:8000/api/v1)
   - 🧠 **Pose Worker Swagger Docs** *(khi `APP_ENV=local`)*: [http://localhost:8001/docs](http://localhost:8001/docs)

---

### Cách 2: Chạy riêng Web Frontend

```bash
cd frontend
npm install
npm run type-check
npm test
npm run dev
```
Mở [http://localhost:3000](http://localhost:3000).

---

### Cách 3: Build & Chạy Android Mobile App

1. Mở thư mục `mobile/` bằng **Android Studio** (JDK 17, Android SDK 35).
2. Kiểm tra `API_BASE_URL` và `POSE_WS_URL` trong [mobile/app/build.gradle.kts](mobile/app/build.gradle.kts) (hoặc đổi URL server trong màn **Cài đặt** khi test local).
3. Build APK debug qua Gradle:
   ```bash
   cd mobile
   ./gradlew :app:assembleDebug
   ```
   *(Trên Windows có dấu tiếng Việt trong đường dẫn, chạy trong `cmd` với `chcp 65001` hoặc từ đường dẫn ngắn 8.3 nếu `gradlew.bat` gặp lỗi truy cập `gradle-wrapper.jar`.)*

---

## 📡 API Endpoints (`/api/v1`)

| Nhóm | Method | Endpoint | Auth | Mô tả |
|---|---|---|---|---|
| **Auth** | `POST` | `/auth/register`, `/auth/login`, `/auth/verify-email`, `/auth/forgot-password`, `/auth/reset-password` | Public | Đăng ký, đăng nhập, xác thực OTP email & đặt lại mật khẩu |
| **Profile** | `GET` / `PUT` / `POST` | `/auth/me`, `/auth/stats`, `/auth/profile`, `/auth/avatar`, `/auth/logout` | User | Hồ sơ, thống kê cá nhân, đổi avatar, đăng xuất |
| **Catalog** | `GET` / `POST` | `/exercises`, `/exercises/{id}`, `/exercises/{id}/report`, `/foods`, `/foods/{id}` | Public / User | Danh sách 1.300+ bài tập, thực phẩm VN, đóng góp & báo lỗi |
| **3D Avatar** | `GET` / `POST` | `/avatar`, `/avatar/equip` | User | Tủ đồ 3D & trang bị vật phẩm cho nhân vật |
| **Workouts** | `GET` / `POST` / `PUT` / `DELETE` | `/workout-logs`, `/workout-logs/{id}/sets`, `/workout-logs/{id}/complete`, `/routines`, `/routines/apply-ai-schedule` | User | Nhật ký buổi tập, hiệp tập, lịch tuần & áp dụng lịch AI |
| **Nutrition & Metrics** | `GET` / `POST` / `DELETE` | `/nutrition-logs`, `/body-metrics` | User | Nhật ký dinh dưỡng & chỉ số cơ thể |
| **Community** | `GET` / `POST` / `DELETE` | `/community/posts`, `/community/media`, `/community/posts/{id}/like`, `/community/posts/{id}/comments`, `/community/users/{id}/follow` | User | Bảng tin, upload ảnh/video, like, comment, follow |
| **AI Planner** | `POST` / `GET` | `/ai/exercise-plan`, `/ai/exercise-plan/async`, `/ai/exercise-plan/latest` | User | Sinh lịch tập AI đồng bộ/bất đồng bộ (throttle + idempotency) |
| **Pose Check** | `POST` / `GET` | `/pose-check/realtime/result`, `/pose-check/upload`, `/pose-check/sessions`, `/pose-check/sessions/{id}` | User | Lưu kết quả camera, upload video MP4/MOV & poll kết quả |
| **Pose WS** | `WS` | `/ws/pose-stream/{exercise_type}` *(trên `pose-worker`)* | Stream | Stream khung hình camera & nhận `keypoints`, `rep_event`, `score` |
| **Admin** | `GET` / `POST` / `PUT` / `PATCH` / `DELETE` | `/admin/stats`, `/admin/ai/*`, `/admin/users/*`, `/admin/exercises/*`, `/admin/foods/*`, `/admin/community/*` | Admin | KPI, AI/Pose audit logs & kiểm duyệt dữ liệu |

---

## 📁 Cấu trúc thư mục dự án

```text
fitness-leveling/
├── docker-compose.yml               # Orchestration: frontend, backend, queue-worker, pose-worker, postgres
├── docker-compose.dev.yml           # Override cho local dev (hot-reload & mở port 5432)
├── README.md
├── frontend/                        # Next.js 14 App Router + Three.js + MediaPipe Web
│   ├── package.json
│   └── src/
│       ├── app/                     # /, /dashboard, /workout, /exercises, /nutrition, /metrics, /ai-coach, /community, /profile, /settings, /admin/*
│       ├── components/              # 3D character, workout, nutrition, community, ai, admin UI
│       ├── hooks/                   # usePoseDetection.ts
│       └── lib/                     # poseRuleEngine.ts, adminApi.ts, api...
├── mobile/                          # Native Android App (Kotlin + XML + CameraX)
│   └── app/src/main/
│       ├── java/com/fittrack/app/
│       │   ├── data/                # ApiClient, ApiService, SessionManager, Models
│       │   └── ui/                  # dashboard, workout, aipose (PoseExerciseCatalog, PoseOverlayView), nutrition, metrics, community, character, admin
│       └── res/                     # layouts, drawables, values, values-night
├── backend/                         # Laravel 11 Monolith API
│   ├── composer.json
│   ├── app/
│   │   ├── Console/Commands/        # app:seed-demo, app:clear-showcase-data
│   │   ├── Http/Controllers/Api/V1/ # Auth, Exercise, Food, Avatar, Workout, Routine, Nutrition, Metrics, Community, Ai, PoseCheck, Admin/*
│   │   ├── Jobs/                    # GenerateWorkoutPlanJob, ProcessPoseCheckJob
│   │   ├── Models/                  # User, Exercise, Food, WorkoutRoutine, WorkoutLog, PoseCheckSession, AiPlanAuditLog...
│   │   └── Services/                # Ai/ (AiOrchestrationService, WorkoutPlanRuleEngine, Baseline), Pose/, Gamification/
│   ├── database/
│   │   ├── migrations/              # PostgreSQL UUID schema, jobs, cache, idempotency_records
│   │   └── seeders/                 # ExerciseDatasetSeeder, Food, Wardrobe, ShowcaseDataSeeder
│   └── routes/api.php
├── pose-worker/                     # Python FastAPI + MediaPipe Computer Vision Worker
│   ├── requirements.txt
│   └── app/
│       ├── cv/                      # mediapipe_extractor.py, angle_math.py
│       ├── rules/                   # pose_rules.json, realtime_evaluator.py, bodyweight_rules.py, weighted_rules.py, squat/pushup/plank
│       ├── schemas/                 # request.py, response.py
│       └── main.py                  # /health, POST /v1/process-video, WS /ws/pose-stream/{exercise_type}
└── docs/                            # Tài liệu kiến trúc & logic dự án
```

---

## 🔒 Bảo mật & Toàn vẹn dữ liệu

- **Biến môi trường**: Toàn bộ secrets, DB credentials và LLM API keys được nạp qua `.env` (không commit vào Git).
- **Video riêng tư**: Video Pose Check upload được lưu tại `storage/app/private` trên volume nội bộ, không mở URL public ra ngoài.
- **Xác thực & Chống trùng lặp**: Laravel Sanctum Bearer Token, kiểm tra khóa tài khoản (`EnsureUserNotBanned`), UUID primary keys, Rate Throttling cho Auth/AI và `Idempotency-Key` locks ở các endpoint ghi dữ liệu quan trọng.
