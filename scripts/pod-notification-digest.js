/**
 * Daily notification digest, run on the pod by a supervisor loop (hourly).
 *
 * For every user who turned the digest on, one email per local calendar day
 * listing their unread notifications. The decision of "is it due" is the same
 * `isDigestDue` the app uses, so the job and the settings page cannot drift.
 *
 * `--dry-run` (or DIGEST_DRY_RUN=1) computes the candidates, eligibility,
 * unread notifications, recent chats and generated brief, but writes no
 * notifications, emails or settings updates; it prints only aggregate counts.
 *
 * NODE_PATH must point at the active slot's node_modules; the supervisor wrapper
 * resolves that from /workspace/data/active-port so a blue/green flip does not
 * leave the job pointed at a stopped slot.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

/** The supervisor wrapper sets NODE_PATH to the active slot; its .env is the source of EMAIL_*. */
function loadEnv() {
  try {
    const port = fs.readFileSync('/workspace/data/active-port', 'utf8').trim();
    const slot = port === '3091' ? '/workspace/baanzon-next' : '/workspace/baanzon';
    require('dotenv').config({ path: path.join(slot, '.env') });
  } catch {
    /** No active-port file (tests): fall back to the inherited environment. */
  }
}
if (require.main === module) {
  loadEnv();
}

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/LibreChat';
const MAX_ITEMS = 10;
const DEFAULT_BRIEF_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const SYSTEM_PROMPT =
  'You write a short daily brief for a chat app user. Use at most 3 bullet points, under 60 words total, plain text, no heading. Write in the requested language. Only mention items from the list; never invent anything.';

/** Locale prefix → English language name for the brief prompt. */
const LANGUAGE_NAMES = {
  en: 'English',
  hi: 'Hindi',
  ta: 'Tamil',
  te: 'Telugu',
  bn: 'Bengali',
  mr: 'Marathi',
  kn: 'Kannada',
  ml: 'Malayalam',
  gu: 'Gujarati',
  pa: 'Punjabi',
  or: 'Odia',
  as: 'Assamese',
  ur: 'Urdu',
  mai: 'Maithili',
  ne: 'Nepali',
  sa: 'Sanskrit',
  ks: 'Kashmiri',
  sd: 'Sindhi',
  kok: 'Konkani',
  doi: 'Dogri',
  brx: 'Bodo',
  sat: 'Santali',
  mni: 'Meitei',
};

function languageName(locale) {
  const base = String(locale || 'en')
    .toLowerCase()
    .split(/[-_]/)[0];
  return LANGUAGE_NAMES[base] || 'English';
}

/** Pure prompt builder so tests can assert the user language and items are included. */
function buildBriefPrompt({ name, language, items = [], conversations = [] }) {
  const lines = [
    ...items.map((item) => `- Notification: ${item.title}${item.body ? ` — ${item.body}` : ''}`),
    ...conversations.map((convo) => `- Recent chat: ${convo.title || 'Untitled'}`),
  ];
  return {
    system: SYSTEM_PROMPT,
    user: `Write the daily brief for ${name || 'the user'} in ${language}.\n${lines.join('\n')}`,
    lines,
  };
}

/**
 * Writes a short daily brief from the user's unread notifications and recent
 * chat titles, in the user's language. Returns null on any failure so the
 * digest still sends the plain list.
 */
