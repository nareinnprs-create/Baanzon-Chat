/**
 * Live Redis cross-replica verification for the voice runtime.
 *
 * Uses two createVoiceRuntime instances against the pod Redis with unique
 * test user IDs/prefixes; verifies lease takeover/loss, atomic addUsed
 * increments, session registry claim/release + cross-replica eviction, and
 * the connect limiter. Cleans up only keys created for the test prefix.
 *
 * Run on the pod: node /tmp/voice-redis-verify.mjs
 * Never prints REDIS_URI, passwords or secrets.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';

const RELEASE = process.env.VOICE_RELEASE || '/workspace/baanzon';
const require = createRequire(`${RELEASE}/package.json`);
const Redis = require('ioredis');
const { createVoiceRuntime, VOICE_KEY, voiceDayKey } = require('@librechat/api');

const envText = fs.readFileSync(`${RELEASE}/.env`, 'utf8');
const match = envText.match(/^REDIS_URI=(.*)$/m);
const redisUri = (match?.[1] || '').trim().replace(/^"|"$/g, '');
if (!redisUri) {
  console.error('REDIS_URI missing');
  process.exit(1);
}

const ts = Date.now();
const uid = `verify-${ts}-u1`;
const sid = `verify-${ts}-s1`;
const ip = `verify-ip-${ts}`;
const day = voiceDayKey(new Date());

const results = [];
function check(name, pass, detail) {
  results.push({ name, pass: Boolean(pass), detail });
  console.log(JSON.stringify({ check: name, pass: Boolean(pass), detail }));
}

function connect() {
  const conn = new Redis(redisUri, { maxRetriesPerRequest: 2, connectTimeout: 5000 });
  conn.on('error', () => {});
  return new Promise((resolve, reject) => {
    if (conn.status === 'ready') return resolve(conn);
    conn.once('ready', () => resolve(conn));
    conn.once('error', reject);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function scanDelete(conn, pattern) {
  let cursor = '0';
  let deleted = 0;
  do {
    const [next, keys] = await conn.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
    cursor = next;
    if (keys.length) deleted += await conn.del(...keys);
  } while (cursor !== '0');
  return deleted;
}

async function main() {
  const connA = await connect();
  const connB = await connect();
  const a = createVoiceRuntime({ redis: connA, instanceId: `verify-a-${ts}` });
  const b = createVoiceRuntime({ redis: connB, instanceId: `verify-b-${ts}` });
  // Let pubsub subscriptions settle before exercising eviction.
  await sleep(400);

  // 1) Atomic addUsed increments across both replicas.
  const usedKey = VOICE_KEY.used('voice', uid, day);
  await Promise.all(
    Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b).usage.addUsed('voice', uid, 1)),
  );
  const rawUsed = await connA.get(usedKey);
  const usedA = await a.usage.getUsed('voice', uid);
  const usedB = await b.usage.getUsed('voice', uid);
  const ttlUsed = await connA.ttl(usedKey);
  check('atomic-addUsed', rawUsed === '20' && usedA === 20 && usedB === 20, {
    rawUsed,
    usedA,
    usedB,
    ttlSeconds: ttlUsed,
  });

  // 2) Lease ownership + loss notification + takeover after expiry + release.
  const leaseKey = VOICE_KEY.lease(sid);
  let lostA = 0;
  let lostB = 0;
  const leaseA = a.createLease({
    userId: uid,
    sessionId: sid,
    ttlMs: 5000,
    onLost: () => {
      lostA += 1;
    },
  });
  const leaseB = b.createLease({
    userId: `${uid}-b`,
    sessionId: sid,
    ttlMs: 5000,
    onLost: () => {
      lostB += 1;
    },
  });
  const renewA1 = await leaseA.renew();
  const owner1 = await connA.get(leaseKey);
  const renewBWhileHeld = await leaseB.renew();
  check(
    'lease-exclusive',
    renewA1 === true && owner1 === uid && renewBWhileHeld === false && lostB === 1,
    {
      renewA1,
      owner1,
      renewBWhileHeld,
      lostB,
    },
  );

  // Simulate A's lease expiring, then a fresh B lease takes over; A's next
  // renew must fail and notify loss (a lost lease never re-acquires).
  await connA.pexpire(leaseKey, 50);
  await sleep(120);
  const goneAfterExpiry = await connA.get(leaseKey);
  let lostB2 = 0;
  const leaseB2 = b.createLease({
    userId: `${uid}-b2`,
    sessionId: sid,
    ttlMs: 5000,
    onLost: () => {
      lostB2 += 1;
    },
  });
  const renewBAfterExpiry = await leaseB2.renew();
  const owner2 = await connA.get(leaseKey);
  const renewALost = await leaseA.renew();
  check(
    'lease-takeover-loss',
    goneAfterExpiry === null &&
      renewBAfterExpiry === true &&
      owner2 === `${uid}-b2` &&
      renewALost === false &&
      lostA === 1 &&
      lostB2 === 0,
    { goneAfterExpiry, renewBAfterExpiry, owner2, renewALost, lostA, lostB2 },
  );
  await leaseB2.release();
  const afterRelease = await connA.get(leaseKey);
  check('lease-release', afterRelease === null, { afterRelease });

  // 3) Session registry claim/release + cross-replica pubsub eviction.
  const sessionKey = VOICE_KEY.userSession(uid);
  let evictedB = 0;
  await b.sessionRegistry.claim(uid, `${sid}-old`, () => {
    evictedB += 1;
  });
  const claimedB = await connA.get(sessionKey);
  await a.sessionRegistry.claim(uid, `${sid}-new`, () => {});
  for (let i = 0; i < 30 && evictedB === 0; i += 1) {
    await sleep(50);
  }
  const claimedA = await connA.get(sessionKey);
  check(
    'session-claim-evict',
    claimedB === `${sid}-old` && claimedA === `${sid}-new` && evictedB === 1,
    { claimedB, claimedA, evictedB },
  );
  await b.sessionRegistry.release(uid, `${sid}-old`);
  const afterWrongRelease = await connA.get(sessionKey);
  await a.sessionRegistry.release(uid, `${sid}-new`);
  const afterOwnRelease = await connA.get(sessionKey);
  check(
    'session-release-owner-only',
    afterWrongRelease === `${sid}-new` && afterOwnRelease === null,
    { afterWrongRelease, afterOwnRelease },
  );

  // 4) Connect limiter shared across replicas (limit 3).
  const h1 = await a.connectLimiter.hit(ip, 3);
  const h2 = await b.connectLimiter.hit(ip, 3);
  const h3 = await a.connectLimiter.hit(ip, 3);
  const h4 = await b.connectLimiter.hit(ip, 3);
  const connKeys = await connA.keys(`voice:conn:${ip}:*`);
  const connCount = connKeys.length ? await connA.get(connKeys[0]) : null;
  check(
    'connect-limiter',
    h1 === false &&
      h2 === false &&
      h3 === false &&
      h4 === true &&
      connKeys.length === 1 &&
      connCount === '4',
    { hits: [h1, h2, h3, h4], connKeyCount: connKeys.length, connCount },
  );

  // Cleanup only our test keys.
  const cleaned = {
    used: await connA.del(usedKey),
    lease: await connA.del(leaseKey),
    session: await connA.del(sessionKey),
    conn: await scanDelete(connA, `voice:conn:${ip}:*`),
  };
  const leftovers = await connA.exists(usedKey, leaseKey, sessionKey);
  check('cleanup', leftovers === 0, { cleaned, leftovers });

  a.close();
  b.close();
  connA.disconnect();
  connB.disconnect();

  const failed = results.filter((r) => !r.pass);
  console.log(
    JSON.stringify({
      summary: {
        total: results.length,
        passed: results.length - failed.length,
        failed: failed.length,
      },
    }),
  );
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error('redis verify failed:', error.message);
  process.exit(1);
});
