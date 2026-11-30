import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Link2,
  Loader2,
  QrCode,
  Radio,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  ConnectionMethod,
  MatchSettings,
  P2PConnectionStatus,
  RuleMode,
  TimeControl,
} from '../types/game';
import { NetworkSettings } from './NetworkSettings';
import { NetworkConfig } from '../p2p/networkConfig';
import { normalizeRoomCode } from '../p2p/useP2PConnection';

interface ConnectionPanelProps {
  networkConfig: NetworkConfig;
  onConfigureNetwork: (config: NetworkConfig) => void;
  status: P2PConnectionStatus;
  role: 'host' | 'guest' | null;
  method: ConnectionMethod;
  roomCode: string;
  errorMessage: string | null;
  playerName: string;
  settings: MatchSettings;
  manualOfferCode: string;
  manualAnswerCode: string;
  onPlayerNameChange: (name: string) => void;
  onSettingsChange: (next: MatchSettings) => void;
  onCreatePeerRoom: () => void;
  onJoinPeerRoom: (code: string) => void;
  onCreateManualOffer: () => Promise<string>;
  onAcceptManualOffer: (offer: string) => Promise<string>;
  onCompleteManualAnswer: (answer: string) => Promise<void>;
  onDisconnect: () => void;
  onClearError: () => void;
}

