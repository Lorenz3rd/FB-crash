// Builds the browser test page into site/ (served by GitHub Pages).
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

mkdirSync('site', { recursive: true });
// ESM with code splitting: the Three.js 3D replay is a separate chunk, loaded on first use.
await build({ entryPoints: ['web/main.ts'], bundle: true, minify: true, format: 'esm', splitting: true, target: 'es2020', outdir: 'site', chunkNames: 'chunks/[name]-[hash]' });
cpSync('web/style.css', 'site/style.css');
// Tag the script and stylesheet with the build time so browsers fetch the new build instead of a cached one.
const v = Date.now().toString(36);
writeFileSync('site/index.html', readFileSync('web/index.html', 'utf8').replace('href="style.css"', `href="style.css?v=${v}"`).replace('src="main.js"', `src="main.js?v=${v}"`));
console.log('Built site/ (open site/index.html in a browser)');
