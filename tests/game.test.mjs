import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BOARD_SIZE,
  TOTAL_CELLS,
  TRAY_SIZE,
  PIECES,
  createBoard,
  cellIndex,
  canPlace,
  placePiece,
  findFullLines,
  countLines,
  clearLines,
  collectLineCells,
  scoreForMove,
  pickTray,
  placementsFor,
  pieceFits,
  hasAnyMove,
  consumePiece,
  filledCount,
  isBoardEmpty,
  shapeKey,
} from '../public/src/game.js';

/** Deterministic RNG so tray tests never flake. */
function seededRng(seed = 1) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

function piece(name, cells) {
  const found = PIECES.find((p) => p.name === name && shapeKey(p.cells) === shapeKey(cells));
  assert.ok(found, `expected piece ${name} ${shapeKey(cells)} to exist`);
  return found;
}

/** Board where every cell of the given row is filled except `exceptCols`. */
function boardWithRow(row, exceptCols = []) {
  const board = createBoard();
  for (let c = 0; c < BOARD_SIZE; c += 1) {
    if (!exceptCols.includes(c)) board[cellIndex(row, c)] = 2;
  }
  return board;
}

/* --------------------------- catalogue --------------------------- */

test('piece catalogue covers every requested shape family', () => {
  const names = new Set(PIECES.map((p) => p.name));
  for (const expected of [
    'single',
    'domino',
    'line3',
    'line4',
    'line5',
    'smallL',
    'bigL',
    'largeL',
    'T4',
    'T5',
    'square2',
    'square3',
    'Z4',
    'S4',
    'plus5',
    'U5',
  ]) {
    assert.ok(names.has(expected), `missing shape family: ${expected}`);
  }
  assert.ok(PIECES.length >= 40, `expected a large catalogue, got ${PIECES.length}`);
});

test('catalogue entries are valid, unique and have generated rotations', () => {
  const keys = new Set();
  for (const p of PIECES) {
    assert.ok(p.cells.length > 0, `${p.id} has no cells`);
    assert.ok(p.cells.length <= 9, `${p.id} is unreasonably large`);
    assert.ok(p.weight > 0);
    assert.ok(p.color >= 0 && p.color < 8);
    const key = shapeKey(p.cells);
    assert.ok(!keys.has(key), `duplicate shape ${key}`);
    keys.add(key);
    // bounding box matches declared dimensions
    assert.equal(Math.max(...p.cells.map((c) => c[0])) + 1, p.rows, `${p.id} rows`);
    assert.equal(Math.max(...p.cells.map((c) => c[1])) + 1, p.cols, `${p.id} cols`);
    // normalized: touches top row and left column
    assert.ok(p.cells.some((c) => c[0] === 0));
    assert.ok(p.cells.some((c) => c[1] === 0));
  }
});

test('straight shapes exist in both orientations, squares only once', () => {
  const line4 = PIECES.filter((p) => p.name === 'line4');
  assert.equal(line4.length, 2, 'line4 should have horizontal + vertical rotations');
  const square = PIECES.filter((p) => p.name === 'square3');
  assert.equal(square.length, 1, 'square3 rotations collapse to a single shape');
  const single = PIECES.filter((p) => p.name === 'single');
  assert.equal(single.length, 1);
  assert.equal(single[0].cells.length, 1);
});

/* ----------------------------- tray ------------------------------ */

test('pickTray always returns a full tray of distinct pieces', () => {
  const rng = seededRng(42);
  for (let i = 0; i < 200; i += 1) {
    const tray = pickTray(rng);
    assert.equal(tray.length, TRAY_SIZE);
    const ids = new Set(tray.map((p) => p.id));
    assert.equal(ids.size, TRAY_SIZE, 'tray must not repeat a piece');
    for (const pieceItem of tray) {
      assert.ok(PIECES.includes(pieceItem), 'tray pieces must come from the catalogue');
    }
  }
});

test('consumePiece only removes the used slot', () => {
  const tray = pickTray(seededRng(7));
  const next = consumePiece(tray, 1);
  assert.equal(next[0], tray[0]);
  assert.equal(next[1], null);
  assert.equal(next[2], tray[2]);
  assert.equal(tray[1], tray[1], 'input tray must not be mutated');
});

/* --------------------------- placement --------------------------- */