async function generateBrief({
  name,
  language,
  items,
  conversations,
  env = process.env,
  fetchImpl = fetch,
  model = env.DIGEST_MODEL || DEFAULT_BRIEF_MODEL,
}) {
  const account = env.CF_ACCOUNT_ID;
  const token = env.CF_API_TOKEN;
  if (!account || !token) {
    return null;
  }
  const prompt = buildBriefPrompt({ name, language, items, conversations });
  if (prompt.lines.length === 0) {
    return null;
  }
  try {
    const response = await fetchImpl(
      `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: prompt.system },
            { role: 'user', content: prompt.user },
          ],
        }),
      },
    );
    if (!response || !response.ok) {
      return null;
    }
    const payload = await response.json();
    const text = payload?.choices?.[0]?.message?.content;
    return typeof text === 'string' && text.trim() !== '' ? text.trim() : null;
  } catch {
    return null;
  }
}

function mailer() {
  const nodemailer = require('nodemailer');
  const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: Number(process.env.EMAIL_PORT ?? 25),
    secure: process.env.EMAIL_ENCRYPTION === 'tls',
    requireTls: process.env.EMAIL_ENCRYPTION === 'starttls',
    auth:
      process.env.EMAIL_USERNAME && process.env.EMAIL_PASSWORD
        ? { user: process.env.EMAIL_USERNAME, pass: process.env.EMAIL_PASSWORD }
        : undefined,
  });
  return { nodemailer, transporter };
}

function isDigestEligible(user, now, isDigestDue) {
  return Boolean(
    user && typeof isDigestDue === 'function' && isDigestDue(user.notificationPrefs, now),
  );
}

/** The deployed layout puts the template beside the script; the repo keeps it with the emails. */
function resolveTemplatePath(baseDir = __dirname) {
  const local = path.join(baseDir, 'notificationDigest.hbs');
  if (fs.existsSync(local)) {
    return local;
  }
  return path.join(baseDir, '..', 'api', 'server', 'utils', 'emails', 'notificationDigest.hbs');
}

/**
 * Runs the digest for the given collections. All I/O is injected so tests can
 * exercise it without Mongo or SMTP. In dry-run mode the brief is still
 * generated and counted, but nothing is written, mailed or marked sent.
 */
async function runDigest({
  users,
  notifications,
  conversations,
  transporter,
  render,
  now = new Date(),
  dryRun = false,
  env = process.env,
  fetchImpl = fetch,
  due,
}) {
  if (typeof due !== 'function') {
    throw new Error('runDigest requires a digest due checker');
  }
  const baseUrl = (env.DOMAIN_CLIENT || 'https://chat.opraiz.com').replace(/\/$/, '');
  const from = env.EMAIL_FROM_NAME
    ? `"${env.EMAIL_FROM_NAME}" <${env.EMAIL_FROM}>`
    : env.EMAIL_FROM;

  const candidates = await users
    .find({ 'notificationPrefs.digest': 'daily' })
    .project({ name: 1, email: 1, notificationPrefs: 1 })
    .toArray();

  const result = {
    dryRun,
    candidates: candidates.length,
    due: 0,
    eligible: 0,
    sent: 0,
    briefs: 0,
    empty: 0,
    skipped: 0,
    failed: 0,
  };
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  for (const user of candidates) {
    if (!isDigestEligible(user, now, due)) {
      result.skipped += 1;
      continue;
    }
    result.due += 1;
    const userId = user._id;
    try {
      const count = await notifications.countDocuments({ userId, read: false });
      if (count > 0 && user.email) {
        result.eligible += 1;
        const items = await notifications
          .find({ userId, read: false })
          .sort({ createdAt: -1 })
          .limit(MAX_ITEMS)
          .project({ title: 1, body: 1 })
          .toArray();
        const recent = await conversations
          .find({ user: { $in: [userId, String(userId)] }, updatedAt: { $gte: since } })
          .sort({ updatedAt: -1 })
          .limit(5)
          .project({ title: 1 })
          .toArray();
        const brief = await generateBrief({
          name: user.name,
          language: languageName(user.notificationPrefs?.locale),
          items,
          conversations: recent,
          env,
          fetchImpl,
        });
        if (brief) {
          result.briefs += 1;
          if (!dryRun) {
            await notifications.insertOne({
              userId,
              type: 'system',
              title: 'Your daily brief',
              body: brief,
              link: '/c/new',
              read: false,
              readAt: null,
              createdAt: now,
              updatedAt: now,
            });
          }
        }
        if (!dryRun) {
          await transporter.sendMail({
            from,
            to: user.email,
            subject: `You have ${count} unread notification${count === 1 ? '' : 's'} on Baanzon Chat`,
            html: render({
              name: user.name || 'there',
              brief: brief || undefined,
              count,
              plural: count === 1 ? '' : 's',
              appTitle: env.APP_TITLE || 'Baanzon Chat',
              items,
              baseUrl,
            }),
          });
          result.sent += 1;
        }
      } else {
        result.empty += 1;
      }
      /** Marked even when empty, so the check runs once per local day. */
      if (!dryRun) {
        await users.updateOne(
          { _id: userId },
          { $set: { 'notificationPrefs.digestLastSentAt': now } },
        );
      }
    } catch (error) {
      result.failed += 1;
      console.error('[digest] failed for user', String(userId), error && error.message);
    }
  }

  return result;
}

function isDryRun(argv = process.argv.slice(2), env = process.env) {
  return argv.includes('--dry-run') || env.DIGEST_DRY_RUN === '1';
}

async function main(argv = process.argv.slice(2)) {
  const dryRun = isDryRun(argv);
  /** Preview deployments share production secrets; never email a real inbox. */
  if (process.env.PREVIEW === 'true') {
    console.log(new Date().toISOString(), JSON.stringify({ skipped: 'preview' }));
    return;
  }
  if (!dryRun && (!process.env.EMAIL_HOST || !process.env.EMAIL_FROM)) {
    console.log(new Date().toISOString(), JSON.stringify({ skipped: 'email not configured' }));
    return;
  }

  const mongoose = require('mongoose');
  const { isDigestDue } = require('@librechat/api');

  let render = () => '';
  if (!dryRun) {
    const handlebars = require('handlebars');
    const templateSource = fs.readFileSync(resolveTemplatePath(__dirname), 'utf8');
    render = handlebars.compile(templateSource);
  }

  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  /** Raw collections: the models would start building every index on a short-lived job. */
  const users = mongoose.connection.db.collection('users');
  const notifications = mongoose.connection.db.collection('notifications');
  const conversations = mongoose.connection.db.collection('conversations');

  const now = new Date();
  const transporter = dryRun ? null : mailer().transporter;
  const result = await runDigest({
    users,
    notifications,
    conversations,
    transporter,
    render,
    now,
    dryRun,
    due: isDigestDue,
  });
  const summary = result.dryRun ? { ...result, wouldSend: result.eligible } : result;
  console.log(new Date().toISOString(), JSON.stringify(summary));
  await mongoose.disconnect();
}

module.exports = {
  LANGUAGE_NAMES,
  MAX_ITEMS,
  DEFAULT_BRIEF_MODEL,
  languageName,
  buildBriefPrompt,
  generateBrief,
  isDigestEligible,
  isDryRun,
  resolveTemplatePath,
  runDigest,
  main,
};

if (require.main === module) {
  main().catch((error) => {
    console.error('[digest] fatal:', error && error.message);
    process.exit(1);
  });
}
