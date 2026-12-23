---
quest: Hazeel Cult
key: hazeel_cult
status: passed
tested: 2026-12-05
tester: agent
model: claude-opus-5-5
commit: b0d71972c
cache: osrs-241_2026-10-20
start: fresh
travel: travel_to
---

# Hazeel Cult

Both endings completed on fresh accounts: the Carnillean side against live captures 106134 and 106251 (Jones's arrest scene, Clivet leaving on the raft, item boxes, Alomone's bones), and the Hazeel side from poison to Hazeel's return. Rewards paid once and persisted.

## Findings

- **fixed** Jones's arrest played as plain dialogue with no scene; the cupboard could be searched without opening. Live fades to Ceril, Jones and a guard upstairs, then back down beside Ceril (captures 106134/106251).
- **fixed** Every line showed the default chat head. The 137 different lines the public recordings show now have the head they give it; all agree. rsprox.com, normal worlds: Hazeel's side d4cf049a51874054b417a1a712bddfcc (ticks 1446-2498); the Carnillean side 27244c3571ca431f87a34e7dd54baf61 (5480-6452), 9dbeb87b378044638c5bcda25600e9b9, 413f63545a9a43f68cd884ee46c17681, c65ee31d35c54cd39459f96f85505d43 and aa8408cc48c14b6a8d76a4f6be017e87; the start alone 82ff82a5edc74a4eadcdd4629179d92a; the guard after the quest rsprox.net 1694 (revision 226, ticks 4587-4590). A head's last digit counts the rows the words take. Lines none of them shows keep the default head.
- **open** Clivet's words about the amulet differ: live says "each of the five sewer valves so that they follow" and "you'll be able to use the raft." (d4cf049a51874054b417a1a712bddfcc tick 2079). The transcript is generated, so this waits for the dumper.
- **fixed** Clivet stayed in the cave after "I won't help you"; live fades out, sets varp 223 = 4 three ticks later and removes him.
- **fixed** Several talks came at the wrong stage. Jones is accused as soon as Alomone has given him away, before the armour is handed in (rsprox.com 27244c3571ca431f87a34e7dd54baf61 ticks 6199-6225 and three more), and tells what he knows of the scroll before it is found (d4cf049a51874054b417a1a712bddfcc ticks 2246-2260). Ceril tells of his dog once and Clivet offers or replaces his amulet by what has been said, with `hazeelcult_poison_success` and `hazeelcult_sewer_chat` set on their lines (ticks 1821 and 2073). Henryeta, the guard, Philipe and Claus follow the Wiki transcript's sections; the one public recording of any of these talks has the guard after the quest (rsprox.net 1694, revision 226, ticks 4587-4590), in the transcript's words.
- **open** Once the quest is over, Secrets of the North answers for Henryeta and Philipe at any level, so this quest's own closing talks with them are not heard.
- **fixed** The stages moved as a talk began or an option was picked, so walking off left them moved, and agreeing with Clivet and then asking for time had already chosen Hazeel's side. **Stages (varp 223)** come with their own line: 2 on Ceril's "No, it's okay. Jones, a replacement" (rsprox.com 27244c3571ca431f87a34e7dd54baf61 tick 5572, with the start message), 3 on Clivet's "Help us bring about the return" (tick 5735), 4 on "Here, take this poison" (d4cf049a51874054b417a1a712bddfcc tick 1697) and 6 on Alomone's "Now, go with haste." (tick 2151). The first two are the same in 9dbeb87b378044638c5bcda25600e9b9, 413f63545a9a43f68cd884ee46c17681, c65ee31d35c54cd39459f96f85505d43 and d4cf049a51874054b417a1a712bddfcc.
- **fixed** Armour hand-in, hideout chest and cupboard finds were chat lines, not item boxes; an invented "Alomone falls" line; Alomone dropped nothing (live: bones).
- **fixed** Both scrolls showed coins at zoom 1 and never placed them. Live shows the sewer valve (item 25127, zoom 400, at 78,128) on both; the quest's scroll plays jingle 152 over "1 Quest Point", "1,500 Thieving XP" and "2,000 Coins" (rsprox.com 27244c3571ca431f87a34e7dd54baf61 tick 6452, 9dbeb87b378044638c5bcda25600e9b9 tick 5773, d4cf049a51874054b417a1a712bddfcc tick 2510), Ceril's mock one jingle 89 over "5 Coins" (27244c3571ca431f87a34e7dd54baf61 tick 6299).
- **fixed** Staircase landing (2570,3268,1) instead of live's (2568,3267,1); invented chat lines on the cave, sewer stairs and staircase.
- **fixed** Ceril had the armour, and the player the five coins and stage 7, before a word was said. Live takes the armour with its box and sets `hazeelcult_given_armour` (rsprox.com 27244c3571ca431f87a34e7dd54baf61 tick 6243); Jones's smirk is a box of its own, and continuing it brings stage 7, the coins and the mock scroll on one tick (6298-6299; the same in 9dbeb87b378044638c5bcda25600e9b9 tick 5586, 413f63545a9a43f68cd884ee46c17681 tick 20403 and c65ee31d35c54cd39459f96f85505d43 tick 18067). A player who leaves in between goes on from there when they come back (ours).
- **fixed** Hazeel ending fell through to "Nope, sorry." after the scroll hand-in.
- **fixed** Hazeel's return was eight lines of chat. Live gives the scroll its own box with `hazeelcult_given_scroll`, takes the chest key with it (tick 2451), fades to a copy of the hideout with Alomone and five cultists round the coffin, brings Hazeel in and out with spot animation 2385, sequences 9871 and 9872 and sounds 6767 and 6833, and pays 12 ticks after the empty box that follows his last line (rsprox.com d4cf049a51874054b417a1a712bddfcc ticks 2450-2510, the only public recording of this ending). A death, a logout or a lost conversation ends the scene with the scroll given, and Alomone starts the rite again on the next talk (ours).
- **fixed** Alomone turned attackable as his talk began and then waited to be hit; his fight had no sounds and a bare-handed swing. Live: his threat brings `hazeelcult_alomone_vis` 1 and `hazeelcult_alomone_met` 1 (rsprox.com 27244c3571ca431f87a34e7dd54baf61 tick 6074), and two ticks after the chat closes he strikes first (6080), with sequence 390, block 388 and sounds 2548, 513 and 512; stage 6 comes on the tick he leaves (6094). The same in 9dbeb87b378044638c5bcda25600e9b9, 413f63545a9a43f68cd884ee46c17681, c65ee31d35c54cd39459f96f85505d43 and aa8408cc48c14b6a8d76a4f6be017e87. On ours the stage now moves whatever killed him; before, a death nobody was credited with left the quest stuck.
- **fixed** (review) The arrest scene now runs through QuestScenes: closing or replacing the chat, logging out or leaving the floor ends it and restores the camera, controls and side tabs. Its tiles follow the rebuild's zone table (+7992/+12600): player at (2574,3269,1), camera (2567,3273) looking at (2571,3268). It now sends cutscene_status, minimap_state and the side tabs; hidelocops has no packet here, so the cupboard refuses clicks during the scene instead.
- **fixed** The hideout chest gave its armour four ticks after a sound, and the hidden room's chest its scroll in a chat line; neither opened. Live plays sequence 536 with sound 52, and a tick later the open chest (46714, 2857) for two ticks, the item with its box, sounds 51 and 2582, and `hazeelcult_found_armour` or stage 7: the armour in rsprox.com 27244c3571ca431f87a34e7dd54baf61 (ticks 6097-6104), 9dbeb87b378044638c5bcda25600e9b9 (5181-5188), 413f63545a9a43f68cd884ee46c17681 (20201-20206) and c65ee31d35c54cd39459f96f85505d43 (17853-17859), the scroll in d4cf049a51874054b417a1a712bddfcc (2336-2340). A full pack's words are the Wiki's.
- **fixed** (review) Cupboard Open/Shut are `loc-swaps.json` rows (Open: anim and sound at tick 2, swap at tick 3, from 2 recordings; Shut: op 2 from the cache options, no recording). The hideout chest checks the bag again when it gives the armour.
- **fixed** Clivet's poison and amulet and the pour were chat lines, and Scruffy was not in the world. Live has item boxes for all three; the pour brings stage 5, sounds 3120 (three loops) and 2401 on the same tick (rsprox.com d4cf049a51874054b417a1a712bddfcc ticks 1701, 1780 and 2076). Scruffy (NPC 11979 at 2562,3278) goes with it, and Alomone's last line puts his grave where the potted flower is: `carnillean_dog_vis` 0, 1, 2 (ticks 1780 and 2151). A second poison gets the Wiki's "You've already done enough poisoning."

