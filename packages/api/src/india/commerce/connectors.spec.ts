import type { IndiaStore, IndiaStoreRecord } from './errors';
import {
  INDIA_CONNECTORS,
  connectIndiaConnector,
  disconnectIndiaConnector,
  executeIndiaConnector,
  getConnectorEnvState,
  getIndiaConnectorStatus,
  listIndiaConnectors,
} from './connectors';

function makeStore() {
  const rows = new Map<string, Required<IndiaStoreRecord>>();
  let seq = 0;
  const clone = (row: Required<IndiaStoreRecord>) => ({ ...row, data: { ...row.data } });
  const store: IndiaStore = {
    async createIndiaRecord(userId, kind, data) {
      seq += 1;
      const id = `rec${seq}`;
      const row = {
        id,
        user: userId,
        kind,
        data: { ...data },
        createdAt: `2026-01-01T00:00:${String(seq).padStart(2, '0')}.000Z`,
        updatedAt: `2026-01-01T00:00:${String(seq).padStart(2, '0')}.000Z`,
      };
      rows.set(id, row);
      return clone(row);
    },
    async listIndiaRecords(userId, kind, options = {}) {
      let list = [...rows.values()].filter((r) => r.user === userId && r.kind === kind);
      if (options.filter) {
        list = list.filter((r) =>
          Object.entries(options.filter as Record<string, unknown>).every(
            ([key, value]) => r.data[key] === value,
          ),
        );
      }
      return list.slice(0, options.limit ?? 50).map(clone);
    },
    async getIndiaRecord(userId, kind, id) {
      const row = rows.get(id);
      return row && row.user === userId && row.kind === kind ? clone(row) : null;
    },
    async updateIndiaRecord(userId, kind, id, patch) {
      const row = rows.get(id);
      if (!row || row.user !== userId || row.kind !== kind) return null;
      row.data = { ...row.data, ...patch };
      return clone(row);
    },
    async deleteIndiaRecord(userId, kind, id) {
      const row = rows.get(id);
      if (!row || row.user !== userId || row.kind !== kind) return false;
      rows.delete(id);
      return true;
    },
  };
  return { store, rows };
}

const devEnv = { NODE_ENV: 'test' } as NodeJS.ProcessEnv;
const prodEnv = { NODE_ENV: 'production' } as NodeJS.ProcessEnv;
const liveProdEnv = {
  NODE_ENV: 'production',
  TELEGRAM_BOT_TOKEN: 'bot-token',
} as NodeJS.ProcessEnv;

describe('India connector registry', () => {
  it('registers all required Indian providers with metadata', () => {
    const ids = INDIA_CONNECTORS.map((item) => item.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'digilocker',
        'abc',
        'nptel',
        'swayam',
        'tally',
        'zoho',
        'razorpay',
        'phonepe',
        'paytm',
        'shiprocket',
        'delhivery',
        'whatsapp-business',
        'telegram',
      ]),
    );
    expect(ids).toHaveLength(13);
    expect(new Set(ids).size).toBe(13);
    for (const connector of INDIA_CONNECTORS) {
      expect(connector.name).toBeTruthy();
      expect(connector.category).toBeTruthy();
      expect(connector.authMode).toBeTruthy();
      expect(connector.envKeys.length).toBeGreaterThan(0);
      expect(connector.operations.length).toBeGreaterThan(0);
    }
  });

  it('detects configured, mock and unconfigured modes from env', () => {
    const telegram = INDIA_CONNECTORS.find((item) => item.id === 'telegram')!;
    expect(getConnectorEnvState(telegram, devEnv)).toEqual({
      configured: false,
      missingEnvKeys: ['TELEGRAM_BOT_TOKEN'],
      mode: 'mock',
    });
    expect(getConnectorEnvState(telegram, prodEnv)).toEqual({
      configured: false,
      missingEnvKeys: ['TELEGRAM_BOT_TOKEN'],
      mode: 'unconfigured',
    });
    expect(getConnectorEnvState(telegram, liveProdEnv)).toEqual({
      configured: true,
      missingEnvKeys: [],
      mode: 'live',
    });
  });
});

