# Simulation results

Generated with `npm run matchups -- 1000`, `npm run stat-impact`, `npm run insight-test -- 1000` and `npm run hot-read-test -- 1000`. Unless a row says otherwise, both sides are average generic humanoids (no random stat spread), ball on the offense's own 25 of an 80-yard field. Formation results are in [formations.md](formations.md).

## Play call vs play call

| Offense | Defense | Avg yds | Median | Success (4+) | Explosive (15+) | Comp % | Sack % | Turnover % | TD % | Broken tkl/play |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| inside-run | cover-1 | 2.4 | 2.2 | 16% | 0% | - | 0% | 1% | 0% | 0.22 |
| inside-run | cover-3 | 2.8 | 2.6 | 20% | 1% | - | 0% | 1% | 0% | 0.19 |
| inside-run | blitz | 0.7 | 0.3 | 2% | 1% | - | 0% | 1% | 0% | 0.16 |
| quick-slants | cover-1 | 3.6 | 3.3 | 49% | 2% | 51% | 1% | 6% | 0% | 0.06 |
| quick-slants | cover-3 | 5.8 | 5.6 | 62% | 1% | 63% | 1% | 1% | 0% | 0.13 |
| quick-slants | blitz | 4.0 | 5.5 | 55% | 3% | 66% | 12% | 4% | 0% | 0.11 |
| deep-shot | cover-1 | 10.1 | 2.8 | 48% | 36% | 51% | 3% | 4% | 0% | 0.05 |
| deep-shot | cover-3 | 4.7 | 6 | 55% | 5% | 58% | 3% | 7% | 0% | 0.12 |
| deep-shot | blitz | 3.6 | 2 | 47% | 8% | 70% | 27% | 2% | 0% | 0.19 |

## Stat impact

Same matchup, one group of players made weak then strong.

| Stat change | Matchup | Measure | Low | High |
| --- | --- | --- | --- | --- |
| Receiver speed (X, Z: 70 vs 95) | deep-shot vs cover-1 | avgYards | 5.0 yds | 12.3 yds |
| QB Throw (50 vs 95) | quick-slants vs cover-1 | completionRate | 37% | 57% |
| Corner coverage (CB1, CB2 agility, catch: 55 vs 95) | quick-slants vs cover-1 | completionRate | 56% | 53% |
| Running back elusiveness (speed, agility, strength: 60 vs 95) | inside-run vs cover-3 | avgYards | 1.4 yds | 5.8 yds |
| Running back Offensive Insight (15 vs 95) | inside-run vs cover-3 | stuffRate | 20% | 12% |
| QB Offensive Insight (15 vs 95) | quick-slants vs cover-1 | completionRate | 37% | 68% |
| Defensive Insight, all defenders (15 vs 95) | quick-slants vs cover-1 | completionRate | 60% | 41% |
| O-line run blocking (block, strength: 55 vs 95) | inside-run vs cover-1 | avgYards | 0.7 yds | 2.8 yds |
| Blitzing linebackers (LB1, LB2 speed: 60 vs 95) | deep-shot vs blitz | sackRate | 29% | 27% |
| D-line vs the run (strength, agility, tackle: 55 vs 95) | inside-run vs cover-3 | avgYards | 3.5 yds | 1.0 yds |
| D-line pass rush (strength, agility, tackle: 55 vs 95) | deep-shot vs cover-3 | sackRate | 1% | 8% |
| Defensive tackling (all defenders, tackle: 45 vs 95) | inside-run vs cover-3 | avgYards | 4.3 yds | 2.3 yds |

# Offensive Insight tests

"Low stats" and "High stats" set speed, agility and strength to the number shown.

## Running backs: Inside Run vs Cover 3 Zone, 1000 carries each

| Running back | Avg | Median | Middle 50% | Spread (std dev) | Stuffed (≤1) | 4+ yds | 15+ yds | Runs into a teammate | Defenders hit/missed per carry |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low stats (68), high Offensive Insight (95) | 2.7 | 2.5 | 2 to 3.2 | 2.4 | 10% | 17% | 1% | 7% | 1.14 |
| Low stats (68), low Offensive Insight (15) | 1.5 | 1.6 | 1.1 to 2.1 | 1.4 | 23% | 4% | 0% | 14% | 1.07 |
| Average stats (82), average Offensive Insight (65) | 3.7 | 2.9 | 2.1 to 5 | 3.6 | 10% | 30% | 2% | 11% | 1.31 |
| High stats (92), high Offensive Insight (95) | 10.0 | 5.6 | 3 to 7.5 | 13.3 | 8% | 55% | 19% | 9% | 1.61 |
| High stats (92), low Offensive Insight (15) | 3.2 | 2.8 | 2 to 4.2 | 2.9 | 9% | 27% | 1% | 19% | 1.34 |

## Quarterbacks, 1000 plays each

| QB Offensive Insight | Matchup | Forced into coverage | Completion % | Interception % | Avg yds |
| --- | --- | --- | --- | --- | --- |
| 15 | quick-slants vs cover-1 | 40% | 32% | 12% | 2.3 |
| 50 | quick-slants vs cover-1 | 32% | 41% | 10% | 3.0 |
| 95 | quick-slants vs cover-1 | 5% | 66% | 2% | 5.0 |
| 15 | quick-slants vs cover-3 | 42% | 44% | 2% | 3.5 |
| 50 | quick-slants vs cover-3 | 32% | 51% | 2% | 4.5 |
| 95 | quick-slants vs cover-3 | 5% | 74% | 0% | 4.9 |
| 15 | deep-shot vs cover-1 | 30% | 48% | 6% | 8.4 |
| 50 | deep-shot vs cover-1 | 21% | 49% | 3% | 9.5 |
| 95 | deep-shot vs cover-1 | 4% | 48% | 2% | 10.0 |
| 15 | deep-shot vs cover-3 | 55% | 35% | 11% | 4.0 |
| 50 | deep-shot vs cover-3 | 38% | 47% | 10% | 4.4 |
| 95 | deep-shot vs cover-3 | 6% | 71% | 2% | 5.7 |

## Hot reads vs the Press Blitz, 1000 plays each (`npm run hot-read-test -- 1000`)

Fail = incomplete, interception, sack or under 2 yards. Boom = over 10 yards.

| Play | QB Offensive Insight | Avg yds | Fail % | Boom % | Hot read thrown | Sacks | Interceptions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Quick Slants | 95 | 6.5 | 26% | 11% | 89% | 4% | 1% |
| Quick Slants | 15 | 2.9 | 58% | 5% | 6% | 5% | 8% |
| Deep Shot | 95 | 6.2 | 29% | 23% | 89% | 6% | 1% |
| Deep Shot | 15 | -4.3 | 89% | 7% | 6% | 69% | 1% |