- **fixed** Post-quest Alomone and Jones were unavailable; fixed and natively verified.
- **fixed** Jones stood in the hall and, once refused, Clivet was nowhere. All six public recordings that reach him have Jones in Ceril's room, walking about 2564-2567,3268-3270 (rsprox.com 27244c3571ca431f87a34e7dd54baf61 ticks 6174-6229, d4cf049a51874054b417a1a712bddfcc ticks 1448-2265); the five of the Carnillean side have Clivet in the hideout, about 2602-2604,9679-9682 (27244c3571ca431f87a34e7dd54baf61 ticks 6034-6113). The exact tile each starts from is inferred. The arrest's last fade sends `hazeelcult_jones_cutscene` and `hazeelcult_jones_location` (tick 6417).
- **fixed** The cave and the mansion's ladder moved the player with no animation, and the valves turned in silence. Live crouches (sequence 2796) with sound 2454 (two loops, delay 4) two ticks after the last step and is in the sewer a tick later (rsprox.com 27244c3571ca431f87a34e7dd54baf61 ticks 6021-6024, and the other six); the ladder plays 827 down and 828 up the same way (d4cf049a51874054b417a1a712bddfcc ticks 1768-1771, 1791-1794); each turned valve plays 2372 (27244c3571ca431f87a34e7dd54baf61 ticks 5826-5990). The staircase keeps the player's column, 2568 or 2569 (27244c3571ca431f87a34e7dd54baf61 tick 6312, d4cf049a51874054b417a1a712bddfcc tick 2302), and the raft back lands on 2567,9680 (tick 2172 there). A ride whose tasks are cancelled no longer leaves the screen dark (ours).
- **fixed** Upstairs door/wall and chest needed a shared-world ownership fix.
- **fixed** The crate's key and the knock were chat lines, and the false wall teleported the player with words of our own. Live shows the key in an item box with sound 2582 and the knock in a box; on "Yes." the wall turns (46902 to 38848, with 2855 beyond it) with sound 62, the player walks the one tile through, and it is back two ticks later. From inside, the click alone does it. rsprox.com d4cf049a51874054b417a1a712bddfcc ticks 2283-2291, 2310-2321 and 2350-2352.

