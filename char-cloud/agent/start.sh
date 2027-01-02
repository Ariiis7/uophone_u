#!/usr/bin/env bash
set -euo pipefail

: "${VNC_WEB_USER:?Set VNC_WEB_USER in Railway Variables}"
: "${VNC_WEB_PASSWORD:?Set VNC_WEB_PASSWORD in Railway Variables}"
if [ "${#VNC_WEB_PASSWORD}" -lt 20 ]; then
  echo "VNC_WEB_PASSWORD must be at least 20 characters." >&2
  exit 1
fi

export PORT="${PORT:-8080}"
mkdir -p /data /run/nginx
chmod 700 /data
htpasswd -Bbc /data/.web-auth "$VNC_WEB_USER" "$VNC_WEB_PASSWORD"
chmod 600 /data/.web-auth

envsubst '$PORT' < /etc/nginx/templates/default.conf.template > /etc/nginx/sites-enabled/default

Xvfb :99 -screen 0 1440x1000x24 -ac +extension RANDR &
XVFB_PID=$!
fluxbox >/tmp/fluxbox.log 2>&1 &
FLUXBOX_PID=$!
x11vnc -display :99 -localhost -nopw -forever -shared -rfbport 5900 >/tmp/x11vnc.log 2>&1 &
VNC_PID=$!
websockify 127.0.0.1:6081 127.0.0.1:5900 >/tmp/websockify.log 2>&1 &
WS_PID=$!
nginx -g 'daemon off;' &
NGINX_PID=$!

cleanup() {
  kill "$NGINX_PID" "$WS_PID" "$VNC_PID" "$FLUXBOX_PID" "$XVFB_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

sleep 2
if [ -n "${UOUO_QQ:-}" ] && [ -n "${CHAR_INGEST_SECRET:-}" ] && [ -n "${CHAR_CLOUD_URL:-}" ]; then
  echo "Starting Char read-only collector."
  node /app/runner.js &
  AGENT_PID=$!
  wait "$AGENT_PID"
else
  echo "Private browser is ready. Collector is paused until UOUO_QQ and CHAR_INGEST_SECRET are configured."
  wait "$NGINX_PID"
fi
