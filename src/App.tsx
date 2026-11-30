import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crosshair,
  Hash,
  Moon,
  Radio,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  AIDifficulty,
  AppMode,
  ChatMessage,
  GameStatus,
  MatchScores,
  MatchSettings,
  MoveRecord,
  P2PMessage,
  Point,
  StoneColor,
  SyncStatePayload,
  WinReason,
} from './types/game';
import {
  buildBoardFromMoves,
  checkWin,
  computeForbiddenMap,
  getForbiddenReason,
  getOppositeColor,
  isBoardFull,
} from './engine/gomoku';
import { computeAIMove } from './engine/ai';
import { soundEngine } from './utils/sound';
import { normalizeRoomCode, useP2PConnection } from './p2p/useP2PConnection';
import { GomokuBoard } from './components/GomokuBoard';
import { ConnectionPanel } from './components/ConnectionPanel';
import { MatchSidebar } from './components/MatchSidebar';
import { RulesModal } from './components/RulesModal';

const PROTOCOL_VERSION = 1;

function getInitialNickname(): string {
  if (typeof window === 'undefined') return '弈客';
  const saved = window.localStorage.getItem('yijing_nickname');
  if (saved && saved.trim()) return saved.trim();
  const suffix = Math.floor(100 + Math.random() * 900);
  return `弈客${suffix}`;
}

function getInitialDarkTheme(): boolean {
  if (typeof window === 'undefined') return false;
  const saved = window.localStorage.getItem('yijing_theme');
  if (saved === 'dark') return true;
  if (saved === 'light') return false;
  return false;
}

function getWinReasonText(reason: WinReason): string {
  switch (reason) {
    case 'five_in_a_row':
      return '五子连珠';
    case 'resign':
      return '对手认输';
    case 'timeout':
      return '对手超时判负';
    case 'draw_agreed':
      return '双方协议和棋';
    case 'board_full':
      return '棋盘落满平局';
    default:
      return '';
  }
}

