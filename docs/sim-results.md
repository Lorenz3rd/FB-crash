# Simulation results

Generated with `npm run matchups -- 1000`, `npm run stat-impact`, `npm run insight-test -- 1000` and `npm run hot-read-test -- 1000`. Unless a row says otherwise, both sides are average generic humanoids (no random stat spread), ball on the offense's own 25 of an 80-yard field. Formation results are in [formations.md](formations.md).

## Play call vs play call

| Offense | Defense | Avg yds | Median | Success (4+) | Explosive (15+) | Comp % | Sack % | Turnover % | TD % | Broken tkl/play |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| inside-run | cover-1 | 2.2 | 2.1 | 8% | 0% | - | 0% | 1% | 0% | 0.12 |
| inside-run | cover-3 | 2.7 | 2.2 | 14% | 1% | - | 0% | 1% | 0% | 0.14 |
| inside-run | blitz | 0.6 | 0.2 | 1% | 1% | - | 0% | 1% | 0% | 0.12 |
| quick-slants | cover-1 | 4.0 | 4.5 | 52% | 1% | 53% | 0% | 7% | 0% | 0.06 |
| quick-slants | cover-3 | 5.8 | 5.7 | 62% | 0% | 63% | 0% | 2% | 0% | 0.05 |
| quick-slants | blitz | 4.6 | 5.6 | 56% | 5% | 66% | 11% | 5% | 0% | 0.18 |
| deep-shot | cover-1 | 10.3 | 3.4 | 48% | 34% | 50% | 0% | 4% | 0% | 0.09 |
| deep-shot | cover-3 | 5.4 | 6.6 | 61% | 5% | 62% | 0% | 5% | 0% | 0.06 |
| deep-shot | blitz | 3.7 | 2.5 | 49% | 7% | 70% | 25% | 1% | 0% | 0.18 |

## Stat impact

Same matchup, one group of players made weak then strong.

| Stat change | Matchup | Measure | Low | High |
| --- | --- | --- | --- | --- |
| Receiver speed (X, Z: 70 vs 95) | deep-shot vs cover-1 | avgYards | 5.4 yds | 13.4 yds |
| QB Throw (50 vs 95) | quick-slants vs cover-1 | completionRate | 37% | 61% |
| Corner coverage (CB1, CB2 agility, catch: 55 vs 95) | quick-slants vs cover-1 | completionRate | 59% | 50% |
| Running back elusiveness (speed, agility, strength: 60 vs 95) | inside-run vs cover-3 | avgYards | 1.5 yds | 5.5 yds |
| Running back Offensive Insight (15 vs 95) | inside-run vs cover-3 | stuffRate | 22% | 12% |
| QB Offensive Insight (15 vs 95) | quick-slants vs cover-1 | completionRate | 38% | 67% |
| Defensive Insight, all defenders (15 vs 95) | quick-slants vs cover-1 | completionRate | 58% | 37% |
| O-line run blocking (block, strength: 55 vs 95) | inside-run vs cover-1 | avgYards | 0.7 yds | 2.6 yds |
| Blitzing linebackers (LB1, LB2 speed: 60 vs 95) | deep-shot vs blitz | sackRate | 26% | 28% |
| D-line vs the run (block, strength: 55 vs 95) | inside-run vs cover-3 | avgYards | 3.3 yds | 1.9 yds |
| Defensive tackling (all defenders, tackle: 45 vs 95) | inside-run vs cover-3 | avgYards | 3.7 yds | 2.1 yds |

# Offensive Insight tests

"Low stats" and "High stats" set speed, agility and strength to the number shown.

## Running backs: Inside Run vs Cover 3 Zone, 1000 carries each

| Running back | Avg | Median | Middle 50% | Spread (std dev) | Stuffed (≤1) | 4+ yds | 15+ yds | Runs into a teammate | Defenders hit/missed per carry |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low stats (68), high Offensive Insight (95) | 2.5 | 2.3 | 1.7 to 2.9 | 1.8 | 11% | 9% | 0% | 12% | 1.06 |
| Low stats (68), low Offensive Insight (15) | 1.5 | 1.5 | 1 to 2 | 1.0 | 26% | 2% | 0% | 19% | 1.05 |
| Average stats (82), average Offensive Insight (65) | 3.3 | 2.7 | 2 to 3.7 | 3.0 | 8% | 22% | 1% | 16% | 1.24 |
| High stats (92), high Offensive Insight (95) | 7.6 | 3.9 | 2.9 to 6.6 | 11.9 | 5% | 45% | 9% | 13% | 1.41 |
| High stats (92), low Offensive Insight (15) | 3.2 | 2.5 | 1.9 to 3.5 | 2.8 | 8% | 22% | 1% | 25% | 1.41 |

## Quarterbacks, 1000 plays each

| QB Offensive Insight | Matchup | Forced into coverage | Completion % | Interception % | Avg yds |
| --- | --- | --- | --- | --- | --- |
| 15 | quick-slants vs cover-1 | 40% | 35% | 9% | 2.7 |
| 50 | quick-slants vs cover-1 | 29% | 45% | 9% | 3.8 |
| 95 | quick-slants vs cover-1 | 5% | 70% | 4% | 5.5 |
| 15 | quick-slants vs cover-3 | 41% | 43% | 4% | 3.3 |
| 50 | quick-slants vs cover-3 | 30% | 50% | 2% | 4.6 |
| 95 | quick-slants vs cover-3 | 5% | 76% | 0% | 4.9 |
| 15 | deep-shot vs cover-1 | 34% | 48% | 6% | 9.2 |
| 50 | deep-shot vs cover-1 | 24% | 49% | 5% | 9.9 |
| 95 | deep-shot vs cover-1 | 5% | 53% | 2% | 11.3 |
| 15 | deep-shot vs cover-3 | 62% | 37% | 14% | 4.9 |
| 50 | deep-shot vs cover-3 | 42% | 52% | 8% | 5.5 |
| 95 | deep-shot vs cover-3 | 6% | 77% | 1% | 6.0 |

## Hot reads vs the Press Blitz, 1000 plays each (`npm run hot-read-test -- 1000`)

Fail = incomplete, interception, sack or under 2 yards. Boom = over 10 yards.

| Play | QB Offensive Insight | Avg yds | Fail % | Boom % | Hot read thrown | Sacks | Interceptions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Quick Slants | 95 | 7.4 | 25% | 16% | 79% | 1% | 2% |
| Quick Slants | 15 | 3.3 | 58% | 6% | 3% | 1% | 11% |
| Deep Shot | 95 | 7.4 | 47% | 45% | 87% | 6% | 2% |
| Deep Shot | 15 | -2.3 | 84% | 10% | 6% | 61% | 1% |
