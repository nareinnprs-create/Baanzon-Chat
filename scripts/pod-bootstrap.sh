#!/bin/bash
# Runs on every container start (container overlay is ephemeral, /workspace persists).
# Re-provisions the native stack if the container was restarted, then ensures supervisord.
exec >> /workspace/bootstrap.log 2>&1
echo "[bootstrap] start $(date -u +%FT%TZ)"

for _ in $(seq 1 30); do
  if getent hosts github.com >/dev/null 2>&1; then break; fi
  sleep 2
done

if ! command -v node >/dev/null 2>&1 || ! command -v mongod >/dev/null 2>&1 ||
  ! command -v meilisearch >/dev/null 2>&1 || [ ! -f /etc/supervisor/conf.d/baanzon.conf ]; then
  bash /workspace/provision-pod.sh
fi

if [ -f /workspace/voice-tts/install.sh ] &&
  ! /usr/bin/python3.12 -c 'import torch, numpy, transformers, onnxruntime, kokoro_onnx, sentencepiece' >/dev/null 2>&1; then
  bash /workspace/voice-tts/install.sh
  supervisorctl restart baanzon-voice >/dev/null 2>&1 || true
fi

supervisord -c /etc/supervisor/supervisord.conf 2>/dev/null || true
sleep 2
supervisorctl reread >/dev/null 2>&1 || true
supervisorctl update >/dev/null 2>&1 || true
# Only the active slot should serve; the inactive slot is staged by the next deploy.
PORT=$(cat /workspace/data/active-port 2>/dev/null | tr -dc 0-9)
if [ "$PORT" = "3091" ]; then
  supervisorctl stop baanzon-api >/dev/null 2>&1 || true
else
  supervisorctl stop baanzon-api-next >/dev/null 2>&1 || true
fi

# Runpod's OOM monitor counts reclaimable page cache; drop it after apt/pip work.
sync
rm -rf /root/.cache/pip /tmp/mtools.deb /tmp/mongo.tgz /tmp/meili-* 2>/dev/null || true
/usr/bin/python3.12 - <<'PY' 2>/dev/null || true
import os
roots = ("/root/.cache", "/tmp", "/usr/local/lib/python3.12", "/usr/lib/python3",
         "/workspace/models", "/workspace/baanzon", "/workspace/baanzon-next", "/opt/searxng-src")
for root in roots:
    for dp, _, fs in os.walk(root):
        for f in fs:
            p = os.path.join(dp, f)
            try:
                fd = os.open(p, os.O_RDONLY)
                os.posix_fadvise(fd, 0, 0, os.POSIX_FADV_DONTNEED)
                os.close(fd)
            except Exception:
                pass
PY
echo "[bootstrap] done $(date -u +%FT%TZ)"
supervisorctl status || true
