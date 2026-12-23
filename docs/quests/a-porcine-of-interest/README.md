---
quest: A Porcine of Interest
key: a_porcine_of_interest
status: passed-with-issues
tested: 2026-11-09
tester: agent
model: claude-sonnet-5-5
commit: 783ae51e6
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to (walks skipped)
---

# A Porcine of Interest

Played start to finish against rsprox capture 1693: every stage value, dialogue line and prompt matched. The audit found and fixed the cave rope and two message differences. The first-time kill needed a raised Hitpoints level (the Sourhog kills a level-10 account), so the fight itself was not played at a natural level.

## Chat heads

Five public rsprox.com recordings on normal worlds play the quest from the notice board to the scroll, and they agree on the chat animation of every line they show: [554f05c8](https://rsprox.com/recordings/554f05c8cb2a47e583ba6ae4fca47675/?from=570&to=1430#t570) and [657b8621](https://rsprox.com/recordings/657b862185944d3ca694360fa98f96e1/?from=300&to=1175#t300) (revision 241), [1c2f1fe1](https://rsprox.com/recordings/1c2f1fe142bd49ffa18ac4313701507b/?from=4910&to=5905#t4910) and [f63dde96](https://rsprox.com/recordings/f63dde9689ae49f994b8686b3d13c38a/?from=6600&to=7430#t6600) (242), [c5626bac](https://rsprox.com/recordings/c5626bac1a624b5ba2c357712bce254c/?from=5420&to=6410#t5420) (243). `plugins/quests/data/a-porcine-of-interest-chatheads.json` has the recorded lines. One more is from rsprox.net 465 (revision 233, normal world) tick 10439, where Sarah says "You can pet her if you like. She's very friendly." in her ordinary talk about the dog. The other 65 spoken lines of the page are in no public recording and keep the default head: each was searched for on rsprox.net by its exact text, and every rsprox.com result with Sarah or Spria as speaker was read. Live also holds the `busy` varbit (12393) through every talk and item box; that is shared by all talks and not sent here.

## Findings

- **fixed** Accepting the notice sent no "You've started a new quest" line, and Sarah's story moved the quest on as its topic was chosen. Live sends the message with the stage ([f63dde96, tick 6622](https://rsprox.com/recordings/f63dde9689ae49f994b8686b3d13c38a/?from=6600&to=6630#t6622)) and sets varbit 10582 to 10 once "It certainly did. I even lost my cart full of farm produce!" is continued ([c5626bac, ticks 5540-5545](https://rsprox.com/recordings/c5626bac1a624b5ba2c357712bce254c/?from=5495&to=5550#t5540)).
- **fixed** The trail objects (hole 40341, cart 40346, cabbages, potatoes, carrots, dead trees) and the Sourhog cave entrance did not draw in the browser client, so the quest could not be progressed: multilocs failed to decode since cache 242. Fixed by [#4007](https://github.com/RSPSApp/tsps/pull/4007); verified here on a branch that includes it. [#4011](https://github.com/RSPSApp/tsps/issues/4011), [#4009](https://github.com/RSPSApp/tsps/issues/4009).
- **fixed** The notice, the goggles, the foot shown to Sarah and her coins came as plain message boxes, and the goggles once theirs was continued. Live shows items 21664, 24942, 24944 and 995 at zoom 400, and the goggles arrive with varbit 10582 = 25 on their box's tick ([f63dde96, ticks 6612, 7050, 7334 and 7355](https://rsprox.com/recordings/f63dde9689ae49f994b8686b3d13c38a/?from=6600&to=7360#t7050)).
- **fixed** The cave rope (loc 40330) climb is played by `LocTeleports` (animation, fade, move), which answers before the quest, so Spria's warning for the Sourhog dead and foot uncut never ran and the player could climb out. The quest now claims the rope only in that state. An earlier version of this fix bypassed the captured animation and fade; review caught it.
- **fixed** The completion scroll showed coins and "5,000 Coins", and waited until Spria's task offer was over. Live opens it as her last line is continued, with the foot (24944, zoom 400, at 78,128), "1 Quest Point", "1,000 Slayer XP", "30 Slayer Reward Points", "Some Reinforced Goggles" and jingle 152, and refills the run energy ([f63dde96, tick 7423](https://rsprox.com/recordings/f63dde9689ae49f994b8686b3d13c38a/?from=7395&to=7430#t7423)); the offer opens as the scroll closes ([554f05c8, ticks 1414-1427](https://rsprox.com/recordings/554f05c8cb2a47e583ba6ae4fca47675/?from=1405&to=1430#t1427)). Around that tick live also pauses the music (song 147), pulses varp 456 to -50 and back, runs script 5931 with struct 4499 (not in 554f05c8), moves the recent-quests varps, keeps `busy` (12393) on, and opens the rating prompt (interface 983, varp 6239): no quest here sends those with its scroll. In 554f05c8 and 657b8621 the scroll follows four lines about Slayer reward points that the page lacks.
- **fixed** Climbing the rope sent no chat line. Capture 1693 has "You climb down the rope." and "You climb up the rope." as spam lines (type 105); the up message is now on the rope's `loc-teleports.json` entry and the down message is sent by the quest.
- **fixed** Climbing down the hole moved the player at once. It is a slide (exact move, cycles 0 to 60, facing south) from the player's tile
  onto (3151,3348) with sequence 844 delayed 15 cycles and a fade to black, all on one tick; three ticks
  later the spam line "You climb down the rope.", the move to (3158,9713) and the fade back
  (f63dde9689ae49f994b8686b3d13c38a t6823-6826, 554f05c8cb2a47e583ba6ae4fca47675 t764-767,
  c5626bac1a624b5ba2c357712bce254c t5665-5668, 1c2f1fe142bd49ffa18ac4313701507b t5182-5185,
  657b862185944d3ca694360fa98f96e1 t903-906). The `busy` varbit (12393) goes on a tick after the start and off with the landing
  (f63dde96 t6824 and t6826; in 657b8621 it goes on with the start). A second click during it does nothing (554f05c8 t766).
  No public recording climbs down after the quest: the same climb is inferred.
- **fixed** Saying Yes to the blockage warning put the wiki stage direction "The player climbs over the blockage." in the chat box. The capture sends nothing.
- **fixed** Climbing over the blockage moved the player at once. It is a slide from the player's tile to the one
  two tiles on, (3157,9705) to (3157,9703) or back (exact move, cycles 30 to 100, facing the way of the climb), with
  sequence 840 delayed 30 cycles and sound 2453 delayed 40, all on one tick, and with the "Yes" (its tick or the next) when the
  warning is shown: eleven crossings, among them f63dde9689ae49f994b8686b3d13c38a t6842 and t7191,
  554f05c8cb2a47e583ba6ae4fca47675 t779, t1130 and t1196 (north), 657b862185944d3ca694360fa98f96e1 t562,
  c5626bac1a624b5ba2c357712bce254c t5687, 1c2f1fe142bd49ffa18ac4313701507b t5203. The player is held for three ticks: `busy`
  (12393) goes on a tick after the start and off three after it (f63dde96 t6843 and t6845, 554f05c8 t780 and t782,
  657b8621 t563 and t565, c5626bac t5688 and t5690, 1c2f1fe1 t5204 and t5206). No public recording climbs from x 3156 or after the quest.
- **open** The optional Ned-shop rope path failed, so rope was supplied as a declared item.
- **fixed** The foot came on the tick of the click. The player cuts with sequence 832 and has the foot and its box
  a tick later (f63dde9689ae49f994b8686b3d13c38a t7228-7229, 554f05c8cb2a47e583ba6ae4fca47675 t1176-1177,
  1c2f1fe142bd49ffa18ac4313701507b t5667-5668, c5626bac1a624b5ba2c357712bce254c t6170-6171,
  657b862185944d3ca694360fa98f96e1 t961-962). A teleport, a logout or a death on the tick of the cut gives no foot; a
  walk clicked then starts after it (ours).
- **fixed** The Sourhog's body and the quest's step come as he leaves the world, seven ticks after sequence 8771 starts
  (f63dde96 t7208-7215, 657b8621 t947-954, 1c2f1fe1 t5647-5654, 554f05c8 t1165-1172, c5626bac t6149-6156), for a
  player who dealt him at least one damage of their own, whatever lands the last hit. The
  [Wiki](https://oldschool.runescape.wiki/w/A_Porcine_of_Interest): "To kill it with rings of recoil, one damage must be
  dealt by the player for kill credit." A kill by a ring of recoil or Vengeance alone gives neither, and another Sourhog
  comes at once (ours; before, none came until the player left the cave). A player with damage of their own who leaves as
  he falls (a teleport, a death, a logout) has the kill at once and finds the body on returning (ours). No public
  recording shows a kill without own damage, one finished by a rebound, or a player leaving.
- **open** The body is loc 40349 in f63dde96, 554f05c8 and 1c2f1fe1, and 40348 in 657b8621 and c5626bac. What decides it is not
  known from five deaths, so it stays 40349.
- **fixed** Foot and Sarah wire values were corrected to match source.

### The Pig Thing's scene

- **fixed** Nobody spoke overhead. Four ticks after the acid the player says "Argh! My eyes!" (with sequence 836); 32
  ticks after it the Pig Thing says "*Sniff* *Sniff*", and 44 after it "*Snort*" with sound 694, having turned to the
  player's tile (3163,9699) the tick before (f63dde9689ae49f994b8686b3d13c38a t6900, 6904, 6932, 6943, 6944;
  554f05c8cb2a47e583ba6ae4fca47675 t830, 834, 862, 873, 874; 657b862185944d3ca694360fa98f96e1 t637, 641, 669, 680, 681;
  1c2f1fe142bd49ffa18ac4313701507b t5291, 5295, 5323, 5334, 5335;
  c5626bac1a624b5ba2c357712bce254c t5814, 5818, 5846, 5858). The line for gnome goggles is the wiki transcript's; no public recording wears them.
- **fixed** The player always flinched with sequence 4177. The recordings have 1156, 4177, 420 and 424, delayed 66
  cycles: read as each player's own block sequence.
- **fixed** Spria jumped over the blockage. Spria slides from (3157,9705) to (3157,9703), cycles 30 to 100 (f63dde96 t6965,
  554f05c8 t895, 657b8621 t703, 1c2f1fe1 t5358, c5626bac t5880).

## Runs

### 2026-11-09 · agent · claude-sonnet-5-5

- **Source:** rsprox capture 1693 (ticks 101-725), compared line by line with the live run.
- **Start:** fresh account, placed at the Draynor notice board with `::tele` (the only teleport); every later leg used `travel_to`.
- **Route:** notice board, Sarah, damaged cart, rope on the strange hole, blockage, skeleton note cutscene, Spria in Draynor (goggles), back down with goggles worn, Sourhog, foot, blockage and rope up, Sarah's bounty, Spria.
- **Result:** the quest varp 2748 stepped through 5, 10, 15, 20, 25, 30, 94, 99 and 104 exactly as in the capture (the live varp also carries the cart-inspected and corpse bits). Slayer +1,000 XP, 5,000 coins.
- **Checked:** notice board, Sarah (including the topic menu), skeleton cutscene and Spria rescue (no black screen), goggles warning, blockage prompt, death in the cave and return, foot dialogue and walking away after cutting it, climbing out with the Sourhog dead and the foot uncut, completion.
- **Not checked:** slayer helm upgrade lines, the exact tick of the up-rope message against the capture, full-bag and cancellation branches, the Ned-shop rope path, relog at each stage, and a natural-level fight. The Sourhog was dropped to 1 hitpoint after the real encounter started, with the player's Hitpoints and Attack levels raised.
- **PRs:** this branch (fix/4011-porcine-cart).

### 2026-10-23 · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q088); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** checkpoint: fresh stage-0 prefix continued after a server restart.
- **Result:** varbit 10582 = 40; QP 0->1, Slayer +1,000 XP, coins +5,000, 30 Slayer points.
- **Checked:** post-quest task dialogue (no double points), relog, save history, logout/offline.
- **Not checked:** Helm upgrade, full-bag and cancellation branches unchecked; No overlay proof.
- **PRs:** [#1151](https://github.com/RSPSApp/tsps/pull/1151).
