import { useCallback, useEffect, useRef, useState } from 'react';
import Peer, { DataConnection } from 'peerjs';
import {
  ConnectionMethod,
  P2PConnectionStatus,
  P2PMessage,
} from '../types/game';
import {
  connectionFailure,
  loadNetworkConfig,
  NetworkConfig,
  peerOptions,
  rtcConfig,
  resolveNetworkConfig,
  saveNetworkConfig,
} from './networkConfig';
import {
  ConnectionRoute,
  getConnectionRoute,
  waitForIceGathering,
} from './ice';

const PEER_PREFIX = 'yijing-gomoku-v1-';
const ROOM_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CONNECT_TIMEOUT = 40000;

export function generateRoomCode(length = 6): string {
  const values = crypto.getRandomValues(new Uint32Array(length));
  return Array.from(
    values,
    (value) => ROOM_CHARS[value % ROOM_CHARS.length]
  ).join('');
}
export function normalizeRoomCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}
function encodeDescription(desc: RTCSessionDescriptionInit): string {
  return btoa(
    Array.from(
      new TextEncoder().encode(JSON.stringify({ t: desc.type, s: desc.sdp })),
      (b) => String.fromCharCode(b)
    ).join('')
  );
}
function decodeDescription(
  code: string,
  type: 'offer' | 'answer'
): RTCSessionDescriptionInit {
  if (code.length > 128000) throw new Error('握手凭据过长');
  const binary = atob(code.trim().replace(/\s+/g, ''));
  const parsed = JSON.parse(
    new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)))
  );
  if (
    parsed.t !== type ||
    typeof parsed.s !== 'string' ||
    !parsed.s.startsWith('v=0')
  ) {
    throw new Error(
      type === 'offer'
        ? '请粘贴房主的邀请凭据（Offer）。'
        : '请粘贴对手的应答凭据（Answer）。'
    );
  }
  return { type, sdp: parsed.s };
}

interface UseP2POptions {
  onMessage: (msg: P2PMessage) => void;
  onConnected: (role: 'host' | 'guest', method: ConnectionMethod) => void;
  onDisconnected: (reason?: string) => void;
}

