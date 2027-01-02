# FB Crash

A 7 v 7 football party game. The game runs on a PC and players call plays for their team from their phones. Characters come from many different worlds (an original roster, coming later).

This repo currently holds **step 1: the play simulation**. Each snap is simulated tick by tick, and every outcome (blocks, routes, throws, catches, tackles) comes from the individual players' stats. There are no graphics yet beyond a top-down debug replay.

## Roadmap

1. **Stats-driven play simulation** (this step)
2. Watch plays in 3D
3. Phone play calling (Head-To-Head, first version)
4. Game setup and character creation

## Playing a game

Open **https://lorenz3rd.github.io/FB-crash/**. The home screen has two options:

- **Exhibition:** a normal timed game. Pick the quarter length (1 to 10 minutes, default 2) on the menu, then four quarters. The clock only runs during a play and stops after every play, pass or run; one simulated second is one game second. The toss winner receives the opening kickoff, the other team the second-half kickoff, and every score is followed by a kickoff. You can punt on 4th down and try a field goal (3 points) on any down in range; the button shows the length and your kicker's odds. The CPU kicks on its own. Interceptions, fumbles, punts and turnovers on downs give the other team the ball where the play ended. There is no overtime yet (a tie stays a tie) and the extra point is automatic.
  - **Kicking** (`src/sim/kick.ts`): Strength sets the distance and Agility the accuracy. Each team's best kicker for the job is sent out, and its best returner. Returns are simulated from the usual stats: Speed and Agility to run, Block for the return team, Tackle for the coverage. Field goals can be blocked. There are no onside kicks, fakes, muffed catches or blocked punts yet. `npm run kicks` prints averages by Strength and Agility.
- **Quick Crash** (the original short game): **Play game** starts right away with default stats; **Customize rosters** opens a table of every position's nine stats for your team and the CPU team, then **Confirm rosters and start**. You call the coin toss; the winner chooses to receive (offense first) or defer. Each team gets two drives, alternating, and every drive starts at the offense's own 20. Four downs to gain 10 yards. A touchdown is 7 points (no kicking yet, so the extra point is automatic), a safety is 2 for the defense, and an interception, fumble or failed 4th down ends the drive. Before each snap you pick one of 12 offensive plays or 12 defensive calls (every formation with every coverage); the CPU picks at random. Each play is shown in 3D, then the scoreboard updates. Most points after four drives wins (a tie is possible for now).
- **Couch:** Xbox controllers on the PC, no phones (see below).
- **Head-To-Head:** two players call plays from their phones (see below).
- **Developer:** the sim test page below (`dev.html`).

The rules are in `src/game/quickcrash.ts` and `src/game/exhibition.ts` (no UI, tested in `tests/quickcrash.test.ts` and `tests/exhibition.test.ts`), the game's 12 + 12 plays in `src/game/playbook.ts`, and the screens in `web/index.html` and `web/game.ts`. The three extra offensive plays (Jet Sweep, QB Power, Verticals) and the Cover 2 coverage live only in the game playbook, so the developer page's lists are unchanged.

## Couch (Xbox controllers)

Plug in or pair Xbox controllers (USB or Bluetooth; any controller the browser reports with the standard layout works), open **Couch** on the home screen and press a button on each controller to join. Choose **1 Player vs CPU** or **2 Players**, 7 v 7 or 11 v 11 and the quarter length. It plays the Exhibition rules, with the same field, kicks and box score.

- **Menus:** D-pad or left stick moves the yellow highlight, **A** picks, **B** goes back (or closes the box score), **Start** pauses during a game.
- **Changing positions:** pause and open **Positions**. **A** on a spot and **A** on another on the same side swaps those two characters. It can be done any time, even in the middle of a play; the change counts from the next one. With two players it opens on your own team, and the two buttons at the top switch teams.
- **Play calling:** left and right pick one of the three plays on the sheet, up and down (or **LB** and **RB**) show more plays, **A** calls the highlighted play, **Y** flips it, **X** punts and **B** tries a field goal when those are on offer. Coach's Call (drawing a play) is left out because it needs a mouse.
- **Two players:** Player 1 is the home team, Player 2 the away team. Each call comes from that player's own controller. The offense calls first and its pick is hidden while the defense calls. The toss winner chooses receive or defer.
- **Characters:** the same character select as the other modes, before the coin toss. **A** picks a character and **A** on a spot puts them there, **X** puts a Human back, **Start** goes on. Either controller can change either team. (The roster stat editor is left out.)

