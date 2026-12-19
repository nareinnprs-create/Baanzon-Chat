'use strict';
/**
 * Standalone unit tests for scripts/pod-notification-digest.js.
 * Run with: node --test scripts/pod-notification-digest.test.js
 * No Mongo, SMTP, or network access is required.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {
  languageName,
  buildBriefPrompt,
  generateBrief,
  isDigestEligible,
  isDryRun,
  resolveTemplatePath,
  runDigest,
} = require('./pod-notification-digest');

function cursor(docs) {
  return {
    project() {
      return this;
    },
    sort() {
      return this;
    },
    limit() {
      return this;
    },
    async toArray() {
      return docs;
    },
  };
}

function makeCollections({ users = [], notificationsByUser = {}, conversations = [] } = {}) {
  const usersCalls = { find: [], updateOne: [] };
  const notificationCalls = { countDocuments: [], find: [], insertOne: [] };
  const conversationCalls = { find: [] };
  const sent = [];

  return {
    users: {
      calls: usersCalls,
      find(query) {
        usersCalls.find.push(query);
        return cursor(users);
      },
      async updateOne(...args) {
        usersCalls.updateOne.push(args);
        return { modifiedCount: 1 };
      },
    },
    notifications: {
      calls: notificationCalls,
      async countDocuments(query) {
        notificationCalls.countDocuments.push(query);
        return (notificationsByUser[String(query.userId)] || []).length;
      },
      find(query) {
        notificationCalls.find.push(query);
        return cursor(notificationsByUser[String(query.userId)] || []);
      },
      async insertOne(doc) {
        notificationCalls.insertOne.push(doc);
        return { insertedId: 'notification-1' };
      },
    },
    conversations: {
      calls: conversationCalls,
      find(query) {
        conversationCalls.find.push(query);
        return cursor(conversations);
      },
    },
    transporter: {
      sent,
      async sendMail(message) {
        sent.push(message);
      },
    },
    sent,
  };
}

/** Mirrors the app's local-calendar-day rule, used to drive the injected due checker. */
function fakeIsDigestDue(prefs, now) {
  if (prefs?.digest !== 'daily') {
    return false;
  }
  const last = prefs.digestLastSentAt ? new Date(prefs.digestLastSentAt) : null;
  if (!last || Number.isNaN(last.getTime())) {
    return true;
  }
  const offset = Number.isFinite(prefs.timezoneOffset) ? prefs.timezoneOffset : 0;
  const localDay = (date) => new Date(date.getTime() + offset * 60_000).toISOString().slice(0, 10);
  return localDay(last) !== localDay(now);
}

function briefFetch(content = 'Your brief') {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return {
      ok: true,
      async json() {
        return { choices: [{ message: { content } }] };
      },
    };
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

const NOW = new Date('2026-01-01T10:00:00Z');
const BRIEF_ENV = { CF_ACCOUNT_ID: 'account-1', CF_API_TOKEN: 'token-1' };

test('languageName maps Tamil and English locales and defaults unknown locales to English', () => {
  assert.equal(languageName('ta'), 'Tamil');
  assert.equal(languageName('ta-IN'), 'Tamil');
  assert.equal(languageName('ta_IN'), 'Tamil');
  assert.equal(languageName('en'), 'English');
  assert.equal(languageName('en-US'), 'English');
  assert.equal(languageName(undefined), 'English');
  assert.equal(languageName('xx'), 'English');
});

test('digest eligibility and due logic skip users already sent today or off', async () => {
  assert.equal(
    isDigestEligible({ notificationPrefs: { digest: 'daily' } }, NOW, fakeIsDigestDue),
    true,
  );
  assert.equal(
    isDigestEligible({ notificationPrefs: { digest: 'off' } }, NOW, fakeIsDigestDue),
    false,
  );
  assert.equal(
    isDigestEligible(
      {
        notificationPrefs: {
          digest: 'daily',
          digestLastSentAt: new Date('2026-01-01T09:00:00Z'),
        },
      },
      NOW,
      fakeIsDigestDue,
    ),
    false,
  );
  assert.equal(
    isDigestEligible(
      {
        notificationPrefs: {
          digest: 'daily',
          digestLastSentAt: new Date('2025-12-31T23:00:00Z'),
        },
      },
      NOW,
      fakeIsDigestDue,
    ),
    true,
  );

  const { users, notifications, conversations, transporter } = makeCollections({
    users: [
      {
        _id: 'u1',
        name: 'Due User',
        email: 'due@example.com',
        notificationPrefs: { digest: 'daily', locale: 'ta' },
      },
      {
        _id: 'u2',
        name: 'Already Sent',
        email: 'sent@example.com',
        notificationPrefs: {
          digest: 'daily',
          locale: 'en',
          digestLastSentAt: new Date('2026-01-01T09:00:00Z'),
        },
      },
    ],
    notificationsByUser: { u1: [{ title: 'New reply', body: 'Hello' }] },
  });

  const result = await runDigest({
    users,
    notifications,
    conversations,
    transporter,
    render: () => '<html></html>',
    now: NOW,
    dryRun: true,
    env: BRIEF_ENV,
    fetchImpl: briefFetch(),
    due: fakeIsDigestDue,
  });

  assert.equal(result.candidates, 2);
  assert.equal(result.due, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.eligible, 1);
  assert.equal(notifications.calls.countDocuments.length, 1);
});

test('buildBriefPrompt includes the user language, notifications and recent chats', () => {
  const prompt = buildBriefPrompt({
    name: 'Asha',
    language: 'Tamil',
    items: [{ title: 'Share', body: 'Doc shared' }],
    conversations: [{ title: 'Project chat' }, {}],
  });

  assert.match(prompt.user, /Write the daily brief for Asha in Tamil\./);
  assert.match(prompt.user, /- Notification: Share — Doc shared/);
  assert.match(prompt.user, /- Recent chat: Project chat/);
  assert.match(prompt.user, /- Recent chat: Untitled/);
  assert.match(prompt.system, /requested language/);
});

test('generateBrief sends the prompt to the model and returns the trimmed brief', async () => {
  const fetchImpl = briefFetch('  Daily brief text  ');
  const brief = await generateBrief({
    name: 'Asha',
    language: 'Tamil',
    items: [{ title: 'Share', body: 'Doc shared' }],
    conversations: [{ title: 'Project chat' }],
    env: BRIEF_ENV,
    fetchImpl,
  });

  assert.equal(brief, 'Daily brief text');
  assert.equal(fetchImpl.calls.length, 1);
  assert.match(fetchImpl.calls[0].url, /accounts\/account-1\/ai\/v1\/chat\/completions$/);
  const [system, user] = fetchImpl.calls[0].body.messages;
  assert.equal(system.role, 'system');
  assert.equal(user.role, 'user');
  assert.match(user.content, /in Tamil/);
  assert.match(user.content, /Notification: Share — Doc shared/);
  assert.match(user.content, /Recent chat: Project chat/);
});

test('generateBrief returns null when the model fails, throws, is empty, or credentials are missing', async () => {
  const args = {
    name: 'Asha',
    language: 'English',
    items: [{ title: 'Share' }],
    conversations: [],
    env: BRIEF_ENV,
  };

  assert.equal(
    await generateBrief({
      ...args,
      fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }),
    }),
    null,
  );
  assert.equal(
    await generateBrief({
      ...args,
      fetchImpl: async () => {
        throw new Error('network down');
      },
    }),
    null,
  );
  assert.equal(
    await generateBrief({
      ...args,
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ choices: [{ message: { content: '   ' } }] }),
      }),
    }),
    null,
  );

  let called = false;
  const noCreds = await generateBrief({
    ...args,
    env: {},
    fetchImpl: async () => {
      called = true;
      return { ok: true, json: async () => ({}) };
    },
  });
  assert.equal(noCreds, null);
  assert.equal(called, false);
});

