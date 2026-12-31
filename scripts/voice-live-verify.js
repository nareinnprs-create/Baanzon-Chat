/**
 * Read-only live verification for Diya Voice on the active pod slot.
 *
 * Phase 1: mint a JWT for an internal team user and run /api/voice/tts ->
 * /api/voice/stt -> /api/diya/turn for en/hi/ta (status, engine, latency,
 * transcript quality).
 * Phase 2: POST /api/voice/session-token, connect to /api/voice/realtime with
 * subprotocols [token, 'baanzon.voice.v1'], verify 101 + ready frame +
 * protocol marker + no token echo in response headers, then stop/close.
 *
 * Run on the pod: node /tmp/voice-live-verify.js
 * Never prints JWTs, session tokens or user emails.
 */
const fs = require('fs');
const path = require('path');

const RELEASE = process.env.VOICE_RELEASE || '/workspace/baanzon';
const PORT = fs.readFileSync('/workspace/data/active-port', 'utf8').trim();

function envValue(key) {
  const line = fs
    .readFileSync(path.join(RELEASE, '.env'), 'utf8')
    .split(/\r?\n/)
    .find((l) => l.startsWith(`${key}=`));
  return line
    ? line
        .slice(key.length + 1)
        .replace(/^"|"$/g, '')
        .trim()
    : '';
}

function msSince(start) {
  return Math.round(Number(process.hrtime.bigint() - start) / 1e6);
}

