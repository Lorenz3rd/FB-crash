# Simulation results

Generated with `npm run matchups -- 1000`, `npm run stat-impact`, `npm run insight-test -- 1000` and `npm run hot-read-test -- 1000`. Unless a row says otherwise, both sides are average generic humanoids (no random stat spread), ball on the offense's own 25 of an 80-yard field. Formation results are in [formations.md](formations.md).

## Play call vs play call

| Offense | Defense | Avg yds | Median | Success (4+) | Explosive (15+) | Comp % | Sack % | Turnover % | TD % | Broken tkl/play |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| inside-run | cover-1 | 2.6 | 2.4 | 16% | 0% | - | 0% | 1% | 0% | 0.21 |
| inside-run | cover-3 | 2.9 | 2.9 | 17% | 1% | - | 0% | 1% | 0% | 0.19 |
| inside-run | blitz | 0.7 | 0.7 | 2% | 0% | - | 0% | 1% | 0% | 0.17 |
| quick-slants | cover-1 | 4.4 | 0 | 37% | 17% | 48% | 2% | 8% | 0% | 0.07 |
| quick-slants | cover-3 | 5.4 | 6 | 55% | 1% | 61% | 1% | 4% | 0% | 0.11 |
| quick-slants | blitz | 3.3 | 0 | 39% | 2% | 50% | 5% | 6% | 0% | 0.09 |
| deep-shot | cover-1 | 7.9 | 0 | 23% | 21% | 26% | 6% | 7% | 0% | 0.03 |
| deep-shot | cover-3 | 4.6 | 6 | 54% | 3% | 55% | 2% | 7% | 0% | 0.13 |
| deep-shot | blitz | 3.0 | 5.9 | 52% | 4% | 73% | 25% | 1% | 0% | 0.17 |
| outside-run | cover-1 | 1.3 | -0.2 | 17% | 1% | - | 0% | 1% | 0% | 0.31 |
| outside-run | cover-3 | 1.1 | 0.5 | 9% | 0% | - | 0% | 1% | 0% | 0.24 |
| outside-run | blitz | -0.2 | -0.5 | 1% | 0% | - | 0% | 1% | 0% | 0.28 |
| mesh | cover-1 | 2.6 | 2.9 | 25% | 0% | 70% | 0% | 3% | 0% | 0.06 |
| mesh | cover-3 | 5.5 | 6.1 | 65% | 0% | 76% | 0% | 3% | 0% | 0.14 |
| mesh | blitz | 3.6 | 3.3 | 39% | 2% | 71% | 1% | 4% | 0% | 0.13 |
| curls | cover-1 | 2.9 | 3.4 | 32% | 0% | 81% | 3% | 1% | 0% | 0.13 |
| curls | cover-3 | 4.8 | 5.9 | 76% | 0% | 82% | 2% | 0% | 0% | 0.15 |
| curls | blitz | 1.3 | 0 | 35% | 2% | 60% | 24% | 3% | 0% | 0.19 |
| flood | cover-1 | 3.7 | 0 | 17% | 9% | 19% | 5% | 7% | 0% | 0.03 |
| flood | cover-3 | 4.4 | 4.5 | 52% | 3% | 55% | 4% | 3% | 0% | 0.09 |
| flood | blitz | 2.0 | 0 | 24% | 11% | 34% | 25% | 10% | 0% | 0.08 |

## Stat impact

Same matchup, one group of players made weak then strong.

| Stat change | Matchup | Measure | Low | High |
| --- | --- | --- | --- | --- |
| Receiver speed (X, Z: 70 vs 95) | deep-shot vs cover-1 | avgYards | 3.9 yds | 16.2 yds |
| QB Throw (50 vs 95) | quick-slants vs cover-1 | completionRate | 29% | 52% |
| Corner coverage (CB1, CB2 agility, catch: 55 vs 95) | quick-slants vs cover-1 | completionRate | 49% | 41% |
| Running back elusiveness (speed, agility, strength: 60 vs 95) | inside-run vs cover-3 | avgYards | 1.5 yds | 5.0 yds |
| Running back Offensive Insight (15 vs 95) | inside-run vs cover-3 | stuffRate | 15% | 9% |
| QB Offensive Insight (15 vs 95) | quick-slants vs cover-1 | completionRate | 39% | 47% |
| Defensive Insight, all defenders (15 vs 95) | deep-shot vs cover-1 | avgYards | 18.5 yds | 4.6 yds |
| O-line run blocking (block, strength: 55 vs 95) | inside-run vs cover-1 | avgYards | 1.1 yds | 2.9 yds |
| Blitzing linebackers (LB1, LB2 speed: 60 vs 95) | deep-shot vs blitz | sackRate | 26% | 19% |
| D-line vs the run (strength, agility, tackle: 55 vs 95) | inside-run vs cover-3 | avgYards | 3.3 yds | 1.2 yds |
| D-line pass rush (strength, agility, tackle: 55 vs 95) | deep-shot vs cover-3 | sackRate | 1% | 9% |
| Defensive tackling (all defenders, tackle: 45 vs 95) | inside-run vs cover-3 | avgYards | 4.0 yds | 2.3 yds |

