---
quest: Tears of Guthix
key: tears_of_guthix
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Tears of Guthix

No natural playthrough recorded yet. The quest was aligned with two complete rev 242 recordings
of it (below) and checked step by step over the agent MCP, with `::tele` between the steps, so
that check is not a run.

## Findings

Newest first. One line each, linked to its issue or PR when there is one.

- **fixed** Live parity from the two recordings: Juna's first meeting, the story box, the start on
  the camera pan, the drifting multinpc light creatures, the approach and lockstep carry, the
  timed mining, the chisel animation and sound, the rock climbs and the scroll's bowl. See below.
- **fixed** Juna wakes and sleeps, from the rsprox.com recordings below.
- **fixed** The lantern used on a light creature more than 8 tiles away is refused: it is "too far away to
  see you clearly". From farther off the player first walks until within 10 tiles. See The crossing's reach below.
- **fixed** A line or menu of Juna's still on screen after a teleport, a death or any other move goes on to
  nothing: it no longer starts or finishes the quest, opens the cave or moves the camera (ours; no public
  recording continues such a line). The start's camera goes back a tick after her box closes or another box takes its
  place, and that other box stays (ours).
- **fixed** A death or a teleport under way stops the light creature's approach, the swing at the rock and the
  climb, and the dead are carried no further. On the way across, Escape, the run orb, an emote and the side tabs
  do nothing (ours; no public recording breaks any of them off). One who dies on the way and logs out is saved where
  the respawn puts them.
- **fixed** Juna's story of the light creatures, told in the quest, sends varbit 452 as 3 and is not a new story
  after it.
- **fixed** Juna's and the player's chat heads in every talk a public recording shows, in the quest and on a visit
  after it. See Chat heads below.
- **open** Not recorded: what Juna says to a player without the requirements, a second player
  attracting a creature that is already carrying someone, and Attract after this quest but before
  While Guthix Sleeps opens the way down. Ours for each is in `TearsOfGuthix.Quest.js`.
- **open** The Wiki's Stone bowl page says teleporting or leaving the area with the bowl deletes it. No public
  recording shows it, so it is not built: the player keeps the bowl.
- **fixed** The player is held, and `busy` (varbit 12393) sent, from the creature's approach to the tick after the landing
  (242/911949 t19493-19528, 242/912056 t5775-5811); on the way down, until the screen comes back on the chasm floor
  (227/552 t14251, 227/1754 t19448). Only a death or a forced move breaks the approach off. Ours, with no recording: a
  spell or tablet tried while held is refused without a message, and nothing is used up.
- **open** Live also sends `busy` during Juna's talks, during the mining and from the tick after the menu of ways opens,
  before the pick (227/552 t14208, 227/1754 t19405). Ours does not.

## Live captures

Two rev 242 rsprox recordings each play the whole quest, from the first jump into the chasm to
the completion scroll: **local 1001964** (ticks 19326-19683) and **local 1002071** (ticks
5669-5889). Neither goes on to the first visit to the weeping wall. Ticks below are 1001964's
unless marked; 1002071 agrees except where noted.

