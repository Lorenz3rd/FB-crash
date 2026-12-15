# Simulation results

Generated with `npm run matchups -- 1000`, `npm run stat-impact` and `npm run insight-test -- 1000`. Unless a row says otherwise, both sides are average generic humanoids (no random stat spread), ball on the offense's own 25 of an 80-yard field. Formation results are in [formations.md](formations.md).

## Play call vs play call

| Offense | Defense | Avg yds | Median | Success (4+) | Explosive (15+) | Comp % | Sack % | Turnover % | TD % | Broken tkl/play |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| inside-run | cover-1 | 2.2 | 2 | 9% | 0% | - | 0% | 0% | 0% | 0.13 |
| inside-run | cover-3 | 2.6 | 2.2 | 12% | 1% | - | 0% | 1% | 0% | 0.15 |
| inside-run | blitz | 0.5 | 0.3 | 1% | 0% | - | 0% | 1% | 0% | 0.13 |
| quick-slants | cover-1 | 4.6 | 3.6 | 49% | 3% | 52% | 0% | 8% | 0% | 0.06 |
| quick-slants | cover-3 | 5.0 | 5.1 | 58% | 0% | 64% | 0% | 2% | 0% | 0.07 |
| quick-slants | blitz | 2.0 | 0 | 24% | 3% | 39% | 11% | 8% | 0% | 0.11 |
| deep-shot | cover-1 | 12.8 | 5 | 51% | 45% | 56% | 0% | 4% | 0% | 0.09 |
| deep-shot | cover-3 | 5.0 | 5.4 | 58% | 6% | 64% | 0% | 6% | 0% | 0.10 |
| deep-shot | blitz | 3.8 | 0 | 30% | 27% | 40% | 25% | 3% | 0% | 0.12 |

## Stat impact

Same matchup, one group of players made weak then strong.

| Stat change | Matchup | Measure | Low | High |
| --- | --- | --- | --- | --- |
| Receiver speed (X, Z: 70 vs 95) | deep-shot vs cover-1 | avgYards | 6.3 yds | 17.6 yds |
| QB accuracy (50 vs 95) | quick-slants vs cover-1 | completionRate | 45% | 58% |
| Corner coverage (CB1, CB2: 55 vs 95) | quick-slants vs cover-1 | completionRate | 60% | 41% |
| Running back elusiveness (agility, strength: 60 vs 95) | inside-run vs cover-3 | avgYards | 1.7 yds | 4.4 yds |
| Running back Offensive Insight (15 vs 95) | inside-run vs cover-3 | stuffRate | 14% | 11% |
| QB Offensive Insight (15 vs 95) | quick-slants vs cover-1 | completionRate | 39% | 59% |
| Defensive Insight, all defenders (15 vs 95) | quick-slants vs cover-1 | completionRate | 55% | 49% |
| O-line run blocking (blocking, strength: 55 vs 95) | inside-run vs cover-1 | avgYards | 0.5 yds | 2.6 yds |
| Blitzing linebackers (LB1, LB2 speed, acceleration: 60 vs 95) | deep-shot vs blitz | sackRate | 20% | 26% |
| D-line vs the run (shedding, strength: 55 vs 95) | inside-run vs cover-3 | avgYards | 3.2 yds | 1.2 yds |
| Defensive tackling (all defenders: 45 vs 95) | inside-run vs cover-3 | avgYards | 3.2 yds | 2.3 yds |


# Offensive Insight tests

"Low stats" and "High stats" set speed, acceleration, agility, strength and carrying to the number shown.

## Running backs: Inside Run vs Cover 3 Zone, 1000 carries each

| Running back | Avg | Median | Middle 50% | Spread (std dev) | Stuffed (≤1) | 4+ yds | 15+ yds | Runs into a teammate | Defenders hit/missed per carry |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low stats (68), high Offensive Insight (95) | 2.2 | 2 | 1.5 to 2.5 | 1.6 | 13% | 7% | 0% | 10% | 1.07 |
| Low stats (68), low Offensive Insight (15) | 1.7 | 1.7 | 1.2 to 2.2 | 1.0 | 21% | 3% | 0% | 21% | 1.04 |
| Average stats (82), average Offensive Insight (65) | 3.1 | 2.5 | 1.8 to 3.3 | 3.5 | 11% | 19% | 1% | 17% | 1.24 |
| High stats (92), high Offensive Insight (95) | 6.9 | 3.4 | 2.6 to 5.8 | 11.7 | 5% | 36% | 8% | 12% | 1.41 |
| High stats (92), low Offensive Insight (15) | 3.5 | 2.8 | 2 to 3.9 | 3.2 | 8% | 25% | 2% | 24% | 1.40 |

## Quarterbacks, 1000 plays each

| QB Offensive Insight | Matchup | Forced into coverage | Completion % | Interception % | Avg yds |
| --- | --- | --- | --- | --- | --- |
| 15 | quick-slants vs cover-1 | 44% | 35% | 12% | 3.0 |
| 50 | quick-slants vs cover-1 | 33% | 42% | 10% | 3.7 |
| 95 | quick-slants vs cover-1 | 6% | 61% | 4% | 5.6 |
| 15 | quick-slants vs cover-3 | 44% | 48% | 4% | 3.4 |
| 50 | quick-slants vs cover-3 | 33% | 56% | 3% | 4.2 |
| 95 | quick-slants vs cover-3 | 6% | 74% | 0% | 5.9 |
| 15 | deep-shot vs cover-1 | 30% | 58% | 6% | 11.8 |
| 50 | deep-shot vs cover-1 | 20% | 57% | 4% | 12.3 |
| 95 | deep-shot vs cover-1 | 3% | 56% | 2% | 14.2 |
| 15 | deep-shot vs cover-3 | 61% | 39% | 13% | 5.0 |
| 50 | deep-shot vs cover-3 | 42% | 50% | 9% | 4.8 |
| 95 | deep-shot vs cover-3 | 7% | 74% | 2% | 5.1 |

