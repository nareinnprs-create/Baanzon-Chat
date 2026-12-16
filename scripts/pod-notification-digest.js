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
  const result = { candidates: candidates.length, sent: 0, empty: 0, failed: 0 };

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
        await transporter.sendMail({
          from,
          to: user.email,
          subject: `You have ${count} unread notification${count === 1 ? '' : 's'} on Baanzon Chat`,
          html: render({
            name: user.name || 'there',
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
