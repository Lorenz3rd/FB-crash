# Simulation results

Generated with `npm run matchups -- 1000` and `npm run stat-impact`. Average generic humanoids on both sides (no random stat spread), ball on the offense's own 25.

## Play call vs play call

| Offense | Defense | Avg yds | Median | Success (4+) | Explosive (15+) | Comp % | Sack % | Turnover % | TD % | Broken tkl/play |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| inside-run | cover-1 | 4.5 | 2.7 | 24% | 2% | - | 0% | 1% | 2% | 0.14 |
| inside-run | cover-3 | 5.3 | 2.7 | 26% | 4% | - | 0% | 1% | 2% | 0.16 |
| inside-run | blitz | 1.0 | 0.1 | 1% | 1% | - | 0% | 1% | 1% | 0.13 |
| quick-slants | cover-1 | 4.4 | 0 | 49% | 1% | 51% | 0% | 5% | 0% | 0.07 |
| quick-slants | cover-3 | 6.3 | 6.1 | 73% | 1% | 74% | 0% | 0% | 0% | 0.13 |
| quick-slants | blitz | 1.5 | 0 | 24% | 3% | 50% | 18% | 5% | 0% | 0.15 |
| deep-shot | cover-1 | 9.0 | 0 | 30% | 30% | 30% | 0% | 4% | 0% | 0.05 |
| deep-shot | cover-3 | 5.7 | 6.8 | 81% | 0% | 82% | 0% | 1% | 0% | 0.10 |
| deep-shot | blitz | 2.7 | 0 | 24% | 23% | 32% | 26% | 4% | 0% | 0.08 |

## Stat impact

Same matchup, one group of players made weak then strong.

| Stat change | Matchup | Measure | Low | High |
| --- | --- | --- | --- | --- |
| Receiver speed (X, Z: 70 vs 95) | deep-shot vs cover-1 | avgYards | 6.1 yds | 10.7 yds |
| QB accuracy (50 vs 95) | quick-slants vs cover-1 | completionRate | 47% | 58% |
| Corner coverage (CB1, CB2: 55 vs 95) | quick-slants vs cover-1 | completionRate | 60% | 46% |
| Running back elusiveness (agility, strength: 60 vs 95) | inside-run vs cover-3 | avgYards | 2.2 yds | 11.8 yds |
| O-line run blocking (blocking, strength: 55 vs 95) | inside-run vs cover-1 | avgYards | 0.9 yds | 7.2 yds |
| Blitzing linebackers (LB1, LB2 speed, acceleration: 60 vs 95) | deep-shot vs blitz | sackRate | 21% | 25% |
| D-line vs the run (shedding, strength: 55 vs 95) | inside-run vs cover-3 | avgYards | 5.8 yds | 2.3 yds |
| Defensive tackling (all defenders: 45 vs 95) | inside-run vs cover-3 | avgYards | 9.6 yds | 3.3 yds |

