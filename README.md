# Block Blast

A polished 10×10 block-puzzle game (vanilla HTML/CSS/JS, zero runtime dependencies) that runs on
phones, tablets and desktop browsers.

## Run it

```bash
npm install        # optional: there are no runtime dependencies
npm run build      # validates every shipped asset
npm test           # node --test logic suite
npm start          # serves ./public on http://0.0.0.0:$PORT (default 3000)
```

Open the printed URL — no account, network service or paid API is involved. Progress, best score
and settings are stored in `localStorage` on the device.

## Repository inspection (what was actually here)

At the start of this task the repository contained a single placeholder `README.md` and **no code,
no manifests and no configuration**. There was therefore nothing existing to refactor or preserve.
The repository was treated as a greenfield project and built to the requested specification.

Because no source existed, the refactor proposal below is expressed as the design/acceptance
contract that the new code is held to (and that any future change should preserve).

## Architecture

| Path | Responsibility |
| --- | --- |
| `public/index.html` | Screens, overlays and accessible controls |
| `public/styles.css` | Dark neon theme, responsive layout, animations |
| `public/src/game.js` | **Pure** rules: shape catalogue, placement, line clearing, scoring, game-over |
| `public/src/sound.js` | Synthesised Web Audio effects (no binary assets) |
| `public/src/app.js` | DOM rendering, pointer/keyboard input, animation orchestration, persistence |
| `server.js` | Dependency-free static file server (binds `0.0.0.0:$PORT`) |
| `tests/game.test.mjs` | `node:test` suite for the pure rules module |
| `scripts/build.mjs` | Build validation (asset presence + `node --check` on each module) |

### Design decisions and tradeoffs

- **Rules separated from rendering (`game.js` ← `app.js`).** Tradeoff: two files and a small import
  surface instead of one big script, but the rules become testable in Node with no browser and
  cannot silently depend on DOM timing. Every export is pure: it never mutates its input array.
- **No build tooling / bundler.** Tradeoff: no minification or tree-shaking, in exchange for zero
  dependencies, zero install step for the game itself, instant deploys and nothing to break on a
  version bump. Modules are native ESM loaded by the browser *and* by Node's test runner.
- **Blocks are DOM elements, not canvas.** Tradeoff: 100 board cells plus a few dozen tray cells is
  a small element count, and CSS gradients give the 3D bevel, glow, pop and clear animations
  "for free" with full accessibility and crisp rendering at any DPR; a canvas would have been
  faster at very large scales but far harder to keep accessible and responsive.
- **Drag ghost follows the pointer with a lift offset and fractional finger anchor.** Tradeoff: the
  ghost sits ~1 cell above the finger and lands exactly on the earliest free slot that the visible
  ghost touches, so a fingertip never hides the target on small screens; the cost is that mouse
  users get the same lift (a deliberate consistency choice).
- **Board coordinates derive from the live DOM geometry** (`boardMetrics()`), so a resize,
  orientation change or CSS tweak can never desynchronise hit-testing from what is drawn.
- **Sound is synthesised, not sampled.** Tradeoff: slightly "retro" chiptune character and a few
  lines of Web Audio, in exchange for zero asset downloads, tiny payload and no licensing.
- **Score animation is a `requestAnimationFrame` tween, and line clears await two short timeouts.**
  Tradeoff: the score visibly counts up and the clear animation gets room to breathe; the awaits are
  guarded by a `busy` flag so input resumes deterministically and a "Reduced motion" setting shortens
  them.
- **Everything persisted in one small `localStorage` pair** (`blockblast.stats.v1`,
  `blockblast.settings.v1`), wrapped in `try/catch` so private-mode failures degrade to a playable
  session instead of a crash. Versioned keys mean a future schema change can migrate cleanly.
- **Keyboard parity** (1–3 to pick a piece, arrows to move the cursor, Enter to drop, P to pause) was
  added because pointer-only games exclude keyboard users; it is a small amount of extra state.

### Refactor proposal (for future work)

1. Keep `game.js` DOM-free; any rule change lands there first with a test in `tests/game.test.mjs`.
2. If the catalogue grows, keep `BASE_SHAPES` as one-orientation definitions — rotations are generated
   and de-duplicated by `shapeKey`, so hand-written rotated duplicates never creep in.
3. Move any new UI surface into its own `public/src/` module if `app.js` passes ~700 lines; it already
   exposes `window.__blockBlast` as the single test hook.
4. If assets ever appear (fonts, audio), add a real pipeline to `scripts/build.mjs` rather than
   hand-cp-ing files.

## Acceptance criteria

**Gameplay**
- A 10×10 board; exactly three distinct pieces drawn from the catalogue of 44 shapes, refilled only
  after all three are used.
- A piece may be placed only if every cell is in bounds and empty; the preview highlights legal cells
  and marks conflicts in red.
- Any completed row and/or column disappears together; crossing lines clear once (19 cells for a
  row + column).
- The game ends exactly when no remaining tray piece has any legal placement, and a Game Over screen
  shows the final score, best score and a "new record" flag when applicable.

**Scoring**
- `score = cellsPlaced + 10 × lines + 10 × lines × (lines − 1)`, i.e. single line +10, double +40,
  triple +90, quad +160 on top of the placed squares.
- Score counts up visually and pulses; best score and best single move persist across reloads.

**Interface**
- Colourful title, centred board, three tray slots, current/best score, pause, sound toggle,
  restart, settings, game over, play again, tutorial and statistics (games played, best score, total
  lines, best single move, current score) are all present and functional.

**Input**
- Pointer (mouse + touch) drag and drop with accurate mapping on small screens, no page scroll or
  zoom during play, plus keyboard play.

**Quality gates**
- `npm run build` passes (assets validate, every module parses).
- `npm test` passes (catalogue, tray, placement, clearing, scoring, game-over, immutability).
- Browser smoke test: menu renders, Play starts a game with a 3-piece tray, dragging a piece places
  it and increases the score, pause/resume works, reload keeps the best score.
