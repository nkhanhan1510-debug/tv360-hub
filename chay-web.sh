#!/usr/bin/env bash
# Chạy TV360 Sports Content Hub trên macOS / Linux
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "[LỖI] Chưa cài Node.js. Tải bản LTS tại https://nodejs.org rồi chạy lại."
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "Đang cài thư viện lần đầu, vui lòng chờ 1-3 phút..."
  npm install || { echo "[LỖI] npm install thất bại."; exit 1; }
fi

echo "Mở trình duyệt: http://localhost:5173"
( sleep 3; (open http://localhost:5173 || xdg-open http://localhost:5173) >/dev/null 2>&1 ) &
npm run dev -- --port 5173 --host
