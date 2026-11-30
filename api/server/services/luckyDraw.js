/**
 * Lucky draw service: entries, enrollment email, draw and winner notices.
 * Pure campaign rules live in packages/api/src/luckyDraw.ts; this file is the
 * Mongo + email wiring.
 */
const mongoose = require('mongoose');
const { createHmac } = require('node:crypto');
const { logger, buildIndexWithRetry } = require('@librechat/data-schemas');
const {
  LUCKY_DRAW,
  campaignPhase,
  drawSelection,
  entrySetHash,
  makeEntryNumber,
  makeSeed,
  seedHash,
} = require('@librechat/api');
const { sendEmail } = require('~/server/utils');

const ENTRIES = 'lucky_draw_entries';
const CAMPAIGNS = 'lucky_draw_campaigns';
const DRAWS = 'lucky_draw_draws';
const INVITES = 'lucky_draw_invites';
const IST = 'Asia/Kolkata';

/** Opraiz team accounts: ineligible per the official rules. Classification
 *  only - no flag is written to the user document. */
const INTERNAL_EMAILS = new Set([
  'narein.nprs@gmail.com',
  'aravind18k@gmail.com',
  'ks.nareinpraneas@gmail.com',
  'aravind_dr@proton.me',
  'krish26enterprise@gmail.com',
  'rawsplash27@gmail.com',
  'krish06enterprise@gmail.com',
  'nsrfivecapital@gmail.com',
]);
const INTERNAL_USERNAMES = new Set([
  'narein21',
  'aravind18k',
  'rao21',
  'arun18k',
  'ekshaa95',
  'ekshaa95-2',
  'chat_test',
  'ams211',
]);

/** Load-test, smoke and QA accounts live on these domains; they are not
 *  eligible even though they are not in the named team list. */
const INTERNAL_DOMAINS = ['opraiz.com', 'test.opraiz.com'];
const TEST_ACCOUNT_RE = /^(load|smoke|voiceprobe)([-_.]|\d|$)|^qa([-_.]|$)/i;

function isInternalUser(user) {
  const email = String(user?.email || '').toLowerCase();
  const username = String(user?.username || '').toLowerCase();
  if (INTERNAL_EMAILS.has(email) || INTERNAL_USERNAMES.has(username)) {
    return true;
  }
  const domain = email.split('@')[1] || '';
  if (INTERNAL_DOMAINS.some((entry) => domain === entry || domain.endsWith(`.${entry}`))) {
    return true;
  }
  const local = email.split('@')[0] || '';
  return TEST_ACCOUNT_RE.test(username) || TEST_ACCOUNT_RE.test(local);
}

const enabled = () => process.env.LUCKY_DRAW_ENABLED !== 'false';
const db = () => mongoose.connection.db;
const entries = () => db().collection(ENTRIES);
const campaigns = () => db().collection(CAMPAIGNS);
const draws = () => db().collection(DRAWS);
const invites = () => db().collection(INVITES);

const formatIst = (iso) =>
  new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: IST,
  }).format(new Date(iso));

async function ensureCampaign() {
  const existing = await campaigns().findOne({ id: LUCKY_DRAW.id });
  if (existing) {
    return existing;
  }
  const seed = makeSeed();
  const doc = {
    id: LUCKY_DRAW.id,
    seed,
    seedHash: seedHash(seed),
    createdAt: new Date(),
  };
  await campaigns().updateOne({ id: LUCKY_DRAW.id }, { $setOnInsert: doc }, { upsert: true });
  return campaigns().findOne({ id: LUCKY_DRAW.id });
}

async function ensureIndexes() {
  await buildIndexWithRetry(
    () => entries().createIndex({ campaignId: 1, userId: 1 }, { unique: true }),
    'lucky_draw_entries_campaign_user',
  );
  await buildIndexWithRetry(
    () => entries().createIndex({ campaignId: 1, status: 1 }),
    'lucky_draw_entries_campaign_status',
  );
  await buildIndexWithRetry(
    () => campaigns().createIndex({ id: 1 }, { unique: true }),
    'lucky_draw_campaigns_id',
  );
  await buildIndexWithRetry(
    () => invites().createIndex({ campaignId: 1, userId: 1 }, { unique: true }),
    'lucky_draw_invites_campaign_user',
  );
}

