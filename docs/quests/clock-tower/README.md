---
quest: Clock Tower
key: clock_tower
status: passed
tested: 2026-12-09
tester: agent
model: claude-opus-5-5
commit: c02409a638
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Clock Tower

Rebuilt from a whole live run: the user's rsprox capture, revision 242, local recording 1002024 in
the osrs-captures index (ticks 10796-11566, varp 10 `cogquest` 0 -> 8). The plugin is
`server/plugins/quests/quests/ClockTower.Quest.js`; the words are the "Clock Tower" and "Brother
Kojo" transcript pages. The latest playthrough is under Runs.

Eight public recordings on rsprox.com play the whole quest on normal worlds, and nothing in them
contradicts another. The first is the capture above (the same ticks):

| Recording | Revision, date | Ticks (start to scroll) |
| --- | --- | --- |
| 74938f9aaa0948ed964b0af3a92708aa | 242, 2026-11-09 | 10796-11560 |
| 1b8a7d5f18914ed68a72fe7275a0ca5c | 242, 2026-11-16 | 4517-5242 |
| 60044141b7174d7f9a7f733c17f1a593 | 242, 2026-11-18 | 25318-26185 |
| b51d62177e164943872e1cfd8d67b955 | 242, 2026-11-22 | 21058-21846 |
| 5d4fad13f5f447e281cab63cdba12507 | 243, 2026-12-08 | 9857-10559 |
| d26d02cf88f94aa1a61b1f17e6565043 | 243, 2026-12-12 | 642-1250 |
| 36efc1fd9cb24b5da3ae15375a5dbe61 | 243, 2026-12-13 | 202-811 |
| ec0ac4a8dcc448f7881f9295ec3c5f49 | 243, 2026-12-21 | 18113-18928 |

## What live sends

Ticks are the first capture's unless another is named.

- **State.** Varp 10 goes 0, 1 (10849), 2 (10997, red), 3 (11206, blue), 4 (11332, black), 5 (11522,
  white), 8 (11560, the reward). Nothing else is sent for which cogs are placed, the black cog's cooling
  or the poisoned rats; tsps keeps those in the `quest.clock_tower.bits` attribute.
- **The start** (10796-10854): Kojo's lines as the transcript has them ("Oh, thank you kindly!"), the menu
  "Start the Clock Tower quest?" `Yes.|No.`. Varp 10 -> 1 and "You've started a new quest: Clock Tower"
  come as "Well, I'll do my best." is continued, the same tick his "Thank you again! ..." line opens; not
  when "Yes." is picked. The chathead animations of the first and last talks' lines are in
  `server/plugins/quests/data/chathead-animations.json`.
- **Ladders and stairs.** Every cellar ladder lands on the tile across from where the player stood, 6400
  tiles north or south: the tower's (2566,3242 from 2566,3243 to 2566,9643; back up from 2566,9641 to
  2566,3241), Brother Cedric's (2621,3261 to 2621,9660), the blue cog cell's (2572,9631: from 2572,9632, 2571,9631 and 2572,9630 to
  the same tile 6400 south; its east side is not recorded and does the same) and
  the white cog room's (2575,9655 from 2576,9655 to 2576,3255; a loc-teleports entry). Climb-down plays
  `human_pickupfloor`, Climb-up `human_reachforladder`, 3 ticks to the move. The tower's stairs land on
  fixed tiles: up from the ground floor at 2571,3241,1; down from the first floor at 2572,3242,0; up from
  it at 2571,3241,2; down from the top at 2572,3242,1, from whichever side they are climbed. tsps lands on the same
  tiles (`climb-links.json`).
- **Cogs.** The four cogs and the rat poison are ground spawns (red 2583,9613; blue 2574,9633; black
  2613,9639; white 2577,9655 (the capture; the Wiki says 2578,9655); rat poison
  2564,9662). Taken ones were back 91 ticks later (blue 11143 -> 11234, rat poison 11377 -> 11468). Other worlds took
  85 to 95 ticks, the two a tick apart at most in any one run. The black cog's 91 is inferred: the two recordings that
  time it give it the blue one's number (89 in rsprox.com 36efc1fd9cb24b5da3ae15375a5dbe61, 94 in
  d26d02cf88f94aa1a61b1f17e6565043), and in the other six it is only seen back 105 ticks or more after it was taken. tsps has no scaling
  with the players online: the blue and black cogs and the rat poison use 91 (`CAPTURE_CONFIRMED_RESPAWNS` in the
  ground-spawn importer); the red and white cogs have no measured pair and keep the Wiki import's 100. Using a cog on its spindle: "The cog fits perfectly." and the next stage,
  red on the ground floor (2568,3243), blue on the first floor (2569,3240,1), white on the top floor
  (2567,3241,2), black in the cellar (2570,9642).
