import { createHmac } from 'node:crypto';
import {
  buildAutoReply,
  getMessagingStatus,
  parseInboundMessage,
  sendOutboundMessage,
  stableHash,
  verifyWebhookRequest,
  verifyWhatsAppSignature,
} from './messaging';

describe('India core messaging', () => {
  it('reports configured, mock and unconfigured channel status', () => {
    const mockStatus = getMessagingStatus({ NODE_ENV: 'development' });
    expect(mockStatus).toEqual([
      {
        channel: 'whatsapp',
        configured: false,
        mode: 'mock',
        webhookPath: '/api/india/messaging/whatsapp/webhook',
      },
      {
        channel: 'telegram',
        configured: false,
        mode: 'mock',
        webhookPath: '/api/india/messaging/telegram/webhook',
      },
    ]);

    const live = getMessagingStatus({
      WHATSAPP_ACCESS_TOKEN: 'token',
      WHATSAPP_PHONE_NUMBER_ID: '123',
      TELEGRAM_BOT_TOKEN: 'tg-token',
    });
    expect(live.every((channel) => channel.configured && channel.mode === 'live')).toBe(true);

    const prod = getMessagingStatus({ NODE_ENV: 'production' });
    expect(prod.every((channel) => !channel.configured && channel.mode === 'unconfigured')).toBe(
      true,
    );
  });

  it('fails closed when no webhook secret is configured', () => {
    expect(verifyWebhookRequest('whatsapp', {}, {})).toBe(false);
    expect(verifyWebhookRequest('telegram', {}, {})).toBe(false);
    expect(
      verifyWebhookRequest(
        'whatsapp',
        { headers: { 'x-webhook-token': 'anything' } },
        { NODE_ENV: 'production', WHATSAPP_VERIFY_TOKEN: 'wa-secret' },
      ),
    ).toBe(false);
  });

  it('verifies webhook tokens/signatures when configured', () => {
    const env = { WHATSAPP_VERIFY_TOKEN: 'wa-secret', TELEGRAM_WEBHOOK_SECRET: 'tg-secret' };
    expect(verifyWebhookRequest('whatsapp', {}, env)).toBe(false);
    expect(verifyWebhookRequest('whatsapp', { query: { token: 'wa-secret' } }, env)).toBe(true);
    expect(
      verifyWebhookRequest('whatsapp', { headers: { 'x-webhook-token': 'wa-secret' } }, env),
    ).toBe(true);
    expect(
      verifyWebhookRequest(
        'telegram',
        { headers: { 'x-telegram-bot-api-secret-token': 'tg-secret' } },
        env,
      ),
    ).toBe(true);
    expect(verifyWebhookRequest('telegram', { query: { token: 'tg-secret' } }, env)).toBe(false);

    const rawBody = JSON.stringify({ entry: [] });
    const appSecret = 'meta-app-secret';
    const signature = `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
    const signedEnv = { NODE_ENV: 'production', WHATSAPP_APP_SECRET: appSecret };
    expect(verifyWhatsAppSignature(rawBody, signature, appSecret)).toBe(true);
    expect(verifyWhatsAppSignature(rawBody, 'sha256=bad', appSecret)).toBe(false);
    expect(verifyWhatsAppSignature(undefined, signature, appSecret)).toBe(false);
    expect(
      verifyWebhookRequest(
        'whatsapp',
        { headers: { 'x-hub-signature-256': signature }, body: { entry: [] } },
        signedEnv,
        { rawBody },
      ),
    ).toBe(true);
    expect(
      verifyWebhookRequest(
        'whatsapp',
        { headers: { 'x-hub-signature-256': 'sha256=bad' }, body: { entry: [] } },
        signedEnv,
        { rawBody },
      ),
    ).toBe(false);
    expect(
      verifyWebhookRequest(
        'whatsapp',
        { headers: { 'x-webhook-token': 'wa-secret' }, body: {} },
        { NODE_ENV: 'production', WHATSAPP_VERIFY_TOKEN: 'wa-secret' },
      ),
    ).toBe(false);
  });

  it('parses WhatsApp and Telegram inbound payloads', () => {
    const whatsapp = parseInboundMessage('whatsapp', {
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ profile: { name: 'Ravi' } }],
                messages: [
                  {
                    from: '919876543210',
                    id: 'wamid.1',
                    timestamp: '1766380000',
                    text: { body: 'today' },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    expect(whatsapp).toEqual({
      from: '919876543210',
      text: 'today',
      messageId: 'wamid.1',
      name: 'Ravi',
      timestamp: 1766380000,
    });

    const telegram = parseInboundMessage('telegram', {
      message: {
        message_id: 42,
        from: { id: 7, first_name: 'Asha', last_name: 'Rao' },
        chat: { id: 700 },
        date: 1766380001,
        text: 'tasks',
      },
    });
    expect(telegram).toEqual({
      from: '700',
      text: 'tasks',
      messageId: '42',
      name: 'Asha Rao',
      timestamp: 1766380001,
    });

    expect(
      parseInboundMessage('whatsapp', { entry: [{ changes: [{ value: { statuses: [] } }] }] }),
    ).toBe(null);
    expect(parseInboundMessage('telegram', {})).toBeNull();
  });

  it('auto-replies deterministically using tasks, habits and study context', () => {
    const context = {
      tasks: [
        { title: 'Pay GST', status: 'open', dueToday: true },
        { title: 'Done task', status: 'completed' },
      ],
      habits: [{ title: 'Read', streak: 4, doneToday: true }],
      studySets: [{ title: 'Physics', topic: 'Optics' }],
    };
    expect(buildAutoReply({ text: 'hello' })).toMatch(/Hello! I am your assistant/);
    expect(buildAutoReply({ text: 'namaste', context })).toMatch(/नमस्ते/);
    expect(buildAutoReply({ text: 'today', context })).toBe(
      'Today: 1 open task (1 due today), 1/1 habits done, 1 study set.',
    );
    expect(buildAutoReply({ text: 'aaj kya hai', context })).toMatch(/आज:/);
    expect(buildAutoReply({ text: 'tasks', context })).toContain('1. Pay GST');
    expect(buildAutoReply({ text: 'habits', context })).toContain('Read — 4 day streak');
    expect(buildAutoReply({ text: 'study', context })).toContain('Physics (Optics)');
    expect(buildAutoReply({ text: 'help' })).toContain('TODAY');
    expect(buildAutoReply({ text: 'something else' })).toContain("today's plan");
  });

  it('sends in deterministic mock mode outside production and refuses unconfigured production sends', async () => {
    const first = await sendOutboundMessage({
      channel: 'whatsapp',
      to: '919876543210',
      text: 'hi',
      env: { NODE_ENV: 'development' },
    });
    const second = await sendOutboundMessage({
      channel: 'whatsapp',
      to: '919876543210',
      text: 'hi',
      env: { NODE_ENV: 'development' },
    });
    expect(first.ok).toBe(true);
    expect(first.mode).toBe('mock');
    expect(first.configured).toBe(false);
    expect(first.messageId).toBe(`mock-whatsapp-${stableHash('whatsapp:919876543210:hi')}`);
    expect(second.messageId).toBe(first.messageId);

    const prod = await sendOutboundMessage({
      channel: 'telegram',
      to: '700',
      text: 'hi',
      env: { NODE_ENV: 'production' },
    });
    expect(prod).toMatchObject({
      ok: false,
      messageId: null,
      mode: 'unconfigured',
      error: 'not_configured',
    });

    await expect(
      sendOutboundMessage({ channel: 'email' as never, to: 'x', text: 'hi', env: {} }),
    ).rejects.toThrow(/Unsupported/);
    await expect(
      sendOutboundMessage({ channel: 'telegram', to: '', text: 'hi', env: {} }),
    ).rejects.toThrow(/to is required/);
  });

  it('calls live provider endpoints with configured credentials', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ messages: [{ id: 'wamid.99' }] }),
    });
    const result = await sendOutboundMessage({
      channel: 'whatsapp',
      to: '919876543210',
      text: 'hello',
      env: {
        WHATSAPP_ACCESS_TOKEN: 'token',
        WHATSAPP_PHONE_NUMBER_ID: '555',
      },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(result).toMatchObject({
      ok: true,
      messageId: 'wamid.99',
      mode: 'live',
      configured: true,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://graph.facebook.com/v20.0/555/messages',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer token' }),
      }),
    );

    const telegramFetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ result: { message_id: 88 } }),
    });
    const telegram = await sendOutboundMessage({
      channel: 'telegram',
      to: '700',
      text: 'hello',
      env: { TELEGRAM_BOT_TOKEN: 'tg-token' },
      fetchImpl: telegramFetch as unknown as typeof fetch,
    });
    expect(telegram).toMatchObject({ ok: true, messageId: '88', mode: 'live' });
    expect(telegramFetch).toHaveBeenCalledWith(
      'https://api.telegram.org/bottg-token/sendMessage',
      expect.objectContaining({ method: 'POST' }),
    );

    const failing = jest.fn().mockResolvedValue({ ok: false, status: 500 });
    const failed = await sendOutboundMessage({
      channel: 'telegram',
      to: '700',
      text: 'hello',
      env: { TELEGRAM_BOT_TOKEN: 'tg-token' },
      fetchImpl: failing as unknown as typeof fetch,
    });
    expect(failed).toMatchObject({ ok: false, error: 'provider_error_500', mode: 'live' });
  });
});