let indexPromise = null;
function ensureIndexesOnce() {
  if (!indexPromise) {
    indexPromise = ensureIndexes().catch((error) => {
      indexPromise = null;
      throw error;
    });
  }
  return indexPromise;
}

/** Public winner list: first name + initial only, never the full name. */
function maskName(value) {
  const parts = String(value || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) {
    return 'Baanzon user';
  }
  const last = parts.length > 1 ? `${parts[parts.length - 1][0]}.` : '';
  return `${parts[0]} ${last}`.trim();
}

function phase(now = new Date()) {
  return campaignPhase(now);
}

async function findUser(userId) {
  return db()
    .collection('users')
    .findOne({ _id: new mongoose.Types.ObjectId(String(userId)) });
}

/** The published rules require a verified account, not a phone. A phone on
 *  file is still used for duplicate detection at the draw. */
function eligible(user) {
  return Boolean(user?.emailVerified === true && !isInternalUser(user));
}

async function sendEntryEmail(user, entry, variant) {
  const claimed = await entries().findOneAndUpdate(
    { _id: entry._id, emailStatus: { $in: ['pending', 'failed'] } },
    { $set: { emailStatus: 'sending' }, $inc: { emailAttempts: 1 } },
    { returnDocument: 'after' },
  );
  if (!claimed) {
    return;
  }
  try {
    await sendEmail({
      email: user.email,
      subject:
        variant === 'welcome'
          ? 'Welcome to Baanzon Chat — you are in the iPhone 18 draw'
          : "You're entered — Baanzon iPhone 18 draw",
      payload: {
        appName: process.env.APP_TITLE || 'Baanzon Chat',
        name: user.name || user.username || user.email,
        variant,
        isExisting: variant === 'existing',
        entryNumber: entry.entryNumber,
        endsAt: formatIst(LUCKY_DRAW.endsAt),
        drawAt: formatIst(LUCKY_DRAW.drawAt),
        prize: LUCKY_DRAW.prize,
        link: `${process.env.DOMAIN_CLIENT || ''}/lucky-draw`,
        rulesLink: `${process.env.DOMAIN_CLIENT || ''}/lucky-draw#rules`,
        year: new Date().getFullYear(),
      },
      template: 'welcomeLuckyDraw.handlebars',
    });
    await entries().updateOne(
      { _id: entry._id },
      { $set: { emailStatus: 'sent', emailSentAt: new Date() } },
    );
  } catch (error) {
    logger.error(`[luckyDraw] entry email failed: ${String(error?.message ?? error)}`);
    await entries().updateOne({ _id: entry._id }, { $set: { emailStatus: 'failed' } });
  }
}

/**
 * Idempotent enrollment. A new signup enters automatically; an existing
 * account enters only when it opts in. The email is sent once.
 */
async function enroll(user, source) {
  if (!enabled() || phase() !== 'open' || !eligible(user)) {
    return null;
  }
  /** Only accounts created inside the window enter automatically; older
   *  accounts must opt in from the campaign page. */
  if (source === 'signup') {
    const created = user.createdAt ? new Date(user.createdAt).getTime() : 0;
    if (created < new Date(LUCKY_DRAW.startsAt).getTime()) {
      return null;
    }
  }
  await ensureIndexesOnce();
  const campaign = await ensureCampaign();
  const existing = await entries().findOne({ campaignId: LUCKY_DRAW.id, userId: String(user._id) });
  if (existing) {
    return existing;
  }
  const doc = {
    campaignId: LUCKY_DRAW.id,
    userId: String(user._id),
    source,
    status: 'entered',
    entryNumber: makeEntryNumber(),
    emailStatus: 'pending',
    emailAttempts: 0,
    createdAt: new Date(),
  };
  try {
    await entries().insertOne(doc);
  } catch {
    // Unique index: a concurrent enrollment won; return that entry.
    return entries().findOne({ campaignId: LUCKY_DRAW.id, userId: String(user._id) });
  }
  const entry = await entries().findOne({ campaignId: LUCKY_DRAW.id, userId: String(user._id) });
  /** Never hold up signup or the status call on the mail provider. */
  void sendEntryEmail(user, entry, source === 'existing' ? 'existing' : 'welcome').catch(
    () => undefined,
  );
  logger.info(`[luckyDraw] enrolled ${doc.userId} (${source}) ${doc.entryNumber} ${campaign.id}`);
  return entry;
}

