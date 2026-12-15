// Builds the browser test page into site/ (served by GitHub Pages).
import { build } from 'esbuild';
import { cpSync, mkdirSync } from 'node:fs';

mkdirSync('site', { recursive: true });
await build({ entryPoints: ['web/main.ts'], bundle: true, minify: true, format: 'iife', target: 'es2020', outfile: 'site/main.js' });
for (const f of ['index.html', 'style.css']) cpSync(`web/${f}`, `site/${f}`);
console.log('Built site/ (open site/index.html in a browser)');