Plays are played, not watched: each person steers one player at a time with Madden's Xbox layout. A bold ring shows who you have: blue for Player 1, pink for Player 2.

| When | Controls |
| --- | --- |
| Before the snap | **A** snap, hold **LT** to see the routes, **B** switch defender, D-pad down zooms the camera out or in |
| Passing | The button over a receiver throws to him (tap for a lob, hold for a bullet, left stick leads him), **RT** scramble, click **RS** to throw it away |
| Running | **RT** sprint, **RS** left/right juke, **RS** up truck, **RS** down dead leg, **B** spin, **A** stiff arm, **Y** hurdle, **X** slide (hold to dive), **LB** pitch, **RB** protect the ball |
| Ball in the air | Offense: **A** possession catch, **X** catch and run, **Y** aggressive catch. Defense: **Y** intercept, **X** swat, **A** play the receiver |
| Defense | **RT** sprint, **LT** strafe, **B** switch player, **A** wrap up, **X** dive, **RS** up hit stick, **RS** down cut stick, **RB** strip, hold **LB** to let him play on his own |
| Blocked | **RS** left/right swim, up rip, down bull rush, **Y** hands up |
| Kicking | Left stick aims; **A** starts the meter, **A** sets the power, **A** on the green mark for accuracy |
| Returning | Left stick, **Y** fair catch; the returner fields it himself until you move the stick |

If nobody snaps it, the ball is snapped when the 25-second play clock runs out. Not built: audibles and hot routes, pump fakes, steering blockers, running back interceptions, and blocking field goals.

