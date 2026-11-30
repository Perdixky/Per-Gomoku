import {
  AIDifficulty,
  CellValue,
  Point,
  RuleMode,
  StoneColor,
} from '../types/game';
import {
  BOARD_SIZE,
  checkWin,
  cloneBoard,
  getForbiddenReason,
  getOppositeColor,
  isInside,
} from './gomoku';

const DIRECTIONS: readonly [number, number][] = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
];

// Pattern weights tuned for crisp tactical Gomoku play
const SCORE_FIVE = 1_000_000;
const SCORE_OPEN_FOUR = 120_000;
const SCORE_RUSH_FOUR = 18_000;
const SCORE_OPEN_THREE = 15_000;
const SCORE_SLEEP_THREE = 1_800;
const SCORE_OPEN_TWO = 1_200;
const SCORE_SLEEP_TWO = 160;
const SCORE_ONE = 20;

function evaluateLinePattern(
  count: number,
  openEnds: number,
  hasGap: boolean
): number {
  if (count >= 5) return SCORE_FIVE;
  if (count === 4) {
    if (openEnds === 2 && !hasGap) return SCORE_OPEN_FOUR;
    if (openEnds >= 1) return SCORE_RUSH_FOUR;
    return 0;
  }
  if (count === 3) {
    if (openEnds === 2) return hasGap ? SCORE_OPEN_THREE * 0.85 : SCORE_OPEN_THREE;
    if (openEnds === 1) return SCORE_SLEEP_THREE;
    return 0;
  }
  if (count === 2) {
    if (openEnds === 2) return hasGap ? SCORE_OPEN_TWO * 0.75 : SCORE_OPEN_TWO;
    if (openEnds === 1) return SCORE_SLEEP_TWO;
    return 0;
  }
  if (count === 1 && openEnds === 2) return SCORE_ONE;
  return 0;
}

/**
 * Evaluates tactical strength of placing `color` at `(x, y)` in all 4 directions,
 * including single-gap jump patterns (e.g. BB_B, B_BB).
 */
function evaluatePoint(
  board: CellValue[][],
  x: number,
  y: number,
  color: StoneColor
): number {
  let total = 0;
  let rushFours = 0;
  let openThrees = 0;

  for (const [dx, dy] of DIRECTIONS) {
    // Scan forward
    let count = 1;
    let openEnds = 0;
    let gapUsed = false;

    let nx = x + dx;
    let ny = y + dy;
    while (isInside(nx, ny) && board[ny][nx] === color) {
      count++;
      nx += dx;
      ny += dy;
    }
    if (isInside(nx, ny) && board[ny][nx] === 0) {
      // Check for 1-cell jump pattern
      const jx = nx + dx;
      const jy = ny + dy;
      if (isInside(jx, jy) && board[jy][jx] === color) {
        gapUsed = true;
        let gx = jx;
        let gy = jy;
        while (isInside(gx, gy) && board[gy][gx] === color) {
          count++;
          gx += dx;
          gy += dy;
        }
        if (isInside(gx, gy) && board[gy][gx] === 0) {
          openEnds++;
        }
      } else {
        openEnds++;
      }
    }

    // Scan backward
    nx = x - dx;
    ny = y - dy;
    while (isInside(nx, ny) && board[ny][nx] === color) {
      count++;
      nx -= dx;
      ny -= dy;
    }
    if (isInside(nx, ny) && board[ny][nx] === 0) {
      const jx = nx - dx;
      const jy = ny - dy;
      if (!gapUsed && isInside(jx, jy) && board[jy][jx] === color) {
        gapUsed = true;
        let gx = jx;
        let gy = jy;
        while (isInside(gx, gy) && board[gy][gx] === color) {
          count++;
          gx -= dx;
          gy -= dy;
        }
        if (isInside(gx, gy) && board[gy][gx] === 0) {
          openEnds++;
        }
      } else {
        openEnds++;
      }
    }

    const dirScore = evaluateLinePattern(count, openEnds, gapUsed);
    total += dirScore;

    if (count === 4 && openEnds >= 1) rushFours++;
    if (count === 3 && openEnds === 2) openThrees++;
  }

  // Combination threat bonuses (Double-Three, Four-Three, Double-Four)
  if (rushFours >= 2) total += 95_000;
  else if (rushFours >= 1 && openThrees >= 1) total += 80_000;
  else if (openThrees >= 2) total += 55_000;

  // Gentle center bias for opening balance
  const distFromCenter = Math.abs(x - 7) + Math.abs(y - 7);
  total += Math.max(0, 14 - distFromCenter) * 4;

  return total;
}