describe('connector lifecycle', () => {
  it('lists connectors with mock status and connection state', async () => {
    const { store } = makeStore();
    const { connectors } = await listIndiaConnectors({ db: store, userId: 'u1', env: devEnv });
    expect(connectors).toHaveLength(13);
    const razorpay = connectors.find((item) => item.provider === 'razorpay')!;
    expect(razorpay).toMatchObject({
      configured: false,
      mode: 'mock',
      connected: false,
      connectionId: null,
      connectedAt: null,
    });
    expect(razorpay.missingEnvKeys).toEqual(['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET']);
  });

  it('connects, executes deterministic mock operations and disconnects', async () => {
    const { store, rows } = makeStore();
    const connected = await connectIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'digilocker',
      env: devEnv,
      now: new Date('2026-12-22T09:00:00.000Z'),
    });
    expect(connected).toMatchObject({
      ok: true,
      configured: false,
      mode: 'mock',
      connection: {
        provider: 'digilocker',
        status: 'connected',
        mode: 'mock',
        accountLabel: 'Mock DigiLocker',
        connectedAt: '2026-12-22T09:00:00.000Z',
      },
    });
    expect(connected.connector.connected).toBe(true);
    expect(rows.size).toBe(1);
    expect(rows.get(connected.connection.id)?.kind).toBe('india_connector_connection');

    const status = await getIndiaConnectorStatus({
      db: store,
      userId: 'u1',
      providerId: 'digilocker',
      env: devEnv,
    });
    expect(status.connector.connected).toBe(true);

    const executed = await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'digilocker',
      body: { operation: 'list_documents', params: { docType: 'aadhaar' } },
      env: devEnv,
    });
    expect(executed).toEqual({
      ok: true,
      provider: 'digilocker',
      operation: 'list_documents',
      configured: false,
      mode: 'mock',
      result: {
        status: 'completed',
        mock: true,
        reference: 'mock-digilocker-list_documents',
        operation: 'List documents',
        params: { docType: 'aadhaar' },
      },
    });

    const disconnected = await disconnectIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'digilocker',
      env: devEnv,
    });
    expect(disconnected.connected).toBe(false);
    expect(disconnected.connector.connected).toBe(false);

    await expect(
      executeIndiaConnector({
        db: store,
        userId: 'u1',
        providerId: 'digilocker',
        body: { operation: 'list_documents' },
        env: devEnv,
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('reuses an existing connection record on reconnect', async () => {
    const { store, rows } = makeStore();
    const first = await connectIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'telegram',
      body: { accountLabel: 'Shop bot' },
      env: devEnv,
    });
    expect(first.connection.accountLabel).toBe('Shop bot');
    const second = await connectIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'telegram',
      env: devEnv,
    });
    expect(second.connection.id).toBe(first.connection.id);
    expect(rows.size).toBe(1);
  });

  it('validates provider, operation and production configuration', async () => {
    const { store } = makeStore();
    await expect(
      getIndiaConnectorStatus({ db: store, userId: 'u1', providerId: 'unknown', env: devEnv }),
    ).rejects.toMatchObject({ status: 404 });

    await expect(
      connectIndiaConnector({ db: store, userId: 'u1', providerId: 'tally', env: prodEnv }),
    ).rejects.toMatchObject({ status: 503 });

    await connectIndiaConnector({ db: store, userId: 'u1', providerId: 'tally', env: devEnv });
    await expect(
      executeIndiaConnector({
        db: store,
        userId: 'u1',
        providerId: 'tally',
        body: { operation: 'drop_database' },
        env: devEnv,
      }),
    ).rejects.toMatchObject({ status: 400 });

    await expect(
      executeIndiaConnector({
        db: store,
        userId: 'u1',
        providerId: 'tally',
        body: {},
        env: devEnv,
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

function jsonResponse(payload: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    text: () => Promise.resolve(payload === undefined ? '' : JSON.stringify(payload)),
  } as Response;
}

function liveEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  return { NODE_ENV: 'production', ...extra } as NodeJS.ProcessEnv;
}

describe('India connector live adapters', () => {
  async function connectLive(store: IndiaStore, providerId: string, env: NodeJS.ProcessEnv) {
    return connectIndiaConnector({
      db: store,
      userId: 'u1',
      providerId,
      env,
      now: new Date('2026-12-22T09:00:00.000Z'),
    });
  }

  it('connects in live mode without 501 and fails closed when env is missing', async () => {
    const { store } = makeStore();
    const connected = await connectLive(store, 'telegram', liveProdEnv);
    expect(connected).toMatchObject({
      ok: true,
      configured: true,
      mode: 'live',
      connection: { status: 'connected', mode: 'live', accountLabel: 'Telegram Bot' },
    });
    expect(connected.connector).toMatchObject({ configured: true, mode: 'live', connected: true });

    const missing = { NODE_ENV: 'production' } as NodeJS.ProcessEnv;
    await expect(connectLive(store, 'razorpay', missing)).rejects.toMatchObject({ status: 503 });
    await expect(
      executeIndiaConnector({
        db: store,
        userId: 'u1',
        providerId: 'razorpay',
        body: { operation: 'list_payments' },
        env: missing,
      }),
    ).rejects.toMatchObject({ status: 503 });
  });

  it('executes Telegram send_message and get_updates with the bot token', async () => {
    const { store } = makeStore();
    await connectLive(store, 'telegram', liveProdEnv);
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true, result: { message_id: 7 } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, result: [{ update_id: 1 }] }));
    const sent = await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'telegram',
      body: { operation: 'send_message', params: { chatId: 123, text: 'Order shipped' } },
      env: liveProdEnv,
      fetchImpl,
    });
    expect(sent).toMatchObject({
      ok: true,
      provider: 'telegram',
      operation: 'send_message',
      configured: true,
      mode: 'live',
      result: { status: 'completed', live: true, data: { ok: true, result: { message_id: 7 } } },
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.telegram.org/botbot-token/sendMessage',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ chat_id: '123', text: 'Order shipped' }),
      }),
    );

    const updates = await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'telegram',
      body: { operation: 'get_updates', params: { limit: 5, offset: 2 } },
      env: liveProdEnv,
      fetchImpl,
    });
    expect(updates.result).toMatchObject({ live: true, data: { ok: true } });
    expect(fetchImpl.mock.calls[1][0]).toBe(
      'https://api.telegram.org/botbot-token/getUpdates?limit=5&offset=2',
    );
  });

  it('executes WhatsApp Business message, template and status operations', async () => {
    const { store } = makeStore();
    const env = liveEnv({
      WHATSAPP_ACCESS_TOKEN: 'wa-token',
      WHATSAPP_PHONE_NUMBER_ID: '999',
    });
    await connectLive(store, 'whatsapp-business', env);
    const fetchImpl = jest.fn().mockResolvedValue(jsonResponse({ messages: [{ id: 'wamid' }] }));

    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'whatsapp-business',
      body: { operation: 'send_message', params: { to: '919999999999', message: 'Hi' } },
      env,
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[0][0]).toBe('https://graph.facebook.com/v19.0/999/messages');
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe('Bearer wa-token');
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual({
      messaging_product: 'whatsapp',
      to: '919999999999',
      type: 'text',
      text: { body: 'Hi' },
    });

    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'whatsapp-business',
      body: {
        operation: 'send_template',
        params: { to: '919999999999', templateName: 'order_update', language: 'en' },
      },
      env,
      fetchImpl,
    });
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body)).toMatchObject({
      type: 'template',
      template: { name: 'order_update', language: { code: 'en' } },
    });

    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'whatsapp-business',
      body: { operation: 'get_status' },
      env,
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[2][0]).toContain('/999?fields=display_phone_number');
  });

  it('executes Razorpay, PhonePe and Paytm payment adapters', async () => {
    const { store } = makeStore();
    const fetchImpl = jest.fn().mockResolvedValue(jsonResponse({ id: 'pay_1', status: 'ok' }));

    const razorpayEnv = liveEnv({
      RAZORPAY_KEY_ID: 'rzp-key',
      RAZORPAY_KEY_SECRET: 'rzp-secret',
    });
    await connectLive(store, 'razorpay', razorpayEnv);
    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'razorpay',
      body: {
        operation: 'create_payment_link',
        params: { amountInr: 499, description: 'Plan' },
      },
      env: razorpayEnv,
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.razorpay.com/v1/payment_links');
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe(
      `Basic ${Buffer.from('rzp-key:rzp-secret').toString('base64')}`,
    );
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toMatchObject({
      amount: 49900,
      currency: 'INR',
    });
    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'razorpay',
      body: { operation: 'verify_payment', params: { paymentId: 'pay_1' } },
      env: razorpayEnv,
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[1][0]).toBe('https://api.razorpay.com/v1/payments/pay_1');

    const phonepeEnv = liveEnv({
      PHONEPE_MERCHANT_ID: 'M1',
      PHONEPE_SALT_KEY: 'salt',
    });
    await connectLive(store, 'phonepe', phonepeEnv);
    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'phonepe',
      body: { operation: 'create_order', params: { amount: 100, merchantTransactionId: 'T1' } },
      env: phonepeEnv,
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[2][0]).toBe('https://api.phonepe.com/apis/hermes/pg/v1/pay');
    expect(fetchImpl.mock.calls[2][1].headers['X-VERIFY']).toMatch(/^[a-f0-9]{64}###1$/);
    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'phonepe',
      body: { operation: 'check_status', params: { transactionId: 'T1' } },
      env: phonepeEnv,
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[3][0]).toBe(
      'https://api.phonepe.com/apis/hermes/pg/v1/status/M1/T1',
    );

    const paytmEnv = liveEnv({ PAYTM_MID: 'MID1', PAYTM_MERCHANT_KEY: 'mkey' });
    await connectLive(store, 'paytm', paytmEnv);
    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'paytm',
      body: { operation: 'create_order', params: { amount: 50, orderId: 'O1' } },
      env: paytmEnv,
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[4][0]).toContain('/theia/api/v1/initiateTransaction?mid=MID1');
    expect(fetchImpl.mock.calls[4][1].headers['X-MID']).toBe('MID1');
    const paytmBody = JSON.parse(fetchImpl.mock.calls[4][1].body);
    expect(paytmBody.body).toMatchObject({ mid: 'MID1', orderId: 'O1', txnAmount: '50' });
    expect(paytmBody.head.signature).toMatch(/^[a-f0-9]{64}$/);
  });

  it('executes Shiprocket (login + call) and Delhivery logistics adapters', async () => {
    const { store } = makeStore();
    const shiprocketEnv = liveEnv({
      SHIPROCKET_EMAIL: 'ops@example.com',
      SHIPROCKET_PASSWORD: 'secret',
    });
    await connectLive(store, 'shiprocket', shiprocketEnv);
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({ token: 'sr-token' }))
      .mockResolvedValueOnce(jsonResponse({ shipment_id: 1 }))
      .mockResolvedValue(jsonResponse({ data: [] }));
    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'shiprocket',
      body: { operation: 'track_shipment', params: { awb: 'AWB1' } },
      env: shiprocketEnv,
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[0][0]).toBe('https://apiv2.shiprocket.in/v1/external/auth/login');
    expect(fetchImpl.mock.calls[1][0]).toBe(
      'https://apiv2.shiprocket.in/v1/external/courier/track/awb/AWB1',
    );
    expect(fetchImpl.mock.calls[1][1].headers.Authorization).toBe('Bearer sr-token');

    const delhiveryEnv = liveEnv({ DELHIVERY_API_TOKEN: 'dl-token' });
    await connectLive(store, 'delhivery', delhiveryEnv);
    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'delhivery',
      body: { operation: 'serviceability', params: { pincode: '560001' } },
      env: delhiveryEnv,
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[2][0]).toBe(
      'https://track.delhivery.com/c/api/pin-codes/json/?filter_codes=560001',
    );
    expect(fetchImpl.mock.calls[2][1].headers.Authorization).toBe('Token dl-token');
  });

  it('executes DigiLocker, ABC, NPTEL, SWAYAM, Tally and Zoho adapters', async () => {
    const { store } = makeStore();
    const fetchImpl = jest.fn().mockResolvedValue(jsonResponse({ items: [], ok: true }));

    const digilockerEnv = liveEnv({
      DIGILOCKER_CLIENT_ID: 'cid',
      DIGILOCKER_CLIENT_SECRET: 'csec',
      DIGILOCKER_ACCESS_TOKEN: 'dl-access',
    });
    await connectLive(store, 'digilocker', digilockerEnv);
    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'digilocker',
      body: { operation: 'list_documents', params: { docType: 'aadhaar' } },
      env: digilockerEnv,
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[0][0]).toBe(
      'https://api.digilocker.gov.in/partner/v2/documents?docType=aadhaar',
    );
    expect(fetchImpl.mock.calls[0][1].headers.Authorization).toBe('Bearer dl-access');

    const abcEnv = liveEnv({ ABC_API_KEY: 'abc-key', ABC_API_URL: 'https://abc.example/api' });
    await connectLive(store, 'abc', abcEnv);
    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'abc',
      body: { operation: 'get_credits', params: { learnerId: 'L1' } },
      env: abcEnv,
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[1][0]).toBe('https://abc.example/api/credits?learnerId=L1');
    expect(fetchImpl.mock.calls[1][1].headers['X-API-Key']).toBe('abc-key');

    const nptelEnv = liveEnv({ NPTEL_API_KEY: 'nptel-key' });
    await connectLive(store, 'nptel', nptelEnv);
    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'nptel',
      body: { operation: 'search_courses', params: { query: 'python' } },
      env: nptelEnv,
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[2][0]).toBe('https://nptel.ac.in/api/courses?q=python');

    const swayamEnv = liveEnv({ SWAYAM_API_KEY: 'swayam-key' });
    await connectLive(store, 'swayam', swayamEnv);
    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'swayam',
      body: { operation: 'get_enrollment', params: { enrollmentId: 'E1' } },
      env: swayamEnv,
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[3][0]).toBe('https://swayam.gov.in/api/enrollments/E1');

    const tallyEnv = liveEnv({ TALLY_API_URL: 'https://tally.example', TALLY_COMPANY: 'ACME' });
    await connectLive(store, 'tally', tallyEnv);
    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'tally',
      body: { operation: 'push_invoice', params: { amount: 100 } },
      env: tallyEnv,
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[4][0]).toBe('https://tally.example/vouchers');
    expect(fetchImpl.mock.calls[4][1].headers['X-Company']).toBe('ACME');
    expect(JSON.parse(fetchImpl.mock.calls[4][1].body)).toMatchObject({
      company: 'ACME',
      amount: 100,
    });

    const zohoEnv = liveEnv({
      ZOHO_CLIENT_ID: 'zid',
      ZOHO_CLIENT_SECRET: 'zsec',
      ZOHO_ACCESS_TOKEN: 'zoho-token',
    });
    await connectLive(store, 'zoho', zohoEnv);
    await executeIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'zoho',
      body: { operation: 'list_invoices' },
      env: zohoEnv,
      fetchImpl,
    });
    expect(fetchImpl.mock.calls[5][0]).toBe('https://www.zohoapis.in/books/v3/invoices');
    expect(fetchImpl.mock.calls[5][1].headers.Authorization).toBe('Zoho-oauthtoken zoho-token');
  });

  it('surfaces provider failures and missing params as explicit errors', async () => {
    const { store } = makeStore();
    await connectLive(store, 'telegram', liveProdEnv);
    await expect(
      executeIndiaConnector({
        db: store,
        userId: 'u1',
        providerId: 'telegram',
        body: { operation: 'send_message', params: { chatId: '1' } },
        env: liveProdEnv,
        fetchImpl: jest.fn(),
      }),
    ).rejects.toMatchObject({ status: 400 });

    const failingFetch = jest
      .fn()
      .mockResolvedValue(jsonResponse({ description: 'Bad token' }, false, 401));
    await expect(
      executeIndiaConnector({
        db: store,
        userId: 'u1',
        providerId: 'telegram',
        body: { operation: 'send_message', params: { chatId: '1', text: 'hi' } },
        env: liveProdEnv,
        fetchImpl: failingFetch,
      }),
    ).rejects.toMatchObject({ status: 502, message: expect.stringContaining('Bad token') });
  });
});

