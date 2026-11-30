import {
  CellValue,
  ForbiddenReason,
  MoveRecord,
  Point,
  RuleMode,
  StoneColor,
} from '../types/game';

export const BOARD_SIZE = 15;
export const COL_LABELS = 'ABCDEFGHIJKLMNO'.split('');

export const STAR_POINTS: Point[] = [
  { x: 3, y: 3 },
  { x: 11, y: 3 },
  { x: 7, y: 7 },
  { x: 3, y: 11 },
  { x: 11, y: 11 },
];

const DIRECTIONS: readonly [number, number][] = [
  [1, 0],  // Horizontal
  [0, 1],  // Vertical
  [1, 1],  // Diagonal \
  [1, -1], // Diagonal /
];

export function createEmptyBoard(): CellValue[][] {
  return Array.from({ length: BOARD_SIZE }, () =>
    Array<CellValue>(BOARD_SIZE).fill(0)
  );
}

export function cloneBoard(board: CellValue[][]): CellValue[][] {
  return board.map((row) => [...row]);
}

export function buildBoardFromMoves(
  moves: MoveRecord[],
  upToIndex?: number
): CellValue[][] {
  const board = createEmptyBoard();
  const limit =
    upToIndex === undefined ? moves.length : Math.min(upToIndex, moves.length);
  for (let i = 0; i < limit; i++) {
    const m = moves[i];
    if (isInside(m.x, m.y)) {
      board[m.y][m.x] = m.color;
    }
  }
  return board;
}

export function isInside(x: number, y: number): boolean {
  return x >= 0 && x < BOARD_SIZE && y >= 0 && y < BOARD_SIZE;
}

export function formatCoordinate(x: number, y: number): string {
  return `${COL_LABELS[x] ?? '?'}${BOARD_SIZE - y}`;
}

export function getOppositeColor(color: StoneColor): StoneColor {
  return color === 1 ? 2 : 1;
}

export function isBoardFull(board: CellValue[][]): boolean {
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      if (board[y][x] === 0) return false;
    }
  }
  return true;
}

/**
 * Collect contiguous stones of `color` along direction `(dx, dy)` passing through `(x, y)`.
 */
function collectLine(
  board: CellValue[][],
  x: number,
  y: number,
  dx: number,
  dy: number,
  color: StoneColor
): Point[] {
  const points: Point[] = [{ x, y }];

  let nx = x + dx;
  let ny = y + dy;
  while (isInside(nx, ny) && board[ny][nx] === color) {
    points.push({ x: nx, y: ny });
    nx += dx;
    ny += dy;
  }

  nx = x - dx;
  ny = y - dy;
  while (isInside(nx, ny) && board[ny][nx] === color) {
    points.unshift({ x: nx, y: ny });
    nx -= dx;
    ny -= dy;
  }

  return points;
}

/**
 * Checks whether the move at (x, y) by `color` wins the game.
 * Returns the winning line points if won, otherwise null.
 */
export function checkWin(
  board: CellValue[][],
  x: number,
  y: number,
  color: StoneColor,
  ruleMode: RuleMode
): Point[] | null {
  if (!isInside(x, y) || board[y][x] !== color) return null;

  for (const [dx, dy] of DIRECTIONS) {
    const line = collectLine(board, x, y, dx, dy, color);
    if (ruleMode === 'renju' && color === 1) {
      // In Renju, Black wins ONLY with exact 5; 6+ is an overline forbidden move
      if (line.length === 5) return line;
    } else {
      if (line.length >= 5) return line;
    }
  }
  return null;
}

/**
 * Helper: checks exact 5 length along a specific axis after placing Black at (x, y).
 */
function hasExactFiveOnAxis(
  board: CellValue[][],
  x: number,
  y: number,
  dx: number,
  dy: number
): boolean {
  return collectLine(board, x, y, dx, dy, 1).length === 5;
}

/**
 * Helper: counts how many Fours (open four or rush four) Black forms along a single axis
 * by checking candidate empty cells within ±4 steps along (dx, dy) that complete an exact 5.
 */
function countFoursOnAxis(
  board: CellValue[][],
  x: number,
  y: number,
  dx: number,
  dy: number
): { count: number; isOpenFour: boolean } {
  const winSteps: number[] = [];

  for (let step = -4; step <= 4; step++) {
    if (step === 0) continue;
    const cx = x + dx * step;
    const cy = y + dy * step;
    if (!isInside(cx, cy) || board[cy][cx] !== 0) continue;

    board[cy][cx] = 1;
    const formsFive = hasExactFiveOnAxis(board, cx, cy, dx, dy);
    board[cy][cx] = 0;

    if (formsFive) {
      winSteps.push(step);
    }
  }

  if (winSteps.length === 0) {
    return { count: 0, isOpenFour: false };
  }
  if (winSteps.length === 1) {
    return { count: 1, isOpenFour: false };
  }

  // If two winning points are exactly 5 steps apart with 4 contiguous Black stones between them,
  // it is a single Open Four (_BBBB_), not two separate fours!
  if (winSteps.length === 2 && Math.abs(winSteps[1] - winSteps[0]) === 5) {
    let allBlackBetween = true;
    const start = Math.min(winSteps[0], winSteps[1]) + 1;
    const end = Math.max(winSteps[0], winSteps[1]) - 1;
    for (let s = start; s <= end; s++) {
      if (board[y + dy * s][x + dx * s] !== 1) {
        allBlackBetween = false;
        break;
      }
    }
    if (allBlackBetween) {
      return { count: 1, isOpenFour: true };
    }
  }

  // Otherwise multiple distinct winning-five completions on the same line (e.g. B_BBB_B) = 2 fours
  return { count: winSteps.length, isOpenFour: false };
}

