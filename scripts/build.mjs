// Build step: the game ships as static files, so "build" validates that every
// shipped asset parses and that all referenced files exist.
import { execFileSync } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');

const assets = ['index.html', 'styles.css', 'src/game.js', 'src/sound.js', 'src/app.js'];

for (const asset of assets) {
  await access(path.join(publicDir, asset));
}

for (const script of ['src/game.js', 'src/sound.js', 'src/app.js']) {
  execFileSync(process.execPath, ['--check', path.join(publicDir, script)], {
    stdio: 'inherit',
  });
}

const html = await readFile(path.join(publicDir, 'index.html'), 'utf8');
for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
  const ref = match[1];
  if (/^(https?:|data:|#)/.test(ref)) continue;
  const target = path.join(publicDir, ref.replace(/^\//, ''));
  try {
    await access(target);
  } catch {
    throw new Error(`index.html references missing asset: ${ref}`);
  }
}

console.log(`build ok — ${assets.length} assets validated`);
