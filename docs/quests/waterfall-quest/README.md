---
quest: Waterfall Quest
key: waterfall_quest
status: passed-with-issues
tested: 2026-11-30
tester: agent
model: claude-sonnet-5-5
commit: 1d9216324213
cache: osrs-241_2026-10-20
start: fresh
travel: travel_to
---

# Waterfall Quest

The route was compared with live captures and a fresh account finished it on this server, including
the floods, the tomb, both dungeon doors, the raised room, the chalice reward, the repeat talk and a
relog. A few things no capture shows are still inferred.

## Findings

- **fixed** The pebble stays in the inventory and is used on the tombstone on every visit; the tombstone's Read shows its inscription. Carrying restricted items says nothing happens.
- **fixed** The dead tree's Climb always slips into the river, rope held or not. Using the rope on the tree goes straight to the ledge, with no climb animation.
- **fixed** Fades, message boxes, sounds and timings follow the captures for the raft, tomb entry, waterfall door, ledge flood, slip, swim, barrel, statue and dungeon exit. A fall does 8 damage with "Ouch!", and the chalice's flood sweeps through the flooded room first.
- **fixed** The rope crossing and the swim use the captured water stances and end on the captured tiles. On the tree island the rock says "You don't see that being any help."
- **fixed** Stage 6 is set by the second dungeon door, not the first. With the statue's floor raised, that door leads into the raised room.
- **fixed** The raised room's pillars take no runes. A rune on a lower pillar shows the item box, the puff and its sound.
- **fixed** The urn needs five free slots on the chalice, and the emptied urn takes the full one's place.
- **fixed** The tomb chest opens, then searches a tick later, and can be shut. A full pack gets the captured "not enough room" words for the chest, coffin and dungeon crate.
- **fixed** Gerald speaks when the player first washes ashore after meeting Hudon. The raft's two messages no longer repeat at the start of Hudon's conversation.
- **fixed** The Book on Baxtorian has all four spreads, the journal follows the captured text at each stage, the reward scroll lists the captured lines, and the quest's chat heads use the captured animations.
- **fixed** Logging out while swimming or crossing no longer saves the player on the river, and teleporting out of the water ends the swim or crossing where it lands. A save that skipped the logout hook (shutdown, tick error) is cleaned up at the next login.
- **fixed** The tomb's chest gives another Glarial's amulet while one is only worn (885e3d5b); it said it was empty.
- **fixed** The urn on the completion scroll is drawn at live's zoom, 400 (262164b0 and e5579b81); it was drawn at 1.
- **fixed** Hudon's talk sets the stage as he says "I'm fine alone.", Gerald's flag (9108) comes with "You could ask Hadley the tourist guide." and Golrie's (9110) with "Oh that. Yes, have it." (885e3d5b). Hudon's came one Continue late, the other two early, so a talk with Gerald cut short was never offered again.
- **fixed** Gerald asks after the boy at stage 1 and stops explaining the treasure once the book is read, also for a player who had not met him before it, and Hadley gives his ordinary welcome until Hudon has mentioned treasure (Wiki, Transcript:Gerald, Transcript:Hadley and Transcript:Waterfall Quest). No public recording has these talks.
- **fixed** Without the key, Golrie's gate gives his warning before the quest and "Golrie has locked himself in." after it, and Golrie no longer finds a pebble the player already carries (Wiki, Transcript:Golrie). No public recording has these talks; that the talk with the pebble also holds during the quest is inferred.
- **fixed** Talking to Hudon from the bank by Almera's house, before meeting him, says he can't hear over the waterfall (Wiki, Transcript:Hudon); it said "I can't reach that!". From where he can be called, and what is said later in the quest, no source shows: later it still says "I can't reach that!".
- **fixed** The raised room's door moved the player out at once. As on the way in, the screen fades, the door swings, the player steps into the doorway and stands by the lower door two ticks later (7540d139, rev 243); in both directions the screen now clears a tick after the move (also e5579b81).
- **fixed** Golrie's gate stood open as a second closed gate (1991) with its Open option. Live's open leaf is the nameless 1548 (885e3d5b t3311-3313).
- **open** Not in any capture, so inferred: the rope crossing back north; the statue before the runes are placed (it reuses the chalice's flood); how long the tomb chest stays open; the full-pack words for the bookcase and Golrie's crate; that the fall cannot kill.
- **fixed** "Hello, are you okay?" at Golrie's gate had another quest's chat head animation (567); it now has the recorded 588 (e5579b81).
- **fixed** Dismissing the raft or downstream arrival message left movement blocked until logout. The player is free as soon as that message shows.
- **fixed** The arrival messages (raft, barrel, river, tomb, waterfall door, statue, dungeon exit) closed by themselves after three ticks and held the player until then. They now wait for Continue, which Hudon's or Gerald's talk follows; walking closes them (public rsprox.com recording 885e3d5b, rev 243). That walking off skips the talk is inferred.
- **fixed** Raised-room doors 2002 at 2606,9892 and 2604,9900 swung into a disconnected pocket. Open returns to 2566,9901, by the lower door (7540d139).
- **fixed** Inside dungeon door 2000 at 2575,9861 swung in place. Open returns to the ledge at 2511,3463.
- **fixed** ([#1699](https://github.com/RSPSApp/tsps/issues/1699)) Crossings played no animations. Rope on the rock now plays the captured `map_anim` `rope_piece` (67, delay 3) at 2512,3474. The roped rock and rope pieces appear a tick later, and one piece goes per tick behind the player. The rock reverts with the last piece (rsprox 1533, rev 224, another player crossing south). These parts are **unverified** because no capture shows them: the throw `human_throwrope` (774), the northward throw tile 2512,3470, the swim `human_swim` (772), the barrel `barrel_fall_play` (4188), and the dead tree to the ledge as a 3-tick exact move with `human_wading` (776).
- **fixed** `travel_to` now walks from the ladder landing 2533,9556 to Golrie's crate and back (2026-11-30 run).
- **open** `travel_to` aims the raised-room exit at 2604,9901, where Open did nothing. The live doors are 2002 at 2604,9900 and 2606,9892.
- **open** Upstairs bookcase 1989 on the natural route gave Book on Baxtorian, and Read advanced varp 65 from 2 to 3. Full-bag refusal and lost-book recovery stay on the earlier run. https://github.com/RSPSApp/tsps/issues/1262

## Runs

### 2026-11-30 · agent · claude-sonnet-5-5 (after review)

Only the changed parts were replayed over the agent MCP, with a fresh account placed with `::quest` and `::tele`: the rope crossing and swim run to the end; logging out mid-swim relogs at 2527,3413 and mid-crossing at 2512,3476; a teleport mid-swim or mid-crossing stays put; the emptied urn keeps the full urn's slot with an earlier slot free. The fall's cap was checked by test only. A save rewritten to mid-river logs in at 2512,3476 with walls blocking again, and one rewritten to the flooded room logs in at 2527,3413.

### 2026-11-30 · agent · claude-sonnet-5-5

- **Start:** fresh account placed at 2523,3498,0 with `::tele`. Declared setup: `::master`, a rope, six air, water and earth runes and sharks. Baseline: varp 65 = 0, quest points 0, Attack and Strength 13,034,431 XP.
- **Aids used mid-run:** `::master` and `::infhp` to survive the tomb and dungeon monsters, `::item` for a replacement amulet after the chalice flood and for filler sharks to test the five-slot rule. No `::tele` after the start.
- **Route:** Almera, raft, Hudon, rope crossing, a slip off the dead tree (Gerald), Hadley's bookcase and the book, Golrie, the tombstone (refused with runes, then entered), chest and coffin, a flooded ledge without the amulet, the waterfall door, crate key, both doors, 18 runes, the statue, a flood from the chalice, back in through the second door to the raised room, the urn (refused with a full pack, then accepted), both exits, the barrel, Almera again, relog.
- **Result:** stages 1, 2, 3, 4, 5, 6, 8, 10 as the captures have them; 1 quest point; Attack and Strength +13,750 XP each; two diamonds, two gold bars, 40 mithril seeds and the empty urn. Journal read at stages 3, 8 and 10. Varbits 9108 and 9110 set and kept through the relog.
- **Seen on screen (browser client, separate test accounts placed with `::tele` and `::quest`):** the tombstone inscription, a book spread and the rope crossing.
- **Checked separately:** the chest's Shut and the river's Swim.
- **Not checked:** Hadley's and Hudon's later dialogue, a full pack at the tomb or crate in game, the statue before the runes are placed in game, camera shake and fades on screen.
- **Compared with:** RSProx local captures 20261018T224057-df49f48 (whole quest), 20261019T194153-d0ad0dc, 20261019T200150-d0ad0dc and 20261107T090955-adf0031 (parts), and 20260209T144425-d4a325d and 20261018T230312-df49f48 (after the quest).

### 2026-10-29 · agent · grok-4.7

- **Start:** fresh account, placed at 2523,3498,0 with `::tele` (the only teleport), with a rope, six air, water and earth runes, shrimps, and a games necklace. Baseline before Almera: varp 65 = 0, quest points (varp 101) = 0, Attack and Strength 13,034,431 XP. Branched from `62d662706242`.
- **Route:** Almera (varp 65 = 1), log raft to Hudon (2), swim downstream (stage stayed 2), Hadley's bookcase 1989 and Read (3), Tree Gnome Village ladder, Golrie's key and pebble, banked the runes, pebble on the tombstone (4), chest amulet and coffin urn, rope on the rock and dead tree, amulet worn through the waterfall door (5), crate key, doors (6), six pillars, amulet on the statue (8), urn on the chalice (10). Left by the raised-room door and the inside dungeon door, then talked to Almera again.
- **Result:** varp 65 = 10, varp 101 = 1, Attack and Strength each +13,750 XP (13,048,181). Rewards: two diamonds, two gold bars, 40 mithril seeds, and Glarial's urn (empty). The dungeon key was kept. Golrie's chat varbit 9110 = 1. Relog kept the stage, quest point, experience, and items.
- **Not checked:** the barrel, climbing the dead tree with no rope, taking the chalice before the urn, a pillar flood, full-bag and lost-book bookcase cases, Gerald, Hadley, and Hudon's completion dialogue.

### date not recorded · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) supplemental (q131); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Result:** varp 65 = 2 (route); 2 -> 3 in bounded bookcase check.
- **Checked:** River Swim downstream with no state change, relog, bookcase full-bag refusal/retry and lost-book recovery (bounded).
- **Not checked:** No cave entry, completion or reward claim; Bookcase check used developer-arranged stage, position and inventory.
- **PRs:** [#1187](https://github.com/RSPSApp/tsps/pull/1187).
