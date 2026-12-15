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
npm run insight-test        # compares running backs and QBs with different Insight
npm run formations          # every play vs every defensive formation and coverage
npm run hot-read-test       # high vs low Insight QBs against the Press Blitz
npm test                    # determinism, sanity and "stats matter" tests
```

Open `out/replay.html` in a browser to watch the play from above (yellow = offense, red = defense, white ring = engaged in a block).

## The teams

7 players a side on a field 80 yards long (goal line to goal line, plus 10-yard end zones) and 40 yards wide. Every character's body is about 1 yard wide and 2 yards tall, and bodies can't pass through each other (a ball carrier can squeeze past his own teammates).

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
| awareness | Reaction speed: get-off at the snap, how fast defenders read run vs pass, how fast the QB works through reads and feels pressure, how fast receivers pick up the ball |
| offensiveInsight | Decision quality on offense: running paths and gaps, QB reads (see Insight below) |
| defensiveInsight | Decision quality on defense: chase angles, biting on route breaks, which receiver to cover in a zone |
| throwPower | Ball speed and max throw distance |
| throwAccuracy | How close throws land to where the QB aimed |
| catching | Catch chance, and interception chance for defenders |
| routeRunning | How much speed a receiver keeps through route breaks |
| carrying | Ball security (fumbles), helps break tackles |
| blocking | Holding and driving defenders |
| blockShedding | Getting off blocks |
| tackling | Tackle success |
| coverage | Reaction to receivers, contesting catches, batting passes |

## Insight

Insight makes players feel human: they don't always make the optimal decision. Every player has two Insight stats, **Offensive Insight** for decisions made on offense and **Defensive Insight** for decisions made on defense. Every time a player makes a choice, the matching Insight sets the chance it's the best one (95 ≈ 93%, 65 ≈ 66%, 20 ≈ 34%). The generic humanoids have their side's Insight at the position's normal level and the other side's at 35.

**Offensive Insight**
- **Ball carriers** pick which gap to hit at the line, then keep re-reading the field and choosing a path. A bad read picks a worse gap or runs straight into the back of one of his own linemen (which kills his momentum), and in the open field usually sends him down one of the most crowded lanes, into defenders. Low-Insight runners also take longer to correct.
- **QBs** make one big decision per play: read it properly, or stare down a receiver. A bad decision means he forces the ball to whichever receiver is most tightly covered, throws it late and behind him, and the defense (having watched him stare it down) breaks on the ball instantly. That leads to incompletions and interceptions. Every individual read is also judged better or worse by Insight.
- **Hot reads.** When a rusher comes free (nobody in the protection is assigned to him), the QB gets one Insight roll to recognize the blitz. Reading a blitz is harder than a normal decision: about 90% at 95 Insight, 60% at 75, 30% at 50 and 6% at 15. If he does, he is committed to the hot read: from about half a second in, he throws to the first receiver who is clearly open past the line (usually whoever the blitzer was supposed to cover, often the back), with a clear throwing lane away from the rushers. If nobody gets open before the rusher arrives, he takes the best option he has. If he misses the blitz, he stays locked on his normal reads and usually doesn't feel the free rusher until he's hit, so long-developing plays like Deep Shot end in a lot of sacks.

**Defensive Insight**
- **Pursuing defenders** choose a chase angle. A bad read under- or over-runs the ball carrier.
- **Coverage defenders** decide whether to trust a receiver's route break. A bad read bites and keeps running the wrong way for a moment.
- **Zone defenders** decide which receiver in their area to cover.

Offensive Insight tests (`npm run insight-test`, 1,000 plays per row, full tables in [docs/sim-results.md](docs/sim-results.md)):

| Running back (Inside Run vs Cover 3) | Avg | Middle 50% | Stuffed (≤1 yd) | Runs into a teammate |
| --- | --- | --- | --- | --- |
| Low stats, high Insight | 2.1 | 1.5 to 2.5 | 12% | 11% |
| Low stats, low Insight | 1.7 | 1.2 to 2.2 | 22% | 21% |
| High stats, high Insight | 6.9 | 2.6 to 5.8 | 6% | 12% |
| High stats, low Insight | 3.5 | 2 to 4.1 | 8% | 24% |

| QB Insight (Quick Slants vs Cover 1) | Forced into coverage | Completion % | Interception % |
| --- | --- | --- | --- |
| 15 | 39% | 34% | 11% |
| 95 | 4% | 65% | 3% |

| QB Insight (Press Blitz) | Play | Avg yds | Fail % | Boom % | Hot read thrown | Sacks |
| --- | --- | --- | --- | --- | --- | --- |
| 95 | Quick Slants | 9.1 | 23% | 39% | 88% | 3% |
| 15 | Quick Slants | 2.7 | 67% | 9% | 6% | 5% |
| 95 | Deep Shot | 6.9 | 31% | 31% | 89% | 4% |
| 15 | Deep Shot | 5.1 | 69% | 27% | 6% | 16% |

Defensive Insight: with every defender at 15, Quick Slants vs Cover 1 completes 54% of passes; at 95 it drops to 48%.

## Play calls

Plays are plain data in `src/sim/plays.ts`, so new ones can be added without touching the engine.

**Offense**
- **Inside Run:** handoff between the center and right guard. Guards block the D-line, the center climbs to the linebacker nearest the hole, receivers block the corners.
- **Quick Slants:** both receivers run slants, the back leaks to the flat. Ball comes out fast.
- **Deep Shot:** X runs a go, Z runs a post, the back checks down. Long drop, long throw.

**Defensive formations** (where the defense lines up; any coverage can be run from any formation)
- **Press:** corners right on the receivers (head-up), both linemen and one linebacker on the line, the other linebacker and the safety 7 yards back.
- **Base:** corners 3 yards off, linemen on the line, linebackers 7 yards back, safety 15 yards back.
- **Prevent:** corners 10 yards off, linemen on the line, one linebacker 7 yards back, the other linebacker and the safety 15 yards back.

`npm run formations` runs every play against every formation and coverage and reports average yards, fail % (incomplete, interception or under 2 yards) and boom % (over 10 yards). Results: [docs/formations.md](docs/formations.md).

**Defensive coverages**
- **Cover 1 Man:** corners on the receivers, a linebacker on the back, a linebacker in the middle, the safety deep.
- **Cover 3 Zone:** three deep defenders split the field in thirds, linebackers cover the short areas.
- **Linebacker Blitz:** 4 rushers vs 3 blockers, man coverage behind it with no deep help.

## How a snap is simulated

`src/sim/engine.ts` steps the play 20 times a second:

1. **Decide.** The QB reads his progression and judges how open each receiver is (less aware QBs misjudge it). Pressure, if he notices it, makes him throw early or throw it away. On runs, the QB and back meet for the handoff.
2. **Move.** Every player picks a target based on their job: route, block, rush, man or zone coverage, pursuit, or running with the ball. Speed, acceleration and agility limit how they get there.
3. **Block.** On passes the line counts the rushers before the snap and each blocker takes one man, sliding to the rushers with the shortest path to the QB. With four rushers, the one coming from farthest away is left for the QB's hot read. With two, the center doubles the more dangerous one. Blockers and defenders lock up. Each tick the defender may shed the block, with odds from blocking/strength vs shedding/strength. The winner of the rep also gains ground.
4. **Ball.** Throws travel at the QB's ball speed and land near the aim point (accuracy). Defenders under the flight path can bat or pick it. At arrival, the nearest receiver and defender contest it using catching and coverage.
5. **Tackle.** Any defender close to the ball carrier tries a tackle (tackling vs agility/strength/carrying, with help from nearby teammates). Misses slow the runner briefly. Tackled runners fall forward based on strength.

Every play uses a seeded random generator, so the same seed always gives the same play.

## Current results

See [docs/sim-results.md](docs/sim-results.md). In short:

- Inside Run gains about 2.5 yards a carry against both coverages and gets stuffed by the blitz.
- Quick Slants are best against Cover 3 (about 72% completions).
- Deep Shot hits big plays against Cover 1 and is forced into checkdowns by Cover 3. Against the blitz, a QB who reads the hot route avoids most sacks; one who misses it gets sacked often.
- Changing player stats moves results the way you'd expect (faster receivers, better blockers, better tacklers and so on).

## Known tuning issues

- With proper protection, the free blitzer against the Press Blitz is the linebacker 7 yards back. He arrives at about 2.2 seconds, so a low Insight QB on Deep Shot is sacked 16% of the time and often gets the deep ball off first.
- Quick Slants now beat the Press Blitz badly when the QB reads it (9.1 yards a play).
- Corner coverage has only a small effect on Quick Slants vs Cover 1 completions.
- With hot reads in, faster blitzing linebackers no longer add sacks against a 75 Insight QB (he sees them coming sooner).
- Runs are weak (average backs about 2.5 yards a carry, only about 12% gain 4+).
- Defensive Insight has only a small effect on runs.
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
