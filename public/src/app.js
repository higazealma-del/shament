/**
 * Block Blast — UI layer.
 * Owns the DOM, pointer/keyboard input, animations and persistence.
 * All rules live in ./game.js so they can be unit tested without a browser.
 */

import {
  BOARD_SIZE,
  TOTAL_CELLS,
  TRAY_SIZE,
  createBoard,
  pickTray,
  canPlace,
  placePiece,
  findFullLines,
  countLines,
  clearLines,
  collectLineCells,
  scoreForMove,
  pieceFits,
  placementsFor,
  consumePiece,
  cellIndex,
} from './game.js';
import { createSound } from './sound.js';

const $ = (id) => document.getElementById(id);

const STORAGE_KEYS = {
  stats: 'blockblast.stats.v1',
  settings: 'blockblast.settings.v1',
};

const DEFAULT_STATS = { gamesPlayed: 0, bestScore: 0, totalLines: 0, bestMove: 0 };
const DEFAULT_SETTINGS = { sound: true, haptics: true, reducedAnim: false };

/** Mirrors the --c2 values in styles.css (used for previews and particles). */
const PALETTE = [
  '#ff2d55',
  '#ff8a00',
  '#ffc300',
  '#16a34a',
  '#0ea5e9',
  '#7c3aed',
  '#ec4899',
  '#0d9488',
];

const el = {
  board: $('board'),
  effects: $('effects'),
  tray: $('tray'),
  score: $('score'),
  best: $('best'),
  menuBest: $('menu-best'),
  screenMenu: $('screen-menu'),
  screenGame: $('screen-game'),
  soundBtn: $('btn-sound'),
  overlays: {
    pause: $('overlay-pause'),
    gameover: $('overlay-gameover'),
    tutorial: $('overlay-tutorial'),
    stats: $('overlay-stats'),
    settings: $('overlay-settings'),
  },
};

const sound = createSound(true);

const state = {
  board: createBoard(),
  tray: [],
  score: 0,
  best: 0,
  bestAtStart: 0,
  stats: { ...DEFAULT_STATS },
  settings: { ...DEFAULT_SETTINGS },
  playing: false,
  paused: false,
  over: false,
  busy: false,
  keyboard: null,
};

/**
 * Randomness source. `?seed=<int>` makes the tray deterministic, which is what
 * automated browser checks use; normal play uses Math.random.
 */
function makeRng() {
  try {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('seed')) return Math.random;
    let value = (Number(params.get('seed')) || 1) >>> 0;
    return () => {
      value = (value * 1664525 + 1013904223) >>> 0;
      return value / 0x100000000;
    };
  } catch {
    return Math.random;
  }
}

const rng = makeRng();
const cellEls = [];
const previewIndices = [];
let trayNodes = [];
let drag = null;
let scoreFrame = 0;
let toastTimer = 0;

/* ------------------------------------------------------------------ */
/* helpers                                                            */
/* ------------------------------------------------------------------ */

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const reduced = (fast, normal) => (state.settings.reducedAnim ? fast : normal);

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { ...fallback };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...fallback };
    return { ...fallback, ...parsed };
  } catch {
    return { ...fallback };
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage may be unavailable (private mode) — the game still works */
  }
}

function persistStats() {
  state.stats.bestScore = state.best;
  writeJSON(STORAGE_KEYS.stats, state.stats);
}

function persistSettings() {
  writeJSON(STORAGE_KEYS.settings, state.settings);
}

function buzz(ms) {
  if (!state.settings.haptics) return;
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(ms);
    } catch {
      /* ignore */
    }
  }
}

function canInteract() {
  return state.playing && !state.paused && !state.over && !state.busy;
}

function toast(message) {
  const node = $('toast');
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    node.hidden = true;
  }, 1800);
}

/* ------------------------------------------------------------------ */
/* board + tray rendering                                             */
/* ------------------------------------------------------------------ */

function buildBoard() {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < TOTAL_CELLS; i += 1) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.dataset.index = String(i);
    cellEls.push(cell);
    frag.appendChild(cell);
  }
  el.board.appendChild(frag);
}

