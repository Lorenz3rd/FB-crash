# Simulation results

Generated with `npm run matchups -- 1000`, `npm run stat-impact`, `npm run insight-test -- 1000` and `npm run hot-read-test -- 1000`. Unless a row says otherwise, both sides are average generic humanoids (no random stat spread), ball on the offense's own 25 of an 80-yard field. Formation results are in [formations.md](formations.md).

## Play call vs play call

| Offense | Defense | Avg yds | Median | Success (4+) | Explosive (15+) | Comp % | Sack % | Turnover % | TD % | Broken tkl/play |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| inside-run | cover-1 | 2.3 | 2.1 | 9% | 0% | - | 0% | 1% | 0% | 0.15 |
| inside-run | cover-3 | 2.7 | 2.2 | 14% | 1% | - | 0% | 1% | 0% | 0.16 |
| inside-run | blitz | 0.5 | 0.3 | 1% | 0% | - | 0% | 1% | 0% | 0.15 |
| quick-slants | cover-1 | 4.3 | 4.4 | 51% | 2% | 52% | 0% | 6% | 0% | 0.07 |
| quick-slants | cover-3 | 5.9 | 5.7 | 62% | 1% | 62% | 0% | 2% | 0% | 0.07 |
| quick-slants | blitz | 5.7 | 6.6 | 56% | 9% | 66% | 10% | 3% | 0% | 0.17 |
| deep-shot | cover-1 | 9.8 | 0 | 40% | 35% | 40% | 0% | 5% | 0% | 0.07 |
| deep-shot | cover-3 | 6.0 | 7.2 | 64% | 6% | 64% | 0% | 5% | 0% | 0.10 |
| deep-shot | blitz | 4.3 | 6.3 | 52% | 11% | 73% | 24% | 1% | 0% | 0.20 |

## Stat impact

Same matchup, one group of players made weak then strong.

| Stat change | Matchup | Measure | Low | High |
| --- | --- | --- | --- | --- |
| Receiver speed (X, Z: 70 vs 95) | deep-shot vs cover-1 | avgYards | 5.9 yds | 11.4 yds |
| QB accuracy (50 vs 95) | quick-slants vs cover-1 | completionRate | 44% | 57% |
| Corner coverage (CB1, CB2: 55 vs 95) | quick-slants vs cover-1 | completionRate | 52% | 47% |
| Running back elusiveness (agility, strength: 60 vs 95) | inside-run vs cover-3 | avgYards | 1.8 yds | 4.5 yds |
| Running back Offensive Insight (15 vs 95) | inside-run vs cover-3 | stuffRate | 13% | 10% |
| QB Offensive Insight (15 vs 95) | quick-slants vs cover-1 | completionRate | 34% | 62% |
| Defensive Insight, all defenders (15 vs 95) | quick-slants vs cover-1 | completionRate | 54% | 48% |
| O-line run blocking (blocking, strength: 55 vs 95) | inside-run vs cover-1 | avgYards | 0.5 yds | 2.5 yds |
| Blitzing linebackers (LB1, LB2 speed, acceleration: 60 vs 95) | deep-shot vs blitz | sackRate | 27% | 28% |
| D-line vs the run (shedding, strength: 55 vs 95) | inside-run vs cover-3 | avgYards | 3.4 yds | 1.3 yds |
| Defensive tackling (all defenders: 45 vs 95) | inside-run vs cover-3 | avgYards | 3.5 yds | 2.3 yds |

# Offensive Insight tests

"Low stats" and "High stats" set speed, acceleration, agility, strength and carrying to the number shown.

## Running backs: Inside Run vs Cover 3 Zone, 1000 carries each

| Running back | Avg | Median | Middle 50% | Spread (std dev) | Stuffed (≤1) | 4+ yds | 15+ yds | Runs into a teammate | Defenders hit/missed per carry |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low stats (68), high Offensive Insight (95) | 2.1 | 2 | 1.5 to 2.5 | 1.4 | 12% | 7% | 0% | 10% | 1.06 |
| Low stats (68), low Offensive Insight (15) | 1.7 | 1.7 | 1.2 to 2.2 | 0.9 | 21% | 2% | 0% | 22% | 1.04 |
| Average stats (82), average Offensive Insight (65) | 3.1 | 2.5 | 1.8 to 3.4 | 3.0 | 11% | 19% | 1% | 16% | 1.25 |
| High stats (92), high Offensive Insight (95) | 7.6 | 3.4 | 2.6 to 6.1 | 12.7 | 5% | 37% | 9% | 11% | 1.44 |
| High stats (92), low Offensive Insight (15) | 3.5 | 2.8 | 2 to 4.3 | 3.1 | 8% | 27% | 2% | 23% | 1.41 |

## Quarterbacks, 1000 plays each

| QB Offensive Insight | Matchup | Forced into coverage | Completion % | Interception % | Avg yds |
| --- | --- | --- | --- | --- | --- |
| 15 | quick-slants vs cover-1 | 39% | 34% | 11% | 2.6 |
| 50 | quick-slants vs cover-1 | 29% | 44% | 9% | 3.4 |
| 95 | quick-slants vs cover-1 | 4% | 65% | 3% | 5.6 |
| 15 | quick-slants vs cover-3 | 39% | 45% | 2% | 3.3 |
| 50 | quick-slants vs cover-3 | 30% | 55% | 1% | 4.5 |
| 95 | quick-slants vs cover-3 | 4% | 78% | 0% | 7.4 |
| 15 | deep-shot vs cover-1 | 33% | 48% | 6% | 9.7 |
| 50 | deep-shot vs cover-1 | 23% | 46% | 5% | 10.2 |
| 95 | deep-shot vs cover-1 | 4% | 45% | 3% | 11.9 |
| 15 | deep-shot vs cover-3 | 60% | 39% | 11% | 5.2 |
| 50 | deep-shot vs cover-3 | 42% | 52% | 8% | 5.6 |
| 95 | deep-shot vs cover-3 | 6% | 79% | 1% | 6.6 |

## Hot reads vs the Press Blitz, 1000 plays each (`npm run hot-read-test -- 1000`)

Fail = incomplete, interception, sack or under 2 yards. Boom = over 10 yards.

| Play | QB Offensive Insight | Avg yds | Fail % | Boom % | Hot read thrown | Sacks | Interceptions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Quick Slants | 95 | 9.1 | 23% | 39% | 88% | 3% | 1% |
| Quick Slants | 15 | 3.2 | 64% | 11% | 6% | 4% | 9% |
| Deep Shot | 95 | 6.9 | 31% | 31% | 89% | 4% | 0% |
| Deep Shot | 15 | -0.0 | 79% | 16% | 6% | 51% | 2% |
