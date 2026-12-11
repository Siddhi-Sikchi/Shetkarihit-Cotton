import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';

afterEach(() => vi.unstubAllGlobals());

describe('API responses', () => {
  it('explains a failed connection without leaking a JSON parse error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(api('/login', 'POST', {})).rejects.toThrow('Backend server is unavailable');
  });

  it('handles a non-JSON Vite proxy error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>Proxy error</html>', { status: 500, headers: { 'Content-Type': 'text/html' } })));
    await expect(api('/login', 'POST', {})).rejects.toThrow('Connect the website\'s /api route to the backend');
  });

  it('shows a JSON error from the backend', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'Invalid mobile or password' }), { status: 401, headers: { 'Content-Type': 'application/json' } })));
    await expect(api('/login', 'POST', {})).rejects.toThrow('Invalid mobile or password');
  });
});
