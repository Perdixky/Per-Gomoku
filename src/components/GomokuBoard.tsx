import React, { useMemo, useRef, useState } from 'react';
import {
  CellValue,
  ForbiddenReason,
  MoveRecord,
  Point,
  StoneColor,
} from '../types/game';
import {
  BOARD_SIZE,
  COL_LABELS,
  STAR_POINTS,
  formatCoordinate,
  getForbiddenLabel,
} from '../engine/gomoku';

interface GomokuBoardProps {
  board: CellValue[][];
  moves: MoveRecord[];
  currentTurn: StoneColor;
  canInteract: boolean;
  localColor: StoneColor | null;
  winningLine: Point[] | null;
  forbiddenMap: Map<string, ForbiddenReason>;
  peerCursor: Point | null;
  showMoveNumbers: boolean;
  confirmBeforePlace: boolean;
  isReviewMode: boolean;
  onPlaceStone: (x: number, y: number) => void;
  onCursorMove?: (x: number | null, y: number | null) => void;
}

const VIEWBOX_SIZE = 720;
const BOARD_PADDING = 44;
const GRID_SPAN = VIEWBOX_SIZE - BOARD_PADDING * 2;
const CELL_SIZE = GRID_SPAN / (BOARD_SIZE - 1);
const STONE_RADIUS = CELL_SIZE * 0.455;

function toCoord(index: number): number {
  return BOARD_PADDING + index * CELL_SIZE;
}

