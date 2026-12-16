# Simulation results

Generated with `npm run matchups -- 1000`, `npm run stat-impact`, `npm run insight-test -- 1000` and `npm run hot-read-test -- 1000`. Unless a row says otherwise, both sides are average generic humanoids (no random stat spread), ball on the offense's own 25 of an 80-yard field. Formation results are in [formations.md](formations.md).

## Play call vs play call

| Offense | Defense | Avg yds | Median | Success (4+) | Explosive (15+) | Comp % | Sack % | Turnover % | TD % | Broken tkl/play |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| inside-run | cover-1 | 2.8 | 2.4 | 17% | 1% | - | 0% | 1% | 0% | 0.18 |
| inside-run | cover-3 | 4.6 | 3.1 | 38% | 5% | - | 0% | 1% | 0% | 0.22 |
| inside-run | blitz | 1.0 | 0.6 | 3% | 1% | - | 0% | 1% | 0% | 0.17 |
| quick-slants | cover-1 | 3.2 | 0 | 43% | 2% | 46% | 3% | 7% | 0% | 0.07 |
| quick-slants | cover-3 | 4.9 | 6.2 | 55% | 2% | 56% | 2% | 6% | 0% | 0.08 |
| quick-slants | blitz | 2.8 | 0 | 37% | 3% | 48% | 16% | 7% | 0% | 0.10 |
| deep-shot | cover-1 | 6.5 | 0 | 20% | 18% | 23% | 6% | 6% | 0% | 0.03 |
| deep-shot | cover-3 | 4.1 | 4 | 50% | 2% | 53% | 3% | 6% | 0% | 0.12 |
| deep-shot | blitz | 4.2 | 0 | 48% | 10% | 66% | 23% | 2% | 0% | 0.16 |

## Stat impact

Same matchup, one group of players made weak then strong.

| Stat change | Matchup | Measure | Low | High |
| --- | --- | --- | --- | --- |
| Receiver speed (X, Z: 70 vs 95) | deep-shot vs cover-1 | avgYards | 1.4 yds | 8.3 yds |
| QB Throw (50 vs 95) | quick-slants vs cover-1 | completionRate | 34% | 52% |
| Corner coverage (CB1, CB2 agility, catch: 55 vs 95) | quick-slants vs cover-1 | completionRate | 49% | 44% |
| Running back elusiveness (speed, agility, strength: 60 vs 95) | inside-run vs cover-3 | avgYards | 1.7 yds | 9.5 yds |
| Running back Offensive Insight (15 vs 95) | inside-run vs cover-3 | stuffRate | 17% | 8% |
| QB Offensive Insight (15 vs 95) | quick-slants vs cover-1 | completionRate | 23% | 56% |
| Defensive Insight, all defenders (15 vs 95) | deep-shot vs cover-1 | avgYards | 12.7 yds | 2.1 yds |
| O-line run blocking (block, strength: 55 vs 95) | inside-run vs cover-1 | avgYards | 1.1 yds | 3.3 yds |
| Blitzing linebackers (LB1, LB2 speed: 60 vs 95) | deep-shot vs blitz | sackRate | 23% | 15% |
| D-line vs the run (strength, agility, tackle: 55 vs 95) | inside-run vs cover-3 | avgYards | 4.8 yds | 2.3 yds |
| D-line pass rush (strength, agility, tackle: 55 vs 95) | deep-shot vs cover-3 | sackRate | 1% | 9% |
| Defensive tackling (all defenders, tackle: 45 vs 95) | inside-run vs cover-3 | avgYards | 6.8 yds | 3.3 yds |

# Offensive Insight tests

"Low stats" and "High stats" set speed, agility and strength to the number shown.

## Running backs: Inside Run vs Cover 3 Zone, 1000 carries each

| Running back | Avg | Median | Middle 50% | Spread (std dev) | Stuffed (≤1) | 4+ yds | 15+ yds | Runs into a teammate | Defenders hit/missed per carry |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low stats (68), high Offensive Insight (95) | 3.5 | 3 | 2.1 to 4 | 3.5 | 10% | 26% | 1% | 10% | 1.11 |
| Low stats (68), low Offensive Insight (15) | 1.8 | 1.7 | 1.2 to 2.4 | 1.7 | 18% | 7% | 0% | 18% | 1.07 |
| Average stats (82), average Offensive Insight (65) | 5.4 | 3.8 | 2.6 to 6.5 | 6.5 | 9% | 43% | 7% | 15% | 1.31 |
| High stats (92), high Offensive Insight (95) | 13.4 | 7.3 | 3.7 to 8.8 | 16.5 | 7% | 73% | 22% | 20% | 1.58 |
| High stats (92), low Offensive Insight (15) | 5.0 | 3.3 | 2.4 to 5.8 | 5.9 | 8% | 40% | 6% | 21% | 1.33 |

## Quarterbacks, 1000 plays each

| QB Offensive Insight | Matchup | Forced into coverage | Completion % | Interception % | Avg yds |
| --- | --- | --- | --- | --- | --- |
| 15 | quick-slants vs cover-1 | 44% | 26% | 14% | 2.1 |
| 50 | quick-slants vs cover-1 | 33% | 33% | 11% | 2.5 |
| 95 | quick-slants vs cover-1 | 6% | 59% | 3% | 4.2 |
| 15 | quick-slants vs cover-3 | 49% | 36% | 9% | 3.1 |
| 50 | quick-slants vs cover-3 | 35% | 45% | 6% | 3.9 |
| 95 | quick-slants vs cover-3 | 6% | 65% | 2% | 5.5 |
| 15 | deep-shot vs cover-1 | 35% | 23% | 9% | 6.4 |
| 50 | deep-shot vs cover-1 | 28% | 22% | 6% | 6.5 |
| 95 | deep-shot vs cover-1 | 5% | 27% | 3% | 7.6 |
| 15 | deep-shot vs cover-3 | 57% | 25% | 10% | 3.1 |
| 50 | deep-shot vs cover-3 | 37% | 38% | 7% | 3.6 |
| 95 | deep-shot vs cover-3 | 5% | 67% | 2% | 5.2 |

## Hot reads vs the Press Blitz, 1000 plays each (`npm run hot-read-test -- 1000`)

Fail = incomplete, interception, sack or under 2 yards. Boom = over 10 yards.

| Play | QB Offensive Insight | Avg yds | Fail % | Boom % | Hot read thrown | Sacks | Interceptions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Quick Slants | 95 | 5.8 | 43% | 27% | 89% | 5% | 1% |
| Quick Slants | 15 | 2.0 | 72% | 7% | 6% | 11% | 11% |
| Deep Shot | 95 | 5.9 | 33% | 21% | 89% | 7% | 1% |
| Deep Shot | 15 | -3.9 | 87% | 6% | 6% | 68% | 2% |

# Defensive Insight

Every defender at 15 vs 95 Defensive Insight, average offense, 400 plays per row.

| Matchup | Avg yds, DI 15 | Avg yds, DI 95 |
| --- | --- | --- |
| deep-shot vs cover-1 | 12.7 | 2.1 |
| deep-shot vs cover-3 | 5.3 | 3.5 |
| inside-run vs cover-1 | 4.4 | 1.9 |
| inside-run vs cover-3 | 8.4 | 2.1 |
| quick-slants vs cover-1 | 4.0 | 3.2 |
| quick-slants vs cover-3 | 4.9 | 4.6 |
