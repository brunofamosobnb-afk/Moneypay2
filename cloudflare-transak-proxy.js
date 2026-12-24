export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
          'Access-Control-Allow-Headers': '*',
        },
      });
    }
    const url = new URL(request.url);
    const targetUrl = url.searchParams.get('target');
    if (!targetUrl || !targetUrl.includes('transak.com')) {
      return new Response(JSON.stringify({ error: 'Invalid target' }), { status: 400 });
    }
    const headers = new Headers();
    headers.set('Content-Type', 'application/json');
    headers.set('Accept', 'application/json');
    if (request.headers.get('access-token')) headers.set('access-token', request.headers.get('access-token'));
    if (request.headers.get('api-secret')) headers.set('api-secret', request.headers.get('api-secret'));
    if (request.headers.get('x-api-key')) headers.set('x-api-key', request.headers.get('x-api-key'));
    if (request.headers.get('x-user-ip')) headers.set('x-user-ip', request.headers.get('x-user-ip'));

    const res = await fetch(targetUrl, {
      method: request.method,
      headers,
      body: request.method !== 'GET' ? await request.text() : undefined,
    });
    const text = await res.text();
    return new Response(text, {
      status: res.status,
      headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/json' },
    });
  },
};