- **The black cog** (11288-11293): Take with a bucket of water opens the message box "You pour water over
  the cog. It quickly cools down enough to take."; as it is continued the cog is taken (`pick2`) and the
  bucket is empty, in its own slot.
- **The blue cog cell's wall** (11135-11139): Push on secretdoor2 (2575,9631) puts inviswall on its tile
  and inactivesecretdoor2 on 2576,9631, `scrape` (2410); the player steps on to 2575,9631 the same tick
  and the wall is back two ticks later.
- **The rat cage** (11405-11408): Pull on ctlevera (2591,9661, from its own tile) plays
  `lever_switch_up_down` and `lever` (2400) two ticks after arriving, puts ctlevera2 in its place and
  opens the cage gate: ctratgatea at 2595,9657 goes, inactiveprisondoor 1548 is put on 2596,9657.
  Lever B (ctleverb, 2593,9661) goes up and down with the same animation, moves nothing else and
  makes no sound (rsprox.com b51d62177e164943872e1cfd8d67b955 ticks 21669-21679).
- **The trough** (11414-11464): rat poison on the trough (2586,9654) sends four game messages on arrival:
  "The rats swarm towards the poisoned food...", "... and devour it hungrily.", "You see them smashing
  against the gates in a panic.", "They seem to be dying." The rats walk to the trough, then on towards
  the white cog room's gate; each plays `giant_rat_update_death` (4935) 11 to 13 ticks after the messages,
  is gone 3 ticks later and back on its spawn tile 24 ticks after that.
- **The unhinged gate** (11457-11469): Go-through on ctratgatec (2579,9656), standing on its tile: the
  message box "The death throes of the rats seem to have shaken the door loose of its hinges. You pick it
  up and go through." As it is continued: inviswall on the gate's tile, inactiveprisondoor on 2578,9656,
  `iron_door_open` (71), the player walks west, and the gate is back two ticks later.
- **The end** (11537-11566): "I have replaced all the cogs!", Kojo's two lines; as the second is continued
  varp 10 5 -> 8, "Congratulations, you've completed a quest: Clock Tower", jingle 152 and the scroll:
  "You have completed Clock Tower!", the black cog at zoom 400 on 78,125, "1 Quest Point", "1,000 Firemaking XP",
  "500 Coins". Closing it opens the quest rating box (983); since revision 243 that opens with the scroll ([quest completion](../../quest-completion.md)).

## The watch (capture 2597)

A separate, older recording (rsprox.net 2597, revision 229.1, 2025-03-15, normal world 367, ticks 2734-2758) has Kojo's watch conversation, the quest
complete (varp 10 = 8) and a chart and sextant in the pack. His lines and the player's are the "Brother
Kojo" transcript's. "Brother Kojo has given you a watch." is an item box (193) showing the watch at zoom
400, and the watch is in the pack the tick the box opens (2744), not when it is continued. The heads of the eight lines
(2736-2743) are 567, 567, 588, 610, 589, 591, 588 and 567. `ClockTower.Quest.js` sets them for this talk only, because
the shared table has 588 for the player's "Hello.". He gives one "only if unowned" (Wiki, Brother Kojo): a watch in the
bank, on the ground, in a grave or at Death's Office counts too, not only one in the pack. The recording doesn't show Kojo spoken to again with the watch held.

## Not from the capture

- Kojo between cogs and after the quest; the "No." answer (Transcript:Clock
  Tower, Transcript:Brother Kojo).
- The black cog without water: "The cog is red hot from the flames. You cannot pick it up." in a message
  box (Transcript:Clock Tower). Ice gloves or smiths gloves (i) worn take the water's branch, as the
  transcript's condition reads; a jug of water works like the bucket, and the bucket used on the cog
  like Take (Black cog, Clock Tower).
- The gate before the poison: "This door does not seem to be openable." (Transcript:Clock Tower).
- Duplicates before completion and none after (the four cog pages).
- The cage gate's own Open (not recorded): from outside "The door doesn't seem to open from here..."
  (2004 wording, ours); from inside it opens as lever A does and lever A goes up with it. Left as an
  ordinary Doors gate it let players in without the lever and put lever and gate out of step.
