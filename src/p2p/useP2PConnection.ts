import { useCallback, useEffect, useRef, useState } from 'react';
import Peer, { DataConnection } from 'peerjs';
import {
  ConnectionMethod,
  P2PConnectionStatus,
  P2PMessage,
} from '../types/game';

const PEER_PREFIX = 'yijing-gomoku-v1-';
const ROOM_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

export function generateRoomCode(length = 6): string {
  let out = '';
  const arr = new Uint32Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
    for (let i = 0; i < length; i++) {
      out += ROOM_CHARS[arr[i] % ROOM_CHARS.length];
    }
  } else {
    for (let i = 0; i < length; i++) {
      out += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
    }
  }
  return out;
}

export function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function encodeSessionDescription(desc: RTCSessionDescriptionInit): string {
  const json = JSON.stringify({ t: desc.type, s: desc.sdp });
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

function decodeSessionDescription(code: string): RTCSessionDescriptionInit {
  const cleaned = code.trim().replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const json = new TextDecoder().decode(bytes);
  const parsed = JSON.parse(json) as { t?: RTCSdpType; s?: string };
  if (!parsed.t || !parsed.s) {
    throw new Error('无效的 WebRTC 握手凭据');
  }
  return { type: parsed.t, sdp: parsed.s };
}

function waitForIceGathering(
  pc: RTCPeerConnection,
  timeoutMs = 2800
): Promise<void> {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') {
      resolve();
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', onState);
      pc.removeEventListener('icecandidate', onCandidate);
      clearTimeout(timer);
      resolve();
    };
    const onState = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const onCandidate = (ev: RTCPeerConnectionIceEvent) => {
      if (!ev.candidate) finish();
    };
    const timer = window.setTimeout(finish, timeoutMs);
    pc.addEventListener('icegatheringstatechange', onState);
    pc.addEventListener('icecandidate', onCandidate);
  });
}

interface UseP2POptions {
  onMessage: (msg: P2PMessage) => void;
  onConnected: (role: 'host' | 'guest', method: ConnectionMethod) => void;
  onDisconnected: (reason?: string) => void;
}

export interface UseP2PReturn {
  status: P2PConnectionStatus;
  role: 'host' | 'guest' | null;
  method: ConnectionMethod;
  roomCode: string;
  errorMessage: string | null;
  rttMs: number | null;
  manualOfferCode: string;
  manualAnswerCode: string;
  createPeerRoom: (customCode?: string) => void;
  joinPeerRoom: (code: string) => void;
  createManualOffer: () => Promise<string>;
  acceptManualOffer: (offerCode: string) => Promise<string>;
  completeManualAnswer: (answerCode: string) => Promise<void>;
  sendMessage: (msg: P2PMessage) => boolean;
  disconnect: () => void;
  clearError: () => void;
}