function renderBoard() {
  previewIndices.length = 0;
  for (let i = 0; i < TOTAL_CELLS; i += 1) {
    const cell = cellEls[i];
    const value = state.board[i];
    cell.className = value ? `cell filled b${value - 1}` : 'cell';
  }
}

function clearPreview() {
  for (const index of previewIndices) {
    cellEls[index].classList.remove('preview', 'blocked');
  }
  previewIndices.length = 0;
}

function showPreview(piece, row, col, valid) {
  clearPreview();
  const color = PALETTE[(piece.color + PALETTE.length) % PALETTE.length];
  for (const [dr, dc] of piece.cells) {
    const r = row + dr;
    const c = col + dc;
    if (r < 0 || c < 0 || r >= BOARD_SIZE || c >= BOARD_SIZE) continue;
    const index = cellIndex(r, c);
    const cell = cellEls[index];
    if (state.board[index] !== 0) {
      cell.classList.add('blocked');
      previewIndices.push(index);
      continue;
    }
    cell.classList.add('preview');
    cell.style.setProperty('--pc', color);
    previewIndices.push(index);
  }
  if (!valid) {
    // keep highlighting in-bounds free cells dimly so the player sees the shape
  }
}

function layoutTray() {
  const width = el.tray.clientWidth || 340;
  const perSlot = (width - 28) / TRAY_SIZE;
  const boardCell = cellEls.length ? cellEls[0].getBoundingClientRect().width : 30;
  const cellSize = clamp(Math.floor(perSlot / 5.3), 8, Math.max(10, Math.round(boardCell * 0.72)));
  const gap = Math.max(2, Math.floor(cellSize * 0.12));
  el.tray.style.setProperty('--tc', `${cellSize}px`);
  el.tray.style.setProperty('--tg', `${gap}px`);
}

function makePieceNode(piece, index) {
  const node = document.createElement('div');
  node.className = `piece b${piece.color}`;
  node.dataset.index = String(index);
  node.style.setProperty('--cols', String(piece.cols));
  node.setAttribute('role', 'button');
  node.tabIndex = 0;
  node.setAttribute('aria-label', `${piece.name} block, ${piece.cells.length} squares`);
  for (const [r, c] of piece.cells) {
    const block = document.createElement('div');
    block.className = 'pc';
    block.style.gridColumn = String(c + 1);
    block.style.gridRow = String(r + 1);
    node.appendChild(block);
  }
  node.addEventListener('pointerdown', onPiecePointerDown);
  node.addEventListener('keydown', onPieceKeyDown);
  return node;
}

function buildTray() {
  el.tray.innerHTML = '';
  trayNodes = [];
  layoutTray();
  state.tray.forEach((piece, index) => {
    const slot = document.createElement('div');
    slot.className = 'tray-slot';
    slot.setAttribute('role', 'listitem');
    if (piece) {
      slot.appendChild(makePieceNode(piece, index));
    } else {
      slot.classList.add('empty');
    }
    el.tray.appendChild(slot);
    trayNodes.push(slot);
  });
}

function removeTrayPiece(index) {
  const slot = trayNodes[index];
  if (!slot) return;
  slot.innerHTML = '';
  slot.classList.add('empty');
}

function refreshTrayStates() {
  state.tray.forEach((piece, index) => {
    const node = trayNodes[index]?.querySelector('.piece');
    if (node) node.classList.toggle('dead', !pieceFits(state.board, piece));
  });
}

function markSelected(index) {
  el.tray.querySelectorAll('.piece').forEach((node) => {
    node.classList.toggle('selected', Number(node.dataset.index) === index);
  });
}

/* ------------------------------------------------------------------ */
/* score + effects                                                    */
/* ------------------------------------------------------------------ */

function animateScore() {
  const from = Number(el.score.textContent) || 0;
  const to = state.score;
  cancelAnimationFrame(scoreFrame);
  const duration = reduced(0, 340);
  if (duration === 0) {
    el.score.textContent = String(to);
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - (1 - t) ** 3;
    el.score.textContent = String(Math.round(from + (to - from) * eased));
    if (t < 1) scoreFrame = requestAnimationFrame(step);
  };
  scoreFrame = requestAnimationFrame(step);
}

