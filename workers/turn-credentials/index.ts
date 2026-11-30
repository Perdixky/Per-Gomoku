export interface Env {
  TURN_KEY_ID: string;
  TURN_KEY_API_TOKEN: string;
  ALLOWED_ORIGINS: string;
  TURN_RATE_LIMITER: {
    limit(options: { key: string }): Promise<{ success: boolean }>;
  };
}

// This service mints temporary credentials; the game and PeerServer remain separate.
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (new URL(request.url).pathname !== '/ice')
      return new Response('Not found', { status: 404 });
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (!origin || !allowed.includes(origin))
      return new Response('Origin not allowed', { status: 403 });
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
    };
    const reply = (value: object, status = 200) =>
      Response.json(value, { status, headers });
    if (request.method === 'OPTIONS')
      return new Response(null, { status: 204, headers });
    if (request.method !== 'POST')
      return reply({ error: 'Method not allowed' }, 405);
    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN || !env.TURN_RATE_LIMITER)
      return reply({ error: 'Credential service is not configured' }, 503);
    try {
      const { success } = await env.TURN_RATE_LIMITER.limit({
        key: request.headers.get('CF-Connecting-IP') || 'unknown',
      });
      if (!success)
        return reply({ error: 'Too many credential requests' }, 429);
      const ttl = 86400;
      const upstream = await fetch(
        `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.TURN_KEY_ID)}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ttl }),
          signal: AbortSignal.timeout(10000),
        }
      );
      // Never forward provider error bodies, headers or management tokens to clients/logs.
      if (!upstream.ok)
        return reply(
          { error: 'TURN provider could not issue credentials' },
          502
        );
      const data = (await upstream.json()) as { iceServers?: RTCIceServer[] };
      if (!Array.isArray(data.iceServers))
        return reply({ error: 'Invalid TURN provider response' }, 502);
      const iceServers = data.iceServers
        .map((server) => ({
          urls: (Array.isArray(server.urls)
            ? server.urls
            : [server.urls]
          ).filter(
            (url) => typeof url === 'string' && !/:53(?:\?|$)/.test(url)
          ),
          ...(typeof server.username === 'string'
            ? { username: server.username }
            : {}),
          ...(typeof server.credential === 'string'
            ? { credential: server.credential }
            : {}),
        }))
        .filter((server) => server.urls.length);
      if (
        !iceServers.some((server) =>
          server.urls.some((url) => /^turns?:/.test(url))
        )
      )
        return reply({ error: 'No TURN servers returned' }, 502);
      return reply({ iceServers, expiresAt: Date.now() + ttl * 1000 });
    } catch {
      return reply(
        { error: 'Credential service temporarily unavailable' },
        502
      );
    }
  },
};
