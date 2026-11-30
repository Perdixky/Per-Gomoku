import { test, expect } from '@playwright/test';
import worker, { type Env } from '../workers/turn-credentials/index';

const env: Env = {
  TURN_KEY_ID: 'test-key-id',
  TURN_KEY_API_TOKEN: 'management-token-never-public',
  ALLOWED_ORIGINS: 'https://perdixky.github.io',
  TURN_RATE_LIMITER: { limit: async () => ({ success: true }) },
};
const request = (origin = 'https://perdixky.github.io', method = 'POST') =>
  new Request('https://credential.example/ice', {
    method,
    headers: { Origin: origin, 'CF-Connecting-IP': '192.0.2.1' },
  });
const originalFetch = globalThis.fetch;
test.afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('credential Worker allows configured origin and mints only temporary ICE data', async () => {
  let calledUrl = '';
  let authorization = '';
  let ttl = 0;
  globalThis.fetch = async (input, options) => {
    calledUrl = String(input);
    authorization = new Headers(options?.headers).get('Authorization')!;
    ttl = JSON.parse(String(options?.body)).ttl;
    return Response.json({
      iceServers: [
        {
          urls: [
            'turn:turn.cloudflare.com:53',
            'turns:turn.cloudflare.com:443?transport=tcp',
          ],
          username: 'temporary-user',
          credential: 'temporary-password',
        },
      ],
      managementToken: 'should-not-be-forwarded',
    });
  };
  const response = await worker.fetch(request(), env);
  expect(response.status).toBe(200);
  expect(response.headers.get('Access-Control-Allow-Origin')).toBe(
    env.ALLOWED_ORIGINS
  );
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  const text = await response.text();
  expect(text).toContain('temporary-user');
  expect(text).not.toContain(env.TURN_KEY_API_TOKEN);
  expect(text).not.toContain('should-not-be-forwarded');
  expect(text).not.toContain(':53');
  expect(calledUrl).toBe(
    'https://rtc.live.cloudflare.com/v1/turn/keys/test-key-id/credentials/generate-ice-servers'
  );
  expect(authorization).toBe(`Bearer ${env.TURN_KEY_API_TOKEN}`);
  expect(ttl).toBe(86400);
});

test('credential Worker blocks unwanted origins, respects rate limit and handles preflight', async () => {
  globalThis.fetch = async () => {
    throw new Error('must not call provider');
  };
  expect(
    (await worker.fetch(request('https://unwanted.example'), env)).status
  ).toBe(403);
  expect((await worker.fetch(request('', 'POST'), env)).status).toBe(403);
  expect((await worker.fetch(request(undefined, 'OPTIONS'), env)).status).toBe(
    204
  );
  expect((await worker.fetch(request(undefined, 'GET'), env)).status).toBe(405);
  expect(
    (
      await worker.fetch(request(), {
        ...env,
        TURN_RATE_LIMITER: { limit: async () => ({ success: false }) },
      })
    ).status
  ).toBe(429);
  expect(
    (await worker.fetch(request(), { ...env, TURN_KEY_API_TOKEN: '' })).status
  ).toBe(503);
});

test('credential Worker hides upstream error bodies', async () => {
  globalThis.fetch = async () =>
    new Response(`provider-error-containing-${env.TURN_KEY_API_TOKEN}`, {
      status: 401,
    });
  const response = await worker.fetch(request(), env);
  expect(response.status).toBe(502);
  expect(await response.text()).not.toContain(env.TURN_KEY_API_TOKEN);
});