function addScore(points) {
  state.score += points;
  if (state.score > state.best) {
    state.best = state.score;
    persistStats();
  }
  el.best.textContent = String(state.best);
  el.menuBest.textContent = String(state.best);
  animateScore();
  el.score.classList.remove('bump');
  void el.score.offsetWidth;
  el.score.classList.add('bump');
}

function trackMove(points) {
  if (points > state.stats.bestMove) {
    state.stats.bestMove = points;
    persistStats();
  }
}

function showFloat(points, { cleared = 0, index = null } = {}) {
  const frameRect = el.effects.getBoundingClientRect();
  const node = document.createElement('div');
  node.className = `float-score${cleared >= 2 ? ' combo' : ''}`;
  let x = frameRect.width / 2;
  let y = frameRect.height / 2;
  if (cleared === 0 && index !== null) {
    const rect = cellEls[index].getBoundingClientRect();
    x = rect.left + rect.width / 2 - frameRect.left;
    y = rect.top + rect.height / 2 - frameRect.top;
  }
  node.style.left = `${x}px`;
  node.style.top = `${y}px`;
  node.textContent = `+${points}`;
  el.effects.appendChild(node);
  setTimeout(() => node.remove(), 1000);
}

function spawnParticles(lines) {
  if (state.settings.reducedAnim) return;
  const frameRect = el.effects.getBoundingClientRect();
  const cells = collectLineCells(lines);
  const budget = Math.min(96, cells.length * 4);
  let emitted = 0;
  for (const index of cells) {
    const rect = cellEls[index].getBoundingClientRect();
    const cx = rect.left + rect.width / 2 - frameRect.left;
    const cy = rect.top + rect.height / 2 - frameRect.top;
    const value = state.board[index];
    const color = PALETTE[((value || 1) - 1) % PALETTE.length];
    for (let k = 0; k < 4 && emitted < budget; k += 1, emitted += 1) {
      const particle = document.createElement('div');
      particle.className = 'particle';
      const angle = Math.random() * Math.PI * 2;
      const distance = 22 + Math.random() * 76;
      particle.style.left = `${cx}px`;
      particle.style.top = `${cy}px`;
      particle.style.setProperty('--dx', `${Math.round(Math.cos(angle) * distance)}px`);
      particle.style.setProperty('--dy', `${Math.round(Math.sin(angle) * distance)}px`);
      particle.style.setProperty('--pc', color);
      particle.style.setProperty('--dur', `${(0.5 + Math.random() * 0.4).toFixed(2)}s`);
      particle.style.setProperty('--rot', `${Math.round(Math.random() * 360)}deg`);
      particle.style.setProperty('--ps', `${Math.round(4 + Math.random() * 6)}px`);
      el.effects.appendChild(particle);
      setTimeout(() => particle.remove(), 1000);
    }
  }
}

/* ------------------------------------------------------------------ */
/* game flow                                                          */
/* ------------------------------------------------------------------ */

function newGame() {
  cancelDrag();
  state.board = createBoard();
  state.tray = pickTray(rng);
  state.score = 0;
  state.over = false;
  state.paused = false;
  state.busy = false;
  state.keyboard = null;
  state.bestAtStart = state.best;
  state.playing = true;

  closeAllOverlays();
  showScreen('game');
  el.score.textContent = '0';
  el.score.classList.remove('bump');
  el.best.textContent = String(state.best);
  renderBoard();
  buildTray();
  refreshTrayStates();
  requestAnimationFrame(layoutTray);
}