export const GomokuBoard: React.FC<GomokuBoardProps> = ({
  board,
  moves,
  currentTurn,
  canInteract,
  localColor,
  winningLine,
  forbiddenMap,
  peerCursor,
  showMoveNumbers,
  confirmBeforePlace,
  isReviewMode,
  onPlaceStone,
  onCursorMove,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const lastCursorEmitRef = useRef<number>(0);

  const [hoverPoint, setHoverPoint] = useState<Point | null>(null);
  const [pendingPoint, setPendingPoint] = useState<Point | null>(null);
  const [focusPoint, setFocusPoint] = useState<Point>({ x: 7, y: 7 });

  const lastMove = moves.length > 0 ? moves[moves.length - 1] : null;

  const moveIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    moves.forEach((m, idx) => {
      map.set(`${m.x},${m.y}`, idx + 1);
    });
    return map;
  }, [moves]);

  const winningSet = useMemo(() => {
    const set = new Set<string>();
    if (winningLine) {
      winningLine.forEach((p) => set.add(`${p.x},${p.y}`));
    }
    return set;
  }, [winningLine]);

  // Clear pending confirmation if turn changes or cell becomes occupied
  const activePending =
    pendingPoint &&
    canInteract &&
    !isReviewMode &&
    board[pendingPoint.y]?.[pendingPoint.x] === 0 &&
    !forbiddenMap.has(`${pendingPoint.x},${pendingPoint.y}`)
      ? pendingPoint
      : null;

  const getBoardPointFromPointer = (
    e: React.PointerEvent<SVGSVGElement>
  ): Point | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const scaleX = VIEWBOX_SIZE / rect.width;
    const scaleY = VIEWBOX_SIZE / rect.height;
    const svgX = (e.clientX - rect.left) * scaleX;
    const svgY = (e.clientY - rect.top) * scaleY;

    const gx = Math.round((svgX - BOARD_PADDING) / CELL_SIZE);
    const gy = Math.round((svgY - BOARD_PADDING) / CELL_SIZE);

    if (gx < 0 || gx >= BOARD_SIZE || gy < 0 || gy >= BOARD_SIZE) {
      return null;
    }
    return { x: gx, y: gy };
  };

  const emitCursorThrottled = (pt: Point | null) => {
    if (!onCursorMove) return;
    const now = Date.now();
    if (pt === null || now - lastCursorEmitRef.current >= 75) {
      lastCursorEmitRef.current = now;
      onCursorMove(pt ? pt.x : null, pt ? pt.y : null);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = getBoardPointFromPointer(e);
    if (!pt) {
      if (hoverPoint) {
        setHoverPoint(null);
        emitCursorThrottled(null);
      }
      return;
    }
    if (!hoverPoint || hoverPoint.x !== pt.x || hoverPoint.y !== pt.y) {
      setHoverPoint(pt);
      if (canInteract && !isReviewMode) {
        emitCursorThrottled(pt);
      }
    }
  };

  const handlePointerLeave = () => {
    setHoverPoint(null);
    emitCursorThrottled(null);
  };

  const attemptPlace = (pt: Point) => {
    if (!canInteract || isReviewMode) return;
    if (board[pt.y][pt.x] !== 0) return;
    if (forbiddenMap.has(`${pt.x},${pt.y}`)) return;

    if (confirmBeforePlace) {
      if (activePending && activePending.x === pt.x && activePending.y === pt.y) {
        setPendingPoint(null);
        onPlaceStone(pt.x, pt.y);
      } else {
        setPendingPoint(pt);
      }
      return;
    }

    setPendingPoint(null);
    onPlaceStone(pt.x, pt.y);
  };

  const handleBoardClick = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = getBoardPointFromPointer(e);
    if (!pt) return;
    setFocusPoint(pt);
    attemptPlace(pt);
  };

  const handleKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (!canInteract || isReviewMode) return;
    let { x, y } = focusPoint;
    if (e.key === 'ArrowUp') {
      y = Math.max(0, y - 1);
      e.preventDefault();
    } else if (e.key === 'ArrowDown') {
      y = Math.min(BOARD_SIZE - 1, y + 1);
      e.preventDefault();
    } else if (e.key === 'ArrowLeft') {
      x = Math.max(0, x - 1);
      e.preventDefault();
    } else if (e.key === 'ArrowRight') {
      x = Math.min(BOARD_SIZE - 1, x + 1);
      e.preventDefault();
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      attemptPlace(focusPoint);
      return;
    } else {
      return;
    }
    const next = { x, y };
    setFocusPoint(next);
    setHoverPoint(next);
    emitCursorThrottled(next);
  };

  const hoveredForbiddenReason = hoverPoint
    ? forbiddenMap.get(`${hoverPoint.x},${hoverPoint.y}`) ?? null
    : null;

  const activeColorToShow = localColor ?? currentTurn;

  return (
    <div className="relative w-full max-w-[660px] mx-auto select-none">
      {/* Outer solid hardwood frame bezel */}
      <div className="relative rounded-xl p-1.5 sm:p-2 bg-gradient-to-br from-[#9C6F3D] via-[#7E552B] to-[#5D3C1C] shadow-[0_18px_48px_-14px_rgba(32,21,10,0.34)] dark:shadow-[0_20px_54px_-14px_rgba(0,0,0,0.75)] ring-1 ring-black/15 dark:ring-white/10">
        <div className="relative rounded-lg overflow-hidden aspect-square bg-[#DFB472]">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${VIEWBOX_SIZE} ${VIEWBOX_SIZE}`}
            role="grid"
            tabIndex={0}
            aria-label="十五路五子棋棋盘"
            onPointerMove={handlePointerMove}
            onPointerLeave={handlePointerLeave}
            onPointerUp={handleBoardClick}
            onKeyDown={handleKeyDown}
            className={`w-full h-full block touch-manipulation outline-none focus-visible:ring-2 focus-visible:ring-[#C23B2B] ${
              canInteract && !isReviewMode ? 'cursor-pointer' : 'cursor-default'
            }`}
          >
            <defs>
              {/* Authentic warm Kaya wood gradient */}
              <linearGradient id="kaya-base" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#E6C082" />
                <stop offset="48%" stopColor="#DCAF68" />
                <stop offset="100%" stopColor="#CE9D54" />
              </linearGradient>

              {/* Procedural fine straight Kaya timber grain */}
              <pattern
                id="kaya-grain"
                width="64"
                height="720"
                patternUnits="userSpaceOnUse"
              >
                <rect width="64" height="720" fill="transparent" />
                <path
                  d="M4 0 C6 240 2 480 4 720 M11 0 C9 200 13 520 11 720 M19 0 C21 260 17 470 19 720 M28 0 C26 210 30 500 28 720 M37 0 C39 240 35 490 37 720 M46 0 C44 190 48 530 46 720 M55 0 C57 250 53 460 55 720 M61 0 C59 220 63 510 61 720"
                  stroke="#9C6B2F"
                  strokeWidth="0.9"
                  strokeOpacity="0.16"
                  fill="none"
                />
                <path
                  d="M7 0 C8 300 6 420 7 720 M23 0 C22 280 25 460 23 720 M41 0 C42 260 40 480 41 720 M51 0 C50 310 53 430 51 720"
                  stroke="#FFF5DC"
                  strokeWidth="0.7"
                  strokeOpacity="0.14"
                  fill="none"
                />
              </pattern>

              {/* Soft natural ambient vignette */}
              <radialGradient id="kaya-vignette" cx="50%" cy="46%" r="65%">
                <stop offset="0%" stopColor="#FFF7E6" stopOpacity="0.12" />
                <stop offset="78%" stopColor="#000000" stopOpacity="0" />
                <stop offset="100%" stopColor="#4A2E10" stopOpacity="0.16" />
              </radialGradient>

              {/* Nachiguro Black Slate Stone */}
              <radialGradient id="stone-black" cx="34%" cy="30%" r="68%">
                <stop offset="0%" stopColor="#585654" />
                <stop offset="28%" stopColor="#2A2927" />
                <stop offset="74%" stopColor="#141312" />
                <stop offset="100%" stopColor="#090908" />
              </radialGradient>

              {/* Clamshell White Stone */}
              <radialGradient id="stone-white" cx="35%" cy="30%" r="68%">
                <stop offset="0%" stopColor="#FFFFFF" />
                <stop offset="52%" stopColor="#F5F2EB" />
                <stop offset="86%" stopColor="#DED8CC" />
                <stop offset="100%" stopColor="#C4BDB0" />
              </radialGradient>

              {/* Subtle contact drop shadow under stones */}
              <filter id="stone-shadow" x="-25%" y="-20%" width="160%" height="160%">
                <feDropShadow
                  dx="1.4"
                  dy="2.4"
                  stdDeviation="2.1"
                  floodColor="#2B1A08"
                  floodOpacity="0.42"
                />
              </filter>
            </defs>

            {/* Board wooden surface */}
            <rect
              x="0"
              y="0"
              width={VIEWBOX_SIZE}
              height={VIEWBOX_SIZE}
              fill="url(#kaya-base)"
            />
            <rect
              x="0"
              y="0"
              width={VIEWBOX_SIZE}
              height={VIEWBOX_SIZE}
              fill="url(#kaya-grain)"
            />
            <rect
              x="0"
              y="0"
              width={VIEWBOX_SIZE}
              height={VIEWBOX_SIZE}
              fill="url(#kaya-vignette)"
            />

            {/* Coordinate labels (A-O top/bottom, 15-1 left/right) */}
            <g
              fill="#5B4021"
              fillOpacity="0.78"
              fontSize="11.5"
              fontWeight="600"
              fontFamily="JetBrains Mono, monospace"
              textAnchor="middle"
              dominantBaseline="central"
            >
              {COL_LABELS.map((label, idx) => {
                const cx = toCoord(idx);
                return (
                  <React.Fragment key={`col-${label}`}>
                    <text x={cx} y={19}>
                      {label}
                    </text>
                    <text x={cx} y={VIEWBOX_SIZE - 19}>
                      {label}
                    </text>
                  </React.Fragment>
                );
              })}
              {Array.from({ length: BOARD_SIZE }, (_, idx) => {
                const cy = toCoord(idx);
                const rowNum = BOARD_SIZE - idx;
                return (
                  <React.Fragment key={`row-${rowNum}`}>
                    <text x={19} y={cy}>
                      {rowNum}
                    </text>
                    <text x={VIEWBOX_SIZE - 19} y={cy}>
                      {rowNum}
                    </text>
                  </React.Fragment>
                );
              })}
            </g>

            {/* 15x15 Grid Lines */}
            <g stroke="#2F2112" strokeOpacity="0.86">
              {Array.from({ length: BOARD_SIZE }, (_, idx) => {
                const pos = toCoord(idx);
                const isEdge = idx === 0 || idx === BOARD_SIZE - 1;
                return (
                  <React.Fragment key={`grid-${idx}`}>
                    <line
                      x1={BOARD_PADDING}
                      y1={pos}
                      x2={VIEWBOX_SIZE - BOARD_PADDING}
                      y2={pos}
                      strokeWidth={isEdge ? 1.85 : 1.05}
                    />
                    <line
                      x1={pos}
                      y1={BOARD_PADDING}
                      x2={pos}
                      y2={VIEWBOX_SIZE - BOARD_PADDING}
                      strokeWidth={isEdge ? 1.85 : 1.05}
                    />
                  </React.Fragment>
                );
              })}
            </g>

            {/* Traditional 5 Star Points (星位 & 天元) */}
            {STAR_POINTS.map((sp) => (
              <circle
                key={`star-${sp.x}-${sp.y}`}
                cx={toCoord(sp.x)}
                cy={toCoord(sp.y)}
                r={sp.x === 7 && sp.y === 7 ? 4.4 : 3.7}
                fill="#2A1D0F"
              />
            ))}

            {/* Renju Forbidden Intersection Markers (only for Black turn in Renju mode) */}
            {!isReviewMode &&
              Array.from(forbiddenMap.entries()).map(([key]) => {
                const [xs, ys] = key.split(',');
                const cx = toCoord(Number(xs));
                const cy = toCoord(Number(ys));
                const arm = 6.2;
                return (
                  <g
                    key={`forbid-${key}`}
                    stroke="#C23B2B"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    opacity="0.82"
                  >
                    <line x1={cx - arm} y1={cy - arm} x2={cx + arm} y2={cy + arm} />
                    <line x1={cx + arm} y1={cy - arm} x2={cx - arm} y2={cy + arm} />
                  </g>
                );
              })}

            {/* Remote Peer Live Cursor Ghost Ring */}
            {peerCursor &&
              !isReviewMode &&
              board[peerCursor.y]?.[peerCursor.x] === 0 && (
                <g pointerEvents="none" opacity="0.65">
                  <circle
                    cx={toCoord(peerCursor.x)}
                    cy={toCoord(peerCursor.y)}
                    r={STONE_RADIUS * 0.72}
                    fill="none"
                    stroke="#C23B2B"
                    strokeWidth="1.8"
                    strokeDasharray="4 3"
                  />
                </g>
              )}

            {/* Local Hover Ghost Stone */}
            {hoverPoint &&
              canInteract &&
              !isReviewMode &&
              board[hoverPoint.y]?.[hoverPoint.x] === 0 &&
              !forbiddenMap.has(`${hoverPoint.x},${hoverPoint.y}`) && (
                <g pointerEvents="none">
                  <circle
                    cx={toCoord(hoverPoint.x)}
                    cy={toCoord(hoverPoint.y)}
                    r={STONE_RADIUS}
                    fill={
                      activeColorToShow === 1
                        ? 'rgba(20, 19, 18, 0.34)'
                        : 'rgba(255, 253, 248, 0.54)'
                    }
                    stroke={
                      activeColorToShow === 1
                        ? 'rgba(20, 19, 18, 0.55)'
                        : 'rgba(91, 64, 33, 0.45)'
                    }
                    strokeWidth="1.2"
                  />
                </g>
              )}

            {/* Pending Confirm Reticle (when two-step tap confirm is enabled) */}
            {activePending && (
              <g pointerEvents="none">
                <circle
                  cx={toCoord(activePending.x)}
                  cy={toCoord(activePending.y)}
                  r={STONE_RADIUS}
                  fill={
                    activeColorToShow === 1
                      ? 'rgba(20, 19, 18, 0.6)'
                      : 'rgba(255, 253, 248, 0.78)'
                  }
                  stroke="#C23B2B"
                  strokeWidth="2.4"
                />
                <circle
                  cx={toCoord(activePending.x)}
                  cy={toCoord(activePending.y)}
                  r={4.2}
                  fill="#C23B2B"
                />
              </g>
            )}

            {/* Winning Line Connecting Highlight Beam (underneath winning stones' rings) */}
            {winningLine && winningLine.length >= 5 && (
              <line
                x1={toCoord(winningLine[0].x)}
                y1={toCoord(winningLine[0].y)}
                x2={toCoord(winningLine[winningLine.length - 1].x)}
                y2={toCoord(winningLine[winningLine.length - 1].y)}
                stroke="#C23B2B"
                strokeWidth="5"
                strokeLinecap="round"
                strokeOpacity="0.65"
              />
            )}

            {/* Placed Stones */}
            {board.map((row, y) =>
              row.map((cell, x) => {
                if (cell === 0) return null;
                const cx = toCoord(x);
                const cy = toCoord(y);
                const key = `${x},${y}`;
                const isLast =
                  lastMove !== null && lastMove.x === x && lastMove.y === y;
                const isWinStone = winningSet.has(key);
                const moveNum = moveIndexMap.get(key);

                return (
                  <g
                    key={`stone-${x}-${y}-${cell}`}
                    className={isLast ? 'animate-stone-drop' : undefined}
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={STONE_RADIUS}
                      fill={cell === 1 ? 'url(#stone-black)' : 'url(#stone-white)'}
                      stroke={cell === 1 ? '#070707' : '#B8B0A0'}
                      strokeWidth="0.7"
                      filter="url(#stone-shadow)"
                    />

                    {/* Subtle specular accent on black stone */}
                    {cell === 1 && (
                      <ellipse
                        cx={cx - STONE_RADIUS * 0.28}
                        cy={cy - STONE_RADIUS * 0.3}
                        rx={STONE_RADIUS * 0.22}
                        ry={STONE_RADIUS * 0.13}
                        fill="#FFFFFF"
                        fillOpacity="0.14"
                        transform={`rotate(-32 ${cx - STONE_RADIUS * 0.28} ${cy - STONE_RADIUS * 0.3})`}
                      />
                    )}

                    {/* Winning stone halo ring */}
                    {isWinStone && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={STONE_RADIUS + 2.5}
                        fill="none"
                        stroke="#C23B2B"
                        strokeWidth="2.6"
                        className="animate-win-ring"
                      />
                    )}

                    {/* Move number OR clean last-move vermilion marker */}
                    {showMoveNumbers && moveNum !== undefined ? (
                      <text
                        x={cx}
                        y={cy + 0.5}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize={moveNum >= 100 ? '11.5' : '13'}
                        fontWeight="600"
                        fontFamily="JetBrains Mono, monospace"
                        fill={
                          isLast
                            ? '#EF4444'
                            : cell === 1
                            ? '#F5F4F0'
                            : '#1C1917'
                        }
                      >
                        {moveNum}
                      </text>
                    ) : (
                      isLast && (
                        <g pointerEvents="none">
                          <circle
                            cx={cx}
                            cy={cy}
                            r={4.2}
                            fill="#C23B2B"
                          />
                          <circle
                            cx={cx}
                            cy={cy}
                            r={7.5}
                            fill="none"
                            stroke="#C23B2B"
                            strokeWidth="1.5"
                            strokeOpacity="0.72"
                          />
                        </g>
                      )
                    )}
                  </g>
                );
              })
            )}
          </svg>

          {/* Subtle floating tooltip for Renju forbidden intersection */}
          {hoveredForbiddenReason && hoverPoint && !isReviewMode && (
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-md bg-[#1A1917]/90 text-[#F5F4F0] text-xs font-medium shadow-md whitespace-nowrap">
              {formatCoordinate(hoverPoint.x, hoverPoint.y)} · 黑方
              {getForbiddenLabel(hoveredForbiddenReason)}（不可落子）
            </div>
          )}

          {/* Mobile / Two-Step Confirm Floating Action Bar */}
          {activePending && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#1A1917]/92 text-[#F5F4F0] shadow-lg backdrop-blur-sm">
              <span className="text-xs font-mono-tabular">
                {formatCoordinate(activePending.x, activePending.y)}
              </span>
              <button
                type="button"
                onClick={() => {
                  onPlaceStone(activePending.x, activePending.y);
                  setPendingPoint(null);
                }}
                className="px-3 py-1 text-xs font-medium rounded bg-[#C23B2B] hover:bg-[#A83123] text-white transition-colors whitespace-nowrap shrink-0"
              >
                确认落子
              </button>
              <button
                type="button"
                onClick={() => setPendingPoint(null)}
                className="px-2 py-1 text-xs text-stone-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                取消
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