/** Signups created inside the window enter on their first authenticated load. */
async function maybeAutoEnroll(user) {
  if (!user || !enabled() || phase() !== 'open') {
    return null;
  }
  const created = user.createdAt ? new Date(user.createdAt).getTime() : 0;
  if (created < new Date(LUCKY_DRAW.startsAt).getTime()) {
    return null;
  }
  return enroll(user, 'signup');
}

async function optIn(user) {
  const created = user.createdAt ? new Date(user.createdAt).getTime() : 0;
  const source = created < new Date(LUCKY_DRAW.startsAt).getTime() ? 'existing' : 'signup';
  return enroll(user, source);
}

async function status(user) {
  await ensureIndexesOnce();
  const campaign = await ensureCampaign();
  const entry = await entries().findOne({ campaignId: LUCKY_DRAW.id, userId: String(user._id) });
  const current = phase();
  const draw = await draws().findOne({ campaignId: LUCKY_DRAW.id });
  return {
    phase: draw ? 'drawn' : current,
    entered: Boolean(entry),
    entryNumber: entry?.entryNumber ?? null,
    status: entry?.status ?? null,
    canEnter: !entry && current === 'open' && eligible(user),
    prize: LUCKY_DRAW.prize,
    winners: LUCKY_DRAW.winners,
    endsAt: LUCKY_DRAW.endsAt,
    drawAt: LUCKY_DRAW.drawAt,
    seedHash: campaign.seedHash,
    seed: draw ? campaign.seed : null,
    winnersList: draw
      ? draw.winners.map((winner) => ({
          name: maskName(winner.name),
          entryNumber: winner.entryNumber,
        }))
      : null,
  };
}

async function publicInfo() {
  await ensureIndexesOnce();
  const campaign = await ensureCampaign();
  const draw = await draws().findOne({ campaignId: LUCKY_DRAW.id });
  return {
    phase: draw ? 'drawn' : phase(),
    prize: LUCKY_DRAW.prize,
    winners: LUCKY_DRAW.winners,
    startsAt: LUCKY_DRAW.startsAt,
    endsAt: LUCKY_DRAW.endsAt,
    drawAt: LUCKY_DRAW.drawAt,
    seedHash: campaign.seedHash,
    seed: draw ? campaign.seed : null,
    winnersList: draw
      ? draw.winners.map((winner) => ({
          name: maskName(winner.name),
          entryNumber: winner.entryNumber,
        }))
      : null,
  };
}

/** Deterministic RNG from the committed seed, so the draw is reproducible. */
function seededRandom(seed) {
  let counter = 0;
  return (max) => {
    const digest = createHmac('sha256', seed).update(String(counter++)).digest();
    return digest.readUInt32BE(0) % max;
  };
}

