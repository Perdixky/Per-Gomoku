import { expect, test, type Page } from '@playwright/test';
import { PeerServer } from 'peer';
import type { Server } from 'node:http';
import { validateNetworkConfig, peerOptions } from '../src/p2p/networkConfig';

const turn = {
  urls: [
    'turn:turn.example.com:3478?transport=udp',
    'turns:turn.example.com:443?transport=tcp',
  ],
  username: 'test-user',
  credential: 'test-password',
};
test('validates TURN credentials, relay policy and custom signaling separately', () => {
  expect(() =>
    validateNetworkConfig({
      iceServers: [turn],
      iceTransportPolicy: 'relay',
      signalingUrl: '',
    })
  ).not.toThrow();
  expect(() =>
    validateNetworkConfig({
      iceServers: [{ urls: 'turn:test:443' }],
      iceTransportPolicy: 'all',
    })
  ).toThrow(/username/);
  expect(() =>
    validateNetworkConfig({ iceServers: [], iceTransportPolicy: 'relay' })
  ).toThrow(/TURN/);
  expect(() =>
    validateNetworkConfig({
      iceServers: [{ urls: 'https://example.com' }],
      iceTransportPolicy: 'all',
    })
  ).toThrow(/ICE/);
  expect(() =>
    validateNetworkConfig({
      iceServers: [],
      iceTransportPolicy: 'all',
      signalingUrl: 'http://public.example.com',
    })
  ).toThrow(/HTTPS/);
  const options = peerOptions(
    validateNetworkConfig({
      iceServers: [turn],
      iceTransportPolicy: 'relay',
      signalingUrl: 'https://peer.example.com:8443/gomoku',
    })
  );
  expect(options).toMatchObject({
    host: 'peer.example.com',
    port: 8443,
    path: '/gomoku/',
    secure: true,
    config: { iceServers: [turn], iceTransportPolicy: 'relay' },
  });
});

test('manual SDP waits for complete ICE, rejects timeout and cleans up cancellation', async ({
  page,
}) => {
  await page.goto('/tests/harness.html');
  const result = await page.evaluate(async () => {
    const source = '/src/p2p/ice.ts';
    const { waitForIceGathering } = (await import(
      /* @vite-ignore */ source
    )) as typeof import('../src/p2p/ice');
    class FakePeer extends EventTarget {
      iceGatheringState = 'gathering';
      signalingState = 'stable';
      listeners = 0;
      override addEventListener(
        ...args: Parameters<EventTarget['addEventListener']>
      ) {
        this.listeners++;
        super.addEventListener(...args);
      }
      override removeEventListener(
        ...args: Parameters<EventTarget['removeEventListener']>
      ) {
        this.listeners--;
        super.removeEventListener(...args);
      }
    }
    const fake = new FakePeer();
    let resolved = false;
    const pending = waitForIceGathering(
      fake as unknown as RTCPeerConnection,
      1000
    ).then(() => {
      resolved = true;
    });
    await new Promise((r) => setTimeout(r, 20));
    const early = resolved;
    fake.iceGatheringState = 'complete';
    fake.dispatchEvent(new Event('icegatheringstatechange'));
    await pending;
    const timeout = new FakePeer();
    const error = await waitForIceGathering(
      timeout as unknown as RTCPeerConnection,
      10
    ).then(
      () => '',
      (e: Error) => e.message
    );
    const closed = new FakePeer();
    const canceled = waitForIceGathering(
      closed as unknown as RTCPeerConnection,
      1000
    ).then(
      () => '',
      (e: Error) => e.message
    );
    closed.signalingState = 'closed';
    closed.dispatchEvent(new Event('signalingstatechange'));
    return {
      early,
      resolved,
      error,
      canceled: await canceled,
      listeners: fake.listeners + timeout.listeners + closed.listeners,
    };
  });
  expect(result).toMatchObject({
    early: false,
    resolved: true,
    canceled: '连接已取消',
    listeners: 0,
  });
  expect(result.error).toContain('收集超时');
});

