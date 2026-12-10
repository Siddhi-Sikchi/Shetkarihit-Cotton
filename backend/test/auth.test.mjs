import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJwt, readJwt } from '../src/jwt.mjs';

test('JWT signature rejects tampering', () => {
  const secret = 'a'.repeat(64);
  const token = createJwt('farmer-id', secret);
  assert.equal(readJwt(token, secret).sub, 'farmer-id');
  assert.equal(readJwt(token, 'b'.repeat(64)), null);
  const parts = token.split('.');
  parts[1] = Buffer.from(JSON.stringify({ sub: 'another-farmer', exp: 9999999999 })).toString('base64url');
  assert.equal(readJwt(parts.join('.'), secret), null);
});

test('local JWT survives backend restart and logout revokes it', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'shetkarihit-auth-'));
  const previousFile = process.env.DEV_DATA_FILE;
  const previousPort = process.env.PORT;
  process.env.DEV_DATA_FILE = join(directory, 'data.json');
  process.env.PORT = '0';
  const origin = 'http://localhost:5173';
  const mobile = '+919876501235';
  const request = async (base, method, path, data, cookie = '') => {
    const response = await fetch(`${base}${path}`, { method, headers: { Origin: origin, ...(data ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, ...(data ? { body: JSON.stringify(data) } : {}) });
    return { response, data: await response.json() };
  };
  let server;
  try {
    ({ server } = await import('../src/dev-server.mjs?restart=first'));
    await new Promise(resolve => server.listening ? resolve() : server.once('listening', resolve));
    let base = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await request(base, 'POST', '/api/otp/start', { mobile, mode: 'register' })).response.status, 200);
    const verified = await request(base, 'POST', '/api/otp/verify', { mobile, code: '123456' });
    assert.equal(verified.response.status, 200);
    const cookie = verified.response.headers.get('set-cookie').split(';')[0];
    assert.equal(cookie.split('=')[1].split('.').length, 3);
    await new Promise(resolve => server.close(resolve));
    server = null;

    ({ server } = await import('../src/dev-server.mjs?restart=second'));
    await new Promise(resolve => server.listening ? resolve() : server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
    const restored = await request(base, 'GET', '/api/me', undefined, cookie);
    assert.equal(restored.response.status, 200);
    assert.equal(restored.data.user.mobile, mobile);
    assert.equal((await request(base, 'POST', '/api/logout', {}, cookie)).response.status, 200);
    assert.equal((await request(base, 'GET', '/api/me', undefined, cookie)).response.status, 401);
    assert.equal((await request(base, 'POST', '/api/otp/start', { mobile, mode: 'signin' })).response.status, 200);
    const signedIn = await request(base, 'POST', '/api/otp/verify', { mobile, code: '123456' });
    assert.equal(signedIn.response.status, 200);
    assert.equal((await request(base, 'GET', '/api/me', undefined, signedIn.response.headers.get('set-cookie').split(';')[0])).response.status, 200);
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (previousFile === undefined) delete process.env.DEV_DATA_FILE; else process.env.DEV_DATA_FILE = previousFile;
    if (previousPort === undefined) delete process.env.PORT; else process.env.PORT = previousPort;
    rmSync(directory, { recursive: true, force: true });
  }
});
