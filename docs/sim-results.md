# Simulation results

Generated with `npm run matchups -- 1000`, `npm run stat-impact` and `npm run insight-test -- 1000`. Unless a row says otherwise, both sides are average generic humanoids (no random stat spread), ball on the offense's own 25 of an 80-yard field.

## Play call vs play call

| Offense | Defense | Avg yds | Median | Success (4+) | Explosive (15+) | Comp % | Sack % | Turnover % | TD % | Broken tkl/play |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| inside-run | cover-1 | 2.9 | 2.1 | 14% | 1% | - | 0% | 0% | 1% | 0.15 |
| inside-run | cover-3 | 3.4 | 2.3 | 16% | 2% | - | 0% | 1% | 0% | 0.16 |
| inside-run | blitz | 0.4 | 0.3 | 0% | 0% | - | 0% | 1% | 0% | 0.13 |
| quick-slants | cover-1 | 4.8 | 0 | 48% | 2% | 50% | 0% | 3% | 0% | 0.06 |
| quick-slants | cover-3 | 5.3 | 5.5 | 66% | 0% | 71% | 0% | 1% | 0% | 0.10 |
| quick-slants | blitz | 1.3 | 0 | 22% | 2% | 45% | 19% | 6% | 0% | 0.12 |
| deep-shot | cover-1 | 10.4 | 0 | 35% | 34% | 37% | 0% | 6% | 0% | 0.07 |
| deep-shot | cover-3 | 6.1 | 6.9 | 72% | 4% | 77% | 0% | 0% | 0% | 0.11 |
| deep-shot | blitz | 3.4 | 0 | 26% | 26% | 36% | 25% | 4% | 0% | 0.09 |

## Stat impact

Same matchup, one group of players made weak then strong.

| Stat change | Matchup | Measure | Low | High |
| --- | --- | --- | --- | --- |
| Receiver speed (X, Z: 70 vs 95) | deep-shot vs cover-1 | avgYards | 8.4 yds | 11.7 yds |
| QB accuracy (50 vs 95) | quick-slants vs cover-1 | completionRate | 43% | 54% |
| Corner coverage (CB1, CB2: 55 vs 95) | quick-slants vs cover-1 | completionRate | 57% | 46% |
| Running back elusiveness (agility, strength: 60 vs 95) | inside-run vs cover-3 | avgYards | 1.8 yds | 7.5 yds |
| Running back Offensive Insight (15 vs 95) | inside-run vs cover-3 | stuffRate | 14% | 7% |
| QB Offensive Insight (15 vs 95) | quick-slants vs cover-1 | completionRate | 50% | 51% |
| Defensive Insight, all defenders (15 vs 95) | quick-slants vs cover-1 | completionRate | 56% | 51% |
| O-line run blocking (blocking, strength: 55 vs 95) | inside-run vs cover-1 | avgYards | 1.0 yds | 3.9 yds |
| Blitzing linebackers (LB1, LB2 speed, acceleration: 60 vs 95) | deep-shot vs blitz | sackRate | 22% | 26% |
| D-line vs the run (shedding, strength: 55 vs 95) | inside-run vs cover-3 | avgYards | 4.4 yds | 1.6 yds |
| Defensive tackling (all defenders: 45 vs 95) | inside-run vs cover-3 | avgYards | 4.6 yds | 2.5 yds |


## Offensive Insight test (running backs)

"Low stats" and "High stats" set speed, acceleration, agility, strength and carrying to the number shown.

Inside Run vs Cover 3 Zone, 1000 carries each

| Running back | Avg | Median | Middle 50% | Spread (std dev) | Stuffed (≤1) | 4+ yds | 15+ yds |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Low stats (68), high Offensive Insight (95) | 2.4 | 2 | 1.6 to 2.8 | 3.1 | 9% | 7% | 1% |
| Low stats (68), low Offensive Insight (15) | 1.9 | 1.7 | 1.3 to 2.2 | 1.7 | 20% | 5% | 0% |
| Average stats (82), average Offensive Insight (65) | 3.9 | 2.6 | 2 to 3.6 | 6.4 | 8% | 20% | 3% |
| High stats (92), high Offensive Insight (95) | 8.8 | 3.5 | 2.6 to 6.4 | 14.9 | 3% | 40% | 10% |
| High stats (92), low Offensive Insight (15) | 5.6 | 2.9 | 2.2 to 4.7 | 9.7 | 7% | 29% | 7% |

Inside Run vs Cover 1 Man, 1000 carries each

| Running back | Avg | Median | Middle 50% | Spread (std dev) | Stuffed (≤1) | 4+ yds | 15+ yds |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Low stats (68), high Offensive Insight (95) | 2.1 | 1.7 | 1.4 to 2.2 | 2.8 | 13% | 7% | 0% |
| Low stats (68), low Offensive Insight (15) | 1.8 | 1.7 | 1.2 to 2.3 | 1.9 | 23% | 4% | 0% |
| Average stats (82), average Offensive Insight (65) | 3.9 | 2.5 | 1.8 to 3.3 | 7.4 | 10% | 20% | 3% |
| High stats (92), high Offensive Insight (95) | 8.3 | 3.1 | 2.4 to 5.7 | 14.9 | 4% | 34% | 10% |
| High stats (92), low Offensive Insight (15) | 5.1 | 2.8 | 2.1 to 3.9 | 9.2 | 10% | 24% | 6% |