test('network settings reject incomplete credentials and retain applied settings on reload', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByText('网络设置（TURN / 信令节点）', { exact: true }).click();
  await page
    .getByLabel('ICE 服务器 JSON', { exact: true })
    .fill(JSON.stringify([{ urls: 'turn:test.example.com:3478' }]));
  await page.getByRole('button', { name: '应用网络设置', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('username');
  await page
    .getByLabel('ICE 服务器 JSON', { exact: true })
    .fill(JSON.stringify([turn]));
  await page.getByLabel('强制 TURN', { exact: false }).check();
  await page.getByRole('button', { name: '应用网络设置', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('已应用');
  await page.reload();
  await page.getByText('网络设置（TURN / 信令节点）', { exact: true }).click();
  await expect(page.getByLabel('强制 TURN', { exact: false })).toBeChecked();
  await expect(page.getByLabel('ICE 服务器 JSON', { exact: true })).toHaveValue(
    /test-user/
  );
});

let server: Server;
let signalingUrl: string;
test.beforeAll(async () => {
  server = await new Promise<Server>((resolve) =>
    PeerServer({ port: 0, host: '127.0.0.1', path: '/test' }, (instance) =>
      resolve(instance)
    )
  );
  signalingUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/test`;
});
test.afterAll(async () => {
  server?.closeAllConnections();
  await new Promise<void>((resolve) => server?.close(() => resolve()));
});
async function init(page: Page) {
  await page.goto('/tests/harness.html');
  await page.waitForFunction(() => !!window.connection);
  await page.evaluate(
    (url) =>
      window.connection.configureNetwork({
        iceServers: [],
        iceTransportPolicy: 'all',
        signalingUrl: url,
      }),
    signalingUrl
  );
}

test('two isolated browser clients connect through custom PeerServer and exchange moves', async ({
  browser,
}) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  try {
    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    await init(host);
    await init(guest);
    await host.evaluate(() => window.connection.createPeerRoom('ROOM23'));
    await expect
      .poll(() => host.evaluate(() => window.connection.status))
      .toBe('waiting_for_peer');
    await guest.evaluate(() => window.connection.joinPeerRoom('ROOM23'));
    await expect
      .poll(() => guest.evaluate(() => window.connection.status))
      .toBe('connected');
    await expect
      .poll(() => host.evaluate(() => window.connection.status))
      .toBe('connected');
    expect(
      await guest.evaluate(() =>
        window.connection.sendMessage({
          type: 'MOVE',
          move: { x: 7, y: 7, color: 1, moveIndex: 0, timestamp: 123 },
        })
      )
    ).toBe(true);
    await expect
      .poll(() =>
        host.evaluate(() => window.messages.some((m) => m.type === 'MOVE'))
      )
      .toBe(true);
    await expect
      .poll(() => guest.evaluate(() => window.connection.route))
      .toBe('direct');
    // A third visitor must not evict the existing match.
    const third = await guestContext.newPage();
    await init(third);
    await third.evaluate(() => window.connection.joinPeerRoom('ROOM23'));
    await third.waitForTimeout(800);
    expect(await host.evaluate(() => window.connection.status)).toBe(
      'connected'
    );
    expect(await host.evaluate(() => window.connects)).toBe(1);
    await guest.evaluate(() => window.connection.disconnect());
    await expect
      .poll(() => host.evaluate(() => window.connection.status))
      .toBe('waiting_for_peer');
    // The host can accept another guest without stale transport callbacks ending the new game.
    await third.evaluate(() => window.connection.disconnect());
    await guest.evaluate(() => window.connection.joinPeerRoom('ROOM23'));
    await expect.poll(() => host.evaluate(() => window.connects)).toBe(2);
  } finally {
    await hostContext.close();
    await guestContext.close();
  }
});

test('manual offer/answer establishes a real DataChannel and detects direct route', async ({
  browser,
}) => {
  const a = await browser.newContext();
  const b = await browser.newContext();
  try {
    const host = await a.newPage();
    const guest = await b.newPage();
    await init(host);
    await init(guest);
    const offer = await host.evaluate(() =>
      window.connection.createManualOffer()
    );
    const answer = await guest.evaluate(
      (code) => window.connection.acceptManualOffer(code),
      offer
    );
    await host.evaluate(
      (code) => window.connection.completeManualAnswer(code),
      answer
    );
    await expect
      .poll(() => host.evaluate(() => window.connection.status))
      .toBe('connected');
    await expect
      .poll(() => guest.evaluate(() => window.connection.status))
      .toBe('connected');
    expect(
      await host.evaluate(() =>
        window.connection.sendMessage({ type: 'DRAW_OFFER' })
      )
    ).toBe(true);
    await expect
      .poll(() =>
        guest.evaluate(() =>
          window.messages.some((m) => m.type === 'DRAW_OFFER')
        )
      )
      .toBe(true);
    await expect
      .poll(() => host.evaluate(() => window.connection.route))
      .toBe('direct');
  } finally {
    await a.close();
    await b.close();
  }
});

test('canceling a pending offer cannot change a subsequent room state', async ({
  page,
}) => {
  await init(page);
  await page.evaluate(() => {
    window.connection.createManualOffer().catch(() => {});
    window.connection.disconnect();
    window.connection.createPeerRoom('CANCEL2');
  });
  await expect
    .poll(() => page.evaluate(() => window.connection.status))
    .toBe('waiting_for_peer');
  expect(await page.evaluate(() => window.connection.roomCode)).toBe('CANCEL2');
  expect(await page.evaluate(() => window.connection.errorMessage)).toBeNull();
});

for (const method of ['peerjs', 'manual_sdp'] as const) {
  test(`forced TURN exchanges real data via ${method} when test credentials are supplied`, async ({
    browser,
  }) => {
    test.skip(
      !process.env.TEST_TURN_URLS ||
        !process.env.TEST_TURN_USERNAME ||
        !process.env.TEST_TURN_CREDENTIAL,
      'Provide TURN test credentials to validate the relay data path.'
    );
    test.setTimeout(90000);
    const a = await browser.newContext();
    const b = await browser.newContext();
    try {
      const host = await a.newPage();
      const guest = await b.newPage();
      await init(host);
      await init(guest);
      const config = {
        iceServers: [
          {
            urls: JSON.parse(process.env.TEST_TURN_URLS!),
            username: process.env.TEST_TURN_USERNAME!,
            credential: process.env.TEST_TURN_CREDENTIAL!,
          },
        ],
        iceTransportPolicy: 'relay' as const,
        signalingUrl,
      };
      await host.evaluate(
        (next) => window.connection.configureNetwork(next),
        config
      );
      await guest.evaluate(
        (next) => window.connection.configureNetwork(next),
        config
      );
      if (method === 'peerjs') {
        await host.evaluate(() => window.connection.createPeerRoom('TURN23'));
        await expect
          .poll(() => host.evaluate(() => window.connection.status), {
            timeout: 15000,
          })
          .toBe('waiting_for_peer');
        await guest.evaluate(() => window.connection.joinPeerRoom('TURN23'));
      } else {
        const offer = await host.evaluate(() =>
          window.connection.createManualOffer()
        );
        const answer = await guest.evaluate(
          (code) => window.connection.acceptManualOffer(code),
          offer
        );
        await host.evaluate(
          (code) => window.connection.completeManualAnswer(code),
          answer
        );
      }
      await expect
        .poll(() => host.evaluate(() => window.connection.status), {
          timeout: 45000,
        })
        .toBe('connected');
      await expect
        .poll(() => guest.evaluate(() => window.connection.status), {
          timeout: 10000,
        })
        .toBe('connected');
      expect(
        await host.evaluate(() =>
          window.connection.sendMessage({
            type: 'CHAT',
            id: 'turn-host',
            text: 'relay-host',
            senderName: 'Host',
            timestamp: 1,
          })
        )
      ).toBe(true);
      expect(
        await guest.evaluate(() =>
          window.connection.sendMessage({
            type: 'CHAT',
            id: 'turn-guest',
            text: 'relay-guest',
            senderName: 'Guest',
            timestamp: 1,
          })
        )
      ).toBe(true);
      await expect
        .poll(() =>
          host.evaluate(() =>
            window.messages.some(
              (m) => m.type === 'CHAT' && m.text === 'relay-guest'
            )
          )
        )
        .toBe(true);
      await expect
        .poll(() =>
          guest.evaluate(() =>
            window.messages.some(
              (m) => m.type === 'CHAT' && m.text === 'relay-host'
            )
          )
        )
        .toBe(true);
      await expect
        .poll(() => host.evaluate(() => window.connection.route))
        .toBe('relay');
      await expect
        .poll(() => guest.evaluate(() => window.connection.route))
        .toBe('relay');
    } finally {
      await a.close();
      await b.close();
    }
  });
}

test('automatically fetches fresh TURN usage credentials for each new room without persisting them', async ({
  page,
}) => {
  await init(page);
  let issued = 0;
  await page.route('**/test-ice', (route) =>
    route.fulfill({
      json: { iceServers: [{ ...turn, username: `temporary-${++issued}` }] },
    })
  );
  await page.evaluate(
    (url) =>
      window.connection.configureNetwork({
        iceServers: [],
        iceTransportPolicy: 'relay',
        signalingUrl: url,
        credentialsUrl: 'http://127.0.0.1:3000/test-ice',
      }),
    signalingUrl
  );
  await page.evaluate(() => window.connection.createPeerRoom('AUTO23'));
  await expect
    .poll(() => page.evaluate(() => window.connection.status))
    .toBe('waiting_for_peer');
  expect(issued).toBe(1);
  expect(
    await page.evaluate(() => sessionStorage.getItem('gomoku-network-v1'))
  ).not.toContain('temporary-');
  await page.evaluate(() => window.connection.createPeerRoom('AUTO24'));
  await expect
    .poll(() => page.evaluate(() => window.connection.status))
    .toBe('waiting_for_peer');
  expect(issued).toBe(2);
});

test('credential-service failure is reported and canceling a fetch cannot change a new room', async ({
  page,
}) => {
  await init(page);
  await page.route('**/test-ice', (route) =>
    route.fulfill({ status: 429, json: { error: 'Rate limited' } })
  );
  await page.evaluate(
    (url) =>
      window.connection.configureNetwork({
        iceServers: [],
        iceTransportPolicy: 'relay',
        signalingUrl: url,
        credentialsUrl: 'http://127.0.0.1:3000/test-ice',
      }),
    signalingUrl
  );
  await page.evaluate(() => window.connection.createPeerRoom('FAIL23'));
  await expect
    .poll(() => page.evaluate(() => window.connection.status))
    .toBe('error');
  expect(await page.evaluate(() => window.connection.errorMessage)).toContain(
    '过于频繁'
  );
  await page.unroute('**/test-ice');
  await page.route('**/test-ice', async (route) => {
    await new Promise((r) => setTimeout(r, 200));
    await route.fulfill({ json: { iceServers: [turn] } }).catch(() => {});
  });
  await page.evaluate((url) => {
    window.connection.createPeerRoom('OLD23');
    window.connection.configureNetwork({
      iceServers: [],
      iceTransportPolicy: 'all',
      signalingUrl: url,
    });
    window.connection.createPeerRoom('NEW23');
  }, signalingUrl);
  await expect
    .poll(() => page.evaluate(() => window.connection.status))
    .toBe('waiting_for_peer');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.connection.roomCode)).toBe('NEW23');
  expect(await page.evaluate(() => window.connection.errorMessage)).toBeNull();
});
