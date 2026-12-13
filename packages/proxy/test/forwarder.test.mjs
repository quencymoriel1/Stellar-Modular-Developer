import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import { forwardToOrigin } from '../dist/forwarder.js';

const RECEIPT = {
  status: 'settled',
  txHash: 'deadbeef',
  ledger: 1,
  caller: 'GCALLER',
  provider: 'GPROVIDER',
  serviceId: 'weather',
  nonce: '1',
  amountStroops: '100',
  assetContractId: 'CUSDC',
  settledAt: '2026-01-01T00:00:00Z',
};

function startOrigin() {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url, headers: req.headers });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        base: `http://127.0.0.1:${port}`,
        seen,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

function createRequest(url, headers = {}) {
  return {
    url,
    method: 'GET',
    headers: { host: 'proxy.local', ...headers },
    body: undefined,
    log: { warn() {}, error() {}, info() {} },
  };
}

function createReply() {
  return {
    sent: false,
    statusCode: 200,
    headers: {},
    status(code) {
      this.statusCode = code;
      return this;
    },
    header(key, value) {
      this.headers[key.toLowerCase()] = value;
      return this;
    },
    send(body) {
      this.sent = true;
      if (body && typeof body.on === 'function') {
        // Drain the upstream stream instead of destroying it mid-flight.
        return new Promise((resolve) => {
          body.on('end', resolve);
          body.on('error', resolve);
          body.resume();
        });
      }
      return this;
    },
  };
}

async function forward(origin, requestUrl, headers) {
  const reply = createReply();
  await forwardToOrigin(
    createRequest(requestUrl, headers),
    reply,
    origin.base,
    RECEIPT,
    undefined,
    { allowPrivateOrigins: true }
  );
  assert.equal(reply.statusCode, 200);
  return reply;
}

test('origin query parameters survive a client request without a query', async (t) => {
  const origin = await startOrigin();
  t.after(origin.close);

  await forward(
    { ...origin, base: `${origin.base}/v1/data?format=json&version=2` },
    '/p/weather/v1'
  );

  assert.equal(origin.seen.length, 1);
  assert.equal(origin.seen[0].url, '/v1/data?format=json&version=2');
});

test('client query parameters are added and override origin defaults', async (t) => {
  const origin = await startOrigin();
  t.after(origin.close);

  await forward(
    { ...origin, base: `${origin.base}/v1/data?format=json&version=2` },
    '/p/weather/v1?page=2&version=3'
  );

  const url = new URL(origin.seen[0].url, 'http://origin.local');
  assert.equal(url.searchParams.get('format'), 'json');
  assert.equal(url.searchParams.get('version'), '3');
  assert.equal(url.searchParams.get('page'), '2');
  assert.deepEqual(url.searchParams.getAll('version'), ['3']);
});

test('origin query parameters survive when the client adds unrelated ones', async (t) => {
  const origin = await startOrigin();
  t.after(origin.close);

  await forward(
    { ...origin, base: `${origin.base}/v1/data?format=json` },
    '/p/weather/v1?page=2'
  );

  const url = new URL(origin.seen[0].url, 'http://origin.local');
  assert.equal(url.searchParams.get('format'), 'json');
  assert.equal(url.searchParams.get('page'), '2');
});

test('repeated client query parameters are kept', async (t) => {
  const origin = await startOrigin();
  t.after(origin.close);

  await forward({ ...origin, base: `${origin.base}/v1/data` }, '/p/weather/v1?tag=a&tag=b');

  const url = new URL(origin.seen[0].url, 'http://origin.local');
  assert.deepEqual(url.searchParams.getAll('tag'), ['a', 'b']);
});

test('incoming x-stellar-* headers are replaced with verified receipt values', async (t) => {
  const origin = await startOrigin();
  t.after(origin.close);

  await forward({ ...origin, base: `${origin.base}/v1/data` }, '/p/weather/v1', {
    'x-stellar-payment': 'forged',
    'x-stellar-caller': 'forged-caller',
    'x-stellar-tx-hash': 'forged-hash',
  });

  const { headers } = origin.seen[0];
  assert.equal(headers['x-stellar-payment'], undefined);
  assert.equal(headers['x-stellar-caller'], RECEIPT.caller);
  assert.equal(headers['x-stellar-tx-hash'], RECEIPT.txHash);
  assert.equal(headers['x-stellar-service-id'], RECEIPT.serviceId);
});
