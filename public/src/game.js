/**
 * Pure Block Blast game logic — no DOM, no globals.
 * Every function is deterministic except pickTray (which accepts an RNG).
 */

export const BOARD_SIZE = 10;
export const TOTAL_CELLS = BOARD_SIZE * BOARD_SIZE;
export const COLOR_COUNT = 8;
export const TRAY_SIZE = 3;

/**
 * Base shapes. Rotations are generated automatically, so each entry only needs
 * one orientation. `weight` controls how often a shape family shows up.
 */
const BASE_SHAPES = [
  { name: 'single', cells: [[0, 0]], color: 0, weight: 9 },
  { name: 'domino', cells: [[0, 0], [0, 1]], color: 1, weight: 8 },
  { name: 'line3', cells: [[0, 0], [0, 1], [0, 2]], color: 2, weight: 7 },
  { name: 'line4', cells: [[0, 0], [0, 1], [0, 2], [0, 3]], color: 3, weight: 5 },
  { name: 'line5', cells: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]], color: 4, weight: 4 },
  { name: 'square2', cells: [[0, 0], [0, 1], [1, 0], [1, 1]], color: 5, weight: 5 },
  { name: 'square3', cells: [
    [0, 0], [0, 1], [0, 2],
    [1, 0], [1, 1], [1, 2],
    [2, 0], [2, 1], [2, 2],
  ], color: 1, weight: 1 },
  { name: 'smallL', cells: [[0, 0], [1, 0], [1, 1]], color: 6, weight: 8 },
  { name: 'bigL', cells: [[0, 0], [1, 0], [2, 0], [2, 1]], color: 7, weight: 6 },
  { name: 'largeL', cells: [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]], color: 0, weight: 3 },
  { name: 'T4', cells: [[0, 0], [0, 1], [0, 2], [1, 1]], color: 1, weight: 5 },
  { name: 'T5', cells: [[0, 0], [0, 1], [0, 2], [1, 1], [2, 1]], color: 5, weight: 3 },
  { name: 'Z4', cells: [[0, 0], [0, 1], [1, 1], [1, 2]], color: 3, weight: 4 },
  { name: 'S4', cells: [[0, 1], [0, 2], [1, 0], [1, 1]], color: 6, weight: 4 },
  { name: 'rect2x3', cells: [
    [0, 0], [0, 1], [0, 2],
    [1, 0], [1, 1], [1, 2],
  ], color: 2, weight: 2 },
  { name: 'plus5', cells: [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]], color: 4, weight: 2 },
  { name: 'U5', cells: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2]], color: 7, weight: 2 },
  { name: 'stair4', cells: [[0, 0], [1, 0], [1, 1], [2, 1]], color: 5, weight: 3 },
];

