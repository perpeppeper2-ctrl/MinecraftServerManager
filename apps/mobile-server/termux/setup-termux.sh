#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

echo "=== MC Mobile Server Host Setup (Android Termux) ==="
pkg update -y
pkg install -y openjdk-21 nodejs

if command -v termux-wake-lock >/dev/null 2>&1; then
  termux-wake-lock || true
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

if [ ! -d "$APP_DIR/dist" ]; then
  echo "Building mobile UI..."
  cd "$APP_DIR"
  npm install
  npm run build
fi

export MC_MOBILE_AGENT_HOST="${MC_MOBILE_AGENT_HOST:-127.0.0.1}"
export MC_MOBILE_AGENT_PORT="${MC_MOBILE_AGENT_PORT:-8787}"
export MC_MOBILE_WORK_DIR="${MC_MOBILE_WORK_DIR:-$HOME/mc-mobile-server}"

echo "Open http://${MC_MOBILE_AGENT_HOST}:${MC_MOBILE_AGENT_PORT} in your phone browser"
exec node "$SCRIPT_DIR/termux-server-agent.mjs"
