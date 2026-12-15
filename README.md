# FB Crash

A 7 v 7 football party game. The game runs on a PC and players call plays for their team from their phones. Characters come from many different worlds (an original roster, coming later).

This repo currently holds **step 1: the play simulation**. Each snap is simulated tick by tick, and every outcome (blocks, routes, throws, catches, tackles) comes from the individual players' stats. There are no graphics yet beyond a top-down debug replay.

## Roadmap

1. **Stats-driven play simulation** (this step)
2. Watch plays in 3D
3. Phone play calling
4. Game setup and character creation

## Quick start

Needs Node.js 20 or newer.

```bash
npm install
npm run matchups            # every offense vs every defense, 500 plays each
npm run play -- deep-shot cover-1 42   # one play with play-by-play, writes out/replay.html
npm run stat-impact         # shows how changing stats changes results
npm test                    # determinism, sanity and "stats matter" tests
```

Open `out/replay.html` in a browser to watch the play from above (yellow = offense, red = defense, white ring = engaged in a block).

## The teams

7 players a side on a 40-yard-wide field.

- **Offense:** QB, RB, three linemen (C, LG, RG), two receivers (X on the left, Z on the right)
- **Defense:** two linemen (DL1, DL2), two linebackers (LB1, LB2), two cornerbacks (CB1, CB2), one safety (S)

For now every player is a generic humanoid built from a position template (`src/sim/roster.ts`).

## Stats (0 to 100)

| Stat | What it does in the simulation |
| --- | --- |
| speed | Top speed (about 7.5 yd/s for a lineman up to 9.5 yd/s for a burner) |
| acceleration | How quickly they reach top speed |
| agility | Keeps speed through sharp cuts, helps break tackles |
| strength | Blocking and shedding power, breaking tackles, falling forward |
| awareness | Reaction time, how fast defenders read run vs pass, pursuit angles, QB reads and pocket presence, runner vision |
| throwPower | Ball speed and max throw distance |
| throwAccuracy | How close throws land to where the QB aimed |
| catching | Catch chance, and interception chance for defenders |
| routeRunning | How much speed a receiver keeps through route breaks |
| carrying | Ball security (fumbles), helps break tackles |
| blocking | Holding and driving defenders |
| blockShedding | Getting off blocks |
| tackling | Tackle success |
| coverage | Reaction to receivers, contesting catches, batting passes |

## Play calls

Plays are plain data in `src/sim/plays.ts`, so new ones can be added without touching the engine.

**Offense**
- **Inside Run:** handoff between the center and right guard. Guards block the D-line, the center climbs to the linebacker nearest the hole, receivers block the corners.
- **Quick Slants:** both receivers run slants, the back leaks to the flat. Ball comes out fast.
- **Deep Shot:** X runs a go, Z runs a post, the back checks down. Long drop, long throw.

**Defense**
- **Cover 1 Man:** corners on the receivers, a linebacker on the back, a linebacker in the middle, the safety deep.
- **Cover 3 Zone:** three deep defenders split the field in thirds, linebackers cover the short areas.
- **Linebacker Blitz:** 4 rushers vs 3 blockers, man coverage behind it with no deep help.

## How a snap is simulated

`src/sim/engine.ts` steps the play 20 times a second:

1. **Decide.** The QB reads his progression and judges how open each receiver is (less aware QBs misjudge it). Pressure, if he notices it, makes him throw early or throw it away. On runs, the QB and back meet for the handoff.
2. **Move.** Every player picks a target based on their job: route, block, rush, man or zone coverage, pursuit, or running with the ball. Speed, acceleration and agility limit how they get there.
3. **Block.** Blockers and defenders lock up. Each tick the defender may shed the block, with odds from blocking/strength vs shedding/strength. The winner of the rep also gains ground.
4. **Ball.** Throws travel at the QB's ball speed and land near the aim point (accuracy). Defenders under the flight path can bat or pick it. At arrival, the nearest receiver and defender contest it using catching and coverage.
5. **Tackle.** Any defender close to the ball carrier tries a tackle (tackling vs agility/strength/carrying, with help from nearby teammates). Misses slow the runner briefly. Tackled runners fall forward based on strength.

Every play uses a seeded random generator, so the same seed always gives the same play.

## Current results

See [docs/sim-results.md](docs/sim-results.md). In short:

- Inside Run works against both coverages (about 5 yards a carry) and gets stuffed by the blitz.
- Quick Slants are best against Cover 3 (74% completions).
- Deep Shot hits big plays against Cover 1, is forced into checkdowns by Cover 3, and is boom or bust against the blitz (26% sacks, 23% explosive plays).
- Changing player stats moves results the way you'd expect (faster receivers, better blockers, better tacklers and so on).

## Known tuning issues

- The blitz is too strong overall. Quick Slants should punish it but currently don't.
- Runs have a low success rate (about 25% gain 4+ yards) even though the average is fine.
- Two-man rushes almost never produce sacks; the third lineman always picks up the free rusher.

## Project layout

```
src/sim/
  types.ts    stats, positions, field size
  roster.ts   generic humanoid generator
  plays.ts    offensive and defensive play calls (data)
  engine.ts   the tick-by-tick simulation
  stats.ts    run a matchup many times and summarize it
scripts/      command-line tools (matchups, single play + replay, stat impact)
tests/        vitest tests
docs/         generated results
```
