import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createPinnedLookup, fetchWithPinnedDns } from './pinnedFetch';

describe('pinned DNS fetch', () => {
  it('returns the validated address for both single and all lookup modes', async () => {
    const lookup = createPinnedLookup([{ address: '93.184.216.34', family: 4 }]);
    const single = await new Promise<{ err: unknown; address: unknown; family: unknown }>(
      (resolve) => {
        lookup('rebind.example', {}, (err, address, family) => {
          resolve({ err, address, family });
        });
      },
    );
    expect(single).toEqual({ err: null, address: '93.184.216.34', family: 4 });

    const all = await new Promise<{ err: unknown; addresses: unknown }>((resolve) => {
      lookup('rebind.example', { all: true }, (err, addresses) => {
        resolve({ err, addresses });
      });
    });
    expect(all).toEqual({
      err: null,
      addresses: [{ address: '93.184.216.34', family: 4 }],
    });
  });

  it('connects to the pinned IP instead of re-resolving the hostname', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('pinned-ok');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      // The hostname is intentionally unresolvable; only the pinned IP can work.
      const response = await fetchWithPinnedDns(
        `http://rebind.invalid:${port}/hook`,
        { method: 'GET' },
        [{ address: '127.0.0.1', family: 4 }],
      );
      expect(response.status).toBe(200);
      await expect(response.text()).resolves.toBe('pinned-ok');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
