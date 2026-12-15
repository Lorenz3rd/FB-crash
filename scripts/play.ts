/**
 * Simulate one play, print the play-by-play, and write a top-down replay.
 *   npm run play -- deep-shot cover-1 42
 * Open out/replay.html in a browser to watch it.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { findDefense, findOffense, makeDefense, makeOffense, simulatePlay } from '../src/sim';
import { replayHtml } from './replay-html';

const [offId = 'quick-slants', defId = 'cover-3', seedArg = '1'] = process.argv.slice(2);
const offPlay = findOffense(offId);
const defPlay = findDefense(defId);
const result = simulatePlay(makeOffense('HOME'), makeDefense('AWAY'), offPlay, defPlay, { seed: Number(seedArg), record: true });

console.log(`\n${offPlay.name} vs ${defPlay.name} (seed ${seedArg})\n`);
for (const e of result.events) console.log(`  ${e.t.toFixed(2).padStart(5)}s  ${e.text}`);
console.log(`\n  Result: ${result.kind}, ${result.yards} yards${result.touchdown ? ', TOUCHDOWN' : ''}${result.turnover ? ', TURNOVER' : ''}\n`);

mkdirSync('out', { recursive: true });
writeFileSync('out/replay.html', replayHtml(`${offPlay.name} vs ${defPlay.name} (seed ${seedArg})`, result));
console.log('  Replay written to out/replay.html\n');
