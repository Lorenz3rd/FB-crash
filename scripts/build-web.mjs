// Builds the browser pages into site/ (served by GitHub Pages):
//   index.html  home screen and exhibition game (web/game.ts)
//   dev.html    developer sim test page (web/main.ts)
//   h2h.html    Head-To-Head on the PC (web/h2h.ts; needs the game server, npm run h2h)
//   phone.html  Head-To-Head phone controller (web/phone.ts)
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

mkdirSync('site', { recursive: true });
// ESM with code splitting: the Three.js 3D replay is a separate chunk, loaded on first use.
await build({ entryPoints: ['web/main.ts', 'web/game.ts', 'web/h2h.ts', 'web/phone.ts'], bundle: true, minify: true, format: 'esm', splitting: true, target: 'es2020', outdir: 'site', chunkNames: 'chunks/[name]-[hash]' });
cpSync('web/style.css', 'site/style.css');
cpSync('web/game.css', 'site/game.css');
cpSync('web/h2h.css', 'site/h2h.css');
cpSync('web/phone.css', 'site/phone.css');
cpSync('web/fonts', 'site/fonts', { recursive: true });
// Character select pictures taken from the models (web/portraits.ts).
cpSync('web/faces', 'site/faces', { recursive: true });
// Character model files (web/models/README.md). Templates stay in the repo only.
cpSync('web/models', 'site/models', { recursive: true, filter: (src) => !src.includes('templates') && !src.endsWith('.md') });
// Tag scripts and stylesheets with the build time so browsers fetch the new build instead of a cached one.
const v = Date.now().toString(36);
const tag = (html) => html.replace(/(href|src)="([\w-]+\.(?:css|js))"/g, `$1="$2?v=${v}"`);
writeFileSync('site/index.html', tag(readFileSync('web/index.html', 'utf8')));
writeFileSync('site/dev.html', tag(readFileSync('web/dev.html', 'utf8')));
writeFileSync('site/h2h.html', tag(readFileSync('web/h2h.html', 'utf8')));
writeFileSync('site/phone.html', tag(readFileSync('web/phone.html', 'utf8')));
console.log('Built site/ (serve it, then open index.html)');
