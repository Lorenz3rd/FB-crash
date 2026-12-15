# Simulation results

Generated with `npm run matchups -- 1000`, `npm run stat-impact` and `npm run insight-test -- 1000`. Unless a row says otherwise, both sides are average generic humanoids (no random stat spread), ball on the offense's own 25.

## Play call vs play call

| Offense | Defense | Avg yds | Median | Success (4+) | Explosive (15+) | Comp % | Sack % | Turnover % | TD % | Broken tkl/play |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| inside-run | cover-1 | 3.4 | 2 | 13% | 2% | - | 0% | 1% | 1% | 0.14 |
| inside-run | cover-3 | 3.3 | 2.3 | 15% | 2% | - | 0% | 1% | 0% | 0.15 |
| inside-run | blitz | 0.2 | 0.3 | 0% | 0% | - | 0% | 0% | 0% | 0.12 |
| quick-slants | cover-1 | 4.9 | 3.7 | 50% | 2% | 52% | 0% | 4% | 0% | 0.08 |
| quick-slants | cover-3 | 5.2 | 5.5 | 64% | 0% | 68% | 0% | 1% | 0% | 0.12 |
| quick-slants | blitz | 1.3 | 0 | 21% | 2% | 44% | 17% | 5% | 0% | 0.11 |
| deep-shot | cover-1 | 9.2 | 0 | 34% | 33% | 35% | 0% | 4% | 0% | 0.05 |
| deep-shot | cover-3 | 6.5 | 7.4 | 77% | 3% | 78% | 0% | 1% | 0% | 0.10 |
| deep-shot | blitz | 3.1 | 0 | 26% | 24% | 34% | 22% | 5% | 0% | 0.09 |

## Stat impact

Same matchup, one group of players made weak then strong.

| Stat change | Matchup | Measure | Low | High |
| --- | --- | --- | --- | --- |
| Receiver speed (X, Z: 70 vs 95) | deep-shot vs cover-1 | avgYards | 6.7 yds | 12.8 yds |
| QB accuracy (50 vs 95) | quick-slants vs cover-1 | completionRate | 43% | 58% |
| Corner coverage (CB1, CB2: 55 vs 95) | quick-slants vs cover-1 | completionRate | 54% | 49% |
| Running back elusiveness (agility, strength: 60 vs 95) | inside-run vs cover-3 | avgYards | 1.9 yds | 8.1 yds |
| Running back Offensive Insight (15 vs 95) | inside-run vs cover-3 | stuffRate | 14% | 7% |
| QB Offensive Insight (15 vs 95) | quick-slants vs cover-1 | completionRate | 48% | 55% |
| Defensive Insight, all defenders (15 vs 95) | quick-slants vs cover-1 | completionRate | 58% | 47% |
| O-line run blocking (blocking, strength: 55 vs 95) | inside-run vs cover-1 | avgYards | 0.7 yds | 3.7 yds |
| Blitzing linebackers (LB1, LB2 speed, acceleration: 60 vs 95) | deep-shot vs blitz | sackRate | 25% | 27% |
| D-line vs the run (shedding, strength: 55 vs 95) | inside-run vs cover-3 | avgYards | 4.3 yds | 1.8 yds |
| Defensive tackling (all defenders: 45 vs 95) | inside-run vs cover-3 | avgYards | 5.9 yds | 2.4 yds |


## Offensive Insight test (running backs)

"Low stats" and "High stats" set speed, acceleration, agility, strength and carrying to the number shown.

Inside Run vs Cover 3 Zone, 1000 carries each

| Running back | Avg | Median | Middle 50% | Spread (std dev) | Stuffed (≤1) | 4+ yds | 15+ yds |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Low stats (68), high Offensive Insight (95) | 2.3 | 2.1 | 1.7 to 2.5 | 2.3 | 9% | 8% | 0% |
| Low stats (68), low Offensive Insight (15) | 1.8 | 1.7 | 1.3 to 2.2 | 1.4 | 18% | 5% | 0% |
| Average stats (82), average Offensive Insight (65) | 4.7 | 2.6 | 2.1 to 3.8 | 9.0 | 7% | 22% | 4% |
| High stats (92), high Offensive Insight (95) | 13.2 | 3.9 | 2.9 to 7 | 23.5 | 2% | 49% | 13% |
| High stats (92), low Offensive Insight (15) | 6.0 | 3 | 2.2 to 5.1 | 11.7 | 7% | 31% | 6% |

Inside Run vs Cover 1 Man, 1000 carries each

| Running back | Avg | Median | Middle 50% | Spread (std dev) | Stuffed (≤1) | 4+ yds | 15+ yds |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Low stats (68), high Offensive Insight (95) | 2.2 | 1.8 | 1.4 to 2.2 | 3.5 | 12% | 5% | 1% |
| Low stats (68), low Offensive Insight (15) | 1.7 | 1.7 | 1.1 to 2.1 | 1.7 | 23% | 3% | 0% |
| Average stats (82), average Offensive Insight (65) | 4.3 | 2.5 | 1.8 to 3.3 | 9.6 | 10% | 18% | 3% |
| High stats (92), high Offensive Insight (95) | 10.9 | 3.1 | 2.4 to 6.1 | 21.3 | 3% | 38% | 11% |
| High stats (92), low Offensive Insight (15) | 5.4 | 2.8 | 2.2 to 4.2 | 11.1 | 10% | 26% | 5% |