async function main() {
  const jwt = require(path.join(RELEASE, 'node_modules/jsonwebtoken'));
  const WebSocket = require(path.join(RELEASE, 'node_modules/ws'));
  const { MongoClient } = require(path.join(RELEASE, 'node_modules/mongodb'));

  const client = new MongoClient(envValue('MONGO_URI') || 'mongodb://127.0.0.1:27017/LibreChat');
  await client.connect();
  const users = client.db().collection('users');
  let user = null;
  for (const name of ['narein21', 'chat_test']) {
    user = await users.findOne(
      { username: name },
      { projection: { _id: 1, username: 1, passwordVersion: 1 } },
    );
    if (user) break;
  }
  await client.close();
  if (!user) {
    throw new Error('no internal team user found (narein21/chat_test)');
  }

  const payload = {
    id: String(user._id),
    ...(typeof user.passwordVersion === 'number' ? { pv: user.passwordVersion } : {}),
  };
  const token = jwt.sign(payload, envValue('JWT_SECRET'), { expiresIn: '10m' });
  const base = `http://127.0.0.1:${PORT}`;
  console.log(
    JSON.stringify({
      phase: 'setup',
      port: PORT,
      user: user.username,
      hasPasswordVersion: typeof user.passwordVersion === 'number',
      pvIncluded: 'pv' in payload,
    }),
  );

  // Phase 1: TTS -> STT -> Diya turn for en/hi/ta.
  const cases = [
    ['en', 'Hello, I am Diya. It is good to hear you.', 'What is the capital of India?'],
    ['hi', 'नमस्ते, मैं दिया हूँ। आपसे मिलकर अच्छा लगा।', 'भारत की राजधानी क्या है?'],
    ['ta', 'வணக்கம், நான் தியா. உங்களை சந்திப்பதில் மகிழ்ச்சி.', 'இந்தியாவின் தலைநகரம் என்ன?'],
  ];

  async function sttCall(audioBase64, language) {
    const started = process.hrtime.bigint();
    const res = await fetch(`${base}/api/voice/stt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(language ? { audio: audioBase64, language } : { audio: audioBase64 }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      status: res.status,
      ms: msSince(started),
      language: data.language ?? null,
      text: typeof data.text === 'string' ? data.text : '',
      error: data.error ?? null,
    };
  }

  for (const [lang, text, question] of cases) {
    const ttsStart = process.hrtime.bigint();
    const tts = await fetch(`${base}/api/voice/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ text, lang }),
    });
    const audio = Buffer.from(await tts.arrayBuffer());
    const ttsInfo = {
      phase: 'tts',
      lang,
      status: tts.status,
      ms: msSince(ttsStart),
      bytes: audio.length,
      engine: tts.headers.get('x-voice-engine'),
      contentType: tts.headers.get('content-type'),
    };
    if (!tts.ok || audio.length === 0) {
      ttsInfo.error = audio.toString('utf8').slice(0, 120);
      console.log(JSON.stringify(ttsInfo));
      continue;
    }
    console.log(JSON.stringify(ttsInfo));

    const b64 = audio.toString('base64');
    const auto = await sttCall(b64);
    const quality = (heard) =>
      heard.text
        ? {
            chars: heard.text.length,
            expectedChars: text.length,
            lenRatio: Number((heard.text.length / text.length).toFixed(2)),
          }
        : null;
    console.log(
      JSON.stringify({
        phase: 'stt',
        lang,
        mode: 'auto',
        ...auto,
        quality: quality(auto),
      }),
    );

    let heard = auto;
    if (!auto.text || auto.language !== lang) {
      const hinted = await sttCall(b64, lang);
      console.log(
        JSON.stringify({
          phase: 'stt',
          lang,
          mode: 'hinted',
          ...hinted,
          quality: quality(hinted),
        }),
      );
      if (!heard.text) heard = hinted;
    }

    const turnText = heard.text || question;
    const turnStart = process.hrtime.bigint();
    const turn = await fetch(`${base}/api/diya/turn`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ text: turnText, history: [] }),
    });
    const turnData = await turn.json().catch(() => ({}));
    console.log(
      JSON.stringify({
        phase: 'turn',
        lang,
        input: heard.text ? 'stt-transcript' : 'original-question',
        status: turn.status,
        ms: msSince(turnStart),
        replyLanguage: turnData.language ?? null,
        reply: typeof turnData.reply === 'string' ? turnData.reply.slice(0, 160) : null,
        error: turnData.error ?? null,
      }),
    );
  }

  // Phase 2: session-token + WebSocket protocol v1 handshake.
  const stStart = process.hrtime.bigint();
  const stRes = await fetch(`${base}/api/voice/session-token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({}),
  });
  const stData = await stRes.json().catch(() => ({}));
  console.log(
    JSON.stringify({
      phase: 'session-token',
      status: stRes.status,
      ms: msSince(stStart),
      expiresIn: stData.expiresIn ?? null,
      protocol: stData.protocol ?? null,
      tokenPresent: typeof stData.token === 'string' && stData.token.length > 0,
    }),
  );
  if (!stRes.ok || typeof stData.token !== 'string') {
    throw new Error(`session-token failed: ${stRes.status}`);
  }

  const wsResult = await new Promise((resolve) => {
    const out = {
      phase: 'ws',
      upgradeStatus: null,
      open: false,
      negotiatedProtocol: null,
      tokenLeakedInHeaders: null,
      tokenLeakedInFrames: false,
      ready: null,
      frames: [],
      errors: [],
    };
    const ws = new WebSocket(
      `ws://127.0.0.1:${PORT}/api/voice/realtime`,
      [stData.token, 'baanzon.voice.v1'],
      {
        headers: { Origin: `http://127.0.0.1:${PORT}` },
        handshakeTimeout: 15000,
      },
    );
    let done = false;
    let stopTimer = null;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (stopTimer) clearTimeout(stopTimer);
      try {
        ws.terminate();
      } catch {
        /* already closed */
      }
      resolve(out);
    };
    const timer = setTimeout(() => {
      out.errors.push('timeout waiting for ready/close');
      finish();
    }, 25000);

    ws.on('upgrade', (res) => {
      out.upgradeStatus = res.statusCode;
      out.negotiatedProtocol = res.headers['sec-websocket-protocol'] || null;
      const raw = (res.rawHeaders || []).map(String);
      out.tokenLeakedInHeaders = raw.some((value) => value.includes(stData.token));
    });
    ws.on('open', () => {
      out.open = true;
    });
    ws.on('message', (data) => {
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        out.frames.push('non-json');
        return;
      }
      if (JSON.stringify(msg).includes(stData.token)) out.tokenLeakedInFrames = true;
      out.frames.push(msg.type);
      if (msg.type === 'ready') {
        out.ready = {
          type: msg.type,
          protocol: msg.protocol ?? null,
          keys: Object.keys(msg),
          remainingSeconds: typeof msg.remainingSeconds === 'number' ? msg.remainingSeconds : null,
        };
        ws.send(JSON.stringify({ type: 'stop' }));
        stopTimer = setTimeout(() => {
          out.errors.push('stop did not close socket within 6s');
          finish();
        }, 6000);
      }
      if (msg.type === 'error') {
        out.errors.push(`${msg.code || 'error'}: ${msg.message || ''}`);
      }
    });
    ws.on('close', (code, reason) => {
      out.closeCode = code;
      out.closeReason = String(reason);
      finish();
    });
    ws.on('error', (err) => {
      out.errors.push(err.message);
    });
    ws.on('unexpected-response', (req, res) => {
      out.upgradeStatus = res.statusCode;
      out.errors.push(`unexpected HTTP ${res.statusCode}`);
      finish();
    });
  });
  console.log(JSON.stringify(wsResult));
}

main().catch((error) => {
  console.error('verify failed:', error.message);
  process.exit(1);
});