async function runDraw(operator) {
  await ensureIndexes();
  const campaign = await ensureCampaign();
  const existing = await draws().findOne({ campaignId: LUCKY_DRAW.id });
  if (existing) {
    return existing;
  }
  if (phase() !== 'closed') {
    throw new Error('The draw can only run after the campaign closes.');
  }
  const rawPool = await entries().find({ campaignId: LUCKY_DRAW.id, status: 'entered' }).toArray();
  const poolUserDocs = await db()
    .collection('users')
    .find({ _id: { $in: rawPool.map((entry) => new mongoose.Types.ObjectId(entry.userId)) } })
    .project({ name: 1, username: 1, email: 1 })
    .toArray();
  const byId = new Map(poolUserDocs.map((user) => [String(user._id), user]));
  /** Team accounts are ineligible even if an entry slipped through. */
  const pool = rawPool.filter((entry) => !isInternalUser(byId.get(entry.userId)));
  const random = seededRandom(campaign.seed);
  const { winners, alternates } = drawSelection(pool, LUCKY_DRAW, random);
  const winnerDocs = winners.map((entry, index) => ({
    userId: entry.userId,
    entryNumber: entry.entryNumber,
    rank: index + 1,
    name: byId.get(entry.userId)?.name || byId.get(entry.userId)?.username || 'Baanzon user',
  }));
  const draw = {
    campaignId: LUCKY_DRAW.id,
    seed: campaign.seed,
    seedHash: campaign.seedHash,
    entryCount: pool.length,
    entrySetHash: entrySetHash(pool),
    winners: winnerDocs,
    alternates: alternates.map((entry, index) => ({
      userId: entry.userId,
      entryNumber: entry.entryNumber,
      rank: index + 1,
    })),
    operator: operator || 'ops',
    createdAt: new Date(),
  };
  await draws().insertOne(draw);
  await entries().updateMany(
    { campaignId: LUCKY_DRAW.id, userId: { $in: winners.map((w) => w.userId) } },
    { $set: { status: 'winner' } },
  );
  await entries().updateMany(
    { campaignId: LUCKY_DRAW.id, userId: { $in: alternates.map((a) => a.userId) } },
    { $set: { status: 'alternate' } },
  );
  for (const [index, entry] of winners.entries()) {
    await entries().updateOne(
      { campaignId: LUCKY_DRAW.id, userId: entry.userId },
      { $set: { winnerRank: index + 1 } },
    );
  }
  logger.info(`[luckyDraw] draw complete: ${pool.length} entries, ${winners.length} winners`);
  return draw;
}

async function notifyWinners() {
  const draw = await draws().findOne({ campaignId: LUCKY_DRAW.id });
  if (!draw) {
    throw new Error('Run the draw first.');
  }
  let sent = 0;
  for (const winner of draw.winners) {
    const entry = await entries().findOne({
      campaignId: LUCKY_DRAW.id,
      userId: winner.userId,
    });
    if (!entry) {
      continue;
    }
    const claimed = await entries().findOneAndUpdate(
      { _id: entry._id, winnerNotifiedAt: { $exists: false } },
      { $set: { winnerNotifiedAt: new Date() } },
    );
    if (!claimed) {
      continue;
    }
    const user = await findUser(winner.userId);
    if (!user) {
      continue;
    }
    try {
      await sendEmail({
        email: user.email,
        subject: 'Congratulations — you won an iPhone 18 Pro in the Baanzon draw',
        payload: {
          appName: process.env.APP_TITLE || 'Baanzon Chat',
          name: user.name || user.username || user.email,
          entryNumber: entry.entryNumber,
          claimBy: formatIst('2027-01-08T12:00:00+05:30'),
          link: `${process.env.DOMAIN_CLIENT || ''}/lucky-draw`,
          year: new Date().getFullYear(),
        },
        template: 'luckyDrawWinner.handlebars',
      });
      await entries().updateOne({ _id: entry._id }, { $set: { winnerNotifiedAt: new Date() } });
      sent += 1;
    } catch (error) {
      logger.error(`[luckyDraw] winner email failed: ${String(error?.message ?? error)}`);
      await entries().updateOne({ _id: entry._id }, { $unset: { winnerNotifiedAt: 1 } });
    }
  }
  return { sent };
}

/**
 * One-time invitation to existing verified accounts that have not entered.
 * Idempotent through lucky_draw_invites, so a second call sends nothing.
 */
