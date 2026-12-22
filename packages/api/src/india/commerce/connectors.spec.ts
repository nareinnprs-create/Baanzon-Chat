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

    await expect(
      connectIndiaConnector({ db: store, userId: 'u1', providerId: 'telegram', env: liveProdEnv }),
    ).rejects.toMatchObject({ status: 501 });
    await expect(
      executeIndiaConnector({
        db: store,
        userId: 'u1',
        providerId: 'telegram',
        body: { operation: 'send_message' },
        env: liveProdEnv,
      }),
    ).rejects.toMatchObject({ status: 501 });
  });
});