function getCandidateMoves(
  board: CellValue[][],
  aiColor: StoneColor,
  ruleMode: RuleMode,
  maxCandidates: number
): { x: number; y: number; score: number }[] {
  const opponent = getOppositeColor(aiColor);
  const visited = new Uint8Array(BOARD_SIZE * BOARD_SIZE);
  let hasAnyStone = false;

  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      if (board[y][x] !== 0) {
        hasAnyStone = true;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (isInside(nx, ny) && board[ny][nx] === 0) {
              visited[ny * BOARD_SIZE + nx] = 1;
            }
          }
        }
      }
    }
  }

  if (!hasAnyStone) {
    return [{ x: 7, y: 7, score: 100 }];
  }

  const moves: { x: number; y: number; score: number }[] = [];

  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      if (visited[y * BOARD_SIZE + x] !== 1) continue;
      if (ruleMode === 'renju' && aiColor === 1 && getForbiddenReason(board, x, y)) {
        continue;
      }

      const attack = evaluatePoint(board, x, y, aiColor);
      const defense = evaluatePoint(board, x, y, opponent);
      // Prioritize immediate wins first, then blocking opponent immediate wins/threats
      const combined = attack >= SCORE_FIVE
        ? SCORE_FIVE * 10
        : defense >= SCORE_FIVE
        ? SCORE_FIVE * 5
        : attack * 1.08 + defense * 0.98;

      moves.push({ x, y, score: combined });
    }
  }

  moves.sort((a, b) => b.score - a.score);
  return moves.slice(0, maxCandidates);
}

function evaluateBoardHeuristic(
  board: CellValue[][],
  aiColor: StoneColor
): number {
  const opp = getOppositeColor(aiColor);
  let score = 0;

  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      const cell = board[y][x];
      if (cell === aiColor) {
        score += evaluatePoint(board, x, y, aiColor) * 0.25;
      } else if (cell === opp) {
        score -= evaluatePoint(board, x, y, opp) * 0.28;
      }
    }
  }
  return score;
}

function alphaBeta(
  board: CellValue[][],
  depth: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  aiColor: StoneColor,
  ruleMode: RuleMode
): number {
  const currentColor = maximizing ? aiColor : getOppositeColor(aiColor);
  const candidates = getCandidateMoves(board, currentColor, ruleMode, depth >= 2 ? 9 : 7);

  if (depth === 0 || candidates.length === 0) {
    return evaluateBoardHeuristic(board, aiColor);
  }

  if (maximizing) {
    let best = -Infinity;
    for (const move of candidates) {
      board[move.y][move.x] = currentColor;
      if (checkWin(board, move.x, move.y, currentColor, ruleMode)) {
        board[move.y][move.x] = 0;
        return SCORE_FIVE + depth * 1000;
      }
      const val = alphaBeta(board, depth - 1, alpha, beta, false, aiColor, ruleMode);
      board[move.y][move.x] = 0;
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const move of candidates) {
      board[move.y][move.x] = currentColor;
      if (checkWin(board, move.x, move.y, currentColor, ruleMode)) {
        board[move.y][move.x] = 0;
        return -SCORE_FIVE - depth * 1000;
      }
      const val = alphaBeta(board, depth - 1, alpha, beta, true, aiColor, ruleMode);
      board[move.y][move.x] = 0;
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

export function computeAIMove(
  sourceBoard: CellValue[][],
  aiColor: StoneColor,
  difficulty: AIDifficulty,
  ruleMode: RuleMode
): Point | null {
  const board = cloneBoard(sourceBoard);
  const opponent = getOppositeColor(aiColor);

  const candidates = getCandidateMoves(
    board,
    aiColor,
    ruleMode,
    difficulty === 'master' ? 12 : difficulty === 'club' ? 10 : 8
  );

  if (candidates.length === 0) {
    // Fallback: pick any legal empty cell
    for (let y = 0; y < BOARD_SIZE; y++) {
      for (let x = 0; x < BOARD_SIZE; x++) {
        if (board[y][x] === 0) return { x, y };
      }
    }
    return null;
  }

  // 1. Always take an immediate winning move
  for (const c of candidates) {
    board[c.y][c.x] = aiColor;
    const won = checkWin(board, c.x, c.y, aiColor, ruleMode);
    board[c.y][c.x] = 0;
    if (won) return { x: c.x, y: c.y };
  }

  // 2. Always block an opponent immediate winning move (unless casual occasionally misses non-obvious)
  for (const c of candidates) {
    board[c.y][c.x] = opponent;
    const oppWon = checkWin(board, c.x, c.y, opponent, ruleMode);
    board[c.y][c.x] = 0;
    if (oppWon) return { x: c.x, y: c.y };
  }

  // Casual mode: pick among top 3 heuristic moves with slight human variance
  if (difficulty === 'casual') {
    const pool = candidates.slice(0, Math.min(3, candidates.length));
    const idx = Math.random() < 0.65 ? 0 : Math.floor(Math.random() * pool.length);
    return { x: pool[idx].x, y: pool[idx].y };
  }

  // Club & Master: Alpha-beta minimax lookahead
  const searchDepth = difficulty === 'master' ? 3 : 2;
  let bestMove = candidates[0];
  let bestVal = -Infinity;
  let alpha = -Infinity;
  const beta = Infinity;

  for (const move of candidates) {
    board[move.y][move.x] = aiColor;
    const val = alphaBeta(
      board,
      searchDepth - 1,
      alpha,
      beta,
      false,
      aiColor,
      ruleMode
    );
    board[move.y][move.x] = 0;

    if (val > bestVal) {
      bestVal = val;
      bestMove = move;
    }
    if (val > alpha) alpha = val;
  }

  return { x: bestMove.x, y: bestMove.y };
}
