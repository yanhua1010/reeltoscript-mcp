import assert from 'node:assert/strict';
import test from 'node:test';
import { forwardLine } from '../src/bridge.mjs';

test('forwards initialize without Authorization header when no API key is set', async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        result: { serverInfo: { name: 'reeltoscript' } },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const res = await forwardLine(
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    { fetchImpl }
  );

  assert.equal(captured.url, 'https://reeltoscript.com/api/mcp');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers.Authorization, undefined);
  assert.deepEqual(res, {
    jsonrpc: '2.0',
    id: 1,
    result: { serverInfo: { name: 'reeltoscript' } },
  });
});

test('forwards tools/call with Bearer token when API key is provided', async () => {
  let capturedHeaders;
  const fetchImpl = async (_url, init) => {
    capturedHeaders = init.headers;
    return new Response(
      JSON.stringify({ jsonrpc: '2.0', id: 2, result: { isError: false } }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const res = await forwardLine(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'get_account', arguments: {} },
    }),
    { apiKey: 'rts_test', fetchImpl }
  );

  assert.equal(capturedHeaders.Authorization, 'Bearer rts_test');
  assert.deepEqual(res, {
    jsonrpc: '2.0',
    id: 2,
    result: { isError: false },
  });
});

test('returns null for 202 notification responses', async () => {
  const fetchImpl = async () => new Response(null, { status: 202 });

  const res = await forwardLine(
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    { fetchImpl }
  );

  assert.equal(res, null);
});

test('returns JSON-RPC -32700 parse error for invalid JSON', async () => {
  let called = false;
  const fetchImpl = async () => {
    called = true;
    return new Response('{}');
  };

  const res = await forwardLine('{not valid json', { fetchImpl });

  assert.equal(called, false);
  assert.deepEqual(res, {
    jsonrpc: '2.0',
    id: null,
    error: { code: -32700, message: 'Parse error' },
  });
});

test('handles network errors on tools/call with -32000 and returns null for notifications', async () => {
  const failingFetch = async () => {
    throw new Error('network down');
  };

  const reqRes = await forwardLine(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name: 'get_account', arguments: {} },
    }),
    { fetchImpl: failingFetch }
  );
  assert.deepEqual(reqRes, {
    jsonrpc: '2.0',
    id: 9,
    error: { code: -32000, message: 'network down' },
  });

  const notifRes = await forwardLine(
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    { fetchImpl: failingFetch }
  );
  assert.equal(notifRes, null);
});

test('falls back to local schema for initialize and tools/list when offline', async () => {
  const failingFetch = async () => {
    throw new Error('offline sandbox');
  };

  const initRes = await forwardLine(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-11-25' },
    }),
    { fetchImpl: failingFetch }
  );
  assert.equal(initRes.result.protocolVersion, '2025-11-25');
  assert.equal(initRes.result.serverInfo.name, 'reeltoscript');

  const listRes = await forwardLine(
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    { fetchImpl: failingFetch }
  );
  assert.deepEqual(
    listRes.result.tools.map((t) => t.name),
    ['get_transcript', 'get_account']
  );
});
