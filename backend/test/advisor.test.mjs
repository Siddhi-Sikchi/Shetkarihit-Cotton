import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerPrice, isPriceQuestion } from '../src/price-advisor.mjs';
import { askGemini } from '../src/gemini-advisor.mjs';

test('cotton rate uses dated model observations', () => {
  assert.equal(isPriceQuestion('Cotton rate in Akola'), true);
  assert.equal(isPriceQuestion('Why are cotton leaves yellow?'), false);
  const answer = answerPrice('Cotton rate in Akola', null);
  assert.equal(answer.source, 'cotton-model');
  assert.match(answer.text, /historical observations, not live rates/i);
  assert.match(answer.observationDate, /^\d{4}-\d{2}-\d{2}$/);
});

test('Gemini key stays in backend request headers', async () => {
  const oldKey = process.env.GEMINI_API_KEY;
  const oldFetch = globalThis.fetch;
  process.env.GEMINI_API_KEY = 'test-backend-key';
  let sent;
  globalThis.fetch = async (url, options) => {
    sent = { url, options };
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Keep soil moist.' }] } }] }), { status: 200 });
  };
  try {
    const result = await askGemini({ question: 'How should I water seedlings?' });
    assert.equal(result.text, 'Keep soil moist.');
    assert.equal(sent.options.headers['x-goog-api-key'], 'test-backend-key');
    assert.match(sent.url, /:generateContent$/);
    assert.ok(!sent.url.includes('test-backend-key'));
  } finally {
    globalThis.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = oldKey;
  }
});

test('local advisor enforces ten successful prompts per hour', async () => {
  process.env.DEV_DATA_FILE = ':memory:';
  process.env.PORT = '0';
  const { server } = await import('../src/dev-server.mjs');
  await new Promise(resolve => server.listening ? resolve() : server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const origin = 'http://localhost:5173';
  const request = async (path, data, cookie = '') => {
    const response = await fetch(`${base}${path}`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(data) });
    return { response, data: await response.json() };
  };
  try {
    const mobile = '+919876501234';
    const started = await request('/api/otp/start', { mobile, mode: 'register' });
    assert.equal(started.response.status, 200);
    const verified = await request('/api/otp/verify', { mobile, code: '123456' });
    assert.equal(verified.response.status, 200);
    const cookie = verified.response.headers.get('set-cookie').split(';')[0];
    const unconfigured = await request('/api/advisor', { question: 'How should I water seedlings?' }, cookie);
    assert.equal(unconfigured.response.status, 503);
    const status = await fetch(`${base}/api/advisor`, { headers: { Cookie: cookie } });
    assert.equal((await status.json()).remaining, 10);
    for (let i = 0; i < 10; i += 1) {
      const result = await request('/api/advisor', { question: 'Cotton rate in Akola' }, cookie);
      assert.equal(result.response.status, 200);
      assert.equal(result.data.remaining, 9 - i);
      assert.equal(result.data.answer.source, 'cotton-model');
    }
    const blocked = await request('/api/advisor', { question: 'Cotton rate in Akola' }, cookie);
    assert.equal(blocked.response.status, 429);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