- Ours, from the 2004 script wording, with no OSRS source: "The cog doesn't seem to fit.", "You have
  already placed a cog here.", "The cogs are too heavy to carry more than one at a time.", "You must speak
  to Brother Kojo to begin this quest.", "You have already completed this quest."; a full pack refused
  before the black cog's box and before the watch's box; a player who is moved off the tile a box opened
  on (or dies, or logs out) gets neither the black cog nor the walk through the gate, and one who has lost
  the water or filled the pack meanwhile leaves the cog where it is; a player who is moved away from Kojo (or dies, or
  logs out) before the line that starts the quest, pays the reward or hands over the watch is continued gets none of
  them, and no watch without the chart and the sextant still in the pack; any other line or option of his talks answered
  after such a move ends the talk (no public recording of any of these); lever A
  pulled back down shuts the cage.

## Recorded differences

- The gate's box: all eight recordings say "loose of its hinges", the transcript "loose its hinges"; tsps
  shows the recorded words.
- The white cog lies at 2577,9655 in the recording (rsprox 242/912009 tick 10872, 912116, 912233) and 2578,9655 on the Wiki; the recording wins, through `CAPTURE_CONFIRMED_TILES` in `server/scripts/import-osrs-ground-spawns.mjs`.

## Findings

- **fixed** Kojo's watch came in a plain message box and was given after the box was continued; live
  shows it in an item box and gives it as the box opens (capture 2597; fix/clock-tower-parity).
- **fixed** Open on the rat cage gate (37) bypassed the lever and left lever and gate out of step; the
  quest owns the gate now (feat/quest-clock-tower).
- **open** The Firemaking level-up from the reward is sent with the scroll; live sends it after the scroll
  and the quest rating box (983) are closed.
- **fixed** An earlier attempt stopped at stage 3; cog handling, shared lever, trough scope and white-ladder surface exit were then fixed.

## Runs

### 2026-12-09 · agent · claude-opus-5-5

- **Start:** fresh level-3 account, `::infhp`, a bucket of water; placed by Brother Kojo with `::tele` (the
  only teleport).
- **Route:** `travel_to` between steps; the white cog room's ladder clicked directly (`travel_to` found no
  route out of that room); the lever, the trough, the gate and every cog and spindle through their normal
  options.
- **Result:** varp 10 0, 1 (on "Well, I'll do my best."), 2, 3, 4, 5, 8; 1 QP, 500 coins, 1,000 Firemaking
  XP and the scroll's lines. Kojo after the quest, then with a chart and sextant: the watch in its item box,
  in the pack as it opens. Relog: varp 10 = 8, the watch and coins kept.
- **Found:** the watch box (fixed, above). With a level-3 account the black cog room's spiders attack, and
  their hits close the black cog's box before it is continued, so no cog is taken (core: a hit closes
  interfaces). With `::master` stats the box stays up and Take gives the cog and the empty bucket.
- **Not checked:** the quest scroll and Quest Helper overlay visually.

### 2026-11-29 · agent · claude-opus-5-5

- **Start:** fresh account, 50 melee stats, rune gear, a bucket of water, stamina potions and lobsters;
  placed by Brother Kojo with `::tele` (the only teleport).
- **Route:** every ladder, the stairs, the cell's wall, the lever, the trough and the gate through their
  normal options with `travel_to`/`walk_to`; off-route tries: wrong spindles, two cogs, the gate before the
  poison, the black cog without water.
- **Result:** varp 10 0, 1 (on "Well, I'll do my best."), 2, 3, 4, 5, 8; 1 QP, 500 coins, 1,000 Firemaking
  XP, once. Kojo after the quest, relog (varp 10 = 8, Quest Helper FINISHED), offline save checked.
- **Found:** the cage gate bypass (fixed, above).
- **Not checked:** a full pack at the black cog or the reward, the quest scroll and Quest Helper overlay
  visually; the dungeon's ogres were not fought.

### 2026-10-23 · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q011); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** checkpoint: resumed preserved stage-3 checkpoint (red/blue cogs placed).
- **Result:** varp 10 = 8; QP +1, coins +500; no skill XP.
- **Checked:** repeat dialogue (Kojo), relog, logout/offline.
- **Not checked:** Checkpoint continuation, not a fresh stage-0 route; Overlay not visually checked.
- **PRs:** [#1102](https://github.com/RSPSApp/tsps/pull/1102).
