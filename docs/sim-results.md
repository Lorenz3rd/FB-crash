# Simulation results

Generated with `npm run matchups -- 1000`, `npm run stat-impact`, `npm run insight-test -- 1000` and `npm run hot-read-test -- 1000`. Unless a row says otherwise, both sides are average generic humanoids (no random stat spread), ball on the offense's own 25 of an 80-yard field. Formation results are in [formations.md](formations.md).

## Play call vs play call

| Offense | Defense | Avg yds | Median | Success (4+) | Explosive (15+) | Comp % | Sack % | Turnover % | TD % | Broken tkl/play |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| inside-run | cover-1 | 2.4 | 2.1 | 12% | 1% | - | 0% | 1% | 0% | 0.20 |
| inside-run | cover-3 | 2.9 | 2.4 | 18% | 1% | - | 0% | 1% | 0% | 0.19 |
| inside-run | blitz | 0.7 | 0.3 | 2% | 1% | - | 0% | 1% | 0% | 0.18 |
| quick-slants | cover-1 | 4.0 | 4.7 | 53% | 2% | 53% | 0% | 7% | 0% | 0.08 |
| quick-slants | cover-3 | 6.0 | 5.8 | 62% | 1% | 63% | 0% | 1% | 0% | 0.14 |
| quick-slants | blitz | 4.3 | 5.6 | 56% | 3% | 66% | 11% | 5% | 0% | 0.12 |
| deep-shot | cover-1 | 10.2 | 3.2 | 48% | 34% | 50% | 0% | 4% | 0% | 0.04 |
| deep-shot | cover-3 | 5.4 | 6.7 | 61% | 5% | 62% | 0% | 5% | 0% | 0.10 |
| deep-shot | blitz | 3.6 | 2.2 | 48% | 6% | 71% | 26% | 2% | 0% | 0.17 |

## Stat impact

Same matchup, one group of players made weak then strong.

| Stat change | Matchup | Measure | Low | High |
| --- | --- | --- | --- | --- |
| Receiver speed (X, Z: 70 vs 95) | deep-shot vs cover-1 | avgYards | 5.5 yds | 13.4 yds |
| QB Throw (50 vs 95) | quick-slants vs cover-1 | completionRate | 37% | 61% |
| Corner coverage (CB1, CB2 agility, catch: 55 vs 95) | quick-slants vs cover-1 | completionRate | 59% | 49% |
| Running back elusiveness (speed, agility, strength: 60 vs 95) | inside-run vs cover-3 | avgYards | 1.5 yds | 5.5 yds |
| Running back Offensive Insight (15 vs 95) | inside-run vs cover-3 | stuffRate | 23% | 11% |
| QB Offensive Insight (15 vs 95) | quick-slants vs cover-1 | completionRate | 38% | 67% |
| Defensive Insight, all defenders (15 vs 95) | quick-slants vs cover-1 | completionRate | 58% | 37% |
| O-line run blocking (block, strength: 55 vs 95) | inside-run vs cover-1 | avgYards | 0.8 yds | 2.8 yds |
| Blitzing linebackers (LB1, LB2 speed: 60 vs 95) | deep-shot vs blitz | sackRate | 28% | 27% |
| D-line vs the run (block, strength: 55 vs 95) | inside-run vs cover-3 | avgYards | 3.6 yds | 2.3 yds |
| Defensive tackling (all defenders, tackle: 45 vs 95) | inside-run vs cover-3 | avgYards | 4.3 yds | 2.3 yds |

# Offensive Insight tests

"Low stats" and "High stats" set speed, agility and strength to the number shown.

## Running backs: Inside Run vs Cover 3 Zone, 1000 carries each

| Running back | Avg | Median | Middle 50% | Spread (std dev) | Stuffed (≤1) | 4+ yds | 15+ yds | Runs into a teammate | Defenders hit/missed per carry |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low stats (68), high Offensive Insight (95) | 2.6 | 2.4 | 1.7 to 2.9 | 2.1 | 10% | 11% | 1% | 12% | 1.11 |
| Low stats (68), low Offensive Insight (15) | 1.5 | 1.5 | 1 to 2 | 0.9 | 26% | 2% | 0% | 19% | 1.06 |
| Average stats (82), average Offensive Insight (65) | 3.4 | 2.7 | 2 to 3.8 | 3.6 | 9% | 23% | 2% | 16% | 1.26 |
| High stats (92), high Offensive Insight (95) | 10.2 | 4.2 | 3 to 7.1 | 14.9 | 5% | 51% | 16% | 13% | 1.62 |
| High stats (92), low Offensive Insight (15) | 3.2 | 2.6 | 1.9 to 3.6 | 2.7 | 8% | 22% | 1% | 25% | 1.36 |

## Quarterbacks, 1000 plays each

| QB Offensive Insight | Matchup | Forced into coverage | Completion % | Interception % | Avg yds |
| --- | --- | --- | --- | --- | --- |
| 15 | quick-slants vs cover-1 | 40% | 34% | 9% | 2.6 |
| 50 | quick-slants vs cover-1 | 29% | 45% | 9% | 3.6 |
| 95 | quick-slants vs cover-1 | 5% | 70% | 4% | 5.4 |
| 15 | quick-slants vs cover-3 | 41% | 43% | 4% | 3.5 |
| 50 | quick-slants vs cover-3 | 30% | 50% | 2% | 4.8 |
| 95 | quick-slants vs cover-3 | 5% | 76% | 0% | 5.2 |
| 15 | deep-shot vs cover-1 | 34% | 48% | 6% | 9.2 |
| 50 | deep-shot vs cover-1 | 24% | 48% | 5% | 9.8 |
| 95 | deep-shot vs cover-1 | 5% | 53% | 2% | 11.3 |
| 15 | deep-shot vs cover-3 | 62% | 37% | 14% | 5.0 |
| 50 | deep-shot vs cover-3 | 42% | 52% | 8% | 5.5 |
| 95 | deep-shot vs cover-3 | 6% | 77% | 1% | 6.0 |

## Hot reads vs the Press Blitz, 1000 plays each (`npm run hot-read-test -- 1000`)

Fail = incomplete, interception, sack or under 2 yards. Boom = over 10 yards.

| Play | QB Offensive Insight | Avg yds | Fail % | Boom % | Hot read thrown | Sacks | Interceptions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Quick Slants | 95 | 7.2 | 24% | 14% | 79% | 1% | 2% |
| Quick Slants | 15 | 2.9 | 58% | 4% | 3% | 1% | 11% |
| Deep Shot | 95 | 7.5 | 46% | 46% | 87% | 6% | 2% |
| Deep Shot | 15 | -2.7 | 85% | 10% | 6% | 63% | 2% |
