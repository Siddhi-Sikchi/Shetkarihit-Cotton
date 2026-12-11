export async function api<T>(path: string, method = 'GET', payload?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      cache: 'no-store',
    });
  } catch {
    throw new Error('Backend server is unavailable. Please start the API and try again.');
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    if (contentType.toLowerCase().includes('text/html')) {
      throw new Error(`This website is returning a page for /api${path} instead of a backend response. Connect the website's /api route to the backend.`);
    }
    throw new Error(`The backend returned an unexpected response for /api${path} (HTTP ${response.status}).`);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error('The backend returned an invalid response. Please try again.');
  }

  if (!response.ok) {
    const message = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
      ? data.error : 'The request failed. Please try again.';
    throw new Error(message);
  }
  return data as T;
}
