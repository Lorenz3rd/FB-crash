# Simulation results

Generated with `npm run matchups -- 1000`, `npm run stat-impact`, `npm run insight-test -- 1000` and `npm run hot-read-test -- 1000`. Unless a row says otherwise, both sides are average generic humanoids (no random stat spread), ball on the offense's own 25 of an 80-yard field. Formation results are in [formations.md](formations.md).

## Play call vs play call

| Offense | Defense | Avg yds | Median | Success (4+) | Explosive (15+) | Comp % | Sack % | Turnover % | TD % | Broken tkl/play |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| inside-run | cover-1 | 2.2 | 2.1 | 7% | 0% | - | 0% | 1% | 0% | 0.11 |
| inside-run | cover-3 | 2.6 | 2.3 | 14% | 1% | - | 0% | 1% | 0% | 0.12 |
| inside-run | blitz | 0.6 | 0.3 | 1% | 1% | - | 0% | 1% | 0% | 0.10 |
| quick-slants | cover-1 | 3.7 | 0 | 47% | 2% | 47% | 0% | 8% | 0% | 0.06 |
| quick-slants | cover-3 | 6.1 | 6 | 62% | 1% | 62% | 0% | 2% | 0% | 0.05 |
| quick-slants | blitz | 4.4 | 5.7 | 55% | 4% | 66% | 13% | 4% | 0% | 0.16 |
| deep-shot | cover-1 | 10.8 | 3.5 | 49% | 35% | 51% | 0% | 3% | 0% | 0.09 |
| deep-shot | cover-3 | 5.4 | 6.5 | 62% | 5% | 63% | 0% | 5% | 0% | 0.07 |
| deep-shot | blitz | 3.4 | 1.8 | 47% | 7% | 70% | 26% | 1% | 0% | 0.15 |

## Stat impact

Same matchup, one group of players made weak then strong.

| Stat change | Matchup | Measure | Low | High |
| --- | --- | --- | --- | --- |
| Receiver speed (X, Z: 70 vs 95) | deep-shot vs cover-1 | avgYards | 4.5 yds | 14.4 yds |
| QB Throw (50 vs 95) | quick-slants vs cover-1 | completionRate | 38% | 61% |
| Corner coverage (CB1, CB2 agility, catch: 55 vs 95) | quick-slants vs cover-1 | completionRate | 60% | 48% |
| Running back elusiveness (speed, agility, strength: 60 vs 95) | inside-run vs cover-3 | avgYards | 1.4 yds | 5.4 yds |
| Running back Offensive Insight (15 vs 95) | inside-run vs cover-3 | stuffRate | 17% | 13% |
| QB Offensive Insight (15 vs 95) | quick-slants vs cover-1 | completionRate | 32% | 59% |
| Defensive Insight, all defenders (15 vs 95) | quick-slants vs cover-1 | completionRate | 56% | 49% |
| O-line run blocking (block, strength: 55 vs 95) | inside-run vs cover-1 | avgYards | 0.6 yds | 2.4 yds |
| Blitzing linebackers (LB1, LB2 speed: 60 vs 95) | deep-shot vs blitz | sackRate | 29% | 29% |
| D-line vs the run (block, strength: 55 vs 95) | inside-run vs cover-3 | avgYards | 3.1 yds | 1.3 yds |
| Defensive tackling (all defenders, tackle: 45 vs 95) | inside-run vs cover-3 | avgYards | 3.4 yds | 2.3 yds |

# Offensive Insight tests

"Low stats" and "High stats" set speed, agility and strength to the number shown.

## Running backs: Inside Run vs Cover 3 Zone, 1000 carries each

| Running back | Avg | Median | Middle 50% | Spread (std dev) | Stuffed (≤1) | 4+ yds | 15+ yds | Runs into a teammate | Defenders hit/missed per carry |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low stats (68), high Offensive Insight (95) | 2.3 | 2.1 | 1.6 to 2.8 | 1.7 | 12% | 7% | 0% | 12% | 1.06 |
| Low stats (68), low Offensive Insight (15) | 1.7 | 1.6 | 1.2 to 2.2 | 1.0 | 22% | 3% | 0% | 23% | 1.06 |
| Average stats (82), average Offensive Insight (65) | 3.2 | 2.7 | 1.9 to 3.7 | 3.0 | 10% | 21% | 1% | 16% | 1.20 |
| High stats (92), high Offensive Insight (95) | 7.8 | 3.9 | 2.8 to 6.6 | 12.5 | 6% | 43% | 9% | 14% | 1.41 |
| High stats (92), low Offensive Insight (15) | 3.8 | 2.9 | 2.1 to 4.6 | 3.5 | 8% | 29% | 2% | 25% | 1.44 |

## Quarterbacks, 1000 plays each

| QB Offensive Insight | Matchup | Forced into coverage | Completion % | Interception % | Avg yds |
| --- | --- | --- | --- | --- | --- |
| 15 | quick-slants vs cover-1 | 43% | 34% | 13% | 2.6 |
| 50 | quick-slants vs cover-1 | 30% | 43% | 10% | 3.6 |
| 95 | quick-slants vs cover-1 | 5% | 60% | 4% | 4.6 |
| 15 | quick-slants vs cover-3 | 42% | 43% | 3% | 3.3 |
| 50 | quick-slants vs cover-3 | 29% | 53% | 2% | 4.9 |
| 95 | quick-slants vs cover-3 | 5% | 77% | 0% | 7.7 |
| 15 | deep-shot vs cover-1 | 36% | 52% | 5% | 9.4 |
| 50 | deep-shot vs cover-1 | 24% | 51% | 4% | 10.0 |
| 95 | deep-shot vs cover-1 | 5% | 52% | 2% | 11.4 |
| 15 | deep-shot vs cover-3 | 60% | 39% | 11% | 5.4 |
| 50 | deep-shot vs cover-3 | 41% | 52% | 8% | 5.4 |
| 95 | deep-shot vs cover-3 | 6% | 78% | 1% | 6.0 |

## Hot reads vs the Press Blitz, 1000 plays each (`npm run hot-read-test -- 1000`)

Fail = incomplete, interception, sack or under 2 yards. Boom = over 10 yards.

| Play | QB Offensive Insight | Avg yds | Fail % | Boom % | Hot read thrown | Sacks | Interceptions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Quick Slants | 95 | 7.2 | 27% | 20% | 79% | 4% | 2% |
| Quick Slants | 15 | 2.6 | 65% | 6% | 3% | 3% | 10% |
| Deep Shot | 95 | 7.9 | 42% | 46% | 87% | 6% | 1% |
| Deep Shot | 15 | -1.0 | 81% | 14% | 6% | 57% | 2% |