export const ConnectionPanel: React.FC<ConnectionPanelProps> = ({
  networkConfig,
  onConfigureNetwork,
  status,
  role,
  method,
  roomCode,
  errorMessage,
  playerName,
  settings,
  manualOfferCode,
  manualAnswerCode,
  onPlayerNameChange,
  onSettingsChange,
  onCreatePeerRoom,
  onJoinPeerRoom,
  onCreateManualOffer,
  onAcceptManualOffer,
  onCompleteManualAnswer,
  onDisconnect,
  onClearError,
}) => {
  const [activeTab, setActiveTab] = useState<'peerjs' | 'manual_sdp'>('peerjs');
  const [joinInput, setJoinInput] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  // Manual SDP form inputs
  const [sdpRoleTab, setSdpRoleTab] = useState<'host' | 'guest'>('host');
  const [incomingOffer, setIncomingOffer] = useState('');
  const [incomingAnswer, setIncomingAnswer] = useState('');
  const [sdpBusy, setSdpBusy] = useState(false);

  const inviteUrl =
    typeof window !== 'undefined' && roomCode && roomCode !== 'SDP-DIRECT'
      ? `${window.location.origin}${window.location.pathname}?room=${roomCode}`
      : '';

  useEffect(() => {
    if (!showQr || !inviteUrl) return;
    let cancelled = false;
    QRCode.toDataURL(inviteUrl, {
      width: 196,
      margin: 2,
      color: { dark: '#1A1917', light: '#FFFFFF' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showQr, inviteUrl]);

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      // Fallback for restricted clipboard permissions
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        setCopiedKey(key);
        window.setTimeout(() => {
          setCopiedKey((prev) => (prev === key ? null : prev));
        }, 2000);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeRoomCode(joinInput);
    if (!cleaned) return;
    onJoinPeerRoom(cleaned);
  };

  const isWaitingHost =
    activeTab === 'peerjs' &&
    role === 'host' &&
    (status === 'initializing' ||
      status === 'waiting_for_peer' ||
      status === 'reconnecting');

  return (
    <div className="bg-white dark:bg-[#191B1F] border border-stone-200 dark:border-zinc-800 rounded-xl p-5 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-[#1A1917] dark:text-[#F1EFEA]">
            好友联机
          </h2>
          <p className="mt-1 text-xs text-stone-500 dark:text-zinc-400">
            WebRTC 加密通信 · 支持 TURN 中继
          </p>
        </div>

        {/* Transport method segmented switch */}
        <div
          className="inline-flex items-center p-0.5 rounded-lg bg-stone-100 dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800 shrink-0"
          role="tablist"
          aria-label="联机模式"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'peerjs'}
            onClick={() => {
              setActiveTab('peerjs');
              onClearError();
            }}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'peerjs'
                ? 'bg-white dark:bg-zinc-800 text-[#1A1917] dark:text-white shadow-xs'
                : 'text-stone-600 dark:text-zinc-400 hover:text-[#1A1917] dark:hover:text-white'
            }`}
          >
            房间号快连
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'manual_sdp'}
            onClick={() => {
              setActiveTab('manual_sdp');
              onClearError();
            }}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'manual_sdp'
                ? 'bg-white dark:bg-zinc-800 text-[#1A1917] dark:text-white shadow-xs'
                : 'text-stone-600 dark:text-zinc-400 hover:text-[#1A1917] dark:hover:text-white'
            }`}
          >
            手动交换凭据
          </button>
        </div>
      </div>

      {/* Player nickname & match rule preferences */}
      <div className="space-y-3 pt-1 border-t border-stone-100 dark:border-zinc-800/80">
        <div className="flex items-center justify-between gap-3">
          <label
            htmlFor="player-nickname"
            className="text-xs font-medium text-stone-600 dark:text-zinc-400 whitespace-nowrap shrink-0"
          >
            棋手昵称
          </label>
          <input
            id="player-nickname"
            type="text"
            maxLength={16}
            value={playerName}
            onChange={(e) => onPlayerNameChange(e.target.value)}
            placeholder="输入你的称呼"
            className="w-44 px-2.5 py-1.5 text-xs rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-[#1A1917] dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#C23B2B]/40 focus:border-[#C23B2B]"
          />
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-stone-600 dark:text-zinc-400 whitespace-nowrap shrink-0">
            对局规则
          </span>
          <div className="inline-flex items-center p-0.5 rounded-lg bg-stone-100 dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800">
            {(
              [
                { value: 'freestyle', label: '自由五子' },
                { value: 'renju', label: '连珠禁手' },
              ] as { value: RuleMode; label: string }[]
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  onSettingsChange({ ...settings, ruleMode: opt.value })
                }
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  settings.ruleMode === opt.value
                    ? 'bg-white dark:bg-zinc-800 text-[#1A1917] dark:text-white shadow-xs'
                    : 'text-stone-600 dark:text-zinc-400 hover:text-[#1A1917] dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-stone-600 dark:text-zinc-400 whitespace-nowrap shrink-0">
            单步限时
          </span>
          <div className="inline-flex items-center p-0.5 rounded-lg bg-stone-100 dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800">
            {(
              [
                { value: 0, label: '不限' },
                { value: 15, label: '15秒' },
                { value: 30, label: '30秒' },
                { value: 60, label: '60秒' },
              ] as { value: TimeControl; label: string }[]
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  onSettingsChange({ ...settings, timeControl: opt.value })
                }
                className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 font-mono-tabular ${
                  settings.timeControl === opt.value
                    ? 'bg-white dark:bg-zinc-800 text-[#1A1917] dark:text-white shadow-xs'
                    : 'text-stone-600 dark:text-zinc-400 hover:text-[#1A1917] dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Error feedback banner */}
      {errorMessage && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 px-3 py-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-xs text-red-800 dark:text-red-200"
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={onClearError}
            aria-label="关闭错误提示"
            className="text-red-600 dark:text-red-300 hover:text-red-900 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <NetworkSettings
        config={networkConfig}
        onApply={onConfigureNetwork}
        disabled={!['idle', 'error'].includes(status) || sdpBusy}
      />

      {/* TAB 1: PeerJS Short Room Code */}
      {activeTab === 'peerjs' && (
        <div className="space-y-4 pt-1 border-t border-stone-100 dark:border-zinc-800/80">
          {isWaitingHost ? (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs text-stone-600 dark:text-zinc-300">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C23B2B]" />
                  <span>
                    {status === 'initializing'
                      ? '正在注册 PeerJS 点对点节点...'
                      : status === 'reconnecting'
                      ? '正在重新连接信令节点...'
                      : '房间已就绪，等待对手加入'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onDisconnect}
                  className="text-xs text-stone-500 hover:text-[#1A1917] dark:text-zinc-400 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  取消房间
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 px-4 py-3 rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800">
                <div>
                  <div className="text-[11px] text-stone-500 dark:text-zinc-400">
                    房间号（发送给好友）
                  </div>
                  <div className="text-2xl font-semibold tracking-[0.18em] text-[#1A1917] dark:text-white font-mono-tabular mt-0.5">
                    {roomCode}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => copyText(roomCode, 'code')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-[#1A1917] dark:text-zinc-100 hover:bg-stone-50 dark:hover:bg-zinc-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedKey === 'code' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        复制房号
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => copyText(inviteUrl, 'link')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#1A1917] dark:bg-[#F1EFEA] text-white dark:text-[#111214] hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
                >
                  {copiedKey === 'link' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      邀请链接已复制
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5" />
                      复制邀请链接
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowQr((v) => !v)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-zinc-700 text-[#1A1917] dark:text-zinc-200 hover:bg-stone-50 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  {showQr ? '收起二维码' : '扫码加入'}
                </button>
              </div>

              {showQr && qrDataUrl && (
                <div className="flex flex-col items-center gap-2 py-3 rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800">
                  <img
                    src={qrDataUrl}
                    alt="房间邀请二维码"
                    className="w-40 h-40 rounded-md bg-white p-1"
                  />
                  <span className="text-xs text-stone-500 dark:text-zinc-400">
                    手机扫码即可加入房间
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <button
                type="button"
                disabled={status === 'connecting'}
                onClick={onCreatePeerRoom}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-[#C23B2B] hover:bg-[#A93122] disabled:opacity-50 text-white transition-colors whitespace-nowrap"
              >
                <Radio className="w-4 h-4" />
                创建新对局房间（执黑先手）
              </button>

              <div className="relative flex items-center justify-center">
                <div className="w-full border-t border-stone-200 dark:border-zinc-800" />
                <span className="px-3 bg-white dark:bg-[#191B1F] text-xs text-stone-400 dark:text-zinc-500 whitespace-nowrap shrink-0">
                  或加入好友房间
                </span>
                <div className="w-full border-t border-stone-200 dark:border-zinc-800" />
              </div>

              <form onSubmit={handleJoinSubmit} className="flex items-center gap-2">
                <input
                  type="text"
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                  placeholder="输入 6 位房间号"
                  maxLength={12}
                  aria-label="房间号"
                  className="flex-1 min-w-0 px-3 py-2 text-sm font-mono-tabular tracking-widest uppercase rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-[#1A1917] dark:text-white placeholder:tracking-normal placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-[#C23B2B]/40 focus:border-[#C23B2B]"
                />
                <button
                  type="submit"
                  disabled={status === 'connecting' || joinInput.trim().length < 4}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg bg-[#1A1917] dark:bg-[#F1EFEA] text-white dark:text-[#111214] hover:opacity-90 disabled:opacity-45 transition-opacity whitespace-nowrap shrink-0"
                >
                  {status === 'connecting' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      连接中
                    </>
                  ) : (
                    '加入对局'
                  )}
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Zero-Server Pure WebRTC SDP Manual Handshake */}
      {activeTab === 'manual_sdp' && (
        <div className="space-y-3.5 pt-1 border-t border-stone-100 dark:border-zinc-800/80">
          <div className="flex items-start gap-2 text-xs text-stone-600 dark:text-zinc-400">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              通过聊天软件交换 WebRTC 握手凭据，可绕过不可达的信令节点。复杂 NAT 下仍需配置 TURN；请等待候选地址收集完成再复制。
            </p>
          </div>

          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-stone-100 dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setSdpRoleTab('host')}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                sdpRoleTab === 'host'
                  ? 'bg-white dark:bg-zinc-800 text-[#1A1917] dark:text-white shadow-xs'
                  : 'text-stone-600 dark:text-zinc-400'
              }`}
            >
              我是房主（发起）
            </button>
            <button
              type="button"
              onClick={() => setSdpRoleTab('guest')}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                sdpRoleTab === 'guest'
                  ? 'bg-white dark:bg-zinc-800 text-[#1A1917] dark:text-white shadow-xs'
                  : 'text-stone-600 dark:text-zinc-400'
              }`}
            >
              我是客方（应答）
            </button>
          </div>

          {sdpBusy && <p className="text-xs text-stone-500">正在收集完整连接地址，最多约 45 秒；请等待生成完成。</p>}
          {method === 'manual_sdp' && status !== 'idle' && (
            <button type="button" onClick={onDisconnect} className="text-xs text-[#C23B2B]">取消手动连接</button>
          )}
          {sdpRoleTab === 'host' ? (
            <div className="space-y-3">
              <button
                type="button"
                disabled={sdpBusy}
                onClick={async () => {
                  setSdpBusy(true);
                  try {
                    await onCreateManualOffer();
                  } catch {
                    // The connection hook displays the failure.
                  } finally {
                    setSdpBusy(false);
                  }
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#C23B2B] hover:bg-[#A93122] text-white disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {sdpBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                第 1 步：生成房主邀请凭据 (Offer)
              </button>

              {manualOfferCode && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-stone-600 dark:text-zinc-300">
                      复制并发送给对手
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText(manualOfferCode, 'offer')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#C23B2B] hover:underline whitespace-nowrap"
                    >
                      {copiedKey === 'offer' ? (
                        <>
                          <Check className="w-3 h-3" /> 已复制
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" /> 复制凭据
                        </>
                      )}
                    </button>
                  </div>
                  <textarea
                    readOnly
                    rows={2}
                    value={manualOfferCode}
                    className="w-full px-2.5 py-1.5 text-[11px] font-mono-tabular rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-zinc-300 resize-none"
                  />

                  <label className="block text-xs font-medium text-stone-600 dark:text-zinc-300">
                    第 2 步：粘贴对手发回的应答凭据 (Answer)
                  </label>
                  <textarea
                    rows={2}
                    value={incomingAnswer}
                    onChange={(e) => setIncomingAnswer(e.target.value)}
                    placeholder="在此粘贴对手的 Answer 凭据..."
                    className="w-full px-2.5 py-1.5 text-[11px] font-mono-tabular rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-[#1A1917] dark:text-zinc-100 resize-none focus:outline-none focus:ring-2 focus:ring-[#C23B2B]/40"
                  />
                  <button
                    type="button"
                    disabled={!incomingAnswer.trim()}
                    onClick={() => onCompleteManualAnswer(incomingAnswer)}
                    className="w-full py-2 text-xs font-medium rounded-lg bg-[#1A1917] dark:bg-[#F1EFEA] text-white dark:text-[#111214] disabled:opacity-45 hover:opacity-90 transition-opacity whitespace-nowrap"
                  >
                    完成握手并连接
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block text-xs font-medium text-stone-600 dark:text-zinc-300">
                第 1 步：粘贴房主的邀请凭据 (Offer)
              </label>
              <textarea
                rows={2}
                value={incomingOffer}
                onChange={(e) => setIncomingOffer(e.target.value)}
                placeholder="在此粘贴房主发来的 Offer 凭据..."
                className="w-full px-2.5 py-1.5 text-[11px] font-mono-tabular rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-[#1A1917] dark:text-zinc-100 resize-none focus:outline-none focus:ring-2 focus:ring-[#C23B2B]/40"
              />
              <button
                type="button"
                disabled={sdpBusy || !incomingOffer.trim()}
                onClick={async () => {
                  setSdpBusy(true);
                  try {
                    await onAcceptManualOffer(incomingOffer);
                  } catch {
                    // The connection hook displays the failure.
                  } finally {
                    setSdpBusy(false);
                  }
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-lg bg-[#C23B2B] hover:bg-[#A93122] text-white disabled:opacity-45 transition-colors whitespace-nowrap"
              >
                {sdpBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                生成我的应答凭据 (Answer)
              </button>

              {manualAnswerCode && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-stone-600 dark:text-zinc-300">
                      第 2 步：将此凭据发回房主即可联通
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText(manualAnswerCode, 'answer')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#C23B2B] hover:underline whitespace-nowrap"
                    >
                      {copiedKey === 'answer' ? (
                        <>
                          <Check className="w-3 h-3" /> 已复制
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" /> 复制应答
                        </>
                      )}
                    </button>
                  </div>
                  <textarea
                    readOnly
                    rows={2}
                    value={manualAnswerCode}
                    className="w-full px-2.5 py-1.5 text-[11px] font-mono-tabular rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-stone-600 dark:text-zinc-300 resize-none"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
