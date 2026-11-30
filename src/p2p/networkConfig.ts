import type { PeerOptions } from 'peerjs';

export interface NetworkConfig {
  iceServers: RTCIceServer[];
  iceTransportPolicy: RTCIceTransportPolicy;
  signalingUrl: string;
}

const DEFAULT_ICE: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];
const STORAGE_KEY = 'gomoku-network-v1';

export function hasTurn(config: NetworkConfig): boolean {
  return config.iceServers.some((server) =>
    (Array.isArray(server.urls) ? server.urls : [server.urls]).some((url) =>
      /^turns?:/i.test(url)
    )
  );
}

export function validateNetworkConfig(value: unknown): NetworkConfig {
  const config = value as NetworkConfig;
  if (
    !config ||
    !Array.isArray(config.iceServers) ||
    config.iceServers.length > 16
  ) {
    throw new Error('ICE 配置必须是数组，最多 16 组服务器。');
  }
  const iceServers = config.iceServers.map((server) => {
    if (!server || typeof server !== 'object')
      throw new Error('ICE 服务器配置无效。');
    const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
    if (
      !urls.length ||
      urls.length > 16 ||
      urls.some(
        (url) =>
          typeof url !== 'string' ||
          !/^(stun|stuns|turn|turns):[^\s/]+$/i.test(url)
      )
    ) {
      throw new Error(
        'ICE 地址须以 stun:、stuns:、turn: 或 turns: 开头，不能包含 // 或空格。'
      );
    }
    const turn = urls.some((url) => /^turns?:/i.test(url));
    if (
      turn &&
      (typeof server.username !== 'string' ||
        !server.username ||
        typeof server.credential !== 'string' ||
        !server.credential)
    ) {
      throw new Error('TURN 服务器需要 username 和 credential。');
    }
    return {
      urls: server.urls,
      ...(turn
        ? { username: server.username, credential: server.credential }
        : {}),
    };
  });
  if (
    config.iceTransportPolicy !== 'all' &&
    config.iceTransportPolicy !== 'relay'
  ) {
    throw new Error('ICE 策略必须为 all 或 relay。');
  }
  const signalingUrl =
    typeof config.signalingUrl === 'string' ? config.signalingUrl.trim() : '';
  if (signalingUrl) {
    let url: URL;
    try {
      url = new URL(signalingUrl);
    } catch {
      throw new Error('信令地址须为完整 HTTPS URL。');
    }
    if (
      (url.protocol !== 'https:' &&
        !(
          url.protocol === 'http:' &&
          ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
        )) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      throw new Error(
        '信令地址须使用 HTTPS，不得包含密码、查询参数或片段（localhost 可用 HTTP）。'
      );
    }
  }
  const result: NetworkConfig = {
    iceServers,
    iceTransportPolicy: config.iceTransportPolicy,
    signalingUrl,
  };
  if (result.iceTransportPolicy === 'relay' && !hasTurn(result)) {
    throw new Error('强制 TURN 模式需要先配置 TURN 服务器。');
  }
  return result;
}

export function loadNetworkConfig(): NetworkConfig {
  let stored: string | null = null;
  try {
    stored = sessionStorage.getItem(STORAGE_KEY);
  } catch {
    /* storage may be disabled */
  }
  if (stored) {
    try {
      return validateNetworkConfig(JSON.parse(stored));
    } catch {
      /* use deployment defaults */
    }
  }
  // Invalid deployment configuration is reported to the user rather than silently losing TURN.
  const env = import.meta.env;
  return validateNetworkConfig({
    iceServers: env.VITE_ICE_SERVERS
      ? JSON.parse(env.VITE_ICE_SERVERS)
      : DEFAULT_ICE,
    iceTransportPolicy: env.VITE_ICE_TRANSPORT_POLICY || 'all',
    signalingUrl: env.VITE_PEER_SERVER_URL || '',
  });
}

export function saveNetworkConfig(config: NetworkConfig): NetworkConfig {
  const valid = validateNetworkConfig(config);
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(valid));
  } catch {
    /* still apply in memory */
  }
  return valid;
}

export function peerOptions(config: NetworkConfig): PeerOptions {
  const options: PeerOptions = { debug: 0, config: rtcConfig(config) };
  if (config.signalingUrl) {
    const url = new URL(config.signalingUrl);
    Object.assign(options, {
      host: url.hostname,
      port: Number(url.port || (url.protocol === 'https:' ? 443 : 80)),
      secure: url.protocol === 'https:',
      path: url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`,
    });
  }
  return options;
}

export function rtcConfig(config: NetworkConfig): RTCConfiguration {
  return {
    iceServers: config.iceServers,
    iceTransportPolicy: config.iceTransportPolicy,
  };
}

export function connectionFailure(config: NetworkConfig): string {
  return hasTurn(config)
    ? 'WebRTC 连接失败：请检查 TURN 凭据是否过期、服务器是否可达；UDP 受限时请提供 TURN TCP 或 TURN TLS（通常为 443 端口）。'
    : 'WebRTC 连接失败：当前未配置 TURN。多层 NAT、对称 NAT 或 UDP 受限网络可能无法直连，请在「网络设置」配置 TURN；手动交换 SDP 不能绕过 NAT。';
}
