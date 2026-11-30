import { useEffect, useRef, useState } from 'react';
import {
  hasTurn,
  NetworkConfig,
  validateNetworkConfig,
  resolveNetworkConfig,
} from '../p2p/networkConfig';

interface Props {
  config: NetworkConfig;
  disabled: boolean;
  onApply: (config: NetworkConfig) => void;
}

export function NetworkSettings({ config, disabled, onApply }: Props) {
  const [iceJson, setIceJson] = useState(
    JSON.stringify(config.iceServers, null, 2)
  );
  const [signalingUrl, setSignalingUrl] = useState(config.signalingUrl);
  const [credentialsUrl, setCredentialsUrl] = useState(
    config.credentialsUrl || ''
  );
  const probeAbort = useRef<AbortController | null>(null);
  const [forceRelay, setForceRelay] = useState(
    config.iceTransportPolicy === 'relay'
  );
  const [message, setMessage] = useState('');
  const [testing, setTesting] = useState(false);
  const probe = useRef<RTCPeerConnection | null>(null);
  const cancelProbe = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      probeAbort.current?.abort();
      cancelProbe.current?.();
    },
    []
  );
  useEffect(() => {
    if (disabled) {
      probeAbort.current?.abort();
      cancelProbe.current?.();
    }
  }, [disabled]);
  const readConfig = () => {
    let iceServers: unknown = [];
    try {
      if (!credentialsUrl.trim()) iceServers = JSON.parse(iceJson);
    } catch {
      throw new Error(
        'ICE 配置不是有效 JSON，请粘贴服务商提供的 iceServers 数组。'
      );
    }
    return validateNetworkConfig({
      iceServers,
      signalingUrl,
      credentialsUrl,
      iceTransportPolicy: forceRelay ? 'relay' : 'all',
    });
  };
  const apply = () => {
    try {
      onApply(readConfig());
      setMessage(
        '已应用到当前标签页。双方需分别配置；修改信令节点时双方地址须一致。'
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '配置无效');
    }
  };
  const testTurn = async () => {
    let pc: RTCPeerConnection | null = null;
    try {
      const draft = readConfig();
      probeAbort.current = new AbortController();
      setTesting(true);
      setMessage('正在获取 TURN 凭据并申请中继地址…');
      const next = await resolveNetworkConfig(draft, probeAbort.current.signal);
      if (!hasTurn(next)) throw new Error('请先配置 TURN 服务器及凭据。');
      setTesting(true);
      setMessage('正在向 TURN 申请中继地址…');
      pc = new RTCPeerConnection({
        iceServers: next.iceServers,
        iceTransportPolicy: 'relay',
      });
      probe.current = pc;
      const candidate = new Promise<void>((resolve, reject) => {
        const finish = (error?: Error) => {
          clearTimeout(timer);
          cancelProbe.current = null;
          pc!.onicecandidate = null;
          if (error) reject(error);
          else resolve();
        };
        const timer = setTimeout(
          () =>
            finish(
              new Error(
                '未获取到中继地址：检查凭据、节点可达性及 TCP/TLS 地址。'
              )
            ),
          15000
        );
        cancelProbe.current = () => finish(new Error('测试已取消'));
        pc!.onicecandidate = (event) => {
          if (event.candidate?.type === 'relay') finish();
          else if (!event.candidate)
            finish(new Error('候选收集结束，但未获取到 TURN 中继地址。'));
        };
      });
      // Install rejection handling before asynchronous offer creation.
      const setup = (async () => {
        pc!.createDataChannel('turn-probe');
        await pc!.setLocalDescription(await pc!.createOffer());
      })();
      await Promise.all([candidate, setup]);
      setMessage(
        '已获取 TURN 中继地址。下一步双方开启「强制 TURN」联机，验证实际数据转发。'
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'TURN 测试失败');
    } finally {
      cancelProbe.current?.();
      probeAbort.current = null;
      pc?.close();
      probe.current = null;
      setTesting(false);
    }
  };
  const inputClass =
    'w-full mt-1 px-2 py-1.5 rounded border border-stone-200 dark:border-zinc-700 bg-stone-50 dark:bg-zinc-900 text-xs disabled:opacity-50';
  return (
    <details className="text-xs border-t border-stone-100 dark:border-zinc-800 pt-3">
      <summary className="cursor-pointer font-medium">
        网络设置（TURN / 信令节点）
      </summary>
      <div className="space-y-3 mt-3">
        <p className="text-stone-500 dark:text-zinc-400 leading-relaxed">
          {config.credentialsUrl
            ? '已配置自动 TURN 凭据接口，开房时自动获取。'
            : hasTurn(config)
              ? '已配置 TURN，直连失败时可尝试中继。'
              : '尚未配置 TURN，复杂 NAT 下可能无法连接。'}
          手动交换凭据也需要可用的网络路径。
        </p>
        <fieldset
          disabled={disabled || testing}
          className="space-y-3 disabled:opacity-60"
        >
          <label className="block">
            自动 TURN 凭据接口（Cloudflare Worker，推荐）
            <input
              aria-label="自动 TURN 凭据接口"
              type="url"
              value={credentialsUrl}
              onChange={(event) => setCredentialsUrl(event.target.value)}
              placeholder="https://gomoku-turn.example.com/ice"
              className={inputClass}
            />
          </label>
          <p className="text-stone-500">
            填写接口后自动获取临时凭据，无需 Cloudflare 账号密码；下方 JSON
            仅用于未配置接口时。
          </p>
          <label className="block">
            ICE 服务器 JSON（粘贴服务商的 iceServers 数组）
            <textarea
              aria-label="ICE 服务器 JSON"
              disabled={!!credentialsUrl.trim()}
              rows={8}
              value={iceJson}
              onChange={(e) => setIceJson(e.target.value)}
              className={`${inputClass} font-mono`}
              spellCheck={false}
            />
          </label>
          <p className="text-stone-500">
            TURN 项需包含 urls、username、credential；建议同时提供 UDP、TCP 和
            TLS 443 地址。此处填写 TURN 使用凭据，不要填写服务商管理 API 密钥。
          </p>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={forceRelay}
              onChange={(e) => setForceRelay(e.target.checked)}
            />
            强制 TURN（用于验证中继或绕过直连）
          </label>
          <label className="block">
            PeerServer 信令地址（留空使用 PeerJS 公共节点）
            <input
              aria-label="PeerServer 信令地址"
              type="url"
              value={signalingUrl}
              onChange={(e) => setSignalingUrl(e.target.value)}
              placeholder="https://peer.example.com/peerjs/"
              className={inputClass}
            />
          </label>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={apply}
              className="px-3 py-2 rounded bg-[#C23B2B] text-white"
            >
              应用网络设置
            </button>
            <button
              type="button"
              onClick={testTurn}
              className="px-3 py-2 rounded border border-stone-300 dark:border-zinc-700"
            >
              测试 TURN
            </button>
          </div>
        </fieldset>
        {testing && <p role="status">正在测试 TURN…</p>}
        {disabled && <p>请先退出房间，再修改或测试网络设置。</p>}
        <p className="text-stone-500">
          配置保留在当前标签页会话中；关闭标签页后清除。邀请链接不会携带凭据。部署到网页的凭据对访客可见。
        </p>
        {message && (
          <p role="status" className="leading-relaxed">
            {message}
          </p>
        )}
      </div>
    </details>
  );
}
