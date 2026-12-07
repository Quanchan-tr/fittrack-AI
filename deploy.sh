#!/bin/bash
# Dừng script ngay lập tức nếu có bất kỳ lệnh nào bị lỗi
set -e

echo "🚀 [1/4] Kéo mã nguồn mới nhất từ GitHub..."
git fetch origin main
git reset --hard origin/main

echo "📦 [2/4] Build và khởi động lại các Container..."
docker compose up -d --build

echo "🗄️ [3/4] Chạy cập nhật Cơ sở dữ liệu (Migration)..."
docker compose exec -T backend php artisan migrate --force

echo "⚡ [4/4] Tối ưu hóa bộ nhớ Cache Laravel..."
docker compose exec -T backend php artisan optimize

echo "🎉 ===> TRIỂN KHAI TỰ ĐỘNG THÀNH CÔNG (DEPLOY SUCCESSFUL) <==="