Code: `web/gamepad.ts` (reads controllers), `web/padnav.ts` (menu highlight), `web/padplay.ts` (which button does what), `src/sim/live.ts` (what a person can tell a player to do), the live sections of `src/sim/engine.ts` and `src/sim/kick.ts` (`startLivePlay`, `startLiveKick`: the normal seeded sim, one tick at a time), `runLive` in `web/replay3d.ts` (draws a play while it's simulated, through an object `web/game.ts` hands it) and the Couch parts of `web/game.ts`. Plays without a person in them are unchanged for the same seed. Tests: `tests/gamepad.test.ts`, `tests/padplay.test.ts`, `tests/live.test.ts`.

## Head-To-Head (phone play calling)

Two players each use a phone as a controller; the PC shows only the join screen, character select, the coin toss and the 3D game. Nothing to install: open **https://lorenz3rd.github.io/FB-crash/** on the PC, click **Head-To-Head**, and scan the QR code with each phone. Phones can be on any network, Wi-Fi or mobile data.

The PC and phones talk through a free public MQTT broker over a secure WebSocket (`web/relay.ts`; the PC tries `public.cloud.shiftr.io` on port 443 first, then HiveMQ and EMQX, and puts the one it reached in the phone link). Rooms have random six-character codes, but game messages (team names, plays) are not private. If the PC can't reach any broker (some work or school networks block them) it says so; another network or a phone hotspot works.

Offline option: `npm run h2h` serves the pages on http://localhost:8080 with its own relay (`server/h2h.ts`); open `http://localhost:8080/h2h.html?relay=local`. Phones then need the same Wi-Fi as the PC and Windows Firewall must allow Node.js on private networks.

1. Each phone picks a team name and colors (a color the other player took is greyed out) and joins.
2. Character select, on the phones or the TV (picks on either show up on both). On a phone, the picked character's stats and a turning 3D preview are on top, your roster on the left and every character on the right: tap a character, then a spot. Tap **Ready** on both phones (or **To the coin toss** on the TV). Player 1 (first to join) calls the coin toss on their phone; the winner chooses receive or defer.
3. Each snap, both phones pick a play on the **Play sheet** tab: three plays at a time with ▲ / ▼ to see more, or **Coach's Call** to draw one. The snap runs on the PC as soon as both have called. While it runs the play sheet is greyed out, and it brightens again when the next call is open. The **Tactics** tab is a placeholder for now.
4. After four drives the PC shows the final score and offers a rematch with the same teams.

How it fits together: `web/relay.ts` carries JSON messages between the PC and the phones in a room (through the broker, or `server/h2h.ts` offline); neither knows anything about football. `web/h2h.ts` (the PC) runs the game with the same rules and sim as the exhibition and sends each phone everything it shows after every change; `web/phone.ts` draws the phone screens from that. The messages are typed in `web/h2h-protocol.ts`. The play cards are shared with the exhibition in `web/playcards.ts`. Head-To-Head is 7 v 7 for now.

## Test page (Developer)

Try plays in the browser at **https://lorenz3rd.github.io/FB-crash/dev.html**. Pick an offense, a defensive formation and coverage, edit any player's nine stats, then run one play (with a replay) or 100 plays (with a summary). **Watch in 3D** opens the current play in a Three.js 3D view with broadcast, behind-offense, follow-ball, close-up and overhead cameras. Players throw, catch, scramble, plant the outside foot out to the side and push off it on every cut, juke (an upright side-step: one foot jabs out wide, then he pushes off it and steps the other way while still facing downfield), truck (stiff arm or lowered shoulder), block and shed blocks. Tackles come in several styles picked from the angle of the hit (wrap up, dive at the legs, shoulder hit, drag down from behind), and the runner goes down to match (knees buckle, legs swept, driven back, twisted down, face first with the ball stretched out), and the replay runs about 2.5 seconds past the whistle. Everyone stands set for two seconds before the snap, with the linemen down in a three-point stance. After a sack the sacker flexes and dances over the quarterback, and after an interception the whole defense runs over and jumps around the player with the ball, so those replays run a few seconds longer. Every push to main rebuilds the page through GitHub Actions (`.github/workflows/pages.yml`).

To build it locally: `npm run build:web`, then serve the folder (for example `npx serve site`) and open it. The pages use ES modules, so opening `site/index.html` straight from disk won't load them.

The 3D view (`web/replay3d.ts`, with animation timing in `web/anim.ts`) only reads a finished play's recorded `frames` and `events`. It never calls the simulation, so `src/sim` can be tuned on its own: rerun the play and the 3D view shows the new result. Characters are placeholder humanoids for now. Jukes, trucks and who made the tackle are read from the event log wording (patterns at the top of `web/anim.ts`); if that wording changes, update the patterns there.

## Quick start

Needs Node.js 20 or newer.

```bash
npm install
npm run matchups            # every offense vs every defense, 500 plays each
npm run play -- deep-shot cover-1 42   # one play with play-by-play, writes out/replay.html
npm run stat-impact         # shows how changing stats changes results
npm run insight-test        # compares running backs and QBs with different Insight
npm run formations          # every play vs every defensive formation and coverage
npm run hot-read-test       # high vs low Insight QBs against the Press Blitz
npm test                    # determinism, sanity and "stats matter" tests
```

Open `out/replay.html` in a browser to watch the play from above (yellow = offense, red = defense, white ring = engaged in a block).

## The teams

7 players a side on a field 80 yards long (goal line to goal line, plus 10-yard end zones) and 40 yards wide. Every character's body is about 1 yard wide and 2 yards tall, and bodies can't pass through each other (a ball carrier can squeeze past his own teammates).

- **Offense:** QB, RB, three linemen (C, LG, RG), two receivers (X on the left, Z on the right)
- **Defense:** two linemen (DL1, DL2), two linebackers (LB1, LB2), two cornerbacks (CB1, CB2), one safety (S)

For now every player is a generic humanoid built from a position template (`src/sim/roster.ts`).

## Stats (0 to 100)

Every character has nine stats:

| Stat | What it covers |
| --- | --- |
| offensiveInsight | Decision quality on offense: running paths and gaps, QB reads, spotting the blitz (see Insight below) |
| defensiveInsight | Decision quality on defense: chase angles, biting on route breaks, which receiver to cover in a zone |
| strength | Blocking and shedding power, breaking tackles, falling forward |
| speed | Top speed: 1 speed = 7 yd/s up to 99 speed = 12 yd/s, in a straight line (a 45 lineman runs about 9.2, an 86 receiver about 11.3) |
| agility | Cutting, route breaks, mirroring receivers, flipping the hips in coverage, getting off blocks |
| catch | Hands: catching, interceptions, ball security |
| throw | Arm: ball speed, max distance and accuracy |
| tackle | Bringing ball carriers down, getting off blocks |
| block | Blocking: keeping a defender from getting past (on runs, Strength does the pushing) |

The simulation works with finer-grained attributes, each a mix of the nine stats (`src/sim/attributes.ts`):

| Attribute | Made from | Used for |
| --- | --- | --- |
| acceleration | 60% speed, 40% agility | How quickly they reach top speed (about 0.6 s for a receiver to 0.8 s for a lineman from a standstill); everyone brakes 1.5x faster than they speed up |
| awareness | Offensive Insight on offense, Defensive Insight on defense | Reaction time: get-off, reading run vs pass, working through reads, feeling pressure, picking up the ball |
| throw power / accuracy | throw | Ball speed and distance / how close throws land to the aim point, and placing the ball away from the nearest defender |
| route running | 40% agility, 40% catch, 20% speed | Speed kept through route breaks (receivers brake into each cut) |
| coverage | 40% agility, 30% catch, 30% Defensive Insight | Reacting to receivers, contesting catches, batting passes |
| carrying | 60% strength, 20% catch, 20% agility | Ball security, breaking tackles |
| block shedding | 50% strength, 20% agility, 30% tackle | Getting off blocks |
| blocking, tackling, catching, speed, agility, strength, both Insights | the stat of the same name | |

## Insight

Insight makes players feel human: they don't always make the optimal decision. Every player has two Insight stats, **Offensive Insight** for decisions made on offense and **Defensive Insight** for decisions made on defense. Every time a player makes a choice, the matching Insight sets the chance it's the best one (95 ≈ 93%, 65 ≈ 66%, 20 ≈ 34%). The generic humanoids have their side's Insight at the position's normal level and the other side's at 35.

**Offensive Insight**
- **Ball carriers** pick which gap to hit at the line, then keep re-reading the field and choosing a path. A bad read picks a worse gap or runs straight into the back of one of his own linemen (which kills his momentum), and in the open field usually sends him down one of the most crowded lanes, into defenders. Low-Insight runners also take longer to correct.
- **QBs** make one big decision per play: read it properly, or stare down a receiver. A bad decision means he forces the ball to whichever receiver is most tightly covered, throws it late and behind him, and the defense (having watched him stare it down) breaks on the ball instantly. That leads to incompletions and interceptions. Every individual read is also judged better or worse by Insight.
- **Hot reads.** When a rusher comes free (nobody in the protection is assigned to him), the QB gets one Insight roll to recognize the blitz. Reading a blitz is harder than a normal decision: about 90% at 95 Insight, 60% at 75, 30% at 50 and 6% at 15. If he does, he keeps working his normal reads until the free rusher is about a second away, then throws the hot read to the first receiver who is clearly open past the line (usually whoever the blitzer was supposed to cover, often the back), with a clear throwing lane away from the rushers. If nobody gets open before the rusher arrives, he takes the best option he has. If he misses the blitz, he hesitates before starting his reads (longer on deep drops and with lower Insight), stays locked on them and usually doesn't feel the free rusher until he's hit, so long-developing plays like Deep Shot end in a lot of sacks.

**Defensive Insight**
- **Pursuing defenders** choose a chase angle. A bad read under- or over-runs the ball carrier.
- **Reading run:** Defensive Insight sets the chance a defender jumps a run play (about 95% at 95, 10% at 15). Linemen who jump it go almost at once. Linebackers, corners and the safety go anywhere from right away to about a second in (up to about 1.4 seconds for low Insight, and later again for deep players), so even a smart one is sometimes slow. A defender who doesn't jump it reads it late, 0.6 to 2 seconds for linemen and 1 to 2.5 for everyone behind them, and with low Insight may step the wrong way first.
- **Coverage defenders** decide whether to trust a receiver's route break. A bad read bites and keeps running the wrong way for half a second. High-Insight man defenders also read the route and sit on where the receiver is headed, not just where he is, and flip their hips to run with a vertical route earlier.
- **Zone defenders** decide which receiver in their area to cover.

Offensive Insight tests (`npm run insight-test`, 1,000 plays per row, full tables in [docs/sim-results.md](docs/sim-results.md)):

| Running back (Inside Run vs Cover 3) | Avg | Middle 50% | Stuffed (≤1 yd) | Runs into a teammate |
| --- | --- | --- | --- | --- |
| Low stats, high Insight | 3.0 | 2.2 to 3.6 | 10% | 10% |
| Low stats, low Insight | 1.7 | 1.2 to 2.3 | 19% | 20% |
| High stats, high Insight | 7.8 | 3.7 to 7.7 | 6% | 17% |
| High stats, low Insight | 3.5 | 2.2 to 4.4 | 9% | 27% |

| QB Insight (Quick Slants vs Cover 1) | Forced into coverage | Completion % | Interception % | Avg yds |
| --- | --- | --- | --- | --- |
| 15 | 42% | 40% | 11% | 3.2 |
| 95 | 7% | 46% | 7% | 4.9 |

| QB Insight (Press Blitz) | Play | Avg yds | Fail % | Boom % | Hot read thrown | Sacks |
| --- | --- | --- | --- | --- | --- | --- |
| 95 | Quick Slants | 4.7 | 45% | 9% | 89% | 4% |
| 15 | Quick Slants | 2.7 | 60% | 6% | 6% | 8% |
| 95 | Deep Shot | 5.2 | 28% | 11% | 89% | 7% |
| 15 | Deep Shot | -3.2 | 82% | 6% | 6% | 68% |

Defensive Insight (every defender at 15 vs 95): Deep Shot vs Cover 1 drops from 18.5 to 4.6 yards a play, Inside Run vs Cover 3 from 6.3 to 2.0. Full table in [docs/sim-results.md](docs/sim-results.md).

## Play calls

Plays are plain data in `src/sim/plays.ts`, so new ones can be added without touching the engine.

**Offense**
- **Inside Run:** handoff between the center and right guard. Guards block the D-line, the center climbs to the linebacker nearest the hole, receivers block the corners.
- **Quick Slants:** both receivers run slants, the back leaks to the flat. Ball comes out fast.
- **Deep Shot:** X runs a go, Z runs a post, the back checks down. Long drop, long throw.

**Defensive formations** (where the defense lines up; any coverage can be run from any formation)
- **Press:** corners right on the receivers (head-up, and they jam the release), both linemen and one linebacker on the line, the other linebacker 4 yards back and the safety 7 yards back.
- **Base:** corners 3 yards off, linemen on the line, linebackers 4 yards back, safety 10 yards back.
- **Prevent:** corners 7 yards off, linemen on the line, one linebacker 4 yards back, the other linebacker and the safety 10 yards back.

`npm run formations` runs every play against every formation and coverage and reports average yards, fail % (incomplete, interception or under 2 yards) and boom % (over 10 yards). Results: [docs/formations.md](docs/formations.md).

**Defensive coverages**
- **Cover 1 Man:** corners on the receivers, a linebacker on the back, a linebacker in the middle, the safety deep.
- **Cover 3 Zone:** three deep defenders split the field in thirds, linebackers cover the short areas.
- **Linebacker Blitz:** 4 rushers vs 3 blockers, man coverage behind it with no deep help.

## How a snap is simulated

`src/sim/engine.ts` steps the play 20 times a second. Before the snap, both sides respect a neutral zone: the center's front edge is on the ball, every other offensive player is set at least a quarter yard behind it, and every defender at least a quarter yard beyond it, so there is half a yard between the lines (`NEUTRAL_ZONE` in `src/sim/types.ts`; formations and the designer that ask for closer are moved back).

1. **Decide.** The QB reads his progression and judges how open each receiver is (less aware QBs misjudge it). Pressure, if he notices it, makes him throw early. (Throwaways are switched off for now, `THROW_AWAYS` in the engine: wherever he would have thrown it away, he scrambles instead, and a scramble that runs out of room turns upfield.) When a defender is closing in, a mobile QB may instead scramble: he breaks the pocket laterally, away from the defender closing on him (toward the side with less traffic if that man is straight in front of him), the chance rising steeply with speed and agility (about 1% of dropbacks for a 30/30 QB, 5% for an average QB, 12% for a 95/95 QB). On the move he throws to anyone who comes open (less accurately), and receivers who have finished their routes drift toward his side. If a running lane opens upfield (a heading where no free defender can beat him to the spots 2, 4 and 6 yards along it) he may tuck it and run instead of throwing, more readily the more mobile he is; once he crosses the line he has to. Then every teammate blocks for him and the defense comes up to tackle; a QB brought down after tucking it is a run, not a sack. On runs, the QB and back meet for the handoff.
2. **Move.** Every player picks a target based on their job: route, block, rush, man or zone coverage, pursuit, or running with the ball. Speed, acceleration and agility limit how they get there; stopping and planting is quicker than speeding up. Any change of direction sharper than about 35 degrees is a planted cut, not a curve: the player brakes in a straight line to the speed he can cut at (a 45-degree cut keeps much more speed than a 90-degree one, and agile players cut faster), plants, and comes out on the new line, then re-accelerates. That goes for route breaks, runners' cuts, drawn blocks and pursuit alike. A receiver adjusting to a ball in the air works to it on the run instead, and route runners bend around a defender sitting on their line rather than run into him. Bodies are solid. When two players run into each other they stop closing on each other (the stronger one gives up less ground), and a hit at more than about 2 yards a second costs both of them speed and a short stumble, the lighter one more. Blockers meeting defenders block instead, blockers passing each other move as a unit, and a pressed receiver's release is covered by the jam at the snap. Man defenders shadow a step off the receiver's body rather than run through him. A man defender starts in a backpedal (about half speed going backwards) and has to flip his hips to run with a receiver going deep, which takes about 0.4 to 0.6 seconds depending on agility.
3. **Block.** On passes the line counts the rushers before the snap and each blocker takes one man, sliding to the rushers with the shortest path to the QB. With four rushers, the one coming from farthest away is left for the QB's hot read. With two, the center doubles the more dangerous one. Once a defender is engaged, he makes discrete moves to get off the block: slip by on the left, slip by on the right, or bull-rush straight through. Side moves use his shedding and agility, the bull rush his shedding and strength, each rolled against the blocker's Block and Strength. Defensive Insight picks the right move (usually the side toward the ball). He makes a move every 1 to 2 seconds (about 1.25 for an average lineman on an average D-lineman, the first one about half that long after contact; quicker when his shedding and agility beat the blocker's Block and Strength, slower when they don't), and each move in the same block is likelier to work than the last: the second gets a quarter of the way from his first-try chance to 97%, the third 60% of the way, and the fourth (and any after) is 97%. Mismatches matter a lot: every 11 points his move's rating beats the blocker's multiplies his first-try chance by about 2.7 (up to 95%), and a big enough edge speeds his moves up to one every half second, so a dominant rusher on a weak blocker is usually through inside a second. A win puts him past the blocker, and the more he outclasses him the longer the blocker stumbles off the way he was thrown and can't get back on the man who beat him (teammates still can). Once the blocker is out of his path he goes straight for the ball. A loss means he resets before the next move. Between moves the pair is in a test of strength that plays out in surges: every 0.35 to 0.7 seconds one of them wins the leverage (Block and Strength against shedding and Strength, plus a dice roll) and moves the pair his way at up to 1.8 yards a second. The blocker drives the man where he wants him (downfield, or the way a drawn block points, on runs; wide of the QB and back toward the line in pass pro), the defender drives toward the ball. Run blockers start with the leverage since they're firing off the ball, and a defender winning a surge on a run mostly holds his gap. A won move isn't a teleport: a slip works around the blocker's body and a bull rush drives him back first. On runs the two ratings do different jobs: **Block** is nearly all of whether the defender gets past, and **Strength** is nearly all of who gets pushed, at up to 4.5 yards a second in a mismatch. Run blockers leave no later than the back and accelerate at least as hard as he does for the first 0.6 seconds. Receivers take the corner across from them and stay on him, going back to him if he gets off the block, until a teammate has him or the runner is past him. A blocker with a drawn block line (run or pass, including after motion) runs the line to its end, taking on any free defender standing in his path that no teammate is assigned to; at the end he finds the nearest free defender (on passes, a rusher) and drives him the way the last leg points. Engaged blockers work around to their side of a defender over a few ticks instead of jumping there.
4. **Ball.** The QB throws to where the receiver will be when the ball gets there (he knows the route, including how much speed the receiver loses at each break). Accurate QBs put the ball on the side away from the nearest defender; throws land near the aim point (accuracy), and the further off target, the harder the catch. Defenders under the flight path can bat or pick it. At arrival, the nearest receiver and defender contest it using catching and coverage; a defender within about 1.8 yards of the catch point makes it harder. A receiver with nobody within about 4 yards makes a routine catch: 92-99% before ball placement (99 hands at the top), and a slightly off-target ball or a reach costs him much less than with a man on him.
5. **Tackle.** When a free defender reaches the ball carrier, the runner either jukes (agility) or tries to run through him (strength), rolled against the defender's tackling. The angle matters: a defender flying in from the front or side can be juked, a runner with momentum can run through an arm tackle from the side or behind, nobody jukes a man chasing from behind, and a big head-on hit is the hardest to survive. Offensive Insight decides how often the runner picks the better move. A runner whose Strength is more than 10 points over the defender's tackling power (60% Tackle, 40% Strength) starts to truck him, with the full effect at 40 points: better odds, fewer bad choices to juke instead, and less speed lost. Anyone who gets trucked is knocked flat and out of the rest of the play. Nearby defenders help the tackler. Tackled runners fall forward based on strength. A defender who is still blocked can only get an arm tackle on a runner squeezing by if he has both Tackle over 70 and Strength over 60, and even the best rarely do (about 1 try in 8 at 100 in both, against a weak runner).

Every play uses a seeded random generator, so the same seed always gives the same play.

## Current results

See [docs/sim-results.md](docs/sim-results.md). In short:

- Inside Run gains under 3 yards a carry against Cover 1 and Cover 3 and gets stuffed by the blitz.
- Quick Slants are best against Cover 3 (about 61% completions, 5.4 yards a play).
- Deep Shot hits big plays against Cover 1 (21% go 15+ yards) and is forced into checkdowns by Cover 3. Against the blitz, a QB who reads the hot route avoids most sacks; one who misses it gets sacked often.
- Changing player stats moves results the way you'd expect (faster receivers, more accurate QBs, better corners, blockers and tacklers, higher Defensive Insight).

## Known tuning issues

- Runs are weak since acceleration was raised (average backs about 3 yards a carry vs Cover 3); defenders close on the ball faster.
- Quick Slants vs Cover 1 is tight for every QB (about 48% completions); high Insight mostly helps by avoiding interceptions.
- Defensive Insight slightly helps the offense on Quick Slants vs Cover 3 (the QB just throws to whoever is open).
- Two-man rushes almost never produce sacks; the third lineman always picks up the free rusher.

## Project layout

```
src/sim/
  types.ts       stats, positions, field size
  attributes.ts  how the nine stats mix into sim attributes
  roster.ts      generic humanoid generator
  plays.ts       offensive and defensive play calls (data)
  engine.ts      the tick-by-tick simulation
  stats.ts       run a matchup many times and summarize it
scripts/      command-line tools (matchups, single play + replay, stat impact)
src/game/
  exhibition.ts  Exhibition rules: quarters, clock, applying kicks, turnovers, CPU kicking choices
  quickcrash.ts  Quick Crash rules: drives, downs, scoring, winner
  playbook.ts    the game's 12 offensive plays and 12 defensive calls
web/          browser pages (built into site/): index.html + game.ts (home and exhibition game),
              dev.html + main.ts (sim test page); replay3d.ts is the 3D viewer
tests/        vitest tests
docs/         generated results
```
