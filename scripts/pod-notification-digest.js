/**
 * Daily notification digest, run on the pod by a supervisor loop (hourly).
 *
 * For every user who turned the digest on, one email per local calendar day
 * listing their unread notifications. The decision of "is it due" is the same
 * `isDigestDue` the app uses, so the job and the settings page cannot drift.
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
loadEnv();

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/LibreChat';
const MAX_ITEMS = 10;
const BRIEF_MODEL = process.env.DIGEST_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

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

/**
 * Writes a short daily brief from the user's unread notifications and recent
 * chat titles, in the user's language. Returns null on any failure so the
 * digest still sends the plain list.
 */
async function generateBrief({ name, language, items, conversations }) {
  const account = process.env.CF_ACCOUNT_ID;
  const token = process.env.CF_API_TOKEN;
  if (!account || !token) {
    return null;
  }
  const lines = [
    ...items.map((item) => `- Notification: ${item.title}${item.body ? ` — ${item.body}` : ''}`),
    ...conversations.map((convo) => `- Recent chat: ${convo.title || 'Untitled'}`),
  ];
  if (lines.length === 0) {
    return null;
  }
  try {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20000),
        body: JSON.stringify({
          model: BRIEF_MODEL,
          messages: [
            {
              role: 'system',
              content:
                'You write a short daily brief for a chat app user. Use at most 3 bullet points, under 60 words total, plain text, no heading. Write in the requested language. Only mention items from the list; never invent anything.',
            },
            {
              role: 'user',
              content: `Write the daily brief for ${name || 'the user'} in ${language}.\n${lines.join('\n')}`,
            },
          ],
        }),
      },
    );
    if (!response.ok) {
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

async function main() {
  /** Preview deployments share production secrets; never email a real inbox. */
  if (process.env.PREVIEW === 'true') {
    console.log(new Date().toISOString(), JSON.stringify({ skipped: 'preview' }));
    return;
  }
  if (!process.env.EMAIL_HOST || !process.env.EMAIL_FROM) {
    console.log(new Date().toISOString(), JSON.stringify({ skipped: 'email not configured' }));
    return;
  }

  const mongoose = require('mongoose');
  const handlebars = require('handlebars');
  const { isDigestDue } = require('@librechat/api');

  const templateSource = fs.readFileSync(path.join(__dirname, 'notificationDigest.hbs'), 'utf8');
  const render = handlebars.compile(templateSource);

  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  /** Raw collections: the models would start building every index on a short-lived job. */
  const users = mongoose.connection.db.collection('users');
  const notifications = mongoose.connection.db.collection('notifications');
  const conversations = mongoose.connection.db.collection('conversations');

  const now = new Date();
  const baseUrl = (process.env.DOMAIN_CLIENT || 'https://chat.opraiz.com').replace(/\/$/, '');
  const from = process.env.EMAIL_FROM_NAME
    ? `"${process.env.EMAIL_FROM_NAME}" <${process.env.EMAIL_FROM}>`
    : process.env.EMAIL_FROM;

  const candidates = await users
    .find({ 'notificationPrefs.digest': 'daily' })
    .project({ name: 1, email: 1, notificationPrefs: 1 })
    .toArray();

  const { transporter } = mailer();
  const result = { candidates: candidates.length, sent: 0, briefs: 0, empty: 0, failed: 0 };
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  for (const user of candidates) {
    if (!isDigestDue(user.notificationPrefs, now)) {
      continue;
    }
    const userId = user._id;
    try {
      const count = await notifications.countDocuments({ userId, read: false });
      if (count > 0 && user.email) {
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
        });
        if (brief) {
          result.briefs += 1;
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
        await transporter.sendMail({
          from,
          to: user.email,
          subject: `You have ${count} unread notification${count === 1 ? '' : 's'} on Baanzon Chat`,
          html: render({
            name: user.name || 'there',
            brief: brief || undefined,
            count,
            plural: count === 1 ? '' : 's',
            appTitle: process.env.APP_TITLE || 'Baanzon Chat',
            items,
            baseUrl,
          }),
        });
        result.sent += 1;
      } else {
        result.empty += 1;
      }
      /** Marked even when empty, so the check runs once per local day. */
      await users.updateOne(
        { _id: userId },
        { $set: { 'notificationPrefs.digestLastSentAt': now } },
      );
    } catch (error) {
      result.failed += 1;
      console.error('[digest] failed for user', String(userId), error && error.message);
    }
  }

  console.log(new Date().toISOString(), JSON.stringify(result));
  await mongoose.disconnect();
}

main().catch((error) => {
  console.error('[digest] fatal:', error && error.message);
  process.exit(1);
});