async function applyMove(piece, row, col, trayIndex) {
  if (!canInteract()) return;
  state.busy = true;
  state.keyboard = null;
  clearPreview();
  markSelected(-1);

  const placedCells = piece.cells.map(([dr, dc]) => cellIndex(row + dr, col + dc));
  const withPiece = placePiece(state.board, piece, row, col);
  const lines = findFullLines(withPiece);
  const cleared = countLines(lines);
  const points = scoreForMove(placedCells.length, cleared);

  state.board = withPiece;
  state.tray = consumePiece(state.tray, trayIndex);
  removeTrayPiece(trayIndex);
  renderBoard();
  placedCells.forEach((index) => cellEls[index].classList.add('pop'));

  sound.play('place');
  buzz(10);
  addScore(points);
  trackMove(points);

  if (cleared > 0) {
    await sleep(reduced(60, 150));
    collectLineCells(lines).forEach((index) => cellEls[index].classList.add('clearing'));
    spawnParticles(lines);
    sound.play(cleared >= 2 ? 'bonus' : 'clear', cleared);
    buzz(cleared >= 2 ? 35 : 18);
    showFloat(points, { cleared });
    await sleep(reduced(90, 320));
    state.board = clearLines(state.board, lines);
    state.stats.totalLines += cleared;
    persistStats();
    renderBoard();
  } else {
    showFloat(points, { index: placedCells[0] });
  }

  if (state.tray.every((entry) => entry === null)) {
    state.tray = pickTray(rng);
    buildTray();
    sound.play('refill');
  }
  refreshTrayStates();

  state.busy = false;
  checkGameOver();
}

function checkGameOver() {
  if (state.over || !state.playing) return;
  const stillPlayable = state.tray.some((piece) => piece && pieceFits(state.board, piece));
  if (!stillPlayable) endGame();
}

function endGame() {
  if (state.over) return;
  state.over = true;
  state.playing = false;
  state.busy = false;
  state.keyboard = null;
  cancelDrag();
  clearPreview();

  state.stats.gamesPlayed += 1;
  state.best = Math.max(state.best, state.score);
  persistStats();

  sound.play('gameover');
  buzz(120);

  $('final-score').textContent = String(state.score);
  $('final-best').textContent = String(state.best);
  $('new-record').hidden = !(state.score > state.bestAtStart && state.score > 0);
  openOverlay('gameover');
}

/* ------------------------------------------------------------------ */
/* drag & drop                                                        */
/* ------------------------------------------------------------------ */

function boardMetrics() {
  const first = cellEls[0].getBoundingClientRect();
  const rowEnd = cellEls[BOARD_SIZE - 1].getBoundingClientRect();
  const second = cellEls[1].getBoundingClientRect();
  const gap = Math.max(0, second.left - first.right);
  const pitch = (rowEnd.right - first.left + gap) / BOARD_SIZE;
  return { x0: first.left, y0: first.top, size: first.width, gap, pitch };
}

function onPiecePointerDown(event) {
  if (!canInteract()) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  const node = event.currentTarget;
  const trayIndex = Number(node.dataset.index);
  const piece = state.tray[trayIndex];
  if (!piece) return;
  event.preventDefault();
  sound.unlock();
  sound.play('select');
  startDrag(piece, trayIndex, node, event);
}

function startDrag(piece, trayIndex, node, event) {
  const metrics = boardMetrics();
  if (!metrics.size) return;
  const rect = node.getBoundingClientRect();
  const width = piece.cols * metrics.size + (piece.cols - 1) * metrics.gap;
  const height = piece.rows * metrics.size + (piece.rows - 1) * metrics.gap;

  const fx = clamp((event.clientX - rect.left) / Math.max(1, rect.width), 0.05, 0.95);
  const fy = clamp((event.clientY - rect.top) / Math.max(1, rect.height), 0.05, 0.95);
  const lift = Math.min(metrics.size * 1.15, 46);

  const ghost = document.createElement('div');
  ghost.className = `ghost b${piece.color}`;
  for (const [r, c] of piece.cells) {
    const gcell = document.createElement('div');
    gcell.className = 'gcell';
    gcell.style.width = `${metrics.size}px`;
    gcell.style.height = `${metrics.size}px`;
    gcell.style.left = `${c * metrics.pitch}px`;
    gcell.style.top = `${r * metrics.pitch}px`;
    ghost.appendChild(gcell);
  }
  document.body.appendChild(ghost);

  drag = {
    piece,
    trayIndex,
    node,
    ghost,
    metrics,
    pointerId: event.pointerId,
    fx,
    fy,
    width,
    height,
    lift,
    left: event.clientX - fx * width,
    top: event.clientY - fy * height - lift,
    row: 0,
    col: 0,
    valid: false,
  };

  node.classList.add('dragging');
  markSelected(-1);
  document.body.classList.add('dragging');
  window.addEventListener('pointermove', onDragMove, { passive: false });
  window.addEventListener('pointerup', onDragEnd);
  window.addEventListener('pointercancel', onDragCancel);
  updateDragPosition(event.clientX, event.clientY);
}