export function useP2PConnection(options: UseP2POptions): UseP2PReturn {
  const [status, setStatus] = useState<P2PConnectionStatus>('idle');
  const [role, setRole] = useState<'host' | 'guest' | null>(null);
  const [method, setMethod] = useState<ConnectionMethod>('peerjs');
  const [roomCode, setRoomCode] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [manualOfferCode, setManualOfferCode] = useState<string>('');
  const [manualAnswerCode, setManualAnswerCode] = useState<string>('');

  const peerRef = useRef<Peer | null>(null);
  const peerConnRef = useRef<DataConnection | null>(null);
  const rtcPcRef = useRef<RTCPeerConnection | null>(null);
  const rtcChannelRef = useRef<RTCDataChannel | null>(null);
  const pingIntervalRef = useRef<number | null>(null);
  const roleRef = useRef<'host' | 'guest' | null>(null);
  const methodRef = useRef<ConnectionMethod>('peerjs');

  const onMessageRef = useRef(options.onMessage);
  const onConnectedRef = useRef(options.onConnected);
  const onDisconnectedRef = useRef(options.onDisconnected);

  useEffect(() => {
    onMessageRef.current = options.onMessage;
    onConnectedRef.current = options.onConnected;
    onDisconnectedRef.current = options.onDisconnected;
  }, [options.onMessage, options.onConnected, options.onDisconnected]);

  const stopPingLoop = useCallback(() => {
    if (pingIntervalRef.current !== null) {
      window.clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
    setRttMs(null);
  }, []);

  const rawSend = useCallback((msg: P2PMessage): boolean => {
    try {
      if (peerConnRef.current && peerConnRef.current.open) {
        peerConnRef.current.send(msg);
        return true;
      }
      if (
        rtcChannelRef.current &&
        rtcChannelRef.current.readyState === 'open'
      ) {
        rtcChannelRef.current.send(JSON.stringify(msg));
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }, []);

  const startPingLoop = useCallback(() => {
    stopPingLoop();
    // Send an immediate ping after brief settle, then every 4s
    window.setTimeout(() => {
      rawSend({ type: 'PING', ts: Date.now() });
    }, 400);
    pingIntervalRef.current = window.setInterval(() => {
      rawSend({ type: 'PING', ts: Date.now() });
    }, 4000);
  }, [rawSend, stopPingLoop]);

  const handleIncomingData = useCallback(
    (raw: unknown) => {
      let msg: P2PMessage | null = null;
      if (typeof raw === 'string') {
        try {
          msg = JSON.parse(raw) as P2PMessage;
        } catch {
          return;
        }
      } else if (raw && typeof raw === 'object' && 'type' in raw) {
        msg = raw as P2PMessage;
      }
      if (!msg) return;

      if (msg.type === 'PING') {
        rawSend({ type: 'PONG', ts: msg.ts });
        return;
      }
      if (msg.type === 'PONG') {
        const elapsed = Math.max(1, Date.now() - msg.ts);
        setRttMs(elapsed);
        return;
      }
      onMessageRef.current(msg);
    },
    [rawSend]
  );

  const cleanupTransport = useCallback(() => {
    stopPingLoop();
    if (peerConnRef.current) {
      try {
        peerConnRef.current.removeAllListeners();
        peerConnRef.current.close();
      } catch {
        // ignore
      }
      peerConnRef.current = null;
    }
    if (peerRef.current) {
      try {
        peerRef.current.removeAllListeners();
        peerRef.current.destroy();
      } catch {
        // ignore
      }
      peerRef.current = null;
    }
    if (rtcChannelRef.current) {
      try {
        rtcChannelRef.current.close();
      } catch {
        // ignore
      }
      rtcChannelRef.current = null;
    }
    if (rtcPcRef.current) {
      try {
        rtcPcRef.current.close();
      } catch {
        // ignore
      }
      rtcPcRef.current = null;
    }
  }, [stopPingLoop]);

  const disconnect = useCallback(() => {
    cleanupTransport();
    setStatus('idle');
    setRole(null);
    roleRef.current = null;
    setRoomCode('');
    setErrorMessage(null);
    setManualOfferCode('');
    setManualAnswerCode('');
  }, [cleanupTransport]);

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  const bindPeerDataConnection = useCallback(
    (conn: DataConnection, activeRole: 'host' | 'guest') => {
      if (peerConnRef.current && peerConnRef.current !== conn) {
        try {
          peerConnRef.current.removeAllListeners();
          peerConnRef.current.close();
        } catch {
          // ignore
        }
      }
      peerConnRef.current = conn;

      const handleOpen = () => {
        setStatus('connected');
        setErrorMessage(null);
        startPingLoop();
        onConnectedRef.current(activeRole, 'peerjs');
      };

      if (conn.open) {
        handleOpen();
      } else {
        conn.on('open', handleOpen);
      }

      conn.on('data', (data) => {
        handleIncomingData(data);
      });

      conn.on('close', () => {
        if (peerConnRef.current !== conn) return;
        peerConnRef.current = null;
        stopPingLoop();
        if (activeRole === 'host' && peerRef.current && !peerRef.current.destroyed) {
          setStatus('waiting_for_peer');
        } else {
          setStatus('idle');
        }
        onDisconnectedRef.current('对手已断开连接');
      });

      conn.on('error', (err) => {
        setErrorMessage(`数据通道异常：${err.message || '连接中断'}`);
      });
    },
    [handleIncomingData, startPingLoop, stopPingLoop]
  );

  /**
   * Host creates a decentralized PeerJS room with a short room code.
   */
  const createPeerRoom = useCallback(
    (customCode?: string) => {
      cleanupTransport();
      const code = normalizeRoomCode(customCode || '') || generateRoomCode(6);
      const peerId = `${PEER_PREFIX}${code}`;

      setMethod('peerjs');
      methodRef.current = 'peerjs';
      setRole('host');
      roleRef.current = 'host';
      setRoomCode(code);
      setStatus('initializing');
      setErrorMessage(null);
      setManualOfferCode('');
      setManualAnswerCode('');

      const peer = new Peer(peerId, {
        debug: 0,
        config: { iceServers: ICE_SERVERS },
      });
      peerRef.current = peer;

      peer.on('open', () => {
        if (peerRef.current !== peer) return;
        setStatus('waiting_for_peer');
      });

      peer.on('connection', (conn) => {
        if (peerRef.current !== peer) return;
        bindPeerDataConnection(conn, 'host');
      });

      peer.on('disconnected', () => {
        if (peerRef.current !== peer || peer.destroyed) return;
        // Signaling server dropped, attempt silent reconnect (active WebRTC DataChannel remains open!)
        if (!peerConnRef.current?.open) {
          setStatus('reconnecting');
        }
        window.setTimeout(() => {
          if (peerRef.current === peer && !peer.destroyed && peer.disconnected) {
            try {
              peer.reconnect();
            } catch {
              // ignore
            }
          }
        }, 1500);
      });

      peer.on('error', (err) => {
        if (peerRef.current !== peer) return;
        const type = (err as { type?: string }).type;
        if (type === 'unavailable-id') {
          // Room code collision: auto-regenerate once if no custom code
          if (!customCode) {
            createPeerRoom();
            return;
          }
          setErrorMessage('该房间号已被占用，请更换房间号或重新生成。');
        } else if (type === 'network' || type === 'server-error') {
          setErrorMessage(
            '公共信令节点暂时不可达。您可重试，或切换至「无信令 SDP 直连」实现完全离线握手。'
          );
        } else {
          setErrorMessage(`连接初始化失败：${err.message || type || '未知错误'}`);
        }
        if (!peerConnRef.current?.open) {
          setStatus('error');
        }
      });
    },
    [bindPeerDataConnection, cleanupTransport]
  );

  /**
   * Guest joins an existing PeerJS room by its short room code.
   */
  const joinPeerRoom = useCallback(
    (rawCode: string) => {
      const code = normalizeRoomCode(rawCode);
      if (code.length < 4) {
        setErrorMessage('请输入有效的房间号（至少 4 位字符）。');
        return;
      }

      cleanupTransport();
      const targetPeerId = `${PEER_PREFIX}${code}`;

      setMethod('peerjs');
      methodRef.current = 'peerjs';
      setRole('guest');
      roleRef.current = 'guest';
      setRoomCode(code);
      setStatus('connecting');
      setErrorMessage(null);
      setManualOfferCode('');
      setManualAnswerCode('');

      const peer = new Peer({
        debug: 0,
        config: { iceServers: ICE_SERVERS },
      });
      peerRef.current = peer;

      const connectTimeout = window.setTimeout(() => {
        if (peerRef.current === peer && !peerConnRef.current?.open) {
          setErrorMessage(
            '连接超时：请确认房主在线且房间号无误（若双方在严格防火墙内，可尝试无信令 SDP 直连）。'
          );
          setStatus('error');
        }
      }, 15000);

      peer.on('open', () => {
        if (peerRef.current !== peer) return;
        const conn = peer.connect(targetPeerId, {
          reliable: true,
          serialization: 'json',
        });
        conn.on('open', () => {
          window.clearTimeout(connectTimeout);
        });
        bindPeerDataConnection(conn, 'guest');
      });

      peer.on('error', (err) => {
        if (peerRef.current !== peer) return;
        window.clearTimeout(connectTimeout);
        const type = (err as { type?: string }).type;
        if (type === 'peer-unavailable') {
          setErrorMessage(`未找到房间 ${code}，请检查房间号是否正确或确认房主已创建房间。`);
        } else if (type === 'network' || type === 'server-error') {
          setErrorMessage(
            '公共信令节点暂时不可达，可重试或使用「无信令 SDP 直连」。'
          );
        } else {
          setErrorMessage(`加入房间失败：${err.message || type || '未知错误'}`);
        }
        if (!peerConnRef.current?.open) {
          setStatus('error');
        }
      });
    },
    [bindPeerDataConnection, cleanupTransport]
  );

  /**
   * Bind raw WebRTC DataChannel for zero-server manual SDP mode.
   */
  const bindManualDataChannel = useCallback(
    (channel: RTCDataChannel, activeRole: 'host' | 'guest') => {
      rtcChannelRef.current = channel;
      channel.onopen = () => {
        setStatus('connected');
        setErrorMessage(null);
        startPingLoop();
        onConnectedRef.current(activeRole, 'manual_sdp');
      };
      channel.onmessage = (ev) => {
        handleIncomingData(ev.data);
      };
      channel.onclose = () => {
        stopPingLoop();
        setStatus('idle');
        onDisconnectedRef.current('直连通道已关闭');
      };
      channel.onerror = () => {
        setErrorMessage('WebRTC 直连通道出现异常');
      };
    },
    [handleIncomingData, startPingLoop, stopPingLoop]
  );

  /**
   * Pure Zero-Server Mode Step 1 (Host): Create SDP Offer without any signaling server.
   */
  const createManualOffer = useCallback(async (): Promise<string> => {
    cleanupTransport();
    setMethod('manual_sdp');
    methodRef.current = 'manual_sdp';
    setRole('host');
    roleRef.current = 'host';
    setRoomCode('SDP-DIRECT');
    setStatus('initializing');
    setErrorMessage(null);
    setManualOfferCode('');
    setManualAnswerCode('');

    try {
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      rtcPcRef.current = pc;

      const channel = pc.createDataChannel('yijing-gomoku', { ordered: true });
      bindManualDataChannel(channel, 'host');

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          stopPingLoop();
          setErrorMessage('点对点直连已中断');
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitForIceGathering(pc);

      if (!pc.localDescription) {
        throw new Error('未能生成本地 SDP 描述');
      }
      const encoded = encodeSessionDescription(pc.localDescription);
      setManualOfferCode(encoded);
      setStatus('waiting_for_peer');
      return encoded;
    } catch (err) {
      const message = err instanceof Error ? err.message : '生成邀请凭据失败';
      setErrorMessage(message);
      setStatus('error');
      throw err;
    }
  }, [bindManualDataChannel, cleanupTransport, stopPingLoop]);

  /**
   * Pure Zero-Server Mode Step 2 (Guest): Paste Host Offer -> Generate Answer.
   */
  const acceptManualOffer = useCallback(
    async (offerCode: string): Promise<string> => {
      cleanupTransport();
      setMethod('manual_sdp');
      methodRef.current = 'manual_sdp';
      setRole('guest');
      roleRef.current = 'guest';
      setRoomCode('SDP-DIRECT');
      setStatus('connecting');
      setErrorMessage(null);
      setManualOfferCode('');
      setManualAnswerCode('');

      try {
        const remoteDesc = decodeSessionDescription(offerCode);
        if (remoteDesc.type !== 'offer') {
          throw new Error('请粘贴房主生成的邀请凭据（Offer），而非应答凭据。');
        }

        const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
        rtcPcRef.current = pc;

        pc.ondatachannel = (ev) => {
          bindManualDataChannel(ev.channel, 'guest');
        };

        await pc.setRemoteDescription(remoteDesc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await waitForIceGathering(pc);

        if (!pc.localDescription) {
          throw new Error('未能生成应答 SDP 描述');
        }
        const encoded = encodeSessionDescription(pc.localDescription);
        setManualAnswerCode(encoded);
        setStatus('connecting');
        return encoded;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : '解析邀请凭据失败，请检查粘贴是否完整。';
        setErrorMessage(message);
        setStatus('error');
        throw err;
      }
    },
    [bindManualDataChannel, cleanupTransport]
  );

  /**
   * Pure Zero-Server Mode Step 3 (Host): Paste Guest Answer -> Direct WebRTC Channel Opens!
   */
  const completeManualAnswer = useCallback(async (answerCode: string) => {
    const pc = rtcPcRef.current;
    if (!pc) {
      setErrorMessage('请先生成房主邀请凭据。');
      return;
    }
    try {
      const remoteDesc = decodeSessionDescription(answerCode);
      if (remoteDesc.type !== 'answer') {
        throw new Error('请粘贴对手发回的应答凭据（Answer）。');
      }
      await pc.setRemoteDescription(remoteDesc);
      setStatus('connecting');
      setErrorMessage(null);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : '应答凭据解析失败，请检查是否完整复制。';
      setErrorMessage(message);
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupTransport();
    };
  }, [cleanupTransport]);

  return {
    status,
    role,
    method,
    roomCode,
    errorMessage,
    rttMs,
    manualOfferCode,
    manualAnswerCode,
    createPeerRoom,
    joinPeerRoom,
    createManualOffer,
    acceptManualOffer,
    completeManualAnswer,
    sendMessage: rawSend,
    disconnect,
    clearError,
  };
}
