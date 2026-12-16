// Builds the browser test page into site/ (served by GitHub Pages).
import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';

mkdirSync('site', { recursive: true });
// ESM with code splitting: the Three.js 3D replay is a separate chunk, loaded on first use.
await build({ entryPoints: ['web/main.ts'], bundle: true, minify: true, format: 'esm', splitting: true, target: 'es2020', outdir: 'site', chunkNames: 'chunks/[name]-[hash]' });
for (const f of ['index.html', 'style.css']) cpSync(`web/${f}`, `site/${f}`);
console.log('Built site/ (open site/index.html in a browser)');
