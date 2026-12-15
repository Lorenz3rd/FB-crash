# Simulation results

Generated with `npm run matchups -- 1000`, `npm run stat-impact`, `npm run insight-test -- 1000` and `npm run hot-read-test -- 1000`. Unless a row says otherwise, both sides are average generic humanoids (no random stat spread), ball on the offense's own 25 of an 80-yard field. Formation results are in [formations.md](formations.md).

## Play call vs play call

| Offense | Defense | Avg yds | Median | Success (4+) | Explosive (15+) | Comp % | Sack % | Turnover % | TD % | Broken tkl/play |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| inside-run | cover-1 | 2.3 | 2.1 | 8% | 1% | - | 0% | 1% | 0% | 0.14 |
| inside-run | cover-3 | 2.6 | 2.2 | 13% | 1% | - | 0% | 1% | 0% | 0.15 |
| inside-run | blitz | 0.5 | 0.3 | 1% | 0% | - | 0% | 1% | 0% | 0.14 |
| quick-slants | cover-1 | 5.0 | 5.5 | 56% | 3% | 59% | 0% | 4% | 0% | 0.07 |
| quick-slants | cover-3 | 5.3 | 5.1 | 61% | 1% | 64% | 0% | 1% | 0% | 0.07 |
| quick-slants | blitz | 4.7 | 1.7 | 43% | 7% | 53% | 3% | 7% | 0% | 0.14 |
| deep-shot | cover-1 | 9.4 | 0 | 44% | 32% | 49% | 0% | 3% | 0% | 0.09 |
| deep-shot | cover-3 | 6.5 | 7.8 | 65% | 5% | 67% | 0% | 5% | 0% | 0.09 |
| deep-shot | blitz | 7.6 | 8.2 | 65% | 17% | 73% | 5% | 1% | 0% | 0.16 |

## Stat impact

Same matchup, one group of players made weak then strong.

| Stat change | Matchup | Measure | Low | High |
| --- | --- | --- | --- | --- |
| Receiver speed (X, Z: 70 vs 95) | deep-shot vs cover-1 | avgYards | 6.2 yds | 12.2 yds |
| QB accuracy (50 vs 95) | quick-slants vs cover-1 | completionRate | 54% | 60% |
| Corner coverage (CB1, CB2: 55 vs 95) | quick-slants vs cover-1 | completionRate | 55% | 54% |
| Running back elusiveness (agility, strength: 60 vs 95) | inside-run vs cover-3 | avgYards | 1.7 yds | 4.6 yds |
| Running back Offensive Insight (15 vs 95) | inside-run vs cover-3 | stuffRate | 13% | 12% |
| QB Offensive Insight (15 vs 95) | quick-slants vs cover-1 | completionRate | 38% | 67% |
| Defensive Insight, all defenders (15 vs 95) | quick-slants vs cover-1 | completionRate | 66% | 57% |
| O-line run blocking (blocking, strength: 55 vs 95) | inside-run vs cover-1 | avgYards | 0.5 yds | 2.5 yds |
| Blitzing linebackers (LB1, LB2 speed, acceleration: 60 vs 95) | deep-shot vs blitz | sackRate | 6% | 4% |
| D-line vs the run (shedding, strength: 55 vs 95) | inside-run vs cover-3 | avgYards | 3.3 yds | 1.2 yds |
| Defensive tackling (all defenders: 45 vs 95) | inside-run vs cover-3 | avgYards | 3.3 yds | 2.3 yds |

# Offensive Insight tests

"Low stats" and "High stats" set speed, acceleration, agility, strength and carrying to the number shown.

## Running backs: Inside Run vs Cover 3 Zone, 1000 carries each

| Running back | Avg | Median | Middle 50% | Spread (std dev) | Stuffed (≤1) | 4+ yds | 15+ yds | Runs into a teammate | Defenders hit/missed per carry |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Low stats (68), high Offensive Insight (95) | 2.1 | 2 | 1.5 to 2.5 | 1.4 | 12% | 6% | 0% | 11% | 1.07 |
| Low stats (68), low Offensive Insight (15) | 1.7 | 1.7 | 1.2 to 2.2 | 1.0 | 22% | 3% | 0% | 21% | 1.04 |
| Average stats (82), average Offensive Insight (65) | 3.3 | 2.5 | 1.8 to 3.6 | 4.0 | 12% | 21% | 2% | 17% | 1.25 |
| High stats (92), high Offensive Insight (95) | 6.9 | 3.4 | 2.6 to 5.8 | 11.6 | 6% | 35% | 8% | 12% | 1.42 |
| High stats (92), low Offensive Insight (15) | 3.5 | 2.8 | 2 to 4.1 | 3.0 | 8% | 26% | 2% | 24% | 1.40 |

## Quarterbacks, 1000 plays each

| QB Offensive Insight | Matchup | Forced into coverage | Completion % | Interception % | Avg yds |
| --- | --- | --- | --- | --- | --- |
| 15 | quick-slants vs cover-1 | 39% | 37% | 10% | 2.8 |
| 50 | quick-slants vs cover-1 | 29% | 46% | 8% | 3.8 |
| 95 | quick-slants vs cover-1 | 5% | 69% | 3% | 6.1 |
| 15 | quick-slants vs cover-3 | 37% | 47% | 2% | 3.1 |
| 50 | quick-slants vs cover-3 | 29% | 54% | 1% | 4.1 |
| 95 | quick-slants vs cover-3 | 5% | 73% | 0% | 6.3 |
| 15 | deep-shot vs cover-1 | 30% | 53% | 6% | 10.0 |
| 50 | deep-shot vs cover-1 | 20% | 52% | 4% | 10.2 |
| 95 | deep-shot vs cover-1 | 3% | 51% | 1% | 10.6 |
| 15 | deep-shot vs cover-3 | 56% | 39% | 14% | 5.1 |
| 50 | deep-shot vs cover-3 | 37% | 52% | 10% | 5.6 |
| 95 | deep-shot vs cover-3 | 6% | 76% | 2% | 6.9 |

## Hot reads vs the Press Blitz, 1000 plays each (`npm run hot-read-test -- 1000`)

Fail = incomplete, interception, sack or under 2 yards. Boom = over 10 yards.

| Play | QB Offensive Insight | Avg yds | Fail % | Boom % | Hot read thrown | Sacks | Interceptions |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Quick Slants | 95 | 3.5 | 46% | 6% | 92% | 1% | 2% |
| Quick Slants | 15 | 2.3 | 61% | 3% | 30% | 2% | 7% |
| Deep Shot | 95 | 6.2 | 32% | 24% | 93% | 2% | 0% |
| Deep Shot | 15 | 3.5 | 56% | 21% | 30% | 14% | 1% |
