#!/bin/bash
# One-time pod provision for Baanzon Chat (Ubuntu 22.04 CPU pod, everything native).
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg openssl supervisor jq rsync git

# ---- Node 24 (matches .nvmrc 24.16.0) ----
if ! command -v node >/dev/null || [ "$(node -v | cut -c2- | cut -d. -f1)" != 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash - >/dev/null 2>&1
  apt-get install -y -qq nodejs
fi

# MongoDB Database Tools (mongodump for backups)
echo "Installing MongoDB Database Tools..."
curl -fsSL -o /tmp/mtools.deb "https://fastdl.mongodb.org/tools/db/mongodb-database-tools-ubuntu2204-x86_64-100.10.0.deb" 2>/dev/null
dpkg -i /tmp/mtools.deb > /dev/null 2>&1 || true

# SearXNG search engine (for web search in agents)
if [ ! -d /opt/searxng-src ]; then
  git clone --depth 1 https://github.com/searxng/searxng /opt/searxng-src
  # SearXNG requires Python 3.11+ (tomllib); base image ships 3.12 alongside 3.10.
  /usr/bin/python3.12 -m pip install -q --ignore-installed blinker -r /opt/searxng-src/requirements.txt gunicorn
  /usr/bin/python3.12 -m pip uninstall -y -q searxng 2>/dev/null || true
fi
mkdir -p /etc/searxng
if [ ! -f /etc/searxng/secret_key ]; then
  umask 077
  openssl rand -hex 32 > /etc/searxng/secret_key
fi
printf 'use_default_settings: true\nserver:\n  secret_key: "%s"\n  limiter: false\n  port: 8888\n  bind_address: "127.0.0.1"\nsearch:\n  formats:\n    - html\n    - json\n' "$(cat /etc/searxng/secret_key)" > /etc/searxng/settings.yml

# Cron for nightly backups
apt-get install -y -qq cron > /dev/null 2>&1 || true
echo "node: $(node -v)"

# ---- MongoDB server 8.0 (binary tarball; avoids apt repo roundtrips) ----
if ! command -v mongod >/dev/null; then
  cd /tmp
  curl -fsSL https://fastdl.mongodb.org/linux/mongodb-linux-x86_64-ubuntu2204-8.0.20.tgz -o mongo.tgz
  tar -xzf mongo.tgz
  install -m755 mongodb-linux-x86_64-*/bin/mongod /usr/local/bin/mongod
  install -m755 mongodb-linux-x86_64-*/bin/mongosh /usr/local/bin/mongosh || true
  rm -f mongo.tgz
fi
echo "mongod: $(mongod --version | head -1)"

# ---- Meilisearch 1.15.2 (latest releases need glibc 2.38+, Ubuntu 22.04 has 2.35) ----
if ! command -v meilisearch >/dev/null; then
  curl -fsSL "https://github.com/meilisearch/meilisearch/releases/download/v1.15.2/meilisearch-linux-amd64" -o /usr/local/bin/meilisearch
  chmod +x /usr/local/bin/meilisearch
fi
echo "meili: $(meilisearch --version 2>/dev/null || echo MISSING)"

# ---- cloudflared ----
if ! command -v cloudflared >/dev/null; then
  curl -fsSL https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /usr/local/bin/cloudflared
  chmod +x /usr/local/bin/cloudflared
fi
echo "cloudflared: $(cloudflared --version)"

# ---- supervisor config ----
cat >/etc/supervisor/conf.d/baanzon.conf <<'EOF'
[program:mongod]
command=/usr/local/bin/mongod --dbpath /workspace/data/mongodb --bind_ip 127.0.0.1 --wiredTigerCacheSizeGB 0.4
directory=/workspace/baanzon
autostart=true
autorestart=true
stopasgroup=true
stdout_logfile=/workspace/baanzon/logs/supervisor-mongod.log
redirect_stderr=true

[program:meilisearch]
command=/bin/bash -lc 'export MEILI_MASTER_KEY=$(grep -E "^MEILI_MASTER_KEY=" /workspace/baanzon/.env | cut -d= -f2-); exec meilisearch --db-path /workspace/data/meili_data --http-addr 0.0.0.0:7700 --no-analytics --max-indexing-memory 512MiB --max-indexing-threads 1'
directory=/workspace/baanzon
autostart=true
autorestart=true
stopasgroup=true
stdout_logfile=/workspace/baanzon/logs/supervisor-meili.log
redirect_stderr=true

[program:searxng]
command=gunicorn -b 127.0.0.1:8888 searx.webapp:app
directory=/opt/searxng-src
environment=SEARXNG_SETTINGS_PATH="/etc/searxng/settings.yml",PYTHONPATH="/opt/searxng-src"
autostart=true
autorestart=true
stdout_logfile=/workspace/baanzon/logs/searxng.log
redirect_stderr=true

[program:baanzon-gate]
command=/bin/bash -lc 'exec node /workspace/gate/pod-gate.js'
directory=/workspace
autostart=true
autorestart=true
stopasgroup=true
environment=ACTIVE_PORT_FILE="/workspace/data/active-port",GATE_PORT="3080",GATE_DEFAULT_PORT="3090"
stdout_logfile=/workspace/baanzon/logs/supervisor-gate.log
redirect_stderr=true

[program:baanzon-api]
command=/bin/bash -lc 'exec node api/server/index.js'
directory=/workspace/baanzon
autostart=true
autorestart=true
stopasgroup=true
environment=NODE_ENV="production",PORT="3090"
stdout_logfile=/workspace/baanzon/logs/supervisor-api.log
redirect_stderr=true

[program:baanzon-api-next]
command=/bin/bash -lc 'exec node api/server/index.js'
directory=/workspace/baanzon-next
autostart=true
autorestart=true
stopasgroup=true
environment=NODE_ENV="production",PORT="3091"
stdout_logfile=/workspace/baanzon-next/logs/supervisor-api.log
redirect_stderr=true

[program:cloudflared]
command=/bin/bash -lc 'export TUNNEL_TOKEN=$(grep -E "^TUNNEL_TOKEN=" /workspace/baanzon/.env | cut -d= -f2-); exec cloudflared tunnel run --token "$TUNNEL_TOKEN"'
directory=/workspace/baanzon
autostart=true
autorestart=true
stopasgroup=true
stdout_logfile=/workspace/baanzon/logs/supervisor-tunnel.log
redirect_stderr=true

[program:baanzon-scraper]
command=/bin/bash -lc 'exec node /workspace/pod-scraper.js'
directory=/workspace
autostart=true
autorestart=true
stopasgroup=true
environment=CRW_PORT="3999"
stdout_logfile=/workspace/baanzon/logs/supervisor-scraper.log
redirect_stderr=true

[program:baanzon-telemetry-retention]
command=/bin/bash -lc 'while true; do sleep 3600; PORT=$(cat /workspace/data/active-port 2>/dev/null); if [ "$PORT" = "3090" ]; then DIR=/workspace/baanzon; else DIR=/workspace/baanzon-next; fi; NODE_PATH="$DIR/node_modules" node /workspace/telemetry-retention.js >> /workspace/data/telemetry-retention.log 2>&1; done'
directory=/workspace
autostart=true
autorestart=true
stopasgroup=true
stdout_logfile=/workspace/baanzon/logs/supervisor-retention.log
redirect_stderr=true

[program:baanzon-notification-digest]
command=/bin/bash -lc 'while true; do sleep 3600; PORT=$(cat /workspace/data/active-port 2>/dev/null); if [ "$PORT" = "3090" ]; then DIR=/workspace/baanzon; else DIR=/workspace/baanzon-next; fi; NODE_PATH="$DIR/node_modules" node /workspace/notification-digest.js >> /workspace/data/notification-digest.log 2>&1; done'
directory=/workspace
autostart=true
autorestart=true
stopasgroup=true
stdout_logfile=/workspace/baanzon/logs/supervisor-digest.log
redirect_stderr=true

[program:baanzon-voice]
command=/bin/bash -lc 'exec /usr/bin/python3.12 /workspace/voice-tts/server.py --port 8471'
directory=/workspace/voice-tts
autostart=true
autorestart=true
stopasgroup=true
environment=VOICE_MODELS_DIR="/workspace/models"
stdout_logfile=/workspace/baanzon/logs/supervisor-voice.log
redirect_stderr=true
EOF

mkdir -p /workspace/data/mongodb /workspace/data/meili_data /workspace/baanzon/logs /workspace/baanzon/images /workspace/baanzon/uploads /workspace/baanzon-next/logs /workspace/gate
# Default the gate slot only when there is no prior choice on the volume.
[ -s /workspace/data/active-port ] || printf '3090' > /workspace/data/active-port
if [ -f "$(dirname "$0")/pod-gate.js" ]; then cp "$(dirname "$0")/pod-gate.js" /workspace/gate/pod-gate.js; fi
supervisord -c /etc/supervisor/supervisord.conf || true
sleep 3
supervisorctl reread && supervisorctl update || true
echo "PROVISION COMPLETE"
supervisorctl status || true
