---
quest: Getting Ahead
key: getting_ahead
status: passed
tested: 2026-12-05
tester: agent
model: claude-opus-5-5
commit: 0a6ed29c6
cache: osrs-242_2026-11-03
start: fresh
travel: walk_to
---

# Getting Ahead

A fresh run on 2026-12-05 completed the quest with the captured prompts, item boxes, rewards and relog state. It compared against live captures 1692, 105565 and 106056.

## Recordings

Public recordings, all normal worlds, each playing the quest from start to end. The first is on rsprox.net, the others on rsprox.com.

| Recording | Date | Revision | Started | Completed |
| --- | --- | --- | --- | --- |
| 1692 | 2024-10-31 | 226 | t980 | t1664 |
| 3c0bb67f0e94439bb99d0a7dcef9676c | 2026-10-26 | 241 | t893 | t1807 |
| 1e6c020a92dc439eab715f9e34f69054 | 2026-11-10 | 242 | t26953 | t27735 |
| 6246aaf50a0b49e09046af97d38ae021 | 2026-11-17 | 242 | t20291 | t21208 |
| c65e44a145be470a911dd08078b46c53 | 2026-12-03 | 243 | t4696 | t5499 |
| 157fad2b7c7049c39bd04be6af5c4207 | 2026-12-16 | 243 | t824 | t1664 |
| d0223739d69a4713837459ba56e6bf40 | 2026-12-18 | 243 | t8318 | t9175 |
| f51d39121ba64b6f90fee04a06afa522 | 2026-12-19 | 243 | t592 | t1370 |

## Findings