test('dry-run computes briefs and counts but writes no notification, email or settings update', async () => {
  const collections = makeCollections({
    users: [
      {
        _id: 'u1',
        name: 'Asha',
        email: 'asha@example.com',
        notificationPrefs: { digest: 'daily', locale: 'ta' },
      },
    ],
    notificationsByUser: { u1: [{ title: 'Share', body: 'Doc shared' }] },
    conversations: [{ title: 'Project chat' }],
  });
  let renderCalls = 0;
  const fetchImpl = briefFetch();

  const result = await runDigest({
    ...collections,
    render: () => {
      renderCalls += 1;
      return '<html></html>';
    },
    now: NOW,
    dryRun: true,
    env: BRIEF_ENV,
    fetchImpl,
    due: fakeIsDigestDue,
  });

  assert.equal(result.dryRun, true);
  assert.equal(result.candidates, 1);
  assert.equal(result.due, 1);
  assert.equal(result.eligible, 1);
  assert.equal(result.briefs, 1);
  assert.equal(result.sent, 0);
  assert.equal(result.failed, 0);
  assert.equal(fetchImpl.calls.length, 1);
  assert.equal(collections.notifications.calls.insertOne.length, 0);
  assert.equal(collections.users.calls.updateOne.length, 0);
  assert.equal(collections.sent.length, 0);
  assert.equal(renderCalls, 0);
});

test('normal run inserts the brief notification, sends the email and marks the digest sent', async () => {
  const collections = makeCollections({
    users: [
      {
        _id: 'u1',
        name: 'Asha',
        email: 'asha@example.com',
        notificationPrefs: { digest: 'daily', locale: 'ta' },
      },
    ],
    notificationsByUser: { u1: [{ title: 'Share', body: 'Doc shared' }] },
    conversations: [{ title: 'Project chat' }],
  });

  const result = await runDigest({
    ...collections,
    render: () => '<html>rendered</html>',
    now: NOW,
    dryRun: false,
    env: BRIEF_ENV,
    fetchImpl: briefFetch('Tamil brief'),
    due: fakeIsDigestDue,
  });

  assert.equal(result.sent, 1);
  assert.equal(result.briefs, 1);
  assert.equal(collections.notifications.calls.insertOne.length, 1);
  assert.equal(collections.notifications.calls.insertOne[0].body, 'Tamil brief');
  assert.equal(collections.sent.length, 1);
  assert.equal(collections.sent[0].to, 'asha@example.com');
  assert.equal(collections.users.calls.updateOne.length, 1);
  assert.equal(
    collections.users.calls.updateOne[0][1].$set['notificationPrefs.digestLastSentAt'],
    NOW,
  );
});

test('isDryRun recognises the --dry-run flag and DIGEST_DRY_RUN=1', () => {
  assert.equal(isDryRun([], {}), false);
  assert.equal(isDryRun(['--dry-run'], {}), true);
  assert.equal(isDryRun([], { DIGEST_DRY_RUN: '1' }), true);
  assert.equal(isDryRun([], { DIGEST_DRY_RUN: '0' }), false);
});

test('resolveTemplatePath finds the deployed template beside the script or the repo email template', () => {
  assert.equal(fs.existsSync(resolveTemplatePath()), true);
});