async function inviteExistingUsers() {
  if (!enabled() || phase() !== 'open') {
    throw new Error('The draw is not open.');
  }
  await ensureIndexesOnce();
  const start = new Date(LUCKY_DRAW.startsAt);
  const users = await db()
    .collection('users')
    .find({
      emailVerified: true,
      email: { $exists: true, $ne: null },
      createdAt: { $lt: start },
      role: { $ne: 'ADMIN' },
    })
    .project({ email: 1, name: 1, username: 1 })
    .toArray();
  const [entryDocs, inviteDocs] = await Promise.all([
    entries().find({ campaignId: LUCKY_DRAW.id }).project({ userId: 1 }).toArray(),
    invites().find({ campaignId: LUCKY_DRAW.id }).project({ userId: 1 }).toArray(),
  ]);
  const entered = new Set(entryDocs.map((entry) => entry.userId));
  const alreadyInvited = new Set(inviteDocs.map((invite) => invite.userId));
  let sent = 0;
  let skipped = 0;
  for (const user of users) {
    const userId = String(user._id);
    if (entered.has(userId) || alreadyInvited.has(userId) || isInternalUser(user)) {
      skipped += 1;
      continue;
    }
    try {
      await invites().insertOne({ campaignId: LUCKY_DRAW.id, userId, sentAt: new Date() });
    } catch {
      skipped += 1;
      continue;
    }
    try {
      await sendEmail({
        email: user.email,
        subject: 'You are invited — Baanzon iPhone 18 draw',
        payload: {
          appName: process.env.APP_TITLE || 'Baanzon Chat',
          name: user.name || user.username || user.email,
          prize: LUCKY_DRAW.prize,
          endsAt: formatIst(LUCKY_DRAW.endsAt),
          drawAt: formatIst(LUCKY_DRAW.drawAt),
          link: `${process.env.DOMAIN_CLIENT || ''}/lucky-draw`,
          rulesLink: `${process.env.DOMAIN_CLIENT || ''}/lucky-draw-rules`,
          year: new Date().getFullYear(),
        },
        template: 'luckyDrawInvite.handlebars',
      });
      sent += 1;
    } catch (error) {
      await invites().deleteOne({ campaignId: LUCKY_DRAW.id, userId });
      logger.error(`[luckyDraw] invite failed: ${String(error?.message ?? error)}`);
      skipped += 1;
    }
  }
  return { sent, skipped };
}

async function listEntries({ limit = 100, skip = 0 } = {}) {
  const [items, total] = await Promise.all([
    entries()
      .find({ campaignId: LUCKY_DRAW.id })
      .sort({ createdAt: 1 })
      .skip(skip)
      .limit(Math.min(limit, 500))
      .toArray(),
    entries().countDocuments({ campaignId: LUCKY_DRAW.id }),
  ]);
  return { items, total };
}

async function exportCsv() {
  const items = await entries()
    .find({ campaignId: LUCKY_DRAW.id })
    .sort({ createdAt: 1 })
    .toArray();
  const header = 'entryNumber,userId,source,status,createdAt\n';
  return (
    header +
    items
      .map((entry) =>
        [
          entry.entryNumber,
          entry.userId,
          entry.source,
          entry.status,
          entry.createdAt?.toISOString(),
        ]
          .map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`)
          .join(','),
      )
      .join('\n')
  );
}

async function disqualify(userId, reason) {
  return entries().updateOne(
    { campaignId: LUCKY_DRAW.id, userId: String(userId) },
    { $set: { status: 'disqualified', disqualifiedReason: String(reason || '').slice(0, 200) } },
  );
}

module.exports = {
  LUCKY_DRAW,
  enabled,
  ensureIndexes,
  ensureCampaign,
  enroll,
  maybeAutoEnroll,
  optIn,
  status,
  publicInfo,
  runDraw,
  notifyWinners,
  inviteExistingUsers,
  listEntries,
  exportCsv,
  disqualify,
  findUser,
  eligible,
};
