export type StoneColor = 1 | 2; // 1 = Black (先手), 2 = White (后手)
export type CellValue = 0 | StoneColor;

export type RuleMode = 'freestyle' | 'renju';
export type TimeControl = 0 | 15 | 30 | 60; // seconds per move; 0 = unlimited
export type AppMode = 'p2p' | 'ai' | 'local';
export type AIDifficulty = 'casual' | 'club' | 'master';
export type ConnectionMethod = 'peerjs' | 'manual_sdp';

export type ForbiddenReason = 'overline' | 'double-four' | 'double-three';

export interface Point {
  x: number;
  y: number;
}

export interface MoveRecord {
  x: number;
  y: number;
  color: StoneColor;
  moveIndex: number; // 0-based sequential index
  timestamp: number;
}

export type GameStatus =
  | 'waiting'
  | 'playing'
  | 'black_win'
  | 'white_win'
  | 'draw';

export type WinReason =
  | 'five_in_a_row'
  | 'resign'
  | 'timeout'
  | 'draw_agreed'
  | 'board_full'
  | null;

export interface MatchSettings {
  ruleMode: RuleMode;
  timeControl: TimeControl;
}

export interface MatchScores {
  black: number;
  white: number;
  draws: number;
}

export interface ChatMessage {
  id: string;
  sender: 'me' | 'peer' | 'system';
  senderName: string;
  text: string;
  timestamp: number;
}

export interface SyncStatePayload {
  moves: MoveRecord[];
  status: GameStatus;
  winReason: WinReason;
  winningLine: Point[] | null;
  settings: MatchSettings;
  scores: MatchScores;
  hostColor: StoneColor;
  hostName: string;
  turnStartTime: number;
}

export type P2PMessage =
  | { type: 'HELLO'; name: string; version: number }
  | { type: 'SYNC_STATE'; state: SyncStatePayload }
  | { type: 'MOVE'; move: MoveRecord }
  | { type: 'CURSOR'; x: number | null; y: number | null }
  | { type: 'UNDO_REQUEST'; moveCount: number }
  | { type: 'UNDO_RESPONSE'; accepted: boolean }
  | { type: 'DRAW_OFFER' }
  | { type: 'DRAW_RESPONSE'; accepted: boolean }
  | { type: 'RESIGN'; color: StoneColor }
  | { type: 'REMATCH_REQUEST'; swapColors: boolean }
  | { type: 'REMATCH_ACCEPT'; swapColors: boolean }
  | { type: 'SETTINGS_UPDATE'; settings: MatchSettings }
  | { type: 'CHAT'; id: string; text: string; senderName: string; timestamp: number }
  | { type: 'PING'; ts: number }
  | { type: 'PONG'; ts: number };

export type P2PConnectionStatus =
  | 'idle'
  | 'initializing'
  | 'waiting_for_peer'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';