describe('connector credential validation and expiry', () => {
  it('rejects invalid credentials and already-expired expiry on connect', async () => {
    const { store } = makeStore();
    await expect(
      connectIndiaConnector({
        db: store,
        userId: 'u1',
        providerId: 'telegram',
        body: { credentials: { token: '' } },
        env: devEnv,
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      connectIndiaConnector({
        db: store,
        userId: 'u1',
        providerId: 'telegram',
        body: { credentialExpiresAt: '2020-01-01T00:00:00.000Z' },
        env: devEnv,
        now: new Date('2026-12-22T00:00:00.000Z'),
      }),
    ).rejects.toMatchObject({ status: 400, details: { code: 'connector_credentials_expired' } });
  });

  it('stores credential metadata and blocks execution after expiry', async () => {
    const { store } = makeStore();
    const connected = await connectIndiaConnector({
      db: store,
      userId: 'u1',
      providerId: 'telegram',
      body: {
        credentials: { botToken: 'secret-value' },
        credentialExpiresAt: '2030-12-23T00:00:00.000Z',
      },
      env: devEnv,
      now: new Date('2026-12-22T00:00:00.000Z'),
    });
    expect(connected.connection.credentialKeys).toEqual(['botToken']);
    expect(connected.connection.credentialExpiresAt).toBe('2030-12-23T00:00:00.000Z');
    expect(JSON.stringify(connected.connection)).not.toContain('secret-value');
    const status = await getIndiaConnectorStatus({
      db: store,
      userId: 'u1',
      providerId: 'telegram',
      env: devEnv,
    });
    expect(status.connector).toMatchObject({
      connected: true,
      credentialsExpired: false,
      credentialExpiresAt: '2030-12-23T00:00:00.000Z',
    });
    await store.updateIndiaRecord('u1', 'india_connector_connection', connected.connection.id, {
      credentialExpiresAt: '2020-01-01T00:00:00.000Z',
    });
    await expect(
      executeIndiaConnector({
        db: store,
        userId: 'u1',
        providerId: 'telegram',
        body: { operation: 'get_updates' },
        env: devEnv,
      }),
    ).rejects.toMatchObject({ status: 409, details: { code: 'connector_credentials_expired' } });
  });
});