/**
 * Helper: determines if placing Black at (x, y) creates an Open Three (活三) on axis (dx, dy).
 * An Open Three must be able to extend into a true Open Four (_BBBB_) via a non-forbidden move.
 */
function hasOpenThreeOnAxis(
  board: CellValue[][],
  x: number,
  y: number,
  dx: number,
  dy: number,
  depth: number
): boolean {
  for (let step = -4; step <= 4; step++) {
    if (step === 0) continue;
    const cx = x + dx * step;
    const cy = y + dy * step;
    if (!isInside(cx, cy) || board[cy][cx] !== 0) continue;

    // Test placing Black at (cx, cy) to see if it yields a true Open Four on this axis
    board[cy][cx] = 1;
    const lineLen = collectLine(board, cx, cy, dx, dy, 1).length;
    if (lineLen === 4) {
      const { isOpenFour } = countFoursOnAxis(board, cx, cy, dx, dy);
      board[cy][cx] = 0;

      if (isOpenFour) {
        // Verify that the completing move (cx, cy) itself is not a forbidden move
        if (depth <= 0 || getForbiddenReasonInternal(board, cx, cy, depth - 1) === null) {
          return true;
        }
      }
    } else {
      board[cy][cx] = 0;
    }
  }
  return false;
}

function getForbiddenReasonInternal(
  board: CellValue[][],
  x: number,
  y: number,
  depth: number
): ForbiddenReason | null {
  if (!isInside(x, y) || board[y][x] !== 0) return null;

  board[y][x] = 1;

  // 1. Exact five wins immediately (overrides double-three and double-four)
  let hasOverline = false;
  for (const [dx, dy] of DIRECTIONS) {
    const len = collectLine(board, x, y, dx, dy, 1).length;
    if (len === 5) {
      board[y][x] = 0;
      return null;
    }
    if (len >= 6) {
      hasOverline = true;
    }
  }

  // 2. Overline (长连禁手)
  if (hasOverline) {
    board[y][x] = 0;
    return 'overline';
  }

  // 3. Double Four (四四禁手)
  let totalFours = 0;
  for (const [dx, dy] of DIRECTIONS) {
    totalFours += countFoursOnAxis(board, x, y, dx, dy).count;
    if (totalFours >= 2) {
      board[y][x] = 0;
      return 'double-four';
    }
  }

  // 4. Double Three (三三禁手)
  let totalOpenThrees = 0;
  for (const [dx, dy] of DIRECTIONS) {
    if (hasOpenThreeOnAxis(board, x, y, dx, dy, depth)) {
      totalOpenThrees++;
      if (totalOpenThrees >= 2) {
        board[y][x] = 0;
        return 'double-three';
      }
    }
  }

  board[y][x] = 0;
  return null;
}

/**
 * Checks whether (x, y) is a Renju forbidden move for Black.
 * Returns null if legal, or the specific ForbiddenReason.
 */
export function getForbiddenReason(
  board: CellValue[][],
  x: number,
  y: number
): ForbiddenReason | null {
  return getForbiddenReasonInternal(board, x, y, 2);
}

/**
 * Computes all currently forbidden intersections for Black when Renju rules are active.
 */
export function computeForbiddenMap(
  board: CellValue[][],
  ruleMode: RuleMode,
  currentTurn: StoneColor
): Map<string, ForbiddenReason> {
  const result = new Map<string, ForbiddenReason>();
  if (ruleMode !== 'renju' || currentTurn !== 1) return result;

  // Only inspect cells within distance 3 of any existing Black stone for speed
  const candidates = new Set<string>();
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      if (board[y][x] === 1) {
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (isInside(nx, ny) && board[ny][nx] === 0) {
              candidates.add(`${nx},${ny}`);
            }
          }
        }
      }
    }
  }

  const workBoard = cloneBoard(board);
  for (const key of candidates) {
    const [xs, ys] = key.split(',');
    const x = Number(xs);
    const y = Number(ys);
    const reason = getForbiddenReason(workBoard, x, y);
    if (reason) {
      result.set(key, reason);
    }
  }

  return result;
}

export function getForbiddenLabel(reason: ForbiddenReason): string {
  switch (reason) {
    case 'overline':
      return '长连禁手';
    case 'double-four':
      return '四四禁手';
    case 'double-three':
      return '三三禁手';
  }
}
