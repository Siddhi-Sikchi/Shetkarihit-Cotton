import test from 'node:test';
import assert from 'node:assert/strict';
import { listMaharashtraLocations } from '../src/locations.mjs';

test('Maharashtra locations follow the district, taluka, village hierarchy', () => {
  const districts = listMaharashtraLocations('DISTRICT');
  assert.equal(districts.length, 36);
  const talukas = districts.flatMap(district => listMaharashtraLocations('SUBDISTRICT', district.lgd_code));
  assert.equal(talukas.length, 358);
  const villages = talukas.flatMap(taluka => listMaharashtraLocations('VILLAGE', taluka.lgd_code));
  assert.equal(villages.length, 44929);
  const ahilyanagar = districts.find(district => district.lgd_code === 466);
  assert.equal(ahilyanagar.name, 'Ahilyanagar');
  const akole = listMaharashtraLocations('SUBDISTRICT', ahilyanagar.lgd_code).find(taluka => taluka.lgd_code === 4201);
  assert.equal(akole.name, 'Akole');
  assert.ok(listMaharashtraLocations('VILLAGE', akole.lgd_code).some(village => village.name === 'Aabitkhind'));
  assert.ok(!listMaharashtraLocations('VILLAGE', 999999).length);
});

test('local API serves cascading Maharashtra dropdowns to signed-in farmers', async () => {
  process.env.DEV_DATA_FILE = ':memory:';
  process.env.PORT = '0';
  const { server } = await import('../src/dev-server.mjs');
  await new Promise(resolve => server.listening ? resolve() : server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const origin = 'http://localhost:5173';
  try {
    const mobile = '+919876501237';
    await fetch(base + '/api/otp/start', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, mode: 'register' }) });
    const verified = await fetch(base + '/api/otp/verify', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, code: '123456' }) });
    const cookie = verified.headers.get('set-cookie').split(';')[0];
    const get = async query => fetch(base + '/api/locations?' + query, { headers: { Cookie: cookie } });
    assert.equal((await (await get('level=DISTRICT')).json()).length, 36);
    assert.ok((await (await get('level=SUBDISTRICT&parent=466')).json()).some(item => item.name === 'Akole'));
    assert.ok((await (await get('level=VILLAGE&parent=4201')).json()).some(item => item.name === 'Aabitkhind'));
    assert.equal((await get('level=VILLAGE&parent=invalid')).status, 400);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
