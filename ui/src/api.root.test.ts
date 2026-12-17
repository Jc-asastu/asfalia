import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getRootAt, getInclusion, type RootAt } from './api';

async function withFetch(
  response: Response,
  expectedUrl: string,
  check: () => Promise<void>,
) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    assert.equal(input, expectedUrl);
    return response;
  };
  try {
    await check();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('getRootAt returns the root of that emission and asks /api/root?tx=', async () => {
  const root: RootAt = {
    tx: 'ab12',
    txHash: 'ff00',
    block: { height: 7, timestamp: 1_700_000_000_000 },
    liabilitiesRoot: '11'.repeat(32),
    coverageTier: 150,
  };
  await withFetch(new Response(JSON.stringify(root), { status: 200 }), '/api/root?tx=ab12', async () => {
    assert.deepEqual(await getRootAt('ab12'), root);
  });
});

test('getRootAt rejects an unknown emission (404)', async () => {
  await withFetch(new Response(JSON.stringify({ error: 'tx desconocida' }), { status: 404 }), '/api/root?tx=dead', async () => {
    await assert.rejects(getRootAt('dead'), /root 404/);
  });
});

test('getInclusion appends &tx= only when an emission is chosen', async () => {
  const body = JSON.stringify({ account: 'A', saltHex: '', path: [] });
  await withFetch(new Response(body, { status: 200 }), '/api/inclusion?account=A&tx=ab12', async () => {
    await getInclusion('A', undefined, 'ab12');
  });
  await withFetch(new Response(body, { status: 200 }), '/api/inclusion?account=A', async () => {
    await getInclusion('A');
  });
});