function updateDragPosition(clientX, clientY) {
  const d = drag;
  if (!d) return;
  d.left = clientX - d.fx * d.width;
  d.top = clientY - d.fy * d.height - d.lift;
  d.ghost.style.transform = `translate3d(${Math.round(d.left)}px, ${Math.round(d.top)}px, 0)`;

  const row = Math.round((d.top - d.metrics.y0) / d.metrics.pitch);
  const col = Math.round((d.left - d.metrics.x0) / d.metrics.pitch);
  d.row = row;
  d.col = col;
  d.valid = canPlace(state.board, d.piece, row, col);
  d.ghost.classList.toggle('bad', !d.valid);
  showPreview(d.piece, row, col, d.valid);
}

function onDragMove(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  event.preventDefault();
  updateDragPosition(event.clientX, event.clientY);
}

function detachDragListeners() {
  window.removeEventListener('pointermove', onDragMove);
  window.removeEventListener('pointerup', onDragEnd);
  window.removeEventListener('pointercancel', onDragCancel);
}

function finishDrag({ commit }) {
  if (!drag) return;
  const d = drag;
  detachDragListeners();
  document.body.classList.remove('dragging');
  d.node.classList.remove('dragging');
  clearPreview();

  const canCommit = commit && canPlace(state.board, d.piece, d.row, d.col);
  if (canCommit) {
    d.ghost.remove();
    drag = null;
    sound.unlock();
    applyMove(d.piece, d.row, d.col, d.trayIndex);
    return;
  }

  d.ghost.classList.add('reject');
  setTimeout(() => d.ghost.remove(), 220);
  drag = null;
  if (commit) sound.play('invalid');
}

function onDragEnd(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  finishDrag({ commit: true });
}

function onDragCancel(event) {
  if (!drag || (event && event.pointerId !== drag.pointerId)) return;
  finishDrag({ commit: false });
}

function cancelDrag() {
  if (!drag) return;
  const d = drag;
  detachDragListeners();
  document.body.classList.remove('dragging');
  d.node.classList.remove('dragging');
  d.ghost.remove();
  drag = null;
  clearPreview();
}

/* ------------------------------------------------------------------ */
/* keyboard play                                                      */
/* ------------------------------------------------------------------ */

function onPieceKeyDown(event) {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  if (!canInteract()) return;
  event.preventDefault();
  selectForKeyboard(Number(event.currentTarget.dataset.index));
}

function selectForKeyboard(index) {
  const piece = state.tray[index];
  if (!piece) return;
  const spots = placementsFor(state.board, piece);
  const spot = spots.length ? spots[Math.floor(spots.length / 2)] : { row: 0, col: 0 };
  state.keyboard = {
    trayIndex: index,
    row: clamp(spot.row, 0, BOARD_SIZE - piece.rows),
    col: clamp(spot.col, 0, BOARD_SIZE - piece.cols),
  };
  markSelected(index);
  const valid = canPlace(state.board, piece, state.keyboard.row, state.keyboard.col);
  showPreview(piece, state.keyboard.row, state.keyboard.col, valid);
  sound.unlock();
  sound.play('select');
}

