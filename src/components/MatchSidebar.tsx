import type { ConnectionRoute } from '../p2p/ice';
import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Copy,
  Flag,
  Handshake,
  MessageSquare,
  RotateCcw,
  ScrollText,
  Send,
  Swords,
  Unplug,
} from 'lucide-react';
import {
  AIDifficulty,
  AppMode,
  ChatMessage,
  ConnectionMethod,
  GameStatus,
  MatchScores,
  MatchSettings,
  MoveRecord,
  P2PConnectionStatus,
  RuleMode,
  StoneColor,
  TimeControl,
} from '../types/game';
import { formatCoordinate } from '../engine/gomoku';

const QUICK_PHRASES = [
  '请多指教',
  '好棋！',
  '稍等，容我细想',
  '承让了',
  '再来一局？',
];

interface MatchSidebarProps {
  appMode: AppMode;
  p2pStatus: P2PConnectionStatus;
  p2pMethod: ConnectionMethod;
  connectionRoute: ConnectionRoute;
  roomCode: string;
  rttMs: number | null;
  blackName: string;
  whiteName: string;
  localColor: StoneColor | null;
  currentTurn: StoneColor;
  gameStatus: GameStatus;
  moves: MoveRecord[];
  scores: MatchScores;
  settings: MatchSettings;
  aiDifficulty: AIDifficulty;
  aiThinking: boolean;
  remainingSeconds: number | null;
  reviewIndex: number | null;
  chatMessages: ChatMessage[];
  pendingOutgoingUndo: boolean;
  pendingOutgoingDraw: boolean;
  pendingOutgoingRematch: boolean;
  onUndo: () => void;
  onOfferDraw: () => void;
  onResign: () => void;
  onRematch: (swapColors: boolean) => void;
  onDisconnect: () => void;
  onSendChat: (text: string) => void;
  onSelectReviewIndex: (index: number | null) => void;
  onChangeAIDifficulty: (diff: AIDifficulty) => void;
  onChangeSettings: (next: MatchSettings) => void;
  onSwitchLocalColor?: () => void;
}