Both are on rsprox.com, as [`162a4e1e`](https://rsprox.com/recordings/162a4e1eb2d446bd91eed60a3a507608/?from=19326&to=19525) and
[`55eb9510`](https://rsprox.com/recordings/55eb951085de40f1bdfe8a34ded7649e/?from=5669&to=5868), with six more normal-world runs of the
quest: [`38b2f7d2`](https://rsprox.com/recordings/38b2f7d246ef488aa4ae2ad3e9bb6ade/?from=4139&to=4338) (rev 242), and at rev 243
[`100229f7`](https://rsprox.com/recordings/100229f78e154250b51397f255f5b133/?from=378&to=577),
[`117ff6dd`](https://rsprox.com/recordings/117ff6dde52a4f38976fa5920a44c288/?from=15941&to=16092) (left before the bowl),
[`effb0007`](https://rsprox.com/recordings/effb000732a746e581cd5cf6c8002369/?from=20327&to=20598) (2026-12-22, from the climb before the bowl),
[`97d9f5be`](https://rsprox.com/recordings/97d9f5be173a4026a085bbd28ea1b14d/?from=495&to=694) and
[`e03768d8`](https://rsprox.com/recordings/e03768d8c98049e08c10b6a57633a017/?from=13040&to=13239). They agree with the steps below.
In 100229f7 (t428) and 97d9f5be (t541) the start pan also sends `cam_lookat` 3228,9495 height 500, rates 5/3;
the five others that show the start send none, so ours stays without it.

### Juna

- The first Talk-to has no opening menu: "Tell me... a story..." (19369), then the player's "A
  story?" and her four introduction lines. When the last one ("Then you can drink of the power of
  balance ...") is continued past, varbit 452 `tog_juna_stories` goes 0 -> 1 with the "Okay... /
  What are the Tears of Guthix? / Not now" menu (19407; 1002071 5719). Every recorded post-quest
  login sends 452 as 1 or 2.
- "But I don't know how to reach the cave!", asked before the bowl, gets her story of the light creatures. As its first
  line is continued 452 goes 1 -> 3 (`effb0007` t20358). Inferred from those values: 452 is one more than the last of her
  stories heard (the Tears 2, the light creatures 3, the cave goblins 4), and here one heard in the quest is not offered
  as new after it. That the 2 and the 4 are sent as those stories begin is ours.
- "Okay..." then "Start the Tears of Guthix quest?" (Yes. / No.). "Yes." opens a statement box,
  "You tell Juna some stories of your adventures." (messagebox 229, with its continue; 19414), then
  the random story (19420). 1002071's story (Desert Treasure) has Juna's own reply after it.
- The quest starts after "But first you will need to make a bowl in which to collect the tears.":
  varbit 451 `tog_juna_bowl` 0 -> 1, "You've started a new quest: Tears of Guthix" and
  `cam_moveto` 3232,9507 height 700, rates 5/3, absolute height, all on the tick of "There is a cave
  on the south side ..." (19454; 1002071 5741). The camera resets when the conversation closes
  after "Mine some stone ..." (19473).
- With the bowl: "Before you can collect ...", "I have a bowl.", "I will keep your bowl ...",
  "Now... tell me another story ...", then completion on the same tick as the continue (19677):
  451 1 -> 2, the bowl leaves the inventory, 1,000 Crafting XP, jingle 152 plays, and the scroll shows `tog_bowl`
  at zoom 400, placed at 78,128 (the same in 100229f7 563, 97d9f5be 679, 38b2f7d2 4378, e03768d8 13398 and effb0007 20598), with "1 Quest Point", "1,000 Crafting XP", "Access to the Tears of Guthix".

### Chat heads

`server/plugins/quests/data/tears-of-guthix-chatheads.json` holds the head of every line these recordings show: the eight
runs of the quest above, the first visits after it ([`133b499a`](https://rsprox.com/recordings/133b499ae8044347901765b0006857f2/?from=14&to=45),
[`303ae327`](https://rsprox.com/recordings/303ae32728ca472ebd5fcc4aed6c9c02/?from=18&to=45),
[`8d970671`](https://rsprox.com/recordings/8d9706716df346d59a2fd57bc9c27b09/?from=16&to=40)) and rsprox.net 960 (world 367, rev 235,
t1701-1705). They never disagree. Not in any of them, so unchanged (the default head but for a word the shared
table has, such as "Okay."): her story of the Tears and of the
cave goblins, "Not now.", the refusals, the reminders, the magic stone used on her, her words in the cave and
the stories for other quests than the eleven told.

### Light creatures

- Nine `tog_light_creature` (401) in the chasm. It is the multinpc of varbit 451:
  `tog_light_creature_noop` (5434, no options) before the quest and `tog_light_creature_op` (5435,
  Attract) from stage 1. They drift over the clipped pool and its edges, inside x 3211-3239, y 9503-9531
  (rsprox.net 1696 t1211, 3929, 923537 t511), a tile a tick; one at y 9530 answers the lantern (1696 t1220). Of 1,001 consecutive recorded steps, 76% kept their heading, 13% turned 45 degrees,
  4% turned 90, 5% turned 135 and 3% turned back. The drift in `Chasm.TearsOfGuthix.js` is a random
  walk fitted to those counts (ours).
- The lit lantern on a creature (19492; 1002071 5774) sends "The light creature is attracted to
  your beam and comes towards you...". The creature comes a tile a tick onto the player's tile,
  diagonally until in line, then straight (3228,9522 to 3231,9527 from the next tick; 1002071 from
  the same tick). The tick after it arrives both turn to the way across, to the tile ten
  south of the player (19498; 1002071 5779, 100229f7 470, 97d9f5be 584, effb0007 20432), and the player floats up the
  tick after that (19499). Live turns the creature again as it grows and two ticks on, which is the same way; ours
  turns it once.
- The float: `tog_player_float_up` (2046) with a still exact move (50 cycles, facing south). The
  creature telejumps south-west of the player, plays `light_creature_grow`, becomes
  `tog_light_creature_transition` (13429) with synth 1799, and the next tick
  `tog_light_creature_carrying` (5784). From the fourth tick both move a tile a tick, the creature
  a tile south-west of the player, whose every stance is `tog_player_float_across` (2048, none to run) until
  the float-down tick (all eight crossings; 1002071 5780-5810): four tiles straight south, then diagonally until in line with
  the landing, then straight on, to 3224,9504 (19525). The player floats down (2047) and the
  creature shrinks (`light_creature_shrink`, synth 1792) two ticks after the last step, 28 ticks
  after the float-up (30 from 3231,9529 in 1002071). The tick after, the player can move again
  and the creature is the plain creature, two tiles north-east, drifting north.
- Later, While Guthix Sleeps answers `tears-of-guthix:journey` and the creatures also carry the
  player down into the chasm: the menu, the way over the drop and the fall are in
  [its notes](../while-guthix-sleeps/README.md#into-the-chasm).

### The crossing's reach

These are uses of the lantern on a creature; Attract is below. Tiles are counted from the player to where the
creature stands after its step of that tick. From rsprox.com
[`100229f7`](https://rsprox.com/recordings/100229f78e154250b51397f255f5b133/?from=450&to=470), [`97d9f5be`](https://rsprox.com/recordings/97d9f5be173a4026a085bbd28ea1b14d/?from=562&to=585) and [`117ff6dd`](https://rsprox.com/recordings/117ff6dde52a4f38976fa5920a44c288/?from=16026&to=16050) (all rev 243, normal worlds) and rsprox.net 1698 (world 367):

| Click | Player | Tiles | Answer |
| --- | --- | --- | --- |
| 97d9f5be t569 | runs 3236,9524 to 3235,9526, 3234,9527 and 3232,9527 | 12, 11, then 10 | refused at t571 |
| 117ff6dd t16031 | runs 3231,9529 to 3229,9528 | 11, then 10 | refused the same tick |
| 117ff6dd t16039 | runs 3229,9528 to 3227,9529 | 12, then 10 | refused the same tick |
| rsprox.net 1698 t6848 | no step | 9 (10 as clicked) | refused |
| 100229f7 t455, 97d9f5be t575 | no step | 9 | refused |
| 100229f7 t462 | no step | 8 | the creature comes |
| rsprox.net 552 t14207 (rev 227, Leagues V) | no step | 8 | the menu |

The refusal is "That light creature is too far away to see you clearly.". The approach to 10 tiles is inferred
from these six refusals; no public recording states the number.

One click looks different: at 117ff6dd t16046 the player also ran two tiles (3227,9529 to 3227,9527) for a
creature 6 tiles away, which then came. On this server's collision map 3227,9529 has no line of sight to that
creature and 3227,9527 has, and every other click above ends with one, so live probably walks until within 10
tiles and in sight. Here sight is not asked for: the creature comes at once. Asking for it needs a change to
the shared item-on-NPC approach.

Attract does not follow the lantern's distances. Two recordings show it taken where the lantern would be refused
(the second as read by the maintainers' reviewer on #9433):

| Click | Player | Tiles | Answer |
| --- | --- | --- | --- |
| rsprox.net 3308 t435 (rev 234, Grid Master) | 3221,9528, no step | 10 as clicked, 9 that tick, 8 the next | the menu at t436 |
| 227/910330 t18642 (Leagues V) | runs 3226,9529 to 3227,9528 | 10 as clicked, 8 the next tick | taken the next tick |

Here Attract walks until within 8 tiles and is then taken, which accepts both. In the first the player takes a step
here, to 3221,9527, and the menu opens on the recorded tick. In the second they stop on the recorded tile, and a player
who gets the menu sees it one tick later than recorded. No recording shows a refused Attract, so its own limit is only
known to be 8 or more.

The lantern's distance also holds for a player who goes down into the chasm in While Guthix Sleeps: it is checked before
the menu, before the first way down (refused in rsprox.net 1698 t6848) and before Movario's refusal (that order is ours). It is
checked again when a way is picked after the lantern, which no recording shows: the recorded picks are at 7 tiles or
nearer (rsprox.net 1696, 552 and 1754). After Attract it is not: 3308 t439 picks with the creature 10 tiles away, and it comes.

### The shelf and the rocks

- Magical rocks (`tog_blue_stone_rocks1`, 6669): a tick after the last step, "You swing your pick
  at the rock." with the pickaxe's animation; five ticks later the stone (`tog_stone`), "You manage
  to mine some stone." and the animation stops (19605; 1002071 5812). No Mining XP.
- The chisel on the stone: "You make a stone bowl." with `human_opalcutting` (890) and synth
  chisel (2586) on the same tick (19618).
- The rocks move the player at once to the tile beyond them, with an exact move from the tile
  they left (100 cycles, facing west) and `climbing_loop` (2454, 5 loops). Going east (down) it is
  `tog_climb_slope_down` (2050), two ticks after the last step (19353 -> 19355 on 6673, 19637 ->
  19639 on 6672), and the tick between the player turns their back to the slope, to the tile west of them (19354, 19638;
  the same in every climb down of the other runs, such as effb0007 20330 and 20563). Going west up 6673 it is `tog_climb_slope_up` (2049), one tick after (19482 ->
  19483). 6672 only goes down: from its east side the player turns to it and gets "You could climb
  down here, but it is too uneven to climb up." a tick after arriving (rev 226 recording 1696,
  tick 326).

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q113); PRs: [#1174](https://github.com/RSPSApp/tsps/pull/1174).