export default function App() {
  // Appearance & UX preferences
  const [isDark, setIsDark] = useState<boolean>(getInitialDarkTheme);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [showMoveNumbers, setShowMoveNumbers] = useState<boolean>(false);
  const [confirmBeforePlace, setConfirmBeforePlace] = useState<boolean>(false);
  const [rulesOpen, setRulesOpen] = useState<boolean>(false);
  const [headerCopied, setHeaderCopied] = useState<boolean>(false);

  // Mode & identity
  const [appMode, setAppMode] = useState<AppMode>('p2p');
  const [playerName, setPlayerName] = useState<string>(getInitialNickname);
  const [peerName, setPeerName] = useState<string>('远端棋友');
  const [hostColor, setHostColor] = useState<StoneColor>(1);

  // Local AI settings
  const [aiDifficulty, setAiDifficulty] = useState<AIDifficulty>('club');
  const [aiHumanColor, setAiHumanColor] = useState<StoneColor>(1);
  const [aiThinking, setAiThinking] = useState<boolean>(false);

  // Core match state
  const [settings, setSettings] = useState<MatchSettings>({
    ruleMode: 'freestyle',
    timeControl: 30,
  });
  const [moves, setMoves] = useState<MoveRecord[]>([]);
  const [gameStatus, setGameStatus] = useState<GameStatus>('waiting');
  const [winReason, setWinReason] = useState<WinReason>(null);
  const [winningLine, setWinningLine] = useState<Point[] | null>(null);
  const [scores, setScores] = useState<MatchScores>({
    black: 0,
    white: 0,
    draws: 0,
  });
  const [turnStartTime, setTurnStartTime] = useState<number>(() => Date.now());
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  // Review / Replay & live peer cursor
  const [reviewIndex, setReviewIndex] = useState<number | null>(null);
  const [peerCursor, setPeerCursor] = useState<Point | null>(null);

  // Chat & P2P negotiation prompts
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [incomingUndo, setIncomingUndo] = useState<boolean>(false);
  const [incomingDraw, setIncomingDraw] = useState<boolean>(false);
  const [incomingRematch, setIncomingRematch] = useState<{
    swapColors: boolean;
  } | null>(null);
  const [pendingOutgoingUndo, setPendingOutgoingUndo] = useState<boolean>(false);
  const [pendingOutgoingDraw, setPendingOutgoingDraw] = useState<boolean>(false);
  const [pendingOutgoingRematch, setPendingOutgoingRematch] =
    useState<boolean>(false);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      window.localStorage.setItem('yijing_theme', 'dark');
    } else {
      root.classList.remove('dark');
      window.localStorage.setItem('yijing_theme', 'light');
    }
  }, [isDark]);

  useEffect(() => {
    soundEngine.setEnabled(soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    if (playerName.trim()) {
      window.localStorage.setItem('yijing_nickname', playerName.trim());
    }
  }, [playerName]);

  // Derived board state
  const currentTurn: StoneColor = moves.length % 2 === 0 ? 1 : 2;
  const liveBoard = useMemo(() => buildBoardFromMoves(moves), [moves]);
  const displayedMoves = useMemo(
    () => (reviewIndex === null ? moves : moves.slice(0, reviewIndex)),
    [moves, reviewIndex]
  );
  const displayedBoard = useMemo(
    () =>
      reviewIndex === null
        ? liveBoard
        : buildBoardFromMoves(moves, reviewIndex),
    [liveBoard, moves, reviewIndex]
  );

  const forbiddenMap = useMemo(
    () =>
      gameStatus === 'playing' && reviewIndex === null
        ? computeForbiddenMap(liveBoard, settings.ruleMode, currentTurn)
        : new Map(),
    [liveBoard, settings.ruleMode, currentTurn, gameStatus, reviewIndex]
  );

  // Keep latest state in a ref for P2P callbacks to prevent stale closures
  const stateRef = useRef({
    appMode,
    moves,
    gameStatus,
    winReason,
    winningLine,
    settings,
    scores,
    hostColor,
    playerName,
    peerName,
    turnStartTime,
  });
  stateRef.current = {
    appMode,
    moves,
    gameStatus,
    winReason,
    winningLine,
    settings,
    scores,
    hostColor,
    playerName,
    peerName,
    turnStartTime,
  };

  const p2pSendRef = useRef<(msg: P2PMessage) => boolean>(() => false);
  const p2pRoleRef = useRef<'host' | 'guest' | null>(null);

  const appendSystemChat = useCallback((text: string) => {
    setChatMessages((prev) => [
      ...prev.slice(-80),
      {
        id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sender: 'system',
        senderName: '系统',
        text,
        timestamp: Date.now(),
      },
    ]);
  }, []);

  const buildSyncPayload = useCallback(
    (overrides?: Partial<SyncStatePayload>): SyncStatePayload => {
      const s = stateRef.current;
      return {
        moves: overrides?.moves ?? s.moves,
        status: overrides?.status ?? s.gameStatus,
        winReason:
          overrides?.winReason !== undefined ? overrides.winReason : s.winReason,
        winningLine:
          overrides?.winningLine !== undefined
            ? overrides.winningLine
            : s.winningLine,
        settings: overrides?.settings ?? s.settings,
        scores: overrides?.scores ?? s.scores,
        hostColor: overrides?.hostColor ?? s.hostColor,
        hostName: overrides?.hostName ?? (s.playerName.trim() || '房主'),
        turnStartTime: overrides?.turnStartTime ?? s.turnStartTime,
      };
    },
    []
  );

  const applySyncPayload = useCallback((payload: SyncStatePayload) => {
    setMoves(payload.moves);
    setGameStatus(payload.status);
    setWinReason(payload.winReason);
    setWinningLine(payload.winningLine);
    setSettings(payload.settings);
    setScores(payload.scores);
    setHostColor(payload.hostColor);
    setPeerName(payload.hostName || '房主');
    setTurnStartTime(payload.turnStartTime || Date.now());
    setReviewIndex(null);
    setIncomingUndo(false);
    setIncomingDraw(false);
    setIncomingRematch(null);
    setPendingOutgoingUndo(false);
    setPendingOutgoingDraw(false);
    setPendingOutgoingRematch(false);
  }, []);

  const clearNegotiations = useCallback(() => {
    setIncomingUndo(false);
    setIncomingDraw(false);
    setIncomingRematch(null);
    setPendingOutgoingUndo(false);
    setPendingOutgoingDraw(false);
    setPendingOutgoingRematch(false);
  }, []);

  const commitMoveLocally = useCallback(
    (move: MoveRecord): boolean => {
      const s = stateRef.current;
      if (s.gameStatus !== 'playing') return false;
      // Idempotency guard: prevent duplicate or out-of-sequence moves
      if (move.moveIndex !== s.moves.length) return false;
      const expectedColor: StoneColor = s.moves.length % 2 === 0 ? 1 : 2;
      if (move.color !== expectedColor) return false;

      const board = buildBoardFromMoves(s.moves);
      if (board[move.y]?.[move.x] !== 0) return false;
      if (
        s.settings.ruleMode === 'renju' &&
        move.color === 1 &&
        getForbiddenReason(board, move.x, move.y) !== null
      ) {
        return false;
      }

      board[move.y][move.x] = move.color;
      const nextMoves = [...s.moves, move];
      const winLine = checkWin(
        board,
        move.x,
        move.y,
        move.color,
        s.settings.ruleMode
      );

      setMoves(nextMoves);
      setReviewIndex(null);
      setPeerCursor(null);
      setTurnStartTime(Date.now());
      soundEngine.playStone(move.color);

      if (winLine) {
        const nextStatus: GameStatus =
          move.color === 1 ? 'black_win' : 'white_win';
        setGameStatus(nextStatus);
        setWinReason('five_in_a_row');
        setWinningLine(winLine);
        setScores((prev) => ({
          ...prev,
          black: prev.black + (move.color === 1 ? 1 : 0),
          white: prev.white + (move.color === 2 ? 1 : 0),
        }));
        soundEngine.playWin();
      } else if (isBoardFull(board)) {
        setGameStatus('draw');
        setWinReason('board_full');
        setWinningLine(null);
        setScores((prev) => ({ ...prev, draws: prev.draws + 1 }));
      }

      return true;
    },
    []
  );

  const startFreshRound = useCallback(
    (swapColors: boolean, broadcastAsHost = false) => {
      const s = stateRef.current;
      const nextHostColor: StoneColor = swapColors
        ? getOppositeColor(s.hostColor)
        : s.hostColor;
      const now = Date.now();

      setHostColor(nextHostColor);
      setMoves([]);
      setGameStatus('playing');
      setWinReason(null);
      setWinningLine(null);
      setReviewIndex(null);
      setPeerCursor(null);
      setTurnStartTime(now);
      clearNegotiations();

      if (broadcastAsHost && p2pRoleRef.current === 'host') {
        p2pSendRef.current({
          type: 'SYNC_STATE',
          state: buildSyncPayload({
            moves: [],
            status: 'playing',
            winReason: null,
            winningLine: null,
            hostColor: nextHostColor,
            turnStartTime: now,
          }),
        });
      }
    },
    [buildSyncPayload, clearNegotiations]
  );

  // Handle all incoming P2P protocol messages
  const handleP2PMessage = useCallback(
    (msg: P2PMessage) => {
      const s = stateRef.current;
      const role = p2pRoleRef.current;

      switch (msg.type) {
        case 'HELLO': {
          const cleanName = msg.name?.trim() || '远端棋友';
          setPeerName(cleanName);
          if (role === 'host') {
            const nextStatus: GameStatus =
              s.gameStatus === 'waiting' ? 'playing' : s.gameStatus;
            const now = Date.now();
            if (s.gameStatus === 'waiting') {
              setGameStatus('playing');
              setTurnStartTime(now);
            }
            p2pSendRef.current({
              type: 'SYNC_STATE',
              state: buildSyncPayload({
                status: nextStatus,
                turnStartTime: s.gameStatus === 'waiting' ? now : s.turnStartTime,
              }),
            });
            appendSystemChat(`${cleanName} 已加入房间，对局开始。`);
          }
          break;
        }

        case 'SYNC_STATE': {
          applySyncPayload(msg.state);
          break;
        }

        case 'MOVE': {
          const applied = commitMoveLocally(msg.move);
          if (!applied && role === 'host') {
            // Reconcile state if sequence diverged
            p2pSendRef.current({
              type: 'SYNC_STATE',
              state: buildSyncPayload(),
            });
          }
          break;
        }

        case 'CURSOR': {
          if (msg.x === null || msg.y === null) {
            setPeerCursor(null);
          } else {
            setPeerCursor({ x: msg.x, y: msg.y });
          }
          break;
        }

        case 'UNDO_REQUEST': {
          if (s.gameStatus === 'playing' && s.moves.length > 0) {
            setIncomingUndo(true);
            soundEngine.playNotify();
          }
          break;
        }

        case 'UNDO_RESPONSE': {
          setPendingOutgoingUndo(false);
          if (msg.accepted) {
            setMoves((prev) => prev.slice(0, -1));
            setReviewIndex(null);
            setTurnStartTime(Date.now());
            appendSystemChat('对手同意了悔棋请求。');
          } else {
            appendSystemChat('对手婉拒了悔棋请求。');
          }
          break;
        }

        case 'DRAW_OFFER': {
          if (s.gameStatus === 'playing') {
            setIncomingDraw(true);
            soundEngine.playNotify();
          }
          break;
        }

        case 'DRAW_RESPONSE': {
          setPendingOutgoingDraw(false);
          if (msg.accepted) {
            setGameStatus('draw');
            setWinReason('draw_agreed');
            setWinningLine(null);
            setScores((prev) => ({ ...prev, draws: prev.draws + 1 }));
            appendSystemChat('双方达成和棋。');
            soundEngine.playWin();
          } else {
            appendSystemChat('对手选择继续对弈。');
          }
          break;
        }

        case 'RESIGN': {
          if (s.gameStatus !== 'playing') return;
          const winner: StoneColor = getOppositeColor(msg.color);
          setGameStatus(winner === 1 ? 'black_win' : 'white_win');
          setWinReason('resign');
          setWinningLine(null);
          setScores((prev) => ({
            ...prev,
            black: prev.black + (winner === 1 ? 1 : 0),
            white: prev.white + (winner === 2 ? 1 : 0),
          }));
          clearNegotiations();
          appendSystemChat('对手已认输。');
          soundEngine.playWin();
          break;
        }

        case 'REMATCH_REQUEST': {
          setIncomingRematch({ swapColors: msg.swapColors });
          soundEngine.playNotify();
          break;
        }

        case 'REMATCH_ACCEPT': {
          setPendingOutgoingRematch(false);
          startFreshRound(msg.swapColors, role === 'host');
          appendSystemChat(
            msg.swapColors ? '新局开始（双方已互换黑白）。' : '新局开始。'
          );
          soundEngine.playConnect();
          break;
        }

        case 'SETTINGS_UPDATE': {
          setSettings(msg.settings);
          appendSystemChat(
            `规则更新：${msg.settings.ruleMode === 'renju' ? '连珠禁手' : '自由五子'} · ${
              msg.settings.timeControl > 0
                ? `每步 ${msg.settings.timeControl} 秒`
                : '不限时'
            }`
          );
          break;
        }

        case 'CHAT': {
          setChatMessages((prev) => [
            ...prev.slice(-80),
            {
              id: msg.id,
              sender: 'peer',
              senderName: msg.senderName || s.peerName,
              text: msg.text,
              timestamp: msg.timestamp,
            },
          ]);
          soundEngine.playNotify();
          break;
        }
      }
    },
    [
      appendSystemChat,
      applySyncPayload,
      buildSyncPayload,
      clearNegotiations,
      commitMoveLocally,
      startFreshRound,
    ]
  );

  const handleP2PConnected = useCallback(
    (connectedRole: 'host' | 'guest') => {
      p2pRoleRef.current = connectedRole;
      soundEngine.playConnect();
      setAppMode('p2p');

      // Always send HELLO with local nickname
      p2pSendRef.current({
        type: 'HELLO',
        name: stateRef.current.playerName.trim() || (connectedRole === 'host' ? '房主' : '客方'),
        version: PROTOCOL_VERSION,
      });

      if (connectedRole === 'host') {
        const s = stateRef.current;
        const nextStatus: GameStatus =
          s.gameStatus === 'waiting' ? 'playing' : s.gameStatus;
        const now = Date.now();
        if (s.gameStatus === 'waiting') {
          setGameStatus('playing');
          setTurnStartTime(now);
        }
        p2pSendRef.current({
          type: 'SYNC_STATE',
          state: buildSyncPayload({
            status: nextStatus,
            turnStartTime: s.gameStatus === 'waiting' ? now : s.turnStartTime,
          }),
        });
      } else {
        appendSystemChat('已建立 WebRTC 加密连接，正在同步棋局...');
      }
    },
    [appendSystemChat, buildSyncPayload]
  );

  const handleP2PDisconnected = useCallback(
    (reason?: string) => {
      setPeerCursor(null);
      clearNegotiations();
      appendSystemChat(reason || '点对点连接已断开。');
    },
    [appendSystemChat, clearNegotiations]
  );

  const p2p = useP2PConnection({
    onMessage: handleP2PMessage,
    onConnected: handleP2PConnected,
    onDisconnected: handleP2PDisconnected,
  });

  useEffect(() => {
    p2pSendRef.current = p2p.sendMessage;
    p2pRoleRef.current = p2p.role;
  }, [p2p.sendMessage, p2p.role]);

  // Auto-join room from URL ?room=XXXXXX on first mount
  const autoJoinedRef = useRef(false);
  useEffect(() => {
    if (autoJoinedRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
      const code = normalizeRoomCode(roomParam);
      if (code.length >= 4) {
        autoJoinedRef.current = true;
        setAppMode('p2p');
        p2p.joinPeerRoom(code);
      }
    }
  }, [p2p]);

  // Determine local player's color & turn interactability
  const localColor: StoneColor | null = useMemo(() => {
    if (appMode === 'p2p') {
      if (p2p.role === 'host') return hostColor;
      if (p2p.role === 'guest') return getOppositeColor(hostColor);
      return null;
    }
    if (appMode === 'ai') return aiHumanColor;
    return null; // local pass-and-play allows both sides
  }, [appMode, p2p.role, hostColor, aiHumanColor]);

  const canInteract = useMemo(() => {
    if (gameStatus !== 'playing' || reviewIndex !== null) return false;
    if (appMode === 'p2p') {
      return p2p.status === 'connected' && localColor === currentTurn;
    }
    if (appMode === 'ai') {
      return !aiThinking && aiHumanColor === currentTurn;
    }
    return true;
  }, [
    gameStatus,
    reviewIndex,
    appMode,
    p2p.status,
    localColor,
    currentTurn,
    aiThinking,
    aiHumanColor,
  ]);

  // Per-move countdown timer
  useEffect(() => {
    if (settings.timeControl === 0 || gameStatus !== 'playing') {
      setRemainingSeconds(null);
      return;
    }
    if (appMode === 'p2p' && p2p.status !== 'connected') {
      setRemainingSeconds(null);
      return;
    }

    const tick = () => {
      const elapsed = Math.floor((Date.now() - turnStartTime) / 1000);
      const left = Math.max(0, settings.timeControl - elapsed);
      setRemainingSeconds(left);

      if (left === 0) {
        const activeTurn: StoneColor =
          stateRef.current.moves.length % 2 === 0 ? 1 : 2;
        const winner: StoneColor = getOppositeColor(activeTurn);
        setGameStatus(winner === 1 ? 'black_win' : 'white_win');
        setWinReason('timeout');
        setWinningLine(null);
        setScores((prev) => ({
          ...prev,
          black: prev.black + (winner === 1 ? 1 : 0),
          white: prev.white + (winner === 2 ? 1 : 0),
        }));
        soundEngine.playWin();

        if (appMode === 'p2p' && p2pRoleRef.current === 'host') {
          p2pSendRef.current({
            type: 'SYNC_STATE',
            state: buildSyncPayload({
              status: winner === 1 ? 'black_win' : 'white_win',
              winReason: 'timeout',
              winningLine: null,
            }),
          });
        }
      }
    };

    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [
    settings.timeControl,
    gameStatus,
    turnStartTime,
    appMode,
    p2p.status,
    buildSyncPayload,
  ]);

  // Local AI turn execution
  useEffect(() => {
    if (appMode !== 'ai' || gameStatus !== 'playing') {
      setAiThinking(false);
      return;
    }
    const aiColor = getOppositeColor(aiHumanColor);
    if (currentTurn !== aiColor) {
      setAiThinking(false);
      return;
    }

    setAiThinking(true);
    const delay = moves.length === 0 ? 320 : 420;
    const timer = window.setTimeout(() => {
      const board = buildBoardFromMoves(stateRef.current.moves);
      const pt = computeAIMove(
        board,
        aiColor,
        aiDifficulty,
        stateRef.current.settings.ruleMode
      );
      setAiThinking(false);
      if (pt) {
        commitMoveLocally({
          x: pt.x,
          y: pt.y,
          color: aiColor,
          moveIndex: stateRef.current.moves.length,
          timestamp: Date.now(),
        });
      }
    }, delay);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    appMode,
    gameStatus,
    aiHumanColor,
    currentTurn,
    aiDifficulty,
    moves.length,
    commitMoveLocally,
  ]);

  // User places stone on board
  const handlePlaceStone = useCallback(
    (x: number, y: number) => {
      if (!canInteract) return;
      const move: MoveRecord = {
        x,
        y,
        color: currentTurn,
        moveIndex: moves.length,
        timestamp: Date.now(),
      };
      const applied = commitMoveLocally(move);
      if (applied && appMode === 'p2p' && p2p.status === 'connected') {
        p2p.sendMessage({ type: 'MOVE', move });
      }
    },
    [canInteract, currentTurn, moves.length, commitMoveLocally, appMode, p2p]
  );

  // Switch high-level game mode
  const handleSwitchMode = (nextMode: AppMode) => {
    if (nextMode === appMode) return;
    if (appMode === 'p2p' && p2p.status !== 'idle') {
      p2p.disconnect();
    }
    setAppMode(nextMode);
    setMoves([]);
    setWinReason(null);
    setWinningLine(null);
    setReviewIndex(null);
    setPeerCursor(null);
    setScores({ black: 0, white: 0, draws: 0 });
    setTurnStartTime(Date.now());
    clearNegotiations();
    setGameStatus(nextMode === 'p2p' ? 'waiting' : 'playing');
  };

  // Match Actions
  const handleUndo = () => {
    if (gameStatus !== 'playing' || moves.length === 0) return;

    if (appMode === 'p2p') {
      if (p2p.status !== 'connected') return;
      setPendingOutgoingUndo(true);
      p2p.sendMessage({ type: 'UNDO_REQUEST', moveCount: moves.length });
      appendSystemChat('已向对手发送悔棋申请...');
      return;
    }

    if (appMode === 'ai') {
      // Undo both AI's last reply and player's last move so it returns to player's turn
      const stepsBack =
        currentTurn === aiHumanColor && moves.length >= 2 ? 2 : 1;
      setMoves((prev) => prev.slice(0, Math.max(0, prev.length - stepsBack)));
      setReviewIndex(null);
      setTurnStartTime(Date.now());
      return;
    }

    // Local pass-and-play
    setMoves((prev) => prev.slice(0, -1));
    setReviewIndex(null);
    setTurnStartTime(Date.now());
  };

  const handleRespondUndo = (accepted: boolean) => {
    setIncomingUndo(false);
    p2p.sendMessage({ type: 'UNDO_RESPONSE', accepted });
    if (accepted) {
      setMoves((prev) => prev.slice(0, -1));
      setReviewIndex(null);
      setTurnStartTime(Date.now());
      appendSystemChat('你同意了对方的悔棋申请。');
    } else {
      appendSystemChat('你婉拒了对方的悔棋申请。');
    }
  };

  const handleOfferDraw = () => {
    if (appMode !== 'p2p' || p2p.status !== 'connected' || gameStatus !== 'playing')
      return;
    setPendingOutgoingDraw(true);
    p2p.sendMessage({ type: 'DRAW_OFFER' });
    appendSystemChat('已向对手提出和棋...');
  };

  const handleRespondDraw = (accepted: boolean) => {
    setIncomingDraw(false);
    p2p.sendMessage({ type: 'DRAW_RESPONSE', accepted });
    if (accepted) {
      setGameStatus('draw');
      setWinReason('draw_agreed');
      setWinningLine(null);
      setScores((prev) => ({ ...prev, draws: prev.draws + 1 }));
      appendSystemChat('双方已达成和棋。');
      soundEngine.playWin();
    } else {
      appendSystemChat('你拒绝了和棋提议，继续对弈。');
    }
  };

  const handleResign = () => {
    if (gameStatus !== 'playing') return;
    const resigningColor: StoneColor =
      appMode === 'p2p'
        ? localColor ?? currentTurn
        : appMode === 'ai'
        ? aiHumanColor
        : currentTurn;
    const winner = getOppositeColor(resigningColor);

    setGameStatus(winner === 1 ? 'black_win' : 'white_win');
    setWinReason('resign');
    setWinningLine(null);
    setScores((prev) => ({
      ...prev,
      black: prev.black + (winner === 1 ? 1 : 0),
      white: prev.white + (winner === 2 ? 1 : 0),
    }));
    clearNegotiations();

    if (appMode === 'p2p' && p2p.status === 'connected') {
      p2p.sendMessage({ type: 'RESIGN', color: resigningColor });
      appendSystemChat('你选择了认输。');
    }
  };

  const handleRematch = (swapColors: boolean) => {
    if (appMode === 'p2p') {
      if (p2p.status !== 'connected') return;
      setPendingOutgoingRematch(true);
      p2p.sendMessage({ type: 'REMATCH_REQUEST', swapColors });
      appendSystemChat(
        swapColors ? '已邀请对手换先再战...' : '已邀请对手再来一局...'
      );
      return;
    }

    if (appMode === 'ai' && swapColors) {
      setAiHumanColor((prev) => getOppositeColor(prev));
    }
    startFreshRound(false, false);
  };

  const handleRespondRematch = (accepted: boolean) => {
    const req = incomingRematch;
    setIncomingRematch(null);
    if (!req) return;
    if (accepted) {
      p2p.sendMessage({ type: 'REMATCH_ACCEPT', swapColors: req.swapColors });
      startFreshRound(req.swapColors, p2p.role === 'host');
      appendSystemChat('已接受再战，新局开始。');
      soundEngine.playConnect();
    }
  };

  const handleSendChat = (text: string) => {
    if (appMode !== 'p2p' || p2p.status !== 'connected') return;
    const id = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const senderName = playerName.trim() || '我';
    const ts = Date.now();
    setChatMessages((prev) => [
      ...prev.slice(-80),
      { id, sender: 'me', senderName, text, timestamp: ts },
    ]);
    p2p.sendMessage({
      type: 'CHAT',
      id,
      text,
      senderName,
      timestamp: ts,
    });
  };

  const handleSettingsChange = (next: MatchSettings) => {
    setSettings(next);
    if (appMode === 'p2p' && p2p.status === 'connected' && p2p.role === 'host') {
      p2p.sendMessage({ type: 'SETTINGS_UPDATE', settings: next });
    }
  };

  const handleHeaderPrimaryAction = async () => {
    if (
      appMode === 'p2p' &&
      p2p.roomCode &&
      p2p.roomCode !== 'SDP-DIRECT' &&
      (p2p.status === 'waiting_for_peer' || p2p.status === 'connected')
    ) {
      const url = `${window.location.origin}${window.location.pathname}?room=${p2p.roomCode}`;
      try {
        await navigator.clipboard.writeText(url);
        setHeaderCopied(true);
        window.setTimeout(() => setHeaderCopied(false), 2000);
      } catch {
        // ignore
      }
      return;
    }

    if (appMode !== 'p2p') {
      setAppMode('p2p');
      setMoves([]);
      setWinReason(null);
      setWinningLine(null);
      setReviewIndex(null);
      setScores({ black: 0, white: 0, draws: 0 });
      setGameStatus('waiting');
    }
    p2p.createPeerRoom();
  };

  // Compute display player names for Black & White
  const { blackName, whiteName } = useMemo(() => {
    const myLabel = playerName.trim() || '我方';
    if (appMode === 'p2p') {
      if (p2p.role === 'host') {
        return hostColor === 1
          ? { blackName: myLabel, whiteName: p2p.status === 'connected' ? peerName : '等待对手' }
          : { blackName: p2p.status === 'connected' ? peerName : '等待对手', whiteName: myLabel };
      }
      if (p2p.role === 'guest') {
        return hostColor === 1
          ? { blackName: peerName, whiteName: myLabel }
          : { blackName: myLabel, whiteName: peerName };
      }
      return { blackName: '黑方（先手）', whiteName: '白方（后手）' };
    }
    if (appMode === 'ai') {
      const botTitle =
        aiDifficulty === 'master'
          ? '棋院大师 AI'
          : aiDifficulty === 'club'
          ? '进阶棋手 AI'
          : '入门棋手 AI';
      return aiHumanColor === 1
        ? { blackName: myLabel, whiteName: botTitle }
        : { blackName: botTitle, whiteName: myLabel };
    }
    return { blackName: '黑方棋手', whiteName: '白方棋手' };
  }, [appMode, p2p.role, p2p.status, hostColor, playerName, peerName, aiDifficulty, aiHumanColor]);

  const showConnectionPanel = appMode === 'p2p' && p2p.status !== 'connected';

  // Status banner caption above board
  const boardStatusText = useMemo(() => {
    if (reviewIndex !== null) {
      return `复盘查看中 · 第 ${reviewIndex} / ${moves.length} 手`;
    }
    if (appMode === 'p2p' && p2p.status !== 'connected') {
      return p2p.status === 'waiting_for_peer'
        ? `房间 ${p2p.roomCode} 等待对手加入`
        : p2p.status === 'connecting'
        ? '正在建立 WebRTC 点对点加密通道...'
        : '创建房间或输入房号，开始好友对战';
    }
    if (gameStatus === 'black_win') {
      return `黑方（${blackName}）获胜 · ${getWinReasonText(winReason)}`;
    }
    if (gameStatus === 'white_win') {
      return `白方（${whiteName}）获胜 · ${getWinReasonText(winReason)}`;
    }
    if (gameStatus === 'draw') {
      return `本局和棋 · ${getWinReasonText(winReason)}`;
    }
    if (appMode === 'p2p') {
      return localColor === currentTurn
        ? `轮到你落子（执${currentTurn === 1 ? '黑' : '白'}）`
        : `等待 ${currentTurn === 1 ? blackName : whiteName} 落子...`;
    }
    if (appMode === 'ai') {
      return aiThinking
        ? 'AI 正在推演局面...'
        : `轮到${currentTurn === 1 ? '黑方' : '白方'}落子`;
    }
    return `轮到${currentTurn === 1 ? '黑方' : '白方'}落子 · 第 ${moves.length + 1} 手`;
  }, [
    reviewIndex,
    moves.length,
    appMode,
    p2p.status,
    p2p.roomCode,
    gameStatus,
    blackName,
    whiteName,
    winReason,
    localColor,
    currentTurn,
    aiThinking,
  ]);

  const isHeaderInviteMode =
    appMode === 'p2p' &&
    p2p.roomCode &&
    p2p.roomCode !== 'SDP-DIRECT' &&
    (p2p.status === 'waiting_for_peer' || p2p.status === 'connected');

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F4F0] dark:bg-[#111214] text-[#1A1917] dark:text-[#F1EFEA] transition-colors">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#F5F4F0]/90 dark:bg-[#111214]/90 backdrop-blur-md border-b border-stone-200/80 dark:border-zinc-800/80">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-6 sm:gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => handleSwitchMode('p2p')}
            className="font-display text-lg font-bold tracking-tight text-[#1A1917] dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            弈境五子棋
          </button>

          {/* Zone 2: 4 Clean Single-Line Nav Links */}
          <nav
            aria-label="对局模式导航"
            className="flex items-center gap-4 sm:gap-7 overflow-x-auto thin-scrollbar"
          >
            {(
              [
                { id: 'p2p', label: '联机对战' },
                { id: 'ai', label: '人机演练' },
                { id: 'local', label: '同屏对弈' },
              ] as { id: AppMode; label: string }[]
            ).map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => handleSwitchMode(nav.id)}
                className={`py-1 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  appMode === nav.id
                    ? 'border-[#C23B2B] text-[#1A1917] dark:text-white'
                    : 'border-transparent text-stone-600 dark:text-zinc-400 hover:text-[#1A1917] dark:hover:text-white'
                }`}
              >
                {nav.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setRulesOpen(true)}
              className="py-1 text-sm font-medium border-b-2 border-transparent text-stone-600 dark:text-zinc-400 hover:text-[#1A1917] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              规则说明
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleHeaderPrimaryAction}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#C23B2B] hover:bg-[#A93122] text-white transition-colors whitespace-nowrap shrink-0"
            >
              {isHeaderInviteMode ? (
                headerCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    已复制链接
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    邀请好友
                  </>
                )
              ) : (
                <>
                  <Radio className="w-3.5 h-3.5" />
                  快速开房
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Arena Workspace */}
      <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 py-5 sm:py-7">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_400px] gap-6 lg:gap-8 items-start">
          {/* Left Focal Anchor: Board + Workspace Toolbar */}
          <section aria-label="对弈棋盘区域" className="space-y-3.5">
            {/* Workspace Status & Utility Toolbar */}
            <div className="max-w-[660px] mx-auto flex flex-wrap items-center justify-between gap-2.5 px-1">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`text-sm font-semibold truncate ${
                    gameStatus === 'black_win' || gameStatus === 'white_win'
                      ? 'text-[#C23B2B]'
                      : 'text-[#1A1917] dark:text-white'
                  }`}
                >
                  {boardStatusText}
                </span>
                {reviewIndex !== null && (
                  <button
                    type="button"
                    onClick={() => setReviewIndex(null)}
                    className="text-xs font-medium text-[#C23B2B] hover:underline whitespace-nowrap shrink-0"
                  >
                    返回当前
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowMoveNumbers((v) => !v)}
                  title="显示或隐藏棋子手数"
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    showMoveNumbers
                      ? 'bg-[#1A1917] dark:bg-[#F1EFEA] text-white dark:text-[#111214] border-transparent'
                      : 'bg-white dark:bg-[#191B1F] text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:bg-stone-50 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Hash className="w-3.5 h-3.5" />
                  手数
                </button>

                <button
                  type="button"
                  onClick={() => setConfirmBeforePlace((v) => !v)}
                  title="二次确认落子，防止触屏误点"
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    confirmBeforePlace
                      ? 'bg-[#1A1917] dark:bg-[#F1EFEA] text-white dark:text-[#111214] border-transparent'
                      : 'bg-white dark:bg-[#191B1F] text-stone-600 dark:text-zinc-300 border-stone-200 dark:border-zinc-800 hover:bg-stone-50 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  防误触
                </button>

                <button
                  type="button"
                  onClick={() => setSoundEnabled((v) => !v)}
                  aria-label={soundEnabled ? '关闭落子音效' : '开启落子音效'}
                  title={soundEnabled ? '关闭音效' : '开启音效'}
                  className="p-1.5 rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#191B1F] text-stone-600 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800 transition-colors shrink-0"
                >
                  {soundEnabled ? (
                    <Volume2 className="w-4 h-4" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-stone-400" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setIsDark((v) => !v)}
                  aria-label={isDark ? '切换浅色外观' : '切换深色外观'}
                  title={isDark ? '浅色模式' : '深色模式'}
                  className="p-1.5 rounded-lg border border-stone-200 dark:border-zinc-800 bg-white dark:bg-[#191B1F] text-stone-600 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800 transition-colors shrink-0"
                >
                  {isDark ? (
                    <Sun className="w-4 h-4" />
                  ) : (
                    <Moon className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Incoming P2P Negotiation Banners (Undo / Draw / Rematch) */}
            {(incomingUndo || incomingDraw || incomingRematch) && (
              <div className="max-w-[660px] mx-auto px-4 py-2.5 rounded-xl bg-white dark:bg-[#191B1F] border border-[#C23B2B]/40 flex flex-wrap items-center justify-between gap-3 shadow-xs">
                {incomingUndo && (
                  <>
                    <span className="text-xs font-medium text-[#1A1917] dark:text-white">
                      对手请求悔棋（撤回上一手），是否同意？
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleRespondUndo(true)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#C23B2B] hover:bg-[#A93122] text-white whitespace-nowrap"
                      >
                        同意悔棋
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRespondUndo(false)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-zinc-700 text-stone-700 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800 whitespace-nowrap"
                      >
                        婉拒
                      </button>
                    </div>
                  </>
                )}

                {!incomingUndo && incomingDraw && (
                  <>
                    <span className="text-xs font-medium text-[#1A1917] dark:text-white">
                      对手提出本局和棋，是否接受？
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleRespondDraw(true)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#C23B2B] hover:bg-[#A93122] text-white whitespace-nowrap"
                      >
                        同意和棋
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRespondDraw(false)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-zinc-700 text-stone-700 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800 whitespace-nowrap"
                      >
                        继续对弈
                      </button>
                    </div>
                  </>
                )}

                {!incomingUndo && !incomingDraw && incomingRematch && (
                  <>
                    <span className="text-xs font-medium text-[#1A1917] dark:text-white">
                      对手邀请再来一局（
                      {incomingRematch.swapColors ? '互换黑白' : '保持原色'}）
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleRespondRematch(true)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#C23B2B] hover:bg-[#A93122] text-white whitespace-nowrap"
                      >
                        接受再战
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRespondRematch(false)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 dark:border-zinc-700 text-stone-700 dark:text-zinc-300 hover:bg-stone-50 dark:hover:bg-zinc-800 whitespace-nowrap"
                      >
                        稍后
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* 15x15 Interactive Kaya Wood Board */}
            <GomokuBoard
              board={displayedBoard}
              moves={displayedMoves}
              currentTurn={currentTurn}
              canInteract={canInteract}
              localColor={localColor}
              winningLine={reviewIndex === null ? winningLine : null}
              forbiddenMap={forbiddenMap}
              peerCursor={appMode === 'p2p' ? peerCursor : null}
              showMoveNumbers={showMoveNumbers}
              confirmBeforePlace={confirmBeforePlace}
              isReviewMode={reviewIndex !== null}
              onPlaceStone={handlePlaceStone}
              onCursorMove={
                appMode === 'p2p' && p2p.status === 'connected'
                  ? (x, y) => p2p.sendMessage({ type: 'CURSOR', x, y })
                  : undefined
              }
            />
          </section>

          {/* Right Column: Connection Lobby OR Active Match Sidebar */}
          <aside className="space-y-4">
            {showConnectionPanel && (
              <ConnectionPanel
                networkConfig={p2p.networkConfig}
                onConfigureNetwork={p2p.configureNetwork}
                status={p2p.status}
                role={p2p.role}
                method={p2p.method}
                roomCode={p2p.roomCode}
                errorMessage={p2p.errorMessage}
                playerName={playerName}
                settings={settings}
                manualOfferCode={p2p.manualOfferCode}
                manualAnswerCode={p2p.manualAnswerCode}
                onPlayerNameChange={setPlayerName}
                onSettingsChange={handleSettingsChange}
                onCreatePeerRoom={() => {
                  setHostColor(1);
                  setMoves([]);
                  setGameStatus('waiting');
                  setWinReason(null);
                  setWinningLine(null);
                  p2p.createPeerRoom();
                }}
                onJoinPeerRoom={(code) => p2p.joinPeerRoom(code)}
                onCreateManualOffer={p2p.createManualOffer}
                onAcceptManualOffer={p2p.acceptManualOffer}
                onCompleteManualAnswer={p2p.completeManualAnswer}
                onDisconnect={p2p.disconnect}
                onClearError={p2p.clearError}
              />
            )}

            {(!showConnectionPanel || appMode !== 'p2p') && (
              <MatchSidebar
                appMode={appMode}
                p2pStatus={p2p.status}
                p2pMethod={p2p.method}
                connectionRoute={p2p.route}
                roomCode={p2p.roomCode}
                rttMs={p2p.rttMs}
                blackName={blackName}
                whiteName={whiteName}
                localColor={localColor}
                currentTurn={currentTurn}
                gameStatus={gameStatus}
                moves={moves}
                scores={scores}
                settings={settings}
                aiDifficulty={aiDifficulty}
                aiThinking={aiThinking}
                remainingSeconds={remainingSeconds}
                reviewIndex={reviewIndex}
                chatMessages={chatMessages}
                pendingOutgoingUndo={pendingOutgoingUndo}
                pendingOutgoingDraw={pendingOutgoingDraw}
                pendingOutgoingRematch={pendingOutgoingRematch}
                onUndo={handleUndo}
                onOfferDraw={handleOfferDraw}
                onResign={handleResign}
                onRematch={handleRematch}
                onDisconnect={() => {
                  p2p.disconnect();
                  setGameStatus('waiting');
                }}
                onSendChat={handleSendChat}
                onSelectReviewIndex={setReviewIndex}
                onChangeAIDifficulty={(diff) => setAiDifficulty(diff)}
                onChangeSettings={handleSettingsChange}
                onSwitchLocalColor={() => {
                  setAiHumanColor((prev) => getOppositeColor(prev));
                  startFreshRound(false, false);
                }}
              />
            )}
          </aside>
        </div>
      </main>

      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
    </div>
  );
}