test('createBoard starts empty with 100 cells', () => {
  const board = createBoard();
  assert.equal(board.length, TOTAL_CELLS);
  assert.equal(TOTAL_CELLS, 100);
  assert.ok(isBoardEmpty(board));
  assert.equal(filledCount(board), 0);
});

test('canPlace rejects out of bounds and overlapping cells', () => {
  const board = createBoard();
  const line5 = piece('line5', [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]]);
  assert.ok(canPlace(board, line5, 0, 0));
  assert.ok(canPlace(board, line5, 9, 5));
  assert.ok(!canPlace(board, line5, 9, 6), 'must not overflow the right edge');
  assert.ok(!canPlace(board, line5, -1, 0), 'negative rows are invalid');
  assert.ok(!canPlace(board, line5, 0, -1), 'negative cols are invalid');

  const occupied = placePiece(board, piece('single', [[0, 0]]), 4, 4);
  assert.ok(!canPlace(occupied, line5, 4, 2), 'piece would overlap an occupied cell');
  assert.ok(canPlace(occupied, line5, 5, 0));
});

test('placePiece returns a new board and leaves the input untouched', () => {
  const board = createBoard();
  const square = piece('square2', [[0, 0], [0, 1], [1, 0], [1, 1]]);
  const next = placePiece(board, square, 3, 3);
  assert.notEqual(next, board);
  assert.ok(isBoardEmpty(board), 'original board stays empty');
  assert.equal(filledCount(next), 4);
  assert.equal(next[cellIndex(3, 3)], square.color + 1);
  assert.equal(next[cellIndex(4, 4)], square.color + 1);
});

test('placementsFor counts every legal landing spot', () => {
  const board = createBoard();
  const line5 = piece('line5', [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]]);
  assert.equal(placementsFor(board, line5).length, 10 * 6);
  const square3 = piece('square3', [
    [0, 0], [0, 1], [0, 2],
    [1, 0], [1, 1], [1, 2],
    [2, 0], [2, 1], [2, 2],
  ]);
  assert.equal(placementsFor(board, square3).length, 8 * 8);
});

/* ------------------------ line clearing -------------------------- */

test('completing a row reports that row and clearing empties it', () => {
  const board = boardWithRow(0, [5, 6, 7, 8, 9]);
  const line5 = piece('line5', [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]]);
  assert.ok(canPlace(board, line5, 0, 5));
  const placed = placePiece(board, line5, 0, 5);
  const lines = findFullLines(placed);
  assert.deepEqual(lines.rows, [0]);
  assert.deepEqual(lines.cols, []);
  assert.equal(countLines(lines), 1);

  const cleared = clearLines(placed, lines);
  assert.ok(isBoardEmpty(cleared));
});

test('completing a column is detected and cleared', () => {
  const board = createBoard();
  for (let r = 0; r < 9; r += 1) board[cellIndex(r, 4)] = 3;
  const single = piece('single', [[0, 0]]);
  assert.ok(canPlace(board, single, 9, 4));
  const placed = placePiece(board, single, 9, 4);
  const lines = findFullLines(placed);
  assert.deepEqual(lines.cols, [4]);
  assert.deepEqual(lines.rows, []);
  assert.ok(isBoardEmpty(clearLines(placed, lines)));
});

test('crossing row and column clear together without double clearing', () => {
  const board = createBoard();
  for (let c = 0; c < BOARD_SIZE; c += 1) {
    if (c !== 4) board[cellIndex(4, c)] = 2;
  }
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    if (r !== 4) board[cellIndex(r, 4)] = 2;
  }
  const single = piece('single', [[0, 0]]);
  const placed = placePiece(board, single, 4, 4);
  const lines = findFullLines(placed);
  assert.deepEqual(lines.rows, [4]);
  assert.deepEqual(lines.cols, [4]);
  assert.equal(countLines(lines), 2);
  assert.equal(collectLineCells(lines).length, BOARD_SIZE * 2 - 1, 'shared cell counted once');
  const cleared = clearLines(placed, lines);
  assert.ok(isBoardEmpty(cleared));
});

test('clearing leaves unrelated blocks in place', () => {
  const board = boardWithRow(0, [0, 1, 2, 3, 4]);
  board[cellIndex(5, 5)] = 7;
  const line5 = piece('line5', [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]]);
  const placed = placePiece(board, line5, 0, 0);
  const cleared = clearLines(placed, findFullLines(placed));
  assert.equal(filledCount(cleared), 1, 'only the untouched block survives');
  assert.equal(cleared[cellIndex(5, 5)], 7);
});