export const MatchSidebar: React.FC<MatchSidebarProps> = ({
  appMode,
  p2pStatus,
  p2pMethod,
  connectionRoute,
  roomCode,
  rttMs,
  blackName,
  whiteName,
  localColor,
  currentTurn,
  gameStatus,
  moves,
  scores,
  settings,
  aiDifficulty,
  aiThinking,
  remainingSeconds,
  reviewIndex,
  chatMessages,
  pendingOutgoingUndo,
  pendingOutgoingDraw,
  pendingOutgoingRematch,
  onUndo,
  onOfferDraw,
  onResign,
  onRematch,
  onDisconnect,
  onSendChat,
  onSelectReviewIndex,
  onChangeAIDifficulty,
  onChangeSettings,
  onSwitchLocalColor,
}) => {
  const [bottomTab, setBottomTab] = useState<'chat' | 'history'>(
    appMode === 'p2p' ? 'chat' : 'history'
  );
  const [chatDraft, setChatDraft] = useState('');
  const [copiedRoom, setCopiedRoom] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (appMode !== 'p2p' && bottomTab === 'chat') {
      setBottomTab('history');
    } else if (appMode === 'p2p' && p2pStatus === 'connected') {
      setBottomTab('chat');
    }
  }, [appMode, p2pStatus]);

  useEffect(() => {
    if (bottomTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [chatMessages, bottomTab]);

  const isGameActive = gameStatus === 'playing';
  const isGameEnded =
    gameStatus === 'black_win' ||
    gameStatus === 'white_win' ||
    gameStatus === 'draw';

  const blackMovesCount = Math.ceil(moves.length / 2);
  const whiteMovesCount = Math.floor(moves.length / 2);

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatDraft.trim();
    if (!trimmed) return;
    onSendChat(trimmed);
    setChatDraft('');
  };

  const handleCopyRoom = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopiedRoom(true);
      window.setTimeout(() => setCopiedRoom(false), 1800);
    } catch {
      // ignore
    }
  };

  const displayedReviewStep = reviewIndex === null ? moves.length : reviewIndex;

  return (
    <div className="space-y-4">
      {/* Live P2P Transport Telemetry Strip (ONLY rendered when actually connected) */}
      {appMode === 'p2p' && p2pStatus === 'connected' && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-white dark:bg-[#191B1F] border border-stone-200 dark:border-zinc-800">
          <div className="flex items-center gap-2 min-w-0 text-xs text-stone-600 dark:text-zinc-300">
            <span
              className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"
              aria-hidden="true"
            />
            <span className="font-medium text-[#1A1917] dark:text-white whitespace-nowrap">
              {connectionRoute === 'relay' ? 'TURN 中继已连接' : connectionRoute === 'direct' ? 'WebRTC 已直连' : 'WebRTC 已连接'}
            </span>
            {roomCode && roomCode !== 'SDP-DIRECT' && (
              <>
                <span aria-hidden="true" className="text-stone-300 dark:text-zinc-700">
                  ·
                </span>
                <button
                  type="button"
                  onClick={handleCopyRoom}
                  className="inline-flex items-center gap-1 font-mono-tabular text-stone-600 dark:text-zinc-300 hover:text-[#C23B2B] transition-colors whitespace-nowrap"
                >
                  {roomCode}
                  {copiedRoom ? (
                    <Check className="w-3 h-3 text-emerald-600" />
                  ) : (
                    <Copy className="w-3 h-3 opacity-65" />
                  )}
                </button>
              </>
            )}
            {rttMs !== null && (
              <>
                <span aria-hidden="true" className="text-stone-300 dark:text-zinc-700">
                  ·
                </span>
                <span className="font-mono-tabular text-stone-500 dark:text-zinc-400 whitespace-nowrap">
                  {rttMs} ms
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onDisconnect}
            className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-red-600 dark:text-zinc-400 dark:hover:text-red-400 transition-colors whitespace-nowrap shrink-0"
          >
            <Unplug className="w-3.5 h-3.5" />
            断开
          </button>
        </div>
      )}

      {/* Match Roster: Black vs White */}
      <div className="bg-white dark:bg-[#191B1F] border border-stone-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between text-xs text-stone-500 dark:text-zinc-400">
          <div className="flex items-center gap-2">
            <span>{settings.ruleMode === 'renju' ? '连珠禁手' : '自由五子'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {settings.timeControl > 0 ? `每步 ${settings.timeControl}s` : '不限时'}
            </span>
          </div>
          <div className="font-mono-tabular">
            黑 {scores.black} : {scores.white} 白
            {scores.draws > 0 ? ` (${scores.draws}和)` : ''}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {/* Black Player Block */}
          <div
            className={`p-3 rounded-lg border transition-colors ${
              isGameActive && currentTurn === 1
                ? 'bg-stone-50 dark:bg-zinc-900 border-[#C23B2B] ring-1 ring-[#C23B2B]/20'
                : 'bg-stone-50/50 dark:bg-zinc-900/40 border-stone-200/80 dark:border-zinc-800'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-4 h-4 rounded-full bg-gradient-to-br from-stone-600 to-stone-950 border border-black shrink-0 shadow-xs"
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold text-[#1A1917] dark:text-white truncate">
                  {blackName}
                </span>
              </div>
              {localColor === 1 && (
                <span className="text-[11px] font-medium text-stone-500 dark:text-zinc-400 shrink-0">
                  我方
                </span>
              )}
            </div>
            <div className="mt-2 flex items-center justify-between text-xs">
              <span
                className={
                  isGameActive && currentTurn === 1
                    ? 'font-medium text-[#C23B2B]'
                    : 'text-stone-500 dark:text-zinc-400'
                }
              >
                {gameStatus === 'black_win'
                  ? '获胜'
                  : isGameActive && currentTurn === 1
                  ? aiThinking && appMode === 'ai' && localColor !== 1
                    ? '思考中...'
                    : '当前落子'
                  : `已落 ${blackMovesCount} 手`}
              </span>
              {settings.timeControl > 0 && isGameActive && currentTurn === 1 && remainingSeconds !== null && (
                <span
                  className={`font-mono-tabular font-semibold ${
                    remainingSeconds <= 8 ? 'text-[#C23B2B]' : 'text-[#1A1917] dark:text-zinc-200'
                  }`}
                >
                  {remainingSeconds}s
                </span>
              )}
            </div>
          </div>

          {/* White Player Block */}
          <div
            className={`p-3 rounded-lg border transition-colors ${
              isGameActive && currentTurn === 2
                ? 'bg-stone-50 dark:bg-zinc-900 border-[#C23B2B] ring-1 ring-[#C23B2B]/20'
                : 'bg-stone-50/50 dark:bg-zinc-900/40 border-stone-200/80 dark:border-zinc-800'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-4 h-4 rounded-full bg-gradient-to-br from-white to-stone-300 border border-stone-300 shrink-0 shadow-xs"
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold text-[#1A1917] dark:text-white truncate">
                  {whiteName}
                </span>
              </div>
              {localColor === 2 && (
                <span className="text-[11px] font-medium text-stone-500 dark:text-zinc-400 shrink-0">
                  我方
                </span>
              )}
            </div>
            <div className="mt-2 flex items-center justify-between text-xs">
              <span
                className={
                  isGameActive && currentTurn === 2
                    ? 'font-medium text-[#C23B2B]'
                    : 'text-stone-500 dark:text-zinc-400'
                }
              >
                {gameStatus === 'white_win'
                  ? '获胜'
                  : isGameActive && currentTurn === 2
                  ? aiThinking && appMode === 'ai' && localColor !== 2
                    ? '思考中...'
                    : '当前落子'
                  : `已落 ${whiteMovesCount} 手`}
              </span>
              {settings.timeControl > 0 && isGameActive && currentTurn === 2 && remainingSeconds !== null && (
                <span
                  className={`font-mono-tabular font-semibold ${
                    remainingSeconds <= 8 ? 'text-[#C23B2B]' : 'text-[#1A1917] dark:text-zinc-200'
                  }`}
                >
                  {remainingSeconds}s
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Local / AI Mode Settings (when not in P2P lobby) */}
        {appMode !== 'p2p' && (
          <div className="pt-2.5 border-t border-stone-100 dark:border-zinc-800 space-y-2.5">
            {appMode === 'ai' && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-stone-500 dark:text-zinc-400 whitespace-nowrap">
                  棋力难度
                </span>
                <div className="inline-flex items-center p-0.5 rounded-lg bg-stone-100 dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800">
                  {(
                    [
                      { v: 'casual', l: '入门' },
                      { v: 'club', l: '进阶' },
                      { v: 'master', l: '大师' },
                    ] as { v: AIDifficulty; l: string }[]
                  ).map((item) => (
                    <button
                      key={item.v}
                      type="button"
                      onClick={() => onChangeAIDifficulty(item.v)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        aiDifficulty === item.v
                          ? 'bg-white dark:bg-zinc-800 text-[#1A1917] dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-zinc-400'
                      }`}
                    >
                      {item.l}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-stone-500 dark:text-zinc-400 whitespace-nowrap">
                规则模式
              </span>
              <div className="inline-flex items-center gap-2">
                <div className="inline-flex items-center p-0.5 rounded-lg bg-stone-100 dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800">
                  {(
                    [
                      { v: 'freestyle', l: '自由' },
                      { v: 'renju', l: '禁手' },
                    ] as { v: RuleMode; l: string }[]
                  ).map((item) => (
                    <button
                      key={item.v}
                      type="button"
                      onClick={() =>
                        onChangeSettings({ ...settings, ruleMode: item.v })
                      }
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        settings.ruleMode === item.v
                          ? 'bg-white dark:bg-zinc-800 text-[#1A1917] dark:text-white shadow-xs'
                          : 'text-stone-600 dark:text-zinc-400'
                      }`}
                    >
                      {item.l}
                    </button>
                  ))}
                </div>
                {appMode === 'ai' && onSwitchLocalColor && (
                  <button
                    type="button"
                    onClick={onSwitchLocalColor}
                    className="px-2.5 py-1 text-xs font-medium rounded-lg border border-stone-200 dark:border-zinc-700 text-stone-700 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
                  >
                    切换先后手
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-stone-500 dark:text-zinc-400 whitespace-nowrap">
                单步计时
              </span>
              <div className="inline-flex items-center p-0.5 rounded-lg bg-stone-100 dark:bg-zinc-900 border border-stone-200/80 dark:border-zinc-800">
                {(
                  [
                    { v: 0, l: '不限' },
                    { v: 15, l: '15s' },
                    { v: 30, l: '30s' },
                    { v: 60, l: '60s' },
                  ] as { v: TimeControl; l: string }[]
                ).map((item) => (
                  <button
                    key={item.v}
                    type="button"
                    onClick={() =>
                      onChangeSettings({ ...settings, timeControl: item.v })
                    }
                    className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap font-mono-tabular ${
                      settings.timeControl === item.v
                        ? 'bg-white dark:bg-zinc-800 text-[#1A1917] dark:text-white shadow-xs'
                        : 'text-stone-600 dark:text-zinc-400'
                    }`}
                  >
                    {item.l}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Match Action Buttons */}
        <div className="pt-2.5 border-t border-stone-100 dark:border-zinc-800">
          {isGameEnded ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={pendingOutgoingRematch}
                onClick={() => onRematch(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#C23B2B] hover:bg-[#A93122] disabled:opacity-55 text-white transition-colors whitespace-nowrap"
              >
                <Swords className="w-3.5 h-3.5" />
                {pendingOutgoingRematch ? '已邀请换先...' : '换先再战'}
              </button>
              <button
                type="button"
                disabled={pendingOutgoingRematch}
                onClick={() => onRematch(false)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-zinc-700 text-[#1A1917] dark:text-zinc-100 hover:bg-stone-50 dark:hover:bg-zinc-800 disabled:opacity-55 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                原色重开
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={
                  !isGameActive ||
                  moves.length === 0 ||
                  aiThinking ||
                  pendingOutgoingUndo
                }
                onClick={onUndo}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-zinc-700 text-[#1A1917] dark:text-zinc-200 hover:bg-stone-50 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {pendingOutgoingUndo ? '等待同意' : '悔棋'}
              </button>

              {appMode === 'p2p' ? (
                <button
                  type="button"
                  disabled={!isGameActive || pendingOutgoingDraw}
                  onClick={onOfferDraw}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-zinc-700 text-[#1A1917] dark:text-zinc-200 hover:bg-stone-50 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  <Handshake className="w-3.5 h-3.5" />
                  {pendingOutgoingDraw ? '已提和' : '提和'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onRematch(false)}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-zinc-700 text-[#1A1917] dark:text-zinc-200 hover:bg-stone-50 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
                >
                  <Swords className="w-3.5 h-3.5" />
                  新局
                </button>
              )}

              <button
                type="button"
                disabled={!isGameActive || moves.length === 0}
                onClick={onResign}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-zinc-700 text-stone-700 dark:text-zinc-300 hover:border-red-300 hover:text-red-700 dark:hover:border-red-900 dark:hover:text-red-400 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Flag className="w-3.5 h-3.5" />
                认输
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Tabbed Panel: Live P2P Chat & Move History / Replay */}
      <div className="bg-white dark:bg-[#191B1F] border border-stone-200 dark:border-zinc-800 rounded-xl overflow-hidden flex flex-col h-[340px]">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-stone-100 dark:border-zinc-800">
          <div className="flex items-center gap-4">
            {appMode === 'p2p' && (
              <button
                type="button"
                onClick={() => setBottomTab('chat')}
                className={`inline-flex items-center gap-1.5 text-xs font-medium pb-0.5 border-b-2 transition-colors whitespace-nowrap ${
                  bottomTab === 'chat'
                    ? 'border-[#C23B2B] text-[#1A1917] dark:text-white'
                    : 'border-transparent text-stone-500 dark:text-zinc-400 hover:text-[#1A1917] dark:hover:text-zinc-200'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                实时对话
              </button>
            )}
            <button
              type="button"
              onClick={() => setBottomTab('history')}
              className={`inline-flex items-center gap-1.5 text-xs font-medium pb-0.5 border-b-2 transition-colors whitespace-nowrap ${
                bottomTab === 'history'
                  ? 'border-[#C23B2B] text-[#1A1917] dark:text-white'
                  : 'border-transparent text-stone-500 dark:text-zinc-400 hover:text-[#1A1917] dark:hover:text-zinc-200'
              }`}
            >
              <ScrollText className="w-3.5 h-3.5" />
              棋谱复盘 ({moves.length})
            </button>
          </div>

          {bottomTab === 'history' && moves.length > 0 && (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                aria-label="回到开局"
                onClick={() => onSelectReviewIndex(0)}
                className="p-1 rounded text-stone-500 hover:text-[#1A1917] dark:text-zinc-400 dark:hover:text-white"
              >
                <ChevronFirst className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="上一手"
                onClick={() =>
                  onSelectReviewIndex(Math.max(0, displayedReviewStep - 1))
                }
                className="p-1 rounded text-stone-500 hover:text-[#1A1917] dark:text-zinc-400 dark:hover:text-white"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="下一手"
                onClick={() => {
                  const next = displayedReviewStep + 1;
                  onSelectReviewIndex(next >= moves.length ? null : next);
                }}
                className="p-1 rounded text-stone-500 hover:text-[#1A1917] dark:text-zinc-400 dark:hover:text-white"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="回到当前局面"
                onClick={() => onSelectReviewIndex(null)}
                className="p-1 rounded text-stone-500 hover:text-[#1A1917] dark:text-zinc-400 dark:hover:text-white"
              >
                <ChevronLast className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* CHAT VIEW */}
        {bottomTab === 'chat' && appMode === 'p2p' ? (
          <div className="flex-1 flex flex-col min-h-0">
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5 thin-scrollbar">
              {chatMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center text-xs text-stone-400 dark:text-zinc-500">
                  <p>消息经由 WebRTC 端到端加密传输，可通过 TURN 中继。</p>
                </div>
              ) : (
                chatMessages.map((msg) =>
                  msg.sender === 'system' ? (
                    <div
                      key={msg.id}
                      className="text-center text-[11px] text-stone-400 dark:text-zinc-500 py-0.5"
                    >
                      {msg.text}
                    </div>
                  ) : (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        msg.sender === 'me' ? 'items-end' : 'items-start'
                      }`}
                    >
                      <span className="text-[11px] text-stone-400 dark:text-zinc-500 mb-0.5">
                        {msg.senderName}
                      </span>
                      <div
                        className={`max-w-[84%] px-3 py-1.5 rounded-lg text-xs leading-relaxed ${
                          msg.sender === 'me'
                            ? 'bg-[#1A1917] dark:bg-[#F1EFEA] text-white dark:text-[#111214]'
                            : 'bg-stone-100 dark:bg-zinc-800 text-[#1A1917] dark:text-zinc-100'
                        }`}
                      >
                        {msg.text}
                      </div>
                    </div>
                  )
                )
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Quick respectful Go phrases */}
            <div className="px-3 py-1.5 border-t border-stone-100 dark:border-zinc-800/80 flex items-center gap-1.5 overflow-x-auto thin-scrollbar">
              {QUICK_PHRASES.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  disabled={p2pStatus !== 'connected'}
                  onClick={() => onSendChat(phrase)}
                  className="px-2 py-1 text-[11px] rounded-md bg-stone-100 dark:bg-zinc-800/90 text-stone-600 dark:text-zinc-300 hover:bg-stone-200 dark:hover:bg-zinc-700 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  {phrase}
                </button>
              ))}
            </div>

            <form
              onSubmit={handleChatSubmit}
              className="p-2.5 border-t border-stone-100 dark:border-zinc-800 flex items-center gap-2"
            >
              <input
                type="text"
                value={chatDraft}
                onChange={(e) => setChatDraft(e.target.value)}
                disabled={p2pStatus !== 'connected'}
                placeholder={
                  p2pStatus === 'connected' ? '输入对话内容...' : '连接对手后即可对话'
                }
                maxLength={140}
                className="flex-1 min-w-0 px-3 py-1.5 text-xs rounded-lg bg-stone-50 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-700 text-[#1A1917] dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#C23B2B]/35 disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={p2pStatus !== 'connected' || !chatDraft.trim()}
                aria-label="发送消息"
                className="p-2 rounded-lg bg-[#C23B2B] hover:bg-[#A93122] disabled:opacity-40 text-white transition-colors shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        ) : (
          /* MOVE HISTORY / REPLAY VIEW */
          <div className="flex-1 overflow-y-auto px-4 py-3 thin-scrollbar">
            {moves.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-stone-400 dark:text-zinc-500">
                落子后将在此记录完整坐标棋谱，支持随时点击复盘。
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                {moves.map((m, idx) => {
                  const step = idx + 1;
                  const isActiveReview =
                    reviewIndex !== null && reviewIndex === step;
                  const isLatest = reviewIndex === null && idx === moves.length - 1;
                  return (
                    <button
                      key={`${m.moveIndex}-${m.x}-${m.y}`}
                      type="button"
                      onClick={() =>
                        onSelectReviewIndex(step === moves.length ? null : step)
                      }
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs transition-colors text-left ${
                        isActiveReview || isLatest
                          ? 'bg-[#C23B2B]/10 text-[#C23B2B] font-semibold'
                          : 'hover:bg-stone-100 dark:hover:bg-zinc-800/80 text-stone-700 dark:text-zinc-300'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span className="font-mono-tabular text-[11px] opacity-65 w-5">
                          {step}.
                        </span>
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            m.color === 1
                              ? 'bg-stone-900 dark:bg-black border border-stone-600'
                              : 'bg-white border border-stone-400'
                          }`}
                        />
                        <span>{m.color === 1 ? '黑' : '白'}</span>
                      </span>
                      <span className="font-mono-tabular">
                        {formatCoordinate(m.x, m.y)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