/** Shift a shape so its bounding box starts at (0,0), sorted row-major. */
function normalize(cells) {
  const minRow = Math.min(...cells.map((c) => c[0]));
  const minCol = Math.min(...cells.map((c) => c[1]));
  return cells
    .map(([r, c]) => [r - minRow, c - minCol])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/** Rotate 90° clockwise inside the shape's bounding box. */
function rotateCW(cells) {
  const maxRow = Math.max(...cells.map((c) => c[0]));
  return normalize(cells.map(([r, c]) => [c, maxRow - r]));
}

export function shapeKey(cells) {
  return cells.map(([r, c]) => `${r},${c}`).join('|');
}

function bounds(cells) {
  return {
    rows: Math.max(...cells.map((c) => c[0])) + 1,
    cols: Math.max(...cells.map((c) => c[1])) + 1,
  };
}

/** Build the catalogue of every unique piece (base shape × unique rotation). */
export function buildPieces(bases = BASE_SHAPES) {
  const seen = new Set();
  const pieces = [];
  for (const base of bases) {
    let cells = normalize(base.cells);
    for (let rot = 0; rot < 4; rot += 1) {
      const key = shapeKey(cells);
      if (!seen.has(key)) {
        seen.add(key);
        const { rows, cols } = bounds(cells);
        pieces.push({
          id: `${base.name}:${rot}`,
          name: base.name,
          cells,
          rows,
          cols,
          color: ((base.color % COLOR_COUNT) + COLOR_COUNT) % COLOR_COUNT,
          weight: base.weight ?? 1,
        });
      }
      cells = rotateCW(cells);
    }
  }
  return pieces;
}

export const PIECES = buildPieces();

function weightedPick(pool, rng) {
  const total = pool.reduce((sum, p) => sum + p.weight, 0);
  if (total <= 0) return pool[Math.floor(rng() * pool.length) % pool.length];
  let ticket = rng() * total;
  for (const piece of pool) {
    ticket -= piece.weight;
    if (ticket <= 0) return piece;
  }
  return pool[pool.length - 1];
}

/**
 * Draw a tray of distinct pieces. Tries to avoid two pieces of the same family
 * when possible so the tray always looks varied.
 */
export function pickTray(rng = Math.random, count = TRAY_SIZE) {
  const tray = [];
  while (tray.length < count) {
    const uniquePool = PIECES.filter(
      (p) => !tray.some((t) => t.id === p.id) && !tray.some((t) => t.name === p.name),
    );
    const pool = uniquePool.length
      ? uniquePool
      : PIECES.filter((p) => !tray.some((t) => t.id === p.id));
    tray.push(weightedPick(pool, rng));
  }
  return tray;
}

/* ------------------------------ board ------------------------------ */

export function createBoard() {
  return new Array(TOTAL_CELLS).fill(0);
}

export const cellIndex = (row, col) => row * BOARD_SIZE + col;

export function boardValue(piece) {
  return piece.color + 1;
}

export function canPlace(board, piece, row, col) {
  for (const [dr, dc] of piece.cells) {
    const r = row + dr;
    const c = col + dc;
    if (r < 0 || c < 0 || r >= BOARD_SIZE || c >= BOARD_SIZE) return false;
    if (board[cellIndex(r, c)] !== 0) return false;
  }
  return true;
}

/** Returns a new board with the piece written into it (input is untouched). */
export function placePiece(board, piece, row, col) {
  const next = board.slice();
  const value = boardValue(piece);
  for (const [dr, dc] of piece.cells) {
    next[cellIndex(row + dr, col + dc)] = value;
  }
  return next;
}

/** Find every row and column that is completely filled. */
export function findFullLines(board) {
  const rows = [];
  const cols = [];
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    let full = true;
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      if (board[cellIndex(r, c)] === 0) {
        full = false;
        break;
      }
    }
    if (full) rows.push(r);
  }
  for (let c = 0; c < BOARD_SIZE; c += 1) {
    let full = true;
    for (let r = 0; r < BOARD_SIZE; r += 1) {
      if (board[cellIndex(r, c)] === 0) {
        full = false;
        break;
      }
    }
    if (full) cols.push(c);
  }
  return { rows, cols };
}

export function countLines(lines) {
  return lines.rows.length + lines.cols.length;
}

/** Cell indices belonging to the given rows/columns (deduplicated). */
export function collectLineCells(lines) {
  const set = new Set();
  for (const r of lines.rows) {
    for (let c = 0; c < BOARD_SIZE; c += 1) set.add(cellIndex(r, c));
  }
  for (const c of lines.cols) {
    for (let r = 0; r < BOARD_SIZE; r += 1) set.add(cellIndex(r, c));
  }
  return [...set];
}

/** Returns a new board with the given lines emptied. */
export function clearLines(board, lines) {
  const next = board.slice();
  for (const index of collectLineCells(lines)) next[index] = 0;
  return next;
}

/**
 * Scoring: 1 point per placed cell, plus a line bonus that grows super-linearly
 * for multi-line clears (1→10, 2→40, 3→90, 4→160).
 */
export function scoreForMove(cellsPlaced, linesCleared) {
  return cellsPlaced + 10 * linesCleared * linesCleared;
}

/** Every position where `piece` fits on `board`. */
export function placementsFor(board, piece, limit = Infinity) {
  const out = [];
  const maxRow = BOARD_SIZE - piece.rows;
  const maxCol = BOARD_SIZE - piece.cols;
  for (let r = 0; r <= maxRow; r += 1) {
    for (let c = 0; c <= maxCol; c += 1) {
      if (canPlace(board, piece, r, c)) {
        out.push({ row: r, col: c });
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}

export function pieceFits(board, piece) {
  return placementsFor(board, piece, 1).length > 0;
}

/** True while at least one piece in the tray can still be placed. */
export function hasAnyMove(board, tray) {
  return tray.some((piece) => piece && pieceFits(board, piece));
}

/** True when the board is completely empty. */
export function isBoardEmpty(board) {
  return board.every((v) => v === 0);
}

/** Count of occupied cells (useful for tests and UI hints). */
export function filledCount(board) {
  return board.reduce((n, v) => (v ? n + 1 : n), 0);
}

/** Remove one entry from the tray, returning a new array. */
export function consumePiece(tray, trayIndex) {
  return tray.map((piece, i) => (i === trayIndex ? null : piece));
}
