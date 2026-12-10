import test from 'node:test';
import assert from 'node:assert/strict';

test('farmer can edit the farm and cotton expenses without changing plot identity', async () => {
  process.env.DEV_DATA_FILE = ':memory:';
  process.env.PORT = '0';
  const { server } = await import('../src/dev-server.mjs');
  await new Promise(resolve => server.listening ? resolve() : server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const origin = 'http://localhost:5173';
  async function request(method, path, payload, cookie = '') {
    const response = await fetch(base + path, { method, headers: { Origin: origin, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: payload ? JSON.stringify(payload) : undefined });
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }
  try {
    const mobile = '+919876501238';
    await request('POST', '/api/otp/start', { mobile, mode: 'register' });
    const session = await request('POST', '/api/otp/verify', { mobile, code: '123456' });
    const cookie = session.cookie;
    assert.equal((await request('PUT', '/api/profile', { name: 'Test Farmer', password: 'long-password', district: 'Pune', taluka: 'Haveli', village: 'Test Village' }, cookie)).status, 200);
    const farm = { name: 'Main Farm', area: 3, water: 'Well', irrigation: 'Drip', soil: 'Medium Black', plots: [{ name: 'North', area: 2, crop: 'कापूस', variety: 'A', soil: 'Medium Black' }] };
    assert.equal((await request('PUT', '/api/farm', farm, cookie)).status, 200);
    const before = (await request('GET', '/api/me', null, cookie)).data;
    const plotId = before.plots[0].id;
    assert.equal((await request('PATCH', '/api/farm', { ...farm, name: 'Edited Farm', soil: 'Red', plots: [{ ...farm.plots[0], name: 'East', variety: 'B' }] }, cookie)).status, 200);
    const after = (await request('GET', '/api/me', null, cookie)).data;
    assert.equal(after.farm.farm_name, 'Edited Farm');
    assert.equal(after.farm.soil_type, 'Red');
    assert.equal(after.plots[0].id, plotId);
    assert.equal(after.plots[0].variety, 'B');
    const created = await request('POST', '/api/expenses', { plotId, category: 'seed', amount: 1200.50, date: '2026-12-11', description: 'Seeds' }, cookie);
    assert.equal(created.status, 200);
    const expenseId = created.data.id;
    assert.equal((await request('PUT', `/api/expenses/${expenseId}`, { category: 'fertilizer', amount: 950.25, date: '2026-12-10', description: 'Fertilizer' }, cookie)).status, 200);
    const saved = (await request('GET', '/api/me', null, cookie)).data;
    assert.equal(saved.expenses.length, 1);
    assert.equal(saved.expenses[0].amount, 950.25);
    assert.equal(saved.expenses[0].plot_name, 'East');
    const expanded = { ...farm, name: 'Edited Farm', soil: 'Red', plots: [{ ...farm.plots[0], id: plotId, name: 'East', variety: 'B' }, { name: 'South', area: 1, crop: 'कापूस', variety: 'C', soil: 'Red' }] };
    assert.equal((await request('PATCH', '/api/farm', expanded, cookie)).status, 200);
    const withNewPlot = (await request('GET', '/api/me', null, cookie)).data;
    assert.equal(withNewPlot.plots.length, 2);
    assert.equal(withNewPlot.plots[0].id, plotId);
    assert.notEqual(withNewPlot.plots[1].id, plotId);
    assert.equal(withNewPlot.plots[1].plot_name, 'South');
    assert.equal(withNewPlot.expenses[0].id, expenseId);
    assert.equal((await request('PATCH', '/api/farm', { ...expanded, plots: [...expanded.plots, { name: 'Too much', area: 1, crop: 'कापूस', soil: 'Red' }] }, cookie)).status, 400);
    assert.equal((await request('GET', '/api/me', null, cookie)).data.plots.length, 2);
    const otherMobile = '+919876501239';
    await request('POST', '/api/otp/start', { mobile: otherMobile, mode: 'register' });
    const other = await request('POST', '/api/otp/verify', { mobile: otherMobile, code: '123456' });
    assert.equal((await request('PUT', `/api/expenses/${expenseId}`, { category: 'other', amount: 1, date: '2026-12-11' }, other.cookie)).status, 404);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