- **fixed** Mounted Head Space built with no "Mount the bloody head?" prompt; the captures ask first and log each nail on the spam channel.
- **fixed** The reward scroll shows the mounted head (item 25151) at live's size and place with live's five lines, and plays jingle 154 (all eight recordings, on the completion tick). Open: on that tick live also silences the area's music (song 147), refills run energy, updates the recent-quests varps and, in some, opens the rating prompt (983); the seven newer recordings also reset disease (varp 456), run `buff_bar_start` (5931) and `quest_highlight_setup` (4871) and update `qp_total` (904) and the coins-gained tracker (4512).
- **fixed** Shelves 40362 gave red dye with no menu; the captures offer red dye, yellow dye or nothing and show an item box. Workbench 40364 now asks before giving its iron nails, as captured.
- **fixed** The way into the Headless Beast's lair and back is live's crawl (animation 2796, sound 2454, minimap off, landing two ticks in, where the animation stops, and the dim overlay 97; the way out begins with a camera reset), the exit and the skeleton change with the beast's death, and the bones, raw beef and cowhides lie on the floor (in: c65e44a1 t4894-4900, d0223739 t8538-8544, f51d3912 t773-779, 1e6c020a t27147-27153; death: c65e44a1 t4952; out: c65e44a1 t4957-4963, d0223739 t8593-8597). The player lands facing south inside and north outside. A lair entered after the kill has no cowhides (Wiki); in the visit of the kill they stay, as in the recordings. Open: Escape and Quick-escape before the kill, which no public recording shows, use the same crawl; live's screen comes back when the client reports its map loaded, ours after two ticks. Live also holds the varbit busy (12393), hides the hitpoints bar with each fade, rewrites the recent-quests varp (6230) on landing, sends the song (607) again with the fade back and runs `buff_bar_start` (5931) on the way out; none is sent here.
- **fixed** Workbench, shelves and stuck-pickaxe hand-outs were chat lines; the captures show item boxes.
- **fixed** The Headless Beast's stomp has live's sounds, rock, rumble and shake, and the rock hurts eight ticks after the stomp: 6246aaf5 t20531-20539 (16 damage), and dodged by a step at any tick up to the seventh (3c0bb67f t1141-1149; earlier steps: t1177-1185, 6246aaf5 t20555-20563). Its death has its sound, the stage moves a tick after the death animation and the player speaks one tick later (c65e44a1 t4952-4954, d0223739 t8587-8589 and the other six). Open: how often it stomps. The recordings show 11 stomps in 85 attacks; ours keeps the earlier estimate of 1 in 6. Live also plays the player's hurt sound (521) on the hurt tick, and with the stage holds the varbit busy (12393), rewrites the recent-quests varp (6230) and runs `buff_bar_start` (5931), which also runs with the death animation; all are shared code.
- **fixed** "It really doesn't, but you let Gordon continue." was skipped (the transcript marks it an action); the captures show it as a fur head item box.
- **fixed** The night after the flour: pouring has its sound (2444), the box opens with the fade without its continue line, stays up through it and gains the line four ticks later (at first it was closed again on the tick it opened, by the end of the talk before it), the minimap goes off meanwhile, and the player wakes in the gateway at 1257,3686 facing north (c65e44a1 t4817-4837, d0223739 t8454-8477, 1e6c020a t27074-27085, f51d3912 t696-711). Here a player who has walked more than three tiles from the gate stays where they are, which no public recording shows. Live also holds the varbit busy (12393), passes through stage 6 on the tick of the pour, runs the box's layout script (1508), hides the hitpoints bar with each fade and rewrites the recent-quests varp (6230) as the stage moves; none is sent here.
- **fixed** Red and yellow dye ground spawns on the shelves' tile (1240,3688) do not exist in any capture; removed.
- **fixed** Taking the stuck pickaxe plays its sound (2733) and leaves bare rocks (40366) for 49 ticks (1692 t1156-1205), and only a player who owns no bronze pickaxe gets one (Wiki), as often as they lose it. Open: no public recording shows what a player who owns one is told; "You already have a pickaxe." is ours.
- **fixed** Workbench 40364 "You can't reach that!": the shed door was shut. With door 1561 (1246,3697) open, as in capture 1692, the search works.
- **fixed** Sewing the fur head keeps the thread (c65e44a1 t5230, d0223739 t8897 and the other six), a costume needle works, a bent nail says "You accidentally bend a nail." (157fad2b t1603-1605), the last nail makes no hammer sound (d0223739 t9122, 6246aaf5 t21156), and the refusals for missing materials, a second head and raw meat are the Wiki's. Making a new head destroys the one in the bank (Wiki). Live also holds the varbit busy (12393) while a menu or box is open and rewrites the recent-quests varp (6230) as the stage moves; neither is sent here.
- **fixed** Varbit 694 now reads 1 after relog (varp 2851 = 1634, capture 1692's final value).
- **fixed** Gordon's inspection hides the minimap and the menus of NPCs and ground items two ticks in, with the side tabs, and gives them back as the player leaves. An empty message box covers the chat from the fade to the reward, and the player faces north in the scene and south-east as they leave it (f51d3912 t1346-1370, 1e6c020a t27711-27735, 6246aaf5 t21184-21208). Open: live also holds the varbit busy (12393), hides the menus of map objects, closes the XP drops, sets the area sound varps 5588 and 5589, clamps the field of view (4606), shortens the draw distance, sends zeroed camera shakes, hides the hitpoints bar with each fade, sends the area's song (597) again and runs scripts 1508, 5224, 5485, 5487, 5931 and 6021 here.
- **fixed** Farmhouse door 24369 did not open until the generic reverse-ID door catalog fix.
- **fixed** 120 lines of the quest's page (the player, Gordon and Mary) carry the chat animation the recordings send with them (105 are in all eight, the others in three to seven). One differs between them: the player's "..." is 579 in 1692 (revision 226) and 13967 in the seven newer ones, which is used. Open: 68 other lines we send (repeat talks, Mary off the quest's path, the Sergeant, the talks after the quest) are in no public recording found on either site: 67 keep the default head and the player's "Not yet." keeps main's shared one (588). Inferred: a recorded line keeps its head in the page's other talks too, which no public recording shows. Live also holds the varbit busy (12393) during talks, which is not sent.
- **fixed** Saw and needle ground pickups stayed "walking to interact": the saw (1239,3696) is in the shed and the needle and thread (1244,3685/3684, upper floor) are behind door 24369 (1243,3682). With those doors open, as in capture 1692, all three are taken (checked 2026-12-05). A pickup behind a shut door waits silently rather than saying "I can't reach that!"; that is the shared ground-item route, not this quest.
- **fixed** Gordon knows the player (varbit 697) from "When we heard, we decided to come up here and start up our own farm." on, not from his first word: one who walks off before it is told who he is again (1692 t970, 157fad2b t791, d0223739 t8274, f51d3912 t564).

## Runs

### 2026-12-05 · agent · claude-opus-5-5

- **Start:** fresh account with `::master`, placed by Gordon with `::tele` (the only teleport). Supplied pot of flour, soft clay, bear fur, needle, thread, knife, hammer, saw, two planks and a whip; dye and nails came from the shelves and workbench.
- **Route:** walked between the farm and the lair with `walk_to`; opened the farmhouse and shed doors by hand.
- **Result:** varbit 693 = 34, varbit 694 = 1, varp 2851 = 1634 after relog. Coins +3,000, Crafting +4,000 XP, Construction +3,200 XP. Repeat talk to Gordon gives his post-quest line.
- **Also:** after review, took the saw, needle and thread from their spawns with the shed and upstairs doors opened by hand.
- **Not checked:** Gordon's inspection cutscene visuals, bent nails at low Construction, the full-inventory coin hold (covered by unit tests only).
- **PRs:** this branch, `fix/getting-ahead-parity`.

### 2026-10-23 · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q049); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** checkpoint: saved checkpoint resumed several times; not a fresh baseline.
- **Result:** varbit 693 = 34; QP 0->1, coins +3,000, Crafting +4,000, Construction +3,200.
- **Checked:** relog, repeat dialogue (Gordon), logout/offline.
- **Not checked:** Not counted as accepted; parked for workbench and varbit-694 review; Ordinary pot and mount kit supplied; Overlay unchecked.
- **PRs:** [#1125](https://github.com/RSPSApp/tsps/pull/1125).
