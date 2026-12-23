---
quest: Elemental Workshop I
key: elemental_workshop_i
status: passed
tested: 2026-11-19
tester: agent
model: claude-opus-5-5
commit:
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Elemental Workshop I

Fresh run of the rev 242 capture's route on the agent MCP: bookcase, the Start prompt and book, the knife, the odd wall,
the stairs, both water controls and the lever, the leather crate, bellows and air lever, the bowl, lava and furnace, a mined
elemental rock killed for its ore, the bar and the shield, with the client state matching the capture.

## Live capture (rev 242)

The user's rsprox recording `ElementalWorkshop1.bin` (rev 242.1, one full run from the bookcase to the
quest rating) is what the plugin follows; ticks below are that recording's. The Wiki's
[quest transcript](https://oldschool.runescape.wiki/w/Transcript:Elemental_Workshop_I) gives the branches
the run doesn't take (full inventory, missing materials, levers out of order, workbench refusals).

| Step | Live (ticks) |
| --- | --- |
| Bookcase (26113) Search | objectbox with the battered book, "You search the bookcase and find a battered book. You take it." (25) |
| Battered book Read, unstarted | chatmenu "Start the Elemental Workshop I quest?" Yes./No. (30); "No." closes it (32). On "Yes." (35): varbits 2056=1, 13718=1, the start message, "The book has two parts: an introduction and an instruction section.", "You flip the book open to the introduction and start reading.", book 392 "Book of the elemental shield" with two spreads (35, 38) |
| Read, started | the two lines and the book, no prompt (209) |
| Knife on book | "You make a small cut in the spine of the book.", "Inside you find a small, old, battered key."; varbit 2057=1; the slashed book (9715) takes the book's slot and the key the next (78) |
| Odd wall Open, outside, key carried | "You use the battered key to open the doors."; varp 299 bit 15 set once; inviswall 18505 on both wall tiles (2709/2710,3495), open leaves 26117/26116 north, scrape 2410; the player steps to 3496 the same tick; the wall is back two ticks later (198-200) |
| Odd wall, no key | "You see a small hole in the wall but no way to open it." and sound 2402 (245, 247) |
| Odd wall Open, inside | the same doors with no line; the player steps south (240-242) |
| Staircase (3415) Climb-down | lands on 2716,9888 the tick after the last step, or at once for a player already there; the first time varbit 2065=1 and the player says "Now to explore this area thoroughly, to find what forgotten secrets it contains." (203-204). Up (3416) lands on 2709,3497 (232-233). The same in rsprox.com 6e2a6d8942414d80ad822608784bd7c9 (t584-586 standing: last step t584, click logged t585 and acted on at t586, its map-flag reset, landing t586; t903-904), c6dc7c4057794d92ab69992469c1d5e4 (t1911-1912, t2261 standing), f1b344438d2e40c9aff4ee9d2567d0bd (t1133 standing, t1396-1397) and 6b75afd3625a491e9d0738cfbd91c2c3 (t13394-13395, t13716 standing) |
| Water controls Turn | "You turn the handle.", seq 4861, sound 1541 after the arrive delay, two ticks after the last step; the gate varbit three ticks later: east (3403) 2059, west (3404) 2058 (272-275, 293-296). Busy from the turn to the varbit |
| Water lever (3406) Pull, both green | "You pull the lever.", varbit 2060=1, "You hear the sound of a water wheel starting up.", sound 1547; the lever shows 3417 for two ticks (305-307) |
| Bellows (3407) Fix | seq 4863, "You stitch the leather over the hole in the bellows.", varbit 2061=1, one leather and one thread used, needle kept (325) |
| Crate (3394) Search | varbit 2066=1, "You find some leather." (345) |
| Air lever (3409) Pull | "You pull the lever.", "The bellows pump air down the pipe.", varbit 2063=1, sound 2400, lever 3417 for two ticks (361-363) |
| Boxes (3397) Search | "You find a stone bowl." (375) |
| Bowl on lava trough | seq 4862 after the arrive delay (397); two ticks later the full bowl, "You fill the bowl with hot lava.", sound 1537 (399). Busy in between |
| Full bowl on furnace | beside it, the player steps in front, to 2724,9875, on the click's tick or the one after they arrive (one already there waits that tick); on the next tick "You empty the lava into the furnace.", the empty bowl back, sound 1538 (411); four ticks later "The furnace bursts to life.", varbit 2062=1 (415). Busy in between |
| Elemental rock (1368) Mine | the rock's emerge seq 4865 on arrival (436); two ticks later it says "Grr... Ge'roff us!" and is the level 35 earth elemental 1367, the same NPC (438). No player animation. In rsprox.com 6e2a6d8942414d80ad822608784bd7c9 (t801-807), c6dc7c4057794d92ab69992469c1d5e4 (t2093-2099), f1b344438d2e40c9aff4ee9d2567d0bd (t1314-1320) and 6b75afd3625a491e9d0738cfbd91c2c3 (t13577-13583) the miner is also busy from the tick after the emerge until the line, the elemental turns to them a tick after the line and first attacks (seq 4868, sound 1531) four ticks after it |
| Earth elemental death | seq 4870 (466); Rock (1480) and elemental ore on its tile, owned (471); a rock again after (476) |
| Ore on furnace, 4 coal | the same step in front; on the next tick seq 899, "You place the elemental ore and four heaps of coal into the furnace.", ore and coal gone (500); four ticks later seq 899, the bar, 8 Smithing XP, "You retrieve a bar of elemental metal." (504). Busy in between. **Recorded difference:** the Wiki (Elemental metal) gives 6 ticks; the plugin follows this recording and the eight smelts below |
| Bar on workbench (3402) | seq 896 and sound 2721 (515); the bar taken and the shield in the first free slot (here the bar's) four ticks after the arrival (514 -> 518; the Wiki's 4 ticks), "Following the instructions in the book, you make an elemental shield.", varbits 2067=1 and 13718=2, the completion; 20 Smithing XP with the 5,000 (518). In rsprox.com 6e2a6d8942414d80ad822608784bd7c9 (t891-896), c6dc7c4057794d92ab69992469c1d5e4 (t2217-2222), f1b344438d2e40c9aff4ee9d2567d0bd (t1384-1389) and 6b75afd3625a491e9d0738cfbd91c2c3 (t13673-13678) too: seq 896 two ticks after the last step (the arrive delay), the shield three ticks after it |
| Quest journal, started | "<str>I have found a battered book in a house in Seers' Village.", "<str>It tells of magic ore and a workshop created to fashion it.", "", "Where is this workshop and how do I get in?" (53) |
| Completion scroll | shield model 2890, zoom 400 at 78,128 (the same four rsprox.com recordings, on the shield's tick; live also has varbit busy, 12393, on while the scroll is open, which is not modelled); "1 Quest Point", "5,000 Crafting XP", "5,000 Smithing XP", "Ability to make Elemental", "Shields" (518) |

The arrive delay, varbit busy (12393) and the ticks of the water controls, the bowl and the furnace are also in four rsprox.com
recordings of the whole quest, all normal worlds: `6e2a6d8942414d80ad822608784bd7c9` (t605-630, t760-781, t871-877),
`f1b344438d2e40c9aff4ee9d2567d0bd` (t1151-1175, t1276-1296, t1370-1376), `c6dc7c4057794d92ab69992469c1d5e4` (t1931-1957,
t2043-2065, t2197-2203) and `6b75afd3625a491e9d0738cfbd91c2c3` (t13413-13438, t13523-13548, t13650-13656). Two of Elemental
Workshop II use the same furnace, twice each: `a1475de85bcb4b23befb314fd5aed33f` (t440-445, t658-663) and
`f0b763e5aca74c989d1341cc686670be` (t631-636, t834-839). In all 12 uses the lava or the ore goes in from 2724,9875, a tick after the
player steps there or, already there, a tick after the click. The map walls that tile off from 2724,9874 and 2724,9876, the two they
step from, so the step ignores it. A refusal at the furnace comes at once, with no step: no public recording shows one.

Not in the recording, so not modelled: varbit 2064 (elemental_workshop_boxes) goes 0 -> 1 -> 5 at the start
(tick 35); no loc reads it and no step depended on it. The journal after the first stage is ours.

## Findings

- **fixed** Messages, the start prompt, the book interface, the wall doors, the stairs line, the
  valve/lever/furnace/smelt/shield timings and the elemental rock now follow the rev 242 capture.
- **fixed** Entered-wall state, slashed-book requirements, valves, recoverable supplies and elemental floor loot were corrected.

## Runs

### 2026-11-19 · agent · claude-opus-5-5

- **Start:** fresh account placed in the bookcase house with `::tele` (the only teleport); `::master` and the
  knife, needle, thread, hammer, pickaxe and four coal spawned.
- **Route:** the bookcase, Read and "Yes.", knife on the book, `travel_to` the smithy, the odd wall, the stairs, east
  then west water control and the lever, the leather crate, the bellows and air lever, the boxes, the trough and
  furnace, Mine on an elemental rock and the fight, the ore picked up, the furnace and the workbench.
- **Result:** varp 299 went 2 on the start, 6 after the cut and 32774 through the wall (as the Wiki's transcript
  notes), then each machine bit; 13718 1 -> 2 and 2067 1 at the workbench, the shield (in the bar's slot, the first free one there), the scroll.
  The wall's inviswall and open leaves stood for two ticks and the player crossed both ways.
- **Not checked:** the first Climb-down after the first crossing walked to the stairs without climbing once; three
  later tries (the same timing) all climbed a tick after arrival, so the cause wasn't found. No vision client run:
  the wall leaves stand two ticks and the machinery is varbit multilocs, both checked by id.

### 2026-10-23 · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q030); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** fresh.
- **Result:** varbit 13718 = 2; QP +1, Crafting +5,000, Smithing +5,000, one shield.
- **Checked:** second legitimate shield craft without repeat reward, relog, logout/offline.
- **Not checked:** Optional recovery, exact skill gates, book interface/visuals, base crafting XP and overlay unchecked; HP1 aid after each elemental was really hit.
- **PRs:** [#1116](https://github.com/RSPSApp/tsps/pull/1116).