## Runs

### 2026-12-05 · agent · claude-opus-5-5

- **Start:** two fresh accounts, each placed beside Ceril with `::tele` (the only teleport); varp 223 = 0.
- **Route (Carnillean):** Ceril, cave 2852, Clivet ("I won't help you"), valves right/right/left/right/right (one wrong first: the second-island stop), raft, Alomone talk and fight, chest 46713, raft back, Ceril hand-in, staircase, cupboard 2850 open and search, arrest scene.
- **Route (Hazeel):** Ceril, Clivet ("I'll help you"), basement range with the poison, Clivet (mark), valves, raft, Alomone, basement crate key, knock-at wall, hidden ladder, chest 46903, back down the staircase, raft, Alomone hand-in.
- **Result:** varp 223 2, 3, 4, 6, 7, 9 (Carnillean) as in the captures; 2, 4, 5, 6, 7, 9 (Hazeel). Each: Thieving +1,500 XP, 2,000 coins (Carnillean also the 5-coin fake scroll), quest complete. Relog and repeat talk to Ceril (Carnillean) correct; Jones stays gone.
- **Not checked:** item-box visuals and the camera in a client (headless only); the Hazeel side has no live capture, so it follows the Wiki transcript.

### 2026-10-23 · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q055); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** fresh: Hazeel side; initial varp 223 = 0 inferred, not read.
- **Result:** varp 223 = 9; QP 0->1, Thieving +1,500 XP, coins +2,000.
- **Checked:** repeat dialogue (Clivet), relog, logout/offline, post-quest Alomone/Jones dialogue after relog.
- **Not checked:** Carnillean side and optional recovery unchecked; Scene visuals and overlay unchecked.
- **PRs:** [#1130](https://github.com/RSPSApp/tsps/pull/1130).
