import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerPrice, isPriceQuestion } from '../src/price-advisor.mjs';
import { askGemini } from '../src/gemini-advisor.mjs';

test('cotton rate uses dated model observations', () => {
  assert.equal(isPriceQuestion('Cotton rate in Akola'), true);
  assert.equal(isPriceQuestion('Why are cotton leaves yellow?'), false);
  assert.match(answerPrice('How should I water seedlings?', 'Akola').text, /Select Other information/);
  const answer = answerPrice('Cotton rate in Akola', null);
  assert.equal(answer.source, 'cotton-model');
  assert.match(answer.text, /historical observations, not live rates/i);
  assert.match(answer.observationDate, /^\d{4}-\d{2}-\d{2}$/);
});

test('seven-day forecast uses the named market and explains fresh versus stale data', () => {
  const market = 'Acf Agro Marketing, Malkapur, Dist Buldhana';
  const question = 'Next 7 days cotton prediction for ' + market + ', Other';
  const fresh = answerPrice(question, null, [], '2026-10-02');
  assert.equal(fresh.targetDate, '2026-10-09');
  assert.match(fresh.text, /80% estimated range/);
  assert.match(fresh.text, /Latest input: ₹7,692 on 2026-10-02/);
  const followUp = answerPrice(market + ', Other', null, [{ role: 'user', text: 'Next 7 days cotton prediction in Buldhana' }], '2026-10-02');
  assert.equal(followUp.targetDate, '2026-10-09');
  assert.equal(answerPrice('पुढच्या ७ दिवसांचा कापूस भाव ' + market + ' Other', null, [], '2026-10-02').targetDate, '2026-10-09');
  const stale = answerPrice(question, null, [], '2027-02-01');
  assert.equal(stale.targetDate, undefined);
  assert.match(stale.text, /needs a newer verified market observation/i);
});

test('Salagar uses current dated AGMARKNET reports and official corrections', () => {
  const rate = answerPrice('Cotton rate in Hingoli', null, [], '2026-12-11');
  assert.match(rate.text, /APMC Akhadabalapur \(Desi, 2026-12-10\): ₹9,250 \[AGMARKNET official\]/);
  const namedRate = answerPrice('Cotton rate at Akhadabalapur market', null, [], '2026-12-11');
  assert.match(namedRate.text, /APMC Akhadabalapur \(Desi, 2026-12-10\): ₹9,250/);
  const estimate = answerPrice('Next 7 days cotton prediction for APMC Akhadabalapur Desi in Hingoli', null, [], '2026-12-11');
  assert.equal(estimate.targetDate, '2026-12-18');
  assert.match(estimate.text, /official AGMARKNET report/);
  assert.match(estimate.text, /This observation is 1 day old/);
  const stale = answerPrice('Next 7 days cotton prediction for APMC Akhadabalapur Desi in Hingoli', null, [], '2027-02-01');
  assert.equal(stale.targetDate, undefined);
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

test('price chats are saved and only Gemini questions use the hourly quota', async () => {
  process.env.DEV_DATA_FILE = ':memory:';
  process.env.PORT = '0';
  const oldKey = process.env.GEMINI_API_KEY;
  const originalFetch = globalThis.fetch;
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
    const unconfigured = await request('/api/advisor', { question: 'How should I water seedlings?', category: 'other' }, cookie);
    assert.equal(unconfigured.response.status, 503);
    const status = await fetch(`${base}/api/advisor`, { headers: { Cookie: cookie } });
    assert.equal((await status.json()).remaining, 10);
    const price = await request('/api/advisor', { question: 'Cotton rate in Akola', category: 'price' }, cookie);
    assert.equal(price.response.status, 200);
    assert.equal(price.data.remaining, 10);
    assert.equal(price.data.answer.source, 'cotton-model');
    const priceHistory = await fetch(`${base}/api/advisor?chatId=${price.data.chatId}`, { headers: { Cookie: cookie } });
    assert.equal((await priceHistory.json()).messages.length, 2);

    process.env.GEMINI_API_KEY = 'test-backend-key';
    globalThis.fetch = async (url, options) => String(url).startsWith('https://generativelanguage.googleapis.com/')
      ? new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Water gently.' }] } }] }), { status: 200 })
      : originalFetch(url, options);
    let otherChatId;
    for (let i = 0; i < 10; i += 1) {
      const result = await request('/api/advisor', { question: 'How should I water seedlings?', category: 'other', chatId: otherChatId }, cookie);
      assert.equal(result.response.status, 200);
      assert.equal(result.data.remaining, 9 - i);
      assert.equal(result.data.answer.source, 'gemini');
      otherChatId = result.data.chatId;
    }
    const blocked = await request('/api/advisor', { question: 'How should I water seedlings?', category: 'other', chatId: otherChatId }, cookie);
    assert.equal(blocked.response.status, 429);
    const stillAvailable = await request('/api/advisor', { question: 'Cotton rate in Akola', category: 'price', chatId: price.data.chatId }, cookie);
    assert.equal(stillAvailable.response.status, 200);
    assert.equal(stillAvailable.data.remaining, 0);
    const allChats = await originalFetch(`${base}/api/advisor`, { headers: { Cookie: cookie } });
    assert.equal((await allChats.json()).chats.length, 2);
    const otherFarmer = '+919876501235';
    await request('/api/otp/start', { mobile: otherFarmer, mode: 'register' });
    const otherSession = await request('/api/otp/verify', { mobile: otherFarmer, code: '123456' });
    const otherCookie = otherSession.response.headers.get('set-cookie').split(';')[0];
    const foreignChat = await originalFetch(`${base}/api/advisor?chatId=${price.data.chatId}`, { method: 'DELETE', headers: { Origin: origin, Cookie: otherCookie } });
    assert.equal(foreignChat.status, 404);
    const deleted = await originalFetch(`${base}/api/advisor?chatId=${price.data.chatId}`, { method: 'DELETE', headers: { Origin: origin, Cookie: cookie } });
    assert.equal(deleted.status, 200);
    const afterDelete = await originalFetch(`${base}/api/advisor`, { headers: { Cookie: cookie } });
    const historyAfterDelete = await afterDelete.json();
    assert.equal(historyAfterDelete.chats.length, 1);
    assert.equal(historyAfterDelete.remaining, 0);
    const missing = await originalFetch(`${base}/api/advisor?chatId=${price.data.chatId}`, { headers: { Cookie: cookie } });
    assert.equal(missing.status, 404);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = oldKey;
    await new Promise(resolve => server.close(resolve));
  }
});
