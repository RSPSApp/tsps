---
quest: The Feud
key: the_feud
status: passed-with-issues
tested: 2026-12-22
tester: agent
model: claude-opus-5-5
commit: 82a29d9955
cache: osrs-243_2026-12-09
start: fresh
travel: travel_to (walks skipped)
---

# The Feud

Rebuilt from a whole-quest recording (revision 243, recording 243/930113, ticks 179 to 5925, and the town after
it to tick 6390; plain ticks below are its). That recording can no longer be downloaded: its ticks, and those of 243/922339 and
243/923116, are quoted from the original port and were not read again. Compared since with public recordings of revision 243:
[32902c15](https://rsprox.com/recordings/32902c15687f460da50b2f0ee1fc422e) (the whole quest),
[286705da](https://rsprox.com/recordings/286705da8ec644fab64464fb0646a753) (from stage 7) and
[fbaa54ea](https://rsprox.com/recordings/fbaa54ea908c4aa683981e972b6369d3) (from stage 10), and in parts
[9a73aee7](https://rsprox.com/recordings/9a73aee775e04ed2b06b18d8efcc25be) (the third pocket, a failed charm),
[31fc40d3](https://rsprox.com/recordings/31fc40d3fe4b4b9091796079efe93855) (the first two pockets),
[92150fad](https://rsprox.com/recordings/92150fad96c5444f91a2877889aa4589) (the gangs, the first pocket),
[6952933b](https://rsprox.com/recordings/6952933b25c347328eddd6818c1dc87c) (the second pocket) and
[9f684417](https://rsprox.com/recordings/9f684417d73b4711b52816200cbd62cf) (the gangs). What it lacks comes from the OSRS Wiki (the quest page, its transcript, and the pages of its items,
NPCs and [Blackjacking](https://oldschool.runescape.wiki/w/Blackjacking)). Anything with neither source is marked
**Ours** below and in the code.

## State

`feud_var` (varbit 334), with the tick of each change in the recording:

| Value | From | Value | From |
|---|---|---|---|
| 1 | Ali Morrisane's errand (t179) | 14 | the coast is clear (t2669) |
| 2 | three beers for Drunken Ali (t1085) | 15 | the jewels are out of the safe (t3154) |
| 3 | both gangs asked (t1187) | 16 | a traitor to find (t3290) |
| 4 | the camels' receipts (t1316) | 17 | the barman names him (t3444) |
| 5 | both gangs paid in receipts (t1457) | 18 | the hag has her snake (t4220) |
| 6 | the operator's job (t1877) | 22 | the hag has her dung, and gives the poison (t4433) |
| 7 | the first pocket picked (t1897) | 23 | the beer is poisoned (t4488) |
| 8 | the urchin distracts someone (t1964) | 24 | the operator is told (t4528) |
| 9 | the second pocket picked (t1979) | 25 | the Tough Guy is dead (t4657) |
| 11 | a villager knocked out (t2286) | 26 | the champion is dead (t5062) |
| 12 | the third pocket picked (t2293) | 27 | the mayor's thanks (t5398) |
| 13 | the keys to the villa (t2333) | 28 | complete (t5925) |

- 10 is a villager lured, which this recording skipped: 243/922339 (t4398) and 243/923116 (t8249) send it when the lure's
  last line is continued. 19, 20 and 21 were never sent. The other `feud_*` varbits (325, 326, 335, 338, 340 and the rest) are listed with
  their meaning in `server/plugins/quests/thefeud/Ids.TheFeud.js` and `State.TheFeud.js`.
- The leaders, the mayor and the townspeople are multi NPCs: which one a player sees, and their options (Lure and
  Knock-Out), follow these varbits, so every player has their own. Chatheads use the multi id, as live sends it.
- Saves from the older plugin move to these numbers once, at login. A finished save is not paid again.

## Sources by section

- **Ali Morrisane, the town, the two gangs, the camels:** recording. Wiki: 30 Thieving, not boostable. Ours: the
  refusal's words, and the words for too few coins at the kebab stall.
- **Pickpockets, the urchin, the knock-out:** recording t1877-2333. Wiki: the knock-out's chance (80 to 240 of 256 by
  level), and that a pocket always fails before the operator asks for it. Ours: the urchin finds a villager within 10 tiles; a lured one follows for 25 ticks (243/922339
  and 243/923116 show 9 to over 50, by no rule found); a villager,
  thug or bandit within 15 tiles that can see you stops a knock-out; and that the waking words go by the villager,
  from four wakings ("My head hurts." from 6139, fbaa54ea t2021; "Ow, my poor head." from 6140, 9a73aee7 t998; "Ouch, my head."
  from 6141, 32902c15 t31282 and 286705da t121). The first pocket has 3 coins, the others 5, each from the villager's own tile.
  The arrow over the distracted villager stays 15 ticks, and varbit 329 says which of the three villagers it is. Wiki: only he
  can be picked then, and the urchin has to be asked again once the moment has passed; ours: that it lasts as long as the arrow.
- **The mayor's villa:** recording t2635-3224, with the safe's sequence, its jam on the seventh turn and its reset.
  Wiki: the "Fibonacci" note in the bed. Ours: what an empty bed says; that turns closer than three ticks are ignored
  (the recording's own rhythm).
- **The traitor, the hag, the snake, the dung, the beer:** recording t3290-4541. Wiki: the charm's chance (100 to 230 of
  256 by Agility). The dung appears 26 ticks after the sauce is poured (t4313 to t4339). With a basket in the pack a
  failed charm is a step to the tile south of the snake and a box two ticks later (32902c15 t32121, 9a73aee7 t1786). Without one
  the tune plays and the snake attacks: that rests on t4143 alone, and no public recording has it.
- **The leaders and their champions:** recording t4547-5104. Each fighter is the player's own, comes up one or two tiles from
  them, and leaves with them; the leader sends him again. Wiki: he waits five minutes. Ours: that the champion does too, as
  the Wiki only says it of the Tough Guy, and that the tile is any such one at random.
- **The mayor and the reward:** recording t5331-5932. Wiki: 15,000 Thieving experience, one quest point, an oak
  blackjack, a desert disguise and 500 coins.
- **The snake charm's Play:** recording t3816-4083: eight pages, a note each, a tick a page when played, and
  the high octave's two missing notes.
- **The journal:** 21 pages the recording opened are reproduced line for line. It never opened it at stages 0, 6, 8, 11,
  22, 23, 27 and 28, or at 25 before a villager is told; those pages are ours, from the same blocks.

## Shared pieces changed with it

- Ugthanki dung: the pouring, the camel, the pile's delay and the scoop as recorded.
- The villa's front door is a pass-through gate that locks again behind the player.
- The two staircases in town land where live's do.
- The town's thugs and bandits fight as the form they show (a thug hit for 7 at t5496); as bare multis they hit 1 at most
  and punched.
- Drunken Ali drinks: from each beer handed to him (t1046), and on his own.
- Client: a widget model wider than 1,024 pixels is no longer cut to its own small widget, which hid the open safe.
- Ratcatchers' snake charm leaves Play to the flute until its own part starts.

## Not built

- The recording's player had finished Beneath Cursed Sands, which changes the Menaphite Leader's talk; without it the
  Wiki's transcript is used.

## Findings

Newest first. One line each, linked to its issue or PR when there is one.

- **fixed** Found beside three public recordings on 2026-12-25: a talk or act went on for a player who had been moved away; a
  lost fighter was not always sent again; the first pocket, the arrow, the safe, the cactus, the charm, the poison, the
  fighters' places, the jingle, the scroll, the disguise's slot, some words and the chat heads differed from live; any villager could be picked
  after the urchin's distraction, at any time, and asked again too soon he wanted his money; the two fighters' swings were silent.
- **fixed** Lure never set stage 10, found by the maintainer's review of [#9007](https://github.com/RSPSApp/tsps/pull/9007).
- **open** Live leaves the hint arrow's varbit (14192) set when a fighter dies; ours clears the arrow.
- **open** Only the camel at 3342,2962 eats at the trough, and both stand still; in the recording they wander.
- **fixed** Found by the review of [#9007](https://github.com/RSPSApp/tsps/pull/9007): leaving the talk after the second receipt
  ended the quest at stage 4; gang members lost their combat values on respawn; a second red hot sauce; the flute's buttons
  never lit and its pages lost their timing; a pocket paid out after a teleport; a Regen bracelet refused at the cactus.
- **fixed** Found by the run of 2026-12-22 on 82a29d9955: the keys vanished with the reward; the urchin asked for his money
  again after the quest without taking it; the start talk skipped the junk sale and "Hello to you too."; the bandit leader's
  last line came twice; hand-over boxes showed an item where live has plain text; the open safe vanished from the screen.
- **fixed** The stage was sent as feud_var unchanged, one step behind Quest Helper from 8 on, so after hiding behind the cactus the helper still said to hide. Stages then sent Quest Helper's step numbers; the saved stage is now live's own value. The cactus also plays its "feel a little silly" line outside the stake-out instead of doing nothing. [#1711](https://github.com/RSPSApp/tsps/issues/1711)

## Runs

Newest first. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) (q039); earlier PR: [#1177](https://github.com/RSPSApp/tsps/pull/1177).

### 2026-12-22 · agent · claude-opus-5-5

- **Start:** fresh account with 30 Thieving, placed by Ali Morrisane.
- **Route:** the whole quest in the order above, with the doors, stairs, safe, snake and both fights played as a client does.
- **Result:** `feud_var` 0 to 28 without a blocker; one quest point, 15,000 Thieving experience and 500 coins, once; relog and
  an offline save kept; lost blackjack, keys, receipts, jewels, flute, basket and poison given again; leaving and logging in
  during the Tough Guy's fight recovers. The findings above were fixed after it; the safe was looked at again on screen, the
  rest is covered by `tests/the-feud-play.test.cjs`.
- **Not checked:** sounds and jingles by ear, starting below 30 Thieving, a full inventory at the keys and the safe (tests
  only), thugs joining the fight, the Quest Helper overlay. Lure was tried in game after the run (stage 10, and the villager follows).