function onGlobalKeyDown(event) {
  if (event.key === 'p' || event.key === 'P') {
    if (state.playing && !state.over) {
      event.preventDefault();
      togglePause();
    }
    return;
  }
  if (!canInteract()) return;

  if (event.key >= '1' && event.key <= '3') {
    const index = Number(event.key) - 1;
    if (state.tray[index]) {
      event.preventDefault();
      selectForKeyboard(index);
    }
    return;
  }

  const cursor = state.keyboard;
  if (!cursor) return;
  const piece = state.tray[cursor.trayIndex];
  if (!piece) {
    state.keyboard = null;
    clearPreview();
    return;
  }

  const maxRow = BOARD_SIZE - piece.rows;
  const maxCol = BOARD_SIZE - piece.cols;

  switch (event.key) {
    case 'ArrowUp':
      cursor.row = clamp(cursor.row - 1, 0, maxRow);
      break;
    case 'ArrowDown':
      cursor.row = clamp(cursor.row + 1, 0, maxRow);
      break;
    case 'ArrowLeft':
      cursor.col = clamp(cursor.col - 1, 0, maxCol);
      break;
    case 'ArrowRight':
      cursor.col = clamp(cursor.col + 1, 0, maxCol);
      break;
    case 'Enter':
    case ' ': {
      event.preventDefault();
      if (canPlace(state.board, piece, cursor.row, cursor.col)) {
        const { trayIndex, row, col } = cursor;
        state.keyboard = null;
        applyMove(piece, row, col, trayIndex);
      } else {
        sound.play('invalid');
      }
      return;
    }
    case 'Escape':
      state.keyboard = null;
      clearPreview();
      markSelected(-1);
      return;
    default:
      return;
  }

  event.preventDefault();
  const valid = canPlace(state.board, piece, cursor.row, cursor.col);
  showPreview(piece, cursor.row, cursor.col, valid);
}

/* ------------------------------------------------------------------ */
/* screens + overlays                                                 */
/* ------------------------------------------------------------------ */

function showScreen(name) {
  el.screenMenu.hidden = name !== 'menu';
  el.screenGame.hidden = name !== 'game';
}

function openOverlay(name) {
  const node = el.overlays[name];
  if (node) node.hidden = false;
}

function closeOverlay(name) {
  const node = el.overlays[name];
  if (node) node.hidden = true;
}

function closeAllOverlays() {
  Object.keys(el.overlays).forEach(closeOverlay);
}

function anyOverlayOpen() {
  return Object.values(el.overlays).some((node) => node && !node.hidden);
}

function pauseGame() {
  if (!state.playing || state.over || state.paused) return;
  state.paused = true;
  state.keyboard = null;
  cancelDrag();
  openOverlay('pause');
}

function resumeGame() {
  state.paused = false;
  closeOverlay('pause');
}

function togglePause() {
  if (state.paused) resumeGame();
  else pauseGame();
}

function goMenu() {
  cancelDrag();
  closeAllOverlays();
  state.playing = false;
  state.paused = false;
  state.over = false;
  state.busy = false;
  state.keyboard = null;
  el.menuBest.textContent = String(state.best);
  showScreen('menu');
}

function openStats() {
  $('stat-games').textContent = String(state.stats.gamesPlayed);
  $('stat-best').textContent = String(state.best);
  $('stat-lines').textContent = String(state.stats.totalLines);
  $('stat-move').textContent = String(state.stats.bestMove);
  $('stat-current').textContent = String(state.score);
  openOverlay('stats');
}

/* ------------------------------------------------------------------ */
/* settings                                                           */
/* ------------------------------------------------------------------ */

function setSwitch(node, value) {
  node.setAttribute('aria-checked', String(Boolean(value)));
}

function applySettings() {
  sound.setEnabled(state.settings.sound);
  document.body.classList.toggle('reduced-anim', state.settings.reducedAnim);
  el.soundBtn.classList.toggle('sound-off', !state.settings.sound);
  el.soundBtn.setAttribute('aria-label', state.settings.sound ? 'Mute sound' : 'Enable sound');
  setSwitch($('opt-sound'), state.settings.sound);
  setSwitch($('opt-haptics'), state.settings.haptics);
  setSwitch($('opt-anim'), state.settings.reducedAnim);
}