# Offensive Insight tests

"Low stats" and "High stats" set speed, agility and strength to the number shown.

## Running backs: Inside Run vs Cover 3 Zone, 1000 carries each

| Running back | Avg | Median | Middle 50% | Spread (std dev) | Stuffed (≤1) | 4+ yds | 15+ yds | Runs into a teammate | Defenders hit/missed per carry |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low stats (68), high Offensive Insight (95) | 3.0 | 3 | 2.2 to 3.6 | 2.3 | 10% | 19% | 0% | 10% | 1.13 |
| Low stats (68), low Offensive Insight (15) | 1.7 | 1.7 | 1.2 to 2.3 | 1.4 | 19% | 5% | 0% | 20% | 1.07 |
| Average stats (82), average Offensive Insight (65) | 3.5 | 3.2 | 2.4 to 4.2 | 2.6 | 9% | 29% | 1% | 22% | 1.25 |
| High stats (92), high Offensive Insight (95) | 7.8 | 4.8 | 3.7 to 7.7 | 9.2 | 6% | 66% | 11% | 17% | 1.64 |
| High stats (92), low Offensive Insight (15) | 3.5 | 3 | 2.2 to 4.4 | 2.9 | 9% | 30% | 1% | 27% | 1.34 |

## Quarterbacks, 1000 plays each

| QB Offensive Insight | Matchup | Forced into coverage | Completion % | Interception % | Avg yds |
| --- | --- | --- | --- | --- | --- |
| 15 | quick-slants vs cover-1 | 42% | 40% | 11% | 3.2 |
| 50 | quick-slants vs cover-1 | 33% | 42% | 11% | 3.4 |
| 95 | quick-slants vs cover-1 | 7% | 46% | 7% | 4.9 |
| 15 | quick-slants vs cover-3 | 45% | 42% | 9% | 3.4 |
| 50 | quick-slants vs cover-3 | 34% | 52% | 6% | 4.3 |
| 95 | quick-slants vs cover-3 | 6% | 75% | 1% | 7.1 |
| 15 | deep-shot vs cover-1 | 34% | 31% | 9% | 8.7 |
| 50 | deep-shot vs cover-1 | 26% | 28% | 8% | 8.1 |
| 95 | deep-shot vs cover-1 | 5% | 27% | 6% | 10.1 |
| 15 | deep-shot vs cover-3 | 57% | 25% | 12% | 2.7 |
| 50 | deep-shot vs cover-3 | 40% | 40% | 9% | 3.8 |
| 95 | deep-shot vs cover-3 | 6% | 67% | 2% | 5.3 |

## Hot reads vs the Press Blitz, 1000 plays each (`npm run hot-read-test -- 1000`)

Fail = incomplete, interception, sack or under 2 yards. Boom = over 10 yards.

| Play | QB Offensive Insight | Avg yds | Fail % | Boom % | Hot read thrown | Sacks | Interceptions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Quick Slants | 95 | 4.7 | 45% | 9% | 89% | 4% | 5% |
| Quick Slants | 15 | 2.7 | 60% | 6% | 6% | 8% | 7% |
| Deep Shot | 95 | 5.2 | 28% | 11% | 89% | 7% | 1% |
| Deep Shot | 15 | -3.2 | 82% | 6% | 6% | 68% | 1% |

# Defensive Insight

Every defender at 15 vs 95 Defensive Insight, average offense, 400 plays per row.

| Matchup | Avg yds, DI 15 | Avg yds, DI 95 |
| --- | --- | --- |
| deep-shot vs cover-1 | 18.5 | 4.6 |
| deep-shot vs cover-3 | 6.2 | 4.1 |
| inside-run vs cover-1 | 3.6 | 1.7 |
| inside-run vs cover-3 | 6.3 | 2.0 |
| quick-slants vs cover-1 | 4.5 | 2.1 |
| quick-slants vs cover-3 | 4.7 | 5.4 |