export function useP2PConnection(options: UseP2POptions) {
  const [status, setStatus] = useState<P2PConnectionStatus>('idle');
  const [role, setRole] = useState<'host' | 'guest' | null>(null);
  const [method, setMethod] = useState<ConnectionMethod>('peerjs');
  const [roomCode, setRoomCode] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [manualOfferCode, setManualOfferCode] = useState('');
  const [manualAnswerCode, setManualAnswerCode] = useState('');
  const [route, setRoute] = useState<ConnectionRoute>('unknown');
  const [initialConfig] = useState(() => {
    try {
      return { config: loadNetworkConfig(), error: null };
    } catch {
      return {
        config: null,
        error: '部署的网络配置无效，请在网络设置中重新填写 ICE 配置。',
      };
    }
  });
  const [networkConfig, setNetworkConfig] = useState<NetworkConfig>(
    initialConfig.config || {
      iceServers: [],
      iceTransportPolicy: 'all',
      signalingUrl: '',
    }
  );
  const configRef = useRef<NetworkConfig | null>(initialConfig.config);
  const callbacks = useRef(options);
  callbacks.current = options;
  const generation = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const peerRef = useRef<Peer | null>(null);
  const connRef = useRef<DataConnection | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const pingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const connectedRef = useRef(false);
  const activeConfigRef = useRef<NetworkConfig | null>(null);

  const later = useCallback((fn: () => void, ms: number) => {
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      fn();
    }, ms);
    timers.current.add(timer);
    return () => {
      clearTimeout(timer);
      timers.current.delete(timer);
    };
  }, []);
  const stopPing = useCallback(() => {
    if (pingRef.current) clearInterval(pingRef.current);
    pingRef.current = null;
    setRttMs(null);
  }, []);
  const cleanup = useCallback(() => {
    generation.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    connectedRef.current = false;
    timers.current.forEach(clearTimeout);
    timers.current.clear();
    stopPing();
    const conn = connRef.current;
    connRef.current = null;
    conn?.removeAllListeners();
    conn?.close();
    const peer = peerRef.current;
    peerRef.current = null;
    peer?.removeAllListeners();
    peer?.destroy();
    const channel = channelRef.current;
    channelRef.current = null;
    if (channel) {
      channel.onopen =
        channel.onclose =
        channel.onmessage =
        channel.onerror =
          null;
      channel.close();
    }
    const pc = pcRef.current;
    pcRef.current = null;
    if (pc) {
      pc.onconnectionstatechange =
        pc.oniceconnectionstatechange =
        pc.ondatachannel =
          null;
      pc.close();
    }
  }, [stopPing]);
  const disconnect = useCallback(() => {
    cleanup();
    setStatus('idle');
    setRole(null);
    setRoomCode('');
    setErrorMessage(null);
    setManualOfferCode('');
    setManualAnswerCode('');
    setRoute('unknown');
  }, [cleanup]);
  const configureNetwork = useCallback(
    (next: NetworkConfig) => {
      const valid = saveNetworkConfig(next);
      disconnect();
      configRef.current = valid;
      setNetworkConfig(valid);
    },
    [disconnect]
  );
  const fail = useCallback(
    (message: string) => {
      const wasConnected = connectedRef.current;
      cleanup();
      setRoute('unknown');
      setErrorMessage(message);
      setStatus('error');
      if (wasConnected) callbacks.current.onDisconnected(message);
    },
    [cleanup]
  );
  const rawSend = useCallback((msg: P2PMessage): boolean => {
    try {
      if (connRef.current?.open) {
        connRef.current.send(msg);
        return true;
      }
      if (channelRef.current?.readyState === 'open') {
        channelRef.current.send(JSON.stringify(msg));
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }, []);
  const incoming = useCallback(
    (raw: unknown) => {
      let msg: P2PMessage;
      try {
        msg = (typeof raw === 'string' ? JSON.parse(raw) : raw) as P2PMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string')
        return;
      if (msg.type === 'PING' && Number.isFinite(msg.ts)) {
        rawSend({ type: 'PONG', ts: msg.ts });
        return;
      }
      if (msg.type === 'PONG' && Number.isFinite(msg.ts)) {
        setRttMs(Math.max(1, Date.now() - msg.ts));
        return;
      }
      callbacks.current.onMessage(msg);
    },
    [rawSend]
  );
  const opened = useCallback(
    (
      session: number,
      activeRole: 'host' | 'guest',
      activeMethod: ConnectionMethod,
      pc: RTCPeerConnection
    ) => {
      if (generation.current !== session || connectedRef.current) return;
      connectedRef.current = true;
      setStatus('connected');
      setErrorMessage(null);
      stopPing();
      const ping = () => {
        rawSend({ type: 'PING', ts: Date.now() });
        getConnectionRoute(pc)
          .then((value) => {
            if (
              generation.current === session &&
              (connRef.current?.peerConnection === pc || pcRef.current === pc)
            )
              setRoute(value);
          })
          .catch(() => {});
      };
      // Give the other side time to install message handlers; the recurring ping also tracks route changes.
      later(ping, 400);
      pingRef.current = setInterval(ping, 4000);
      callbacks.current.onConnected(activeRole, activeMethod);
    },
    [later, rawSend, stopPing]
  );
  const monitor = useCallback(
    (pc: RTCPeerConnection, session: number, config: NetworkConfig) => {
      let cancelGrace: (() => void) | undefined;
      pc.onconnectionstatechange = () => {
        if (generation.current !== session) return;
        if (pc.connectionState === 'failed') {
          fail(connectionFailure(config));
          return;
        }
        if (pc.connectionState === 'disconnected') {
          if (connectedRef.current) setStatus('reconnecting');
          if (!cancelGrace)
            cancelGrace = later(() => {
              if (
                generation.current === session &&
                pc.connectionState === 'disconnected'
              )
                fail('网络中断超过 15 秒，请重新加入房间。');
            }, 15000);
        } else if (pc.connectionState === 'connected') {
          cancelGrace?.();
          cancelGrace = undefined;
          if (connectedRef.current) setStatus('connected');
        }
      };
    },
    [fail, later]
  );
  const begin = useCallback(
    async (
      activeRole: 'host' | 'guest',
      activeMethod: ConnectionMethod,
      code: string
    ) => {
      cleanup();
      const config = configRef.current;
      if (!config) {
        setStatus('error');
        setErrorMessage(initialConfig.error);
        return null;
      }
      setRole(activeRole);
      setMethod(activeMethod);
      setRoomCode(code);
      setStatus(activeRole === 'host' ? 'initializing' : 'connecting');
      setErrorMessage(null);
      setManualOfferCode('');
      setManualAnswerCode('');
      setRoute('unknown');
      abortRef.current = new AbortController();
      const signal = abortRef.current.signal;
      const session = generation.current;
      try {
        const resolved = await resolveNetworkConfig(config, signal);
        if (generation.current !== session) return null;
        activeConfigRef.current = resolved;
        return { session, config: resolved, signal };
      } catch (error) {
        if (generation.current === session)
          fail(error instanceof Error ? error.message : '无法获取联机凭据。');
        return null;
      }
    },
    [cleanup, fail, initialConfig.error]
  );
  const bindConnection = useCallback(
    (
      conn: DataConnection,
      activeRole: 'host' | 'guest',
      session: number,
      config: NetworkConfig
    ) => {
      // A second visitor must never replace a running match (or its pending handshake).
      if (connRef.current && connRef.current !== conn) {
        conn.close();
        return;
      }
      connRef.current = conn;
      const cancelTimeout = later(() => {
        if (generation.current === session && !conn.open)
          fail(connectionFailure(config));
      }, CONNECT_TIMEOUT);
      const onOpen = () => {
        if (generation.current !== session || connRef.current !== conn) return;
        cancelTimeout();
        monitor(conn.peerConnection, session, config);
        opened(session, activeRole, 'peerjs', conn.peerConnection);
      };
      conn.on('data', (data) => {
        if (generation.current === session && connRef.current === conn)
          incoming(data);
      });
      conn.on('close', () => {
        if (generation.current !== session || connRef.current !== conn) return;
        cancelTimeout();
        if (conn.peerConnection)
          conn.peerConnection.onconnectionstatechange = null;
        const wasConnected = connectedRef.current;
        connRef.current = null;
        connectedRef.current = false;
        stopPing();
        setRoute('unknown');
        setStatus(activeRole === 'host' ? 'waiting_for_peer' : 'idle');
        if (wasConnected) callbacks.current.onDisconnected('对手已断开连接');
      });
      conn.on('error', () => {
        if (generation.current === session && connRef.current === conn)
          fail(connectionFailure(config));
      });
      if (conn.open) onOpen();
      else conn.on('open', onOpen);
    },
    [fail, incoming, later, monitor, opened, stopPing]
  );
  const startPeer = useCallback(
    async (activeRole: 'host' | 'guest', code: string, retry = 0) => {
      const context = await begin(activeRole, 'peerjs', code);
      if (!context) return;
      const { config, session } = context;
      let peer: Peer;
      try {
        peer =
          activeRole === 'host'
            ? new Peer(`${PEER_PREFIX}${code}`, peerOptions(config))
            : new Peer(peerOptions(config));
      } catch {
        fail('无法初始化 WebRTC，请检查浏览器支持和网络配置。');
        return;
      }
      peerRef.current = peer;
      const cancelRegistration = later(() => {
        if (generation.current === session)
          fail(
            '信令节点连接超时。请检查公共 PeerServer 是否可达，或在网络设置中填写可达的 PeerServer 地址。TURN 不能替代信令服务。'
          );
      }, CONNECT_TIMEOUT);
      let registered = false;
      let reconnects = 0;
      peer.on('open', () => {
        if (generation.current !== session) return;
        cancelRegistration();
        reconnects = 0;
        if (registered) {
          if (!connectedRef.current)
            setStatus(
              activeRole === 'host' ? 'waiting_for_peer' : 'connecting'
            );
          return;
        }
        registered = true;
        if (activeRole === 'host') setStatus('waiting_for_peer');
        else
          bindConnection(
            peer.connect(`${PEER_PREFIX}${code}`, {
              reliable: true,
              serialization: 'json',
            }),
            'guest',
            session,
            config
          );
      });
      peer.on('connection', (conn) => {
        if (generation.current !== session || activeRole !== 'host') {
          conn.close();
          return;
        }
        bindConnection(conn, 'host', session, config);
      });
      peer.on('disconnected', () => {
        if (generation.current !== session || peer.destroyed) return;
        if (!connectedRef.current) setStatus('reconnecting');
        if (++reconnects > 3) {
          const message =
            '信令连接已中断，请检查 PeerServer 地址或重新创建房间。';
          if (connectedRef.current) setErrorMessage(message);
          else fail(message);
          return;
        }
        later(() => {
          if (
            generation.current === session &&
            peer.disconnected &&
            !peer.destroyed
          ) {
            try {
              peer.reconnect();
            } catch {
              if (!connectedRef.current) fail('信令重连失败，请重试。');
            }
          }
        }, 1500 * reconnects);
      });
      peer.on('error', (err) => {
        if (generation.current !== session) return;
        const type = (err as { type?: string }).type;
        if (type === 'unavailable-id' && activeRole === 'host' && retry < 3) {
          startPeer('host', generateRoomCode(), retry + 1);
          return;
        }
        const message =
          type === 'peer-unavailable'
            ? `未找到房间 ${code}，请确认房主在线，且双方使用相同信令节点。`
            : type === 'network' ||
                type === 'server-error' ||
                type === 'socket-error' ||
                type === 'socket-closed'
              ? '信令节点不可达，请重试或配置可达的 PeerServer。手动交换 SDP 可以替代信令，但复杂 NAT 仍需 TURN。'
              : type === 'webrtc'
                ? connectionFailure(config)
                : `联机失败：${err.message || type || '未知错误'}`;
        if (connectedRef.current) setErrorMessage(message);
        else fail(message);
      });
    },
    [begin, bindConnection, fail, later]
  );
  const createPeerRoom = useCallback(
    (customCode?: string) =>
      startPeer(
        'host',
        normalizeRoomCode(customCode || '') || generateRoomCode()
      ),
    [startPeer]
  );
  const joinPeerRoom = useCallback(
    (raw: string) => {
      const code = normalizeRoomCode(raw);
      if (code.length < 4 || code.length > 12) {
        setErrorMessage('请输入 4 至 12 位房间号。');
        return;
      }
      startPeer('guest', code);
    },
    [startPeer]
  );
  const bindManualChannel = useCallback(
    (
      channel: RTCDataChannel,
      activeRole: 'host' | 'guest',
      session: number,
      pc: RTCPeerConnection
    ) => {
      channelRef.current = channel;
      channel.onmessage = (event) => {
        if (generation.current === session) incoming(event.data);
      };
      channel.onopen = () => opened(session, activeRole, 'manual_sdp', pc);
      channel.onclose = () => {
        if (generation.current === session)
          fail('WebRTC 通道已关闭，请重新交换握手凭据。');
      };
      channel.onerror = () => {
        if (generation.current === session)
          fail(connectionFailure(activeConfigRef.current!));
      };
      if (channel.readyState === 'open')
        channel.onopen(null as unknown as Event);
    },
    [fail, incoming, opened]
  );
  const manualTimeout = useCallback(
    (session: number, config: NetworkConfig) => {
      later(() => {
        if (generation.current === session && !connectedRef.current)
          fail(connectionFailure(config));
      }, CONNECT_TIMEOUT);
    },
    [fail, later]
  );
  const createManualOffer = useCallback(async (): Promise<string> => {
    const context = await begin('host', 'manual_sdp', 'SDP-DIRECT');
    if (!context) throw new Error('联机初始化失败或已取消。');
    const { session, config, signal } = context;
    try {
      const pc = new RTCPeerConnection(rtcConfig(config));
      pcRef.current = pc;
      monitor(pc, session, config);
      bindManualChannel(
        pc.createDataChannel('yijing-gomoku', { ordered: true }),
        'host',
        session,
        pc
      );
      await pc.setLocalDescription(await pc.createOffer());
      await waitForIceGathering(pc, 45000, signal);
      if (!pc.localDescription?.sdp.includes('a=candidate:'))
        throw new Error(
          '未收集到可用的 ICE 地址，请检查 TURN 凭据及服务器可达性。'
        );
      if (generation.current !== session) throw new Error('连接已取消');
      const code = encodeDescription(pc.localDescription!);
      setManualOfferCode(code);
      setStatus('waiting_for_peer');
      return code;
    } catch (err) {
      if (generation.current === session)
        fail(err instanceof Error ? err.message : '生成邀请失败');
      throw err;
    }
  }, [begin, bindManualChannel, fail, initialConfig.error, monitor]);
  const acceptManualOffer = useCallback(
    async (code: string): Promise<string> => {
      const context = await begin('guest', 'manual_sdp', 'SDP-DIRECT');
      if (!context) throw new Error('联机初始化失败或已取消。');
      const { session, config, signal } = context;
      try {
        const offer = decodeDescription(code, 'offer');
        const pc = new RTCPeerConnection(rtcConfig(config));
        pcRef.current = pc;
        monitor(pc, session, config);
        pc.ondatachannel = (event) => {
          if (generation.current === session)
            bindManualChannel(event.channel, 'guest', session, pc);
        };
        await pc.setRemoteDescription(offer);
        await pc.setLocalDescription(await pc.createAnswer());
        await waitForIceGathering(pc, 45000, signal);
        if (!pc.localDescription?.sdp.includes('a=candidate:'))
          throw new Error(
            '未收集到可用的 ICE 地址，请检查 TURN 凭据及服务器可达性。'
          );
        if (generation.current !== session) throw new Error('连接已取消');
        const answer = encodeDescription(pc.localDescription!);
        setManualAnswerCode(answer);
        // Allow time to copy the answer back to the host, then bound the remaining wait.
        later(() => manualTimeout(session, config), 80000);
        return answer;
      } catch (err) {
        if (generation.current === session)
          fail(err instanceof Error ? err.message : '解析邀请失败');
        throw err;
      }
    },
    [
      begin,
      bindManualChannel,
      fail,
      initialConfig.error,
      later,
      manualTimeout,
      monitor,
    ]
  );
  const completeManualAnswer = useCallback(
    async (code: string) => {
      const pc = pcRef.current;
      const session = generation.current;
      if (!pc) {
        setErrorMessage('请先生成房主邀请凭据。');
        return;
      }
      try {
        await pc.setRemoteDescription(decodeDescription(code, 'answer'));
        if (generation.current !== session) return;
        if (!connectedRef.current) setStatus('connecting');
        setErrorMessage(null);
        manualTimeout(session, configRef.current!);
      } catch (err) {
        if (generation.current === session)
          setErrorMessage(err instanceof Error ? err.message : '应答解析失败');
      }
    },
    [manualTimeout]
  );
  useEffect(() => () => cleanup(), [cleanup]);
  return {
    status,
    role,
    method,
    roomCode,
    errorMessage,
    rttMs,
    manualOfferCode,
    manualAnswerCode,
    networkConfig,
    configureNetwork,
    route,
    createPeerRoom,
    joinPeerRoom,
    createManualOffer,
    acceptManualOffer,
    completeManualAnswer,
    sendMessage: rawSend,
    disconnect,
    clearError: () => setErrorMessage(null),
  };
}
export type UseP2PReturn = ReturnType<typeof useP2PConnection>;