/* ---------------------------- scoring ---------------------------- */

test('scoring rewards placed squares and multi-line clears', () => {
  assert.equal(scoreForMove(1, 0), 1);
  assert.equal(scoreForMove(5, 0), 5);
  assert.equal(scoreForMove(5, 1), 15);
  assert.equal(scoreForMove(4, 2), 44);
  assert.equal(scoreForMove(9, 3), 99);
  assert.equal(scoreForMove(1, 4), 161);
  // bonuses must grow faster than linearly
  assert.ok(scoreForMove(1, 2) - scoreForMove(1, 1) > scoreForMove(1, 1) - scoreForMove(1, 0));
  assert.ok(scoreForMove(1, 3) - scoreForMove(1, 2) > scoreForMove(1, 2) - scoreForMove(1, 1));
});

/* --------------------------- game over --------------------------- */

test('a piece cannot fit into a full board', () => {
  const full = createBoard().fill(1);
  const single = piece('single', [[0, 0]]);
  assert.ok(!pieceFits(full, single));
  assert.equal(placementsFor(full, single).length, 0);
  assert.ok(!hasAnyMove(full, [single, single, single]));
});

test('hasAnyMove is false only when every tray piece is stuck', () => {
  const board = createBoard();
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      if (r % 2 === 0 || c % 2 === 0) board[cellIndex(r, c)] = 4;
    }
  }
  // only isolated single cells at odd/odd coordinates remain
  const single = piece('single', [[0, 0]]);
  const domino = piece('domino', [[0, 0], [0, 1]]);
  const square2 = piece('square2', [[0, 0], [0, 1], [1, 0], [1, 1]]);

  assert.ok(pieceFits(board, single), 'a single square still fits an isolated cell');
  for (const big of [domino, square2]) {
    assert.equal(placementsFor(board, big).length, 0, `${big.name} must not fit`);
    assert.ok(!hasAnyMove(board, [big, big, big, big]), 'no move left when only big pieces remain');
  }
  assert.ok(hasAnyMove(board, [domino, single]), 'one playable piece keeps the game alive');
  assert.equal(hasAnyMove(board, [domino, square2]), false, 'game over once nothing fits');
});

test('placements never wrap around board rows', () => {
  const board = createBoard();
  const domino = piece('domino', [[0, 0], [0, 1]]);
  const spots = placementsFor(board, domino);
  assert.equal(spots.length, BOARD_SIZE * (BOARD_SIZE - 1), 'no wrapped landing spots');
  assert.equal(canPlace(board, domino, 0, BOARD_SIZE - 1), false, 'must not wrap onto the next row');
  for (const { row, col } of spots) {
    assert.ok(row >= 0 && row < BOARD_SIZE);
    assert.ok(col >= 0 && col <= BOARD_SIZE - domino.cols);
    const placed = placePiece(board, domino, row, col);
    assert.equal(filledCount(placed), 2);
  }
});

test('a sequence of moves reaches a consistent state', () => {
  let current = createBoard();
  const single = piece('single', [[0, 0]]);

  // rows 0-2 are filled except column 0: no full line yet
  for (let r = 0; r < 3; r += 1) {
    for (let c = 1; c < BOARD_SIZE; c += 1) current[cellIndex(r, c)] = 5;
  }
  assert.equal(filledCount(current), 27);
  assert.equal(findFullLines(current).rows.length, 0);

  // a vertical 3-piece in column 0 closes rows 0, 1 and 2 at once
  const line3v = piece('line3', [[0, 0], [1, 0], [2, 0]]);
  assert.ok(canPlace(current, line3v, 0, 0));
  current = placePiece(current, line3v, 0, 0);
  const lines = findFullLines(current);
  assert.equal(lines.rows.length, 3);
  const tripleClear = scoreForMove(3, countLines(lines));
  assert.equal(tripleClear, 93, '3 squares + 3 lines + combo bonus');
  current = clearLines(current, lines);
  assert.ok(isBoardEmpty(current));
  assert.ok(canPlace(current, single, 0, 0));
  assert.equal(cellIndex(9, 9), TOTAL_CELLS - 1);
});