function toggleSetting(key) {
  state.settings[key] = !state.settings[key];
  persistSettings();
  applySettings();
  if (key === 'sound' && state.settings.sound) {
    sound.unlock();
    sound.play('select');
  }
  if (state.playing && !state.paused && !state.over) closeOverlay('settings');
}

function resetProgress() {
  state.stats = { ...DEFAULT_STATS };
  state.best = 0;
  state.bestAtStart = 0;
  persistStats();
  el.best.textContent = '0';
  el.menuBest.textContent = '0';
  if (state.playing) {
    state.score = 0;
    el.score.textContent = '0';
  }
  openStats();
  toast('Statistics and best score reset');
}

/* ------------------------------------------------------------------ */
/* events + init                                                      */
/* ------------------------------------------------------------------ */

function onResize() {
  cancelDrag();
  layoutTray();
}

function bindEvents() {
  $('btn-play').addEventListener('click', () => {
    sound.unlock();
    sound.play('select');
    newGame();
  });
  $('btn-tutorial').addEventListener('click', () => openOverlay('tutorial'));
  $('btn-stats').addEventListener('click', openStats);
  $('btn-settings').addEventListener('click', () => openOverlay('settings'));

  $('btn-tutorial-close').addEventListener('click', () => closeOverlay('tutorial'));
  $('btn-stats-close').addEventListener('click', () => closeOverlay('stats'));
  $('btn-settings-close').addEventListener('click', () => closeOverlay('settings'));

  $('btn-pause').addEventListener('click', pauseGame);
  $('btn-restart').addEventListener('click', () => newGame());
  $('btn-sound').addEventListener('click', () => toggleSetting('sound'));

  $('btn-resume').addEventListener('click', resumeGame);
  $('btn-pause-restart').addEventListener('click', () => newGame());
  $('btn-pause-menu').addEventListener('click', goMenu);

  $('btn-again').addEventListener('click', () => newGame());
  $('btn-gameover-menu').addEventListener('click', goMenu);

  $('opt-sound').addEventListener('click', () => toggleSetting('sound'));
  $('opt-haptics').addEventListener('click', () => toggleSetting('haptics'));
  $('opt-anim').addEventListener('click', () => toggleSetting('reducedAnim'));
  $('btn-reset').addEventListener('click', resetProgress);

  // backdrop click closes the informational sheets only
  ['tutorial', 'stats', 'settings'].forEach((name) => {
    el.overlays[name].addEventListener('click', (event) => {
      if (event.target === el.overlays[name]) closeOverlay(name);
    });
  });

  window.addEventListener('keydown', onGlobalKeyDown);
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.playing && !state.paused && !state.over) pauseGame();
  });

  // stop long-press menus / pinch-zoom from interfering with dragging
  el.tray.addEventListener('contextmenu', (event) => event.preventDefault());
  el.board.addEventListener('contextmenu', (event) => event.preventDefault());
  document.addEventListener('gesturestart', (event) => event.preventDefault());

  // keep the "hidden" invariant for overlays even if something closes them
  window.addEventListener('blur', () => cancelDrag(false));
}

function loadPersisted() {
  const stats = readJSON(STORAGE_KEYS.stats, DEFAULT_STATS);
  state.stats = {
    gamesPlayed: Number(stats.gamesPlayed) || 0,
    bestScore: Number(stats.bestScore) || 0,
    totalLines: Number(stats.totalLines) || 0,
    bestMove: Number(stats.bestMove) || 0,
  };
  const settings = readJSON(STORAGE_KEYS.settings, DEFAULT_SETTINGS);
  state.settings = {
    sound: settings.sound !== false,
    haptics: settings.haptics !== false,
    reducedAnim: settings.reducedAnim === true,
  };
  state.best = state.stats.bestScore;
}

function init() {
  loadPersisted();
  buildBoard();
  renderBoard();
  applySettings();
  bindEvents();
  el.menuBest.textContent = String(state.best);
  showScreen('menu');
}

init();

// Expose a tiny surface for automated browser checks and debugging.
window.__blockBlast = {
  state,
  newGame,
  applyMove,
  anyOverlayOpen,
  placementsFor,
};
