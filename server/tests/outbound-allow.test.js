import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outboundAllowed, placeCall } from '../providers/sarvam-phone.js';

function withEnv(vars, fn) {
  const old = {};
  for (const [k, v] of Object.entries(vars)) { old[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return fn(); } finally { for (const [k, v] of Object.entries(old)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}

test('no OUTBOUND_ALLOW means no real outbound call to anyone', () => {
  withEnv({ OUTBOUND_ALLOW: undefined }, () => {
    assert.equal(outboundAllowed('9850011201'), false);
  });
});

test('only listed numbers are rung, in any common format', () => {
  withEnv({ OUTBOUND_ALLOW: '+91 98765 43210, 9000000001' }, () => {
    assert.equal(outboundAllowed('9876543210'), true);
    assert.equal(outboundAllowed('+919000000001'), true);
    assert.equal(outboundAllowed('98500 11201'), false, 'a seeded demo number is never rung');
    assert.equal(outboundAllowed(''), false);
  });
});

test('"*" allows any number (production)', () => {
  withEnv({ OUTBOUND_ALLOW: '*' }, () => assert.equal(outboundAllowed('9850011201'), true));
});

test('placeCall refuses a number that is not allowed, before contacting Sarvam', async () => {
  const vars = { SARVAM_VA_API_KEY: 'k', SARVAM_VA_ORG_ID: 'o', SARVAM_VA_WORKSPACE_ID: 'w', SARVAM_VA_APP_ID: 'a', SARVAM_VA_CONNECTION_ID: 'c', SARVAM_VA_AGENT_NUMBER: '+912000000000', PUBLIC_URL: 'https://x.test', OUTBOUND_ALLOW: '9000000001' };
  const realFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error('no network in tests'); };
  try {
    const old = {};
    for (const [k, v] of Object.entries(vars)) { old[k] = process.env[k]; process.env[k] = v; }
    try {
      await assert.rejects(placeCall({ id: 'x', phone: '9850011201', variables: {} }), (e) => e.status === 403);
      assert.equal(called, false);
    } finally {
      for (const [k, v] of Object.entries(old)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});
