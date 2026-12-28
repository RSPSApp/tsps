# Agility shortcuts: captured behaviour

The shortcuts live in `server/plugins/skills/data/agility-shortcuts.json` (format:
`server/plugins/skills/agility/README.md`). Entries with a `note` of `rsprox captures <ids>` were
rebuilt from live OSRS recordings (rsprox, revisions 223-239); the rest follow the Wiki and the map,
and say what is still a guess in `unverified`.

## Wilderness ridge exit

Normal recording `233/00451` sends the exit line at tick62 while the player is still on2998,3918,
with normal walking appearance restored. The south door opens with sound62 on tick63 and the
player crosses to2998,3916 in one compact two-tile movement with a temporary WALK traversal;
the run preference stays cached. The door returns two ticks later. There is no intervening
movement or object click between the initial north-gate operation and that final crossing.

The exit recipe plays the line before a one-tick wait, then the door and crossing together.
The runner's optional traversal override belongs only to the movement it produced. A later
native move, teleport, forced movement or private-world change cannot inherit it. The movement
remains available to every observer until the update resets, and is excluded from saves.
Entry still requires52 Agility, exit requires1, and neither crossing adds XP. Existing entry
movement and independent two-tick restoration remain unchanged.

The focused real-World regression is `server/tests/wilderness-ridge-exit-timing.test.cjs`;
the actual client-decoder round trip is `client/tests/player-sync-temporary-traversal.test.ts`.
These cover this exit sequence and generic traversal ownership, not every shortcut's animation
set or timing.

## How the captures were used

- **Per attempt, not merged:** each recording's events from the player's arrival (exact moves,
  animations, sounds, messages, teleports), tick by tick (`rsprox_index.py trace`). Merging
  attempts mixes up multi-step crossings such as the Barrows wall's run-up.
- **Normal worlds first:** Leagues and event worlds are used only where nothing else was recorded;
  the Nemus Retreat shortcuts and the Meiyerditch Laboratories' medium caves are the only ones like that, and
  their `note` says so.
- **Step timing is the capture's:** the next step starts when the capture shows it, even when an
  exact move's cycles run longer (the North Iorwerth tight gap's crawl is cut short a tick in).
- **Ids by name:** every animation is resolved by its gamevals name in the rev-241 cache, not copied
  from the recording's revision. Sounds are recorded as ids only.
- **Tiles checked:** every end tile a capture moved was checked against the rev-241 collision map.
  The Varrock trellis lands on its own tile in the capture, which this map blocks, so it lands a
  tile further in.
- **XP stays the Wiki's:** some recordings are from Leagues, whose XP multipliers make the captured
  XP unreliable (the Barrows wall shows both +160 and +368 for the same crossing).
- **One direction captured:** the other mirrors it, and the entry says so in `unverified`.

## What the captures showed

| Shortcut | Captured |
| --- | --- |
| Obstacle pipes (Edgeville, Taverley, Yanille dungeons) | two 3-tile halves, each 749 from cycle 30 to 126, landing 4 ticks later with sound 2489; the second starts a tick after the first lands. The `pipe` builder does this for every pipe |
| Broken walls (Nemus Retreat) | 840 (`human_walk_crumbledwall`) over 70 cycles, sound 2453 |
| Crumbled wall (Tree Gnome Village) | rsprox captures local 1001800, 1001802, 1002235 (rev 242), all north from 2509,3252 during the battle: on arrival "The wall has been reduced to rubble. It should be possible to climb over the remains..." in a message box with a continue, and nothing else until the player continues it (5-8 ticks in the captures). On the continue, the box closes and the player crosses to 2509,3254: an exact move from cycle 30 to 100 with 840 (`human_walk_crumbledwall`, delay 30), no sound, no animation reset; BUSY clears 2 ticks later. The entry's `confirm` plays the box (Agility.plugin.js `confirmObstacle`) |
| Tunnel (Nemus Retreat) | duck, crawl, emerge: three 1-tick moves, sound 2452 |
| Trellis (Varrock) | 12091 (`human_climb_trellis`), cycles 99-112, sound 2461 twice (the second 75 cycles in) |
| Cliff rocks (Aldarin, Ice Mountain, the Great Conch, Ralos' Rise) | down with 740, up with the climbing loop (4435), facing the cliff both ways, sound 2454 looped |
| Rocks (Trollheim, Crandor, Waterbirth Island) | 1148 over 120 cycles facing the cliff, sound 2454 |
| Rocks (Corsair Cove Resource Area), 30 | rsprox capture 355 (rev 230, normal world), down at ticks 5204-5212 and up at ticks 5529-5536: the player arrives on 2485,2898 (top) or 2489,2898 (bottom), turns to the rock the next tick and west the tick after, and a tick later "You climb down the rocks." or "You climb up the rocks." (spam), sound 2454 (6 loops, delay 12), 1148 (`death_human_climbing_down`) and an exact move to the other end over 120 cycles, facing west (angle 512) both ways. Four ticks later the animation resets and 2 Agility XP is paid. No BUSY in the recording. Not reproduced: on the way down live sends 1148 once more two ticks into the climb (tick 5210), on the way up it does not. Each rock is climbed from its own side only. The way up needs Haris's permission (Wiki), refused with the box he has for the dungeon's pillars (ours: `CorsairCoveResourceArea.plugin.js`). Not recorded: a start from beside the rocks (ours: the same ticks), the refusals |
| Dry stone wall (Barrows) | two steps back (820), a step's run-up (1995), then the hurdle (1603, cycles 8-50) over the wall; sound 1936; "You jump over the wall." a tick after the hurdle starts |
| Stepping stones (Necropolis, Wilderness Chaos Temple) | a jump (741) a stone every 2 ticks, sound 2461; Necropolis says "You attempt to cross using the stepping stone(s)..." and "You successfully make it to the other side." |
| Stepping stones (Western Brimhaven Dungeon) | rsprox captures local 1000195, 1000283, 1000323, 1000433 and 90, 91, 552 (rev 227), all north to south: two ticks after reaching 2649,9562, "You carefully start crossing the stepping stones..." (spam) and BUSY with the first jump; seven jumps (741, cycles 15-30, sound 2461 each) two ticks apart; "...You safely cross to the other side." and the XP the tick after the last. One fall (1000433, tick 17786): two ticks after the third jump, 764 facing north, "...You lose your footing and fall into the lava." and sound 2493 (ten loops); two ticks later the player is on 2648,9562, hit (7 at 77 hitpoints), sound 2412, BUSY off, no XP. Ours: the fall's chance (235-255 of 256, about 1 in 13 at level 12: the Wiki says only "quite rare") and damage (a tenth of current hitpoints); BUSY goes on at the click, as every shortcut's does. Either stone crosses whichever way the player is going; heading south needs 12 Agility and can fall, heading north needs none and never falls (the Wiki's levels; no capture of that way) |
| Stepping stone (Champions' Guild south), 52 | rsprox captures local 1002281 (ticks 715 and 884) and 1002550 (tick 250), rev 242, all south from 3193,3346: BUSY and the first hop the tick after arriving; four hops (3344, 3342, 3340, then the shore at 3338) two ticks apart, each an exact move from cycle 30 to 45 that lands the tick it starts, 741 (`human_spot_jump`, delay 15) and sound 2461 (delay 20); 2.5 XP with the third hop and 2.5 with BUSY off two ticks after the last, no message and no animation reset. The Wiki gives the 2.5 XP twice (5 a crossing). The runner's `xp` step pays the first; north mirrors south (`unverified`) |
| Stepping stones (Lumbridge Swamp Caves) | rsprox.com recordings, rev 242-243, all of 5949: nine crossings (`162a4e1e` t19319, `57c9276c` t11741 northward) and six falls (`38b2f7d2` t4088, `100229f7` t325, `3501e226` t2218 and t2547 northward, `e03768d8` t12994, `effb0007` t20102). "You leap across with a mighty leap!" (spam) and a leap: 769 (`human_steppingstonejump`, delay 19), cycles 47-59 landing on the tick, sound 2461 (delay 35). Three ticks later the second leap with the 3 XP, and BUSY off three ticks after that. A fall instead: 764, sound 2493 (seven loops) twice and "You slip over on the slimy stone."; a tick later in the water on the player's left (cycles 0-5), standing in 765 (`human_drowning`), splash 68 and sound 1658; two ticks later at the far bank, lights out with sound 2412; two more ticks, 1 XP, "You scramble out of the muddy water." and BUSY off. No damage. A lit sapphire lantern stays lit (`38b2f7d2`, `effb0007`), though the Wiki's Light sources table says effects put it out; a bullseye lantern does too (Wiki). 5948 plays the same, turned west and east (`unverified`): its one crossing, capture 3187, had cycles 58-70, delay 30 and four ticks between the leaps, and its fall has none. Known gap: from the north, live leaps on the tick the player reaches the bank tile; ours, as for every shortcut, a tick later |
| Tunnels (Asgarnian Ice Dungeon) | the long crawl (2796) and a teleport; the wyvern tunnel shows four messages over 8 ticks |
| Crevices (Waterbirth, Shaman Caves), hole (Fossil Island) | the crawl animation, a tick, the message and a teleport |
| Caves (Meiyerditch Laboratories advanced) | rsprox captures 1632 and 1636 (rev 226, members world), ticks from arrival: +1 faces the cave, +2 the long crawl (2796) and sound 2454 (2 loops, delay 4), +3 on the far side with the animation reset. 43759 at 3500,9803 goes from 3500,9804 to 3536,9768 (facing south); 43762 at 3540,9772 from 3539,9772 to 3543,9772. While the strange wall's rubble (varbit 13719, [cleared from the laboratory side](../server/plugins/areas/MeiyerditchLabCaveWall.plugin.js)) stands, 43759 is a dead end (1636 ticks 4741-4760): +2 the screen fades out with "You nimbly enter the tunnel..." in a message box with no continue, +5 "and continue down it for some time.", +8 "You reach a dead end...", +11 "and make your way back up the tunnel.", +14 the fade in and the player's "That's strange, I wonder where this leads? Perhaps I can clear it from the other side.", whose close takes the overlay down. No XP, and Darkness of Hallowvale must be complete (Wiki). Ours: both ways back mirror the recorded ones, and the quest's refusal line. Script `meiyerditchCave` (MeiyerditchCave.Agility.js) |
| Tight gaps (North and South Iorwerth Dungeon) | squeeze in, crawl, squeeze out, a tick apart; sounds 2489 and 2490; "You squeeze through the tight gap." |
| Caves (Meiyerditch Laboratories medium), 74 | rsprox 227/910303 (ticks 11800-11803, 11922-11925 and 11936-11939), 227/910312, 227/910335 and 227/910575 (rev 227, Leagues V), nine crossings, all south, ticks from the arrival on the tile before the cave (3560,9814 or 3555,9788): +1 faces the cave; +2 the long crawl (2796), sound 2454 (2 loops, delay 4) and BUSY on; +3 on 3560,9809 or 3555,9783, still facing south, the animation reset and BUSY off. No message. Each cave is entered from its own side, also when the far end is the nearer one (227/910312 tick 1259, from 3553,9810). Not recorded: the way north, which mirrors it, and the refusal below 74. Partial completion of Sins of the Father is the Wiki's (Shortcuts) |
| Chain (Chasm of Fire) | one way down: "You deftly slide down the chain, leaping off before landing on the cage.", sound 2461 and a teleport to the floor below |
| Platform edge (Chasm of Fire) | one way down, from 1438,10097 on the top floor (rsprox captures 817, 819, event worlds): on arrival a 1-tile move north onto the edge, cycles 22-35, facing south (angle 0), with 827 (`human_pickupfloor`, delay 4) and sounds 2454 and 2461 (2 loops, delays 12 and 26); a tick later the spam line "You slide off the lip of the platform, landing on the one below." and the floor below (1438,10098,1). 73 Agility and 3.2 XP from the Wiki (the event-world XP is boosted) |
| Wall (Darkmeyer, inner and outer) | rsprox captures 362 (rev 230) and 1862: no sound or message; up with 828 (`human_reachforladder`), down with 827 (`human_pickupfloor`), on the other side a tick later. Each wall is a multiloc that offers Climb only once a long rope is attached ([darkmeyer-wall.md](darkmeyer-wall.md)) |
| Jutting walls (Zanaris) | a 2-tile side-step from cycle 28 to 124, sound 2489 and "You try to squeeze past.", sound 2490 five ticks later |
| Strange floor (Fremennik Slayer Dungeon) | a 2-tile run-up (1995) with sound 2464, the 2-tile hurdle (1603) a tick later, both cycles 8-50 |
| Bridge (Nature Grotto) | rsprox captures 1638 (rev 226), local 1001447, 1001455 (rev 241), 1001895, 1001899 (rev 242): the jump starts on the clicked bridge tile and lands on 3440,3331 going north or 3441,3329 going south, whichever bank tile it starts from. BUSY on at arrival; a tick later the exact move (cycles 58-70) with 769 (`human_steppingstonejump`, delay 30); sound 2461 two ticks after that; BUSY off and 15 XP four ticks after the jump, the animation left to play out. A failure moves to 3439,3330 in the swamp (cycles 58-60) with 770 (`human_wobbleandfall_l`) going north or 771 (`_r`) going south, sound 2461 a tick later, then, on the next tick, the splash (spotanim 68, delay 3) on that tile with sound 1658 and the first move out onto the far bank (3438,3331 going north, 3438,3328 going south); three ticks later the second move (3438,3332, or 3438,3327), the animation resets, the player is hit (captured 2-5; the Wiki's 1-7 is used), "You nearly drown in the disgusting swamp.", BUSY off and 2 XP. The success chart (low 60, high 252) is the Wiki's |
| Stepping stones (Karamja) | a stone a click: 769 with delay 20, cycles 48-60, sound 2461; "You attempt to balance on the stepping stone." and "You manage to make the jump." |
| Stepping stone (Pollnivneach) | onto the stone and a diagonal jump to the far bank, a jump every 2 ticks (741), sound 2461 |
| Obstacles, tunnel, plant door and holes (Fossil Island sea floor) | a face, then a 60-cycle exact move past it the tick after with 7702 (`human_swim_cavewall`) or 7704 (`human_swim_shipwall`), no message; holes: a step onto the hole, 7705 (`human_swim_hole_enter`), and two ticks later a teleport to its paired hole with 7706 (`human_swim_hole_leave`). The `loc_merge` the obstacles send is not done |
| Rocks (Shilo Village) | rsprox capture 2950. North (from 2871,3003): a step onto 3004, then sound 2454 and 1148 over 90 cycles facing south to 3007, then a step off to 3008. South (from 2871,3008): stance 737 and sound 2454, two compact two-tile walks (temporary walk traversal) to 3004, then the stance resets and a step to 3003. Live moves the tile to 3007 when the exact move starts; here it changes on landing (recorded difference) |
| Rope bridges (Neitiznot and Jatizso, Fremennik Isles) | rsprox captures 3026 (rev 231, after The Fremennik Isles) and 243/970784 (during it). The bridges with whole planks (21306-21313) are an ordinary walk from the tile beside one end to the tile beside the other, whatever the run setting: a tile a tick for three ticks, two tiles a tick for two, a tile a tick for two, then a face along the bridge (north at 3026 ticks 11-18, 1536-1543 and 2222-2230 and 970784 tick 7224, south at 970784 ticks 4374-4381 and 4449-4456); no Agility level, pose, animation, message or XP. The bridge to the runite rocks (21314/21315 at 2378,3840-3847) keeps its gap after the quest and is jumped both ways (3026 ticks 924-932 and 1514-1522): three steps on, a still tick, then the ice troll caves' jump (3067, sound 2465, cycles 53-85, three tiles; the tile moves when the jump starts, as live) and three steps off. Its Agility level, 40, is the Wiki's. The two bridges the quest repairs are 21310-21313; the repair (970784 ticks 4333-4370 and 4409-4445) is in `server/plugins/quests/fremennikisles/Bridges.FremennikIsles.js` |
| Rope bridge (ice troll caves, Fremennik Isles) | rsprox capture 3026 (rev 231, after The Fremennik Isles): the bridge north of the cave entrance (21317 at 2385,10260, 21316 at 2385,10263) is a gap jump, not a walk. The player walks onto the bridge end (from 2385,10259 going north); the next tick 3067 (`agility_pyramid_gap_jump`, delay 20) with sound 2465 (delay 20) and a 3-tile exact move (cycles 53-85) to the other end, and the tick after that a step off it (tick 2920, no click), so the crossing ends beside the bridge; no level, XP or message. Both end tiles are blocked in our map collision, so the entry routes to the tile beside the end (2385,10259 or 2385,10264) and steps the player onto it. Live moves the player's tile to the landing at once; here it lands 3 ticks later, as the Agility Pyramid gaps do (recorded difference). The cave's other rope bridge (21318 at 2397,10258 and 21319 at 2394,10258, on the east side of the Ice Troll King's lair) jumps the same way, recorded west at ticks 2291 and 2449 and east at 2440. The north bridge is recorded north here and south in rsprox 243/970784 (the crossing into the Troll King's lair: the same jump, delays and sound). During The Fremennik Isles the quest takes a click on the north bridge from its north end (server/plugins/quests/fremennikisles/King.FremennikIsles.js) |
| Rock slide (Cairn Isle) | 740 over 120 cycles, delay 15, facing west (only eastward recorded) |
| Climbing rocks (Yanille, Taverley) | only the sound and messages: walks and their animations are not in the recordings, so the movement stays a guess |
| Log balance (Coal Trucks) | rsprox captures 353, local 1001512, 1001582 (rev 241), 1002239 and 1002251 (rev 242): the filterable line "You walk carefully across the slippery log..." and BUSY on, then sound 2470 (2 loops) a tick later, sound 2470 again at +4, and "... and make it safely to the other side." and BUSY off at +5. The Wiki gives 20 Agility and 8.5 XP. Recording `230/00353` shows five one-tile walk steps in each direction: west from 2603,3477 to 2598,3477 on ticks 690-694, and east back to 2603,3477 on ticks 1040-1044. |
| Log balance (Fremennik Province) | rsprox capture 359 (rev 230, both ways), local 1001623 ... 1002212 (rev 241-242, from the south), ticks from the arrival: the spam line "You attempt to walk across the slippery log.", sound 2470 (2 loops) and two tiles a tick onto the middle (2722,3594); +1 BUSY on and the roll: a success is the game message "You make it across the log without any problems.", sound 2470 again and two tiles onto the far end; +4 BUSY off and 4 XP. A failure (local 1001631, 1001653, 1001659, 1001991, 1002015, all from the south): +1 "You lose your footing and fall into the water.", the teleport to 2724,3594 with an exactmove from the middle tile (cycles 22-35, angle 1024), 2582 (`human_wobbleandfall_short_r`) and sound 2493 (10 loops); +2 the splash (spotanim 68, delay 3) on 2724,3594 with sound 1658; +3 "You're being washed down the river." and a tile a tick along 2725,3594, 2726,3595 (+4, spam "You feel like you're drowning..."), 2726,3596 (+5, spam "You finally come to shore."), 2725,3597 (+6); +7 BUSY off, 6 damage (6 in all five) and 2 XP. The appearance updates at +2 and +6 carry no render ids, so the swim render is ours, as is a failure from the north end (none recorded: the same fall, facing south). Script `fremennikLogBalance` (Fremennik.Agility.js) |
| Grapple walls (Falador, Yanille) | rsprox 4001 (rev 237, six climbs, both Falador sides and Yanille's north): BUSY on, fire and climb in one animation (1779) with its graphic (3575) and sound 2928; 5 ticks in the screen fades out (overlay 174, script 948 `0,255,0,0,50`); 7 ticks in the teleport onto the wall, the animation reset and the fade in (`0,0,0,255,50`); 2 ticks later the overlay closes and BUSY clears (rev 230, rsprox 358, took 10 ticks, with 4455/760). Yanille's grapple lands on the far one of the wall's two tiles: from the north on 2556,3073,1 (358 and 4001), from the south on 2556,3074,1 (358, tick 4606). The barehanded climbs (not recorded) land there too |
| Broken Raft (River Lum) | rsprox 347 (rev 230), ticks from the first shot, west to east (tick 1945) / east to west (4061). Two ticks after arriving on the bank tile (3246,3179 / 3259,3179) the side tabs close (tab switch 9); the player fires (`xbows_human_fire_and_reload` 4230, synth 2928) with them west to east, four ticks later east to west. +3: "You successfully grapple the raft and tie the rope to a tree." (spam), a step onto 3247 / 3258, the near tree becomes `*_rope_tied` (17040 yew at 3244,3179 / 17037 at 3260,3178) and `xbows_ground_rope` (17034) runs 3246-3251 / 3254-3259. +4 / +5: placed on the raft (3252,3180 / 3253,3179) and drawn swimming from the bank (the first swim east drawn to 3251,3180), 120 cycles by the west bank (4466) and 160 by the east (4467), `watersplash` (68, delay 6) and synth 2929 (delay 3); two steps across the raft follow. +10 / +9: the second shot. +13 / +12: "You successfully grapple the tree on the opposite bank." / "You successfully grapple the tree.", the far tree becomes `*_rope_grappled` (17038 / 17041) with its rope, and the swim to 3258 / 3248, then steps to 3259 / 3246. Tabs back (switch 1) at +18 / +16. Each bank's rope and tree go 14 ticks after they came. No XP. Recorded difference: live sends loc_del on the three rope tiles that hold a cache ground decoration (17030 at 3246 and 3259, 319 at 3248); ours puts the decoration back. Jump-to (48 Agility, Wiki) has no capture: ours swims the same two legs without the shots, ropes or messages Ours: a league character whose far bank is in a locked area is refused before starting (#7849). |
| Crossbow Tree | rsprox 358 (rev 230, normal world), ticks 1454-1481: one-way from the Obelisk of Water island (route to 2841,3425) to the Catherby shore (2841,3433). The player fires `xbows_human_fire_and_reload` (4230) with sound 2928 five ticks after arriving; three ticks later rock 17064 becomes 17065, `xbows_ground_rope` (17034) covers 2841,3427-3433 and the tree becomes 17063. Four ticks later the player is teleported to 2841,3432 with `xbows_water_obelisk_swimming_anim` (4468) and exact move 2841,3425 -> 2841,3430 over 160 cycles facing north, `watersplash` (68, delay 6) at 2841,3428 and sound 2929 (delay 3); the next tick walks to 2841,3433. Tabs return three ticks later and the rope and trees reset 14 ticks after the rope appeared. Clicking the tree from the shore answers "I can't do that from here." (tick 1481). Recorded differences: live hides the side tabs on the click while walking to the launch tile and sends `loc_del` on the 2841,3433 rope tile that holds ground decoration 730; here the crossing opens on arrival (tabs hide then) and the decoration is put back. |
| Rocks (Catherby) | rsprox 357 (rev 230, normal world), ticks 442-464 and 1259-1281: from 2864,3429 the player walks to 2866,3429. The player shoots `xbows_human_shoot_grapple_up_cliff` (4460) with sound 2928 (delay 55) two ticks after arriving; three ticks later `xbows_to_peninsular_rope` (17067) covers 2867-2869,3429, the rock becomes 17043 and sound 2454 plays (7 loops, delay 55). The player then steps 2867, 2868 and 2869,3430 one tile every two ticks; tabs return two ticks after landing and the rope and rock reset 14 ticks after they appeared. From the hilltop, clicks on 17042/17043 answer "You can't do that from here." (1276-1278); a 1/25 grapple break (message and worn slot 13 cleared) is at tick 456. The launch area is the captured row 3429, x 2864-2866; rows 3428/3430 are unrecorded and refused. The range refusal also comes before the gear/skill refusal (ticks 183-202), and the gear/skill refusal is answered where the player stands on the click (tick 206 from 2864,3429). Recorded differences: live hides the side tabs on the click while walking to the launch tile and sends `loc_del` on the 2869,3429 rope tile that holds ground decoration 17030; here the crossing opens on arrival and the decoration is put back |
| Pillar (Ruins of Mokhaiotl) | a 3-tile jump (12196) in 27 cycles, sound 2461; a tick later varbit 16716 (`moki_agil_shortcut_side`) flips, so only the far pillar shows "Jump-to" (the runner's `varbit` step) |
| Gaps (Chasm of Fire) | two gaps (event-world recordings): the west one a 6-tile jump (12196, sound 2461) from 1440,10098 to 1446,10097; the east one two hops a tick apart, onto 1453 then 1456. The exact moves are drawn a tile or two short of the server position; the entries land where the server puts the player. The way back mirrors it |
| Zip line (Fossil Island) | one way north off the House on the Hill (rsprox captures 3156, 3157, rev 232): 2586 on arrival (delay 10); a tick later 1602 with sounds 1933 and 1934 (delay 15) and a 2-3 tile exact move north each tick to 3765,3897 (the last in 15 cycles, sound 2462); a tick later 2588 on the ground, 3765,3898,0. The first leg is drawn to 3884 while the server places the player on 3885; the entry lands where the server does |
| Mysterious pipe (Karuulm Slayer Dungeon) | rsprox captures 1521, 2952, 4001 (rev 224-237), all west to east, the player arriving on 1316,10213 south of the pipe: +1 faces it; +2 reach animation 833 (delay 10), BUSY on, the screen fades out (948, 50 cycles) and "You start the mediocre lengthed journey of clambering into the pipe..." in a message box with no continue; +3 the minimap off (6719 = 2) and "You push your body down further into the pipe..."; +5 on 1346,10232, same facing, minimap on; +6 the fade in and "You see light from above, and start to climb upwards and out of the pipe system." with a continue, which closes the box and the overlay and clears BUSY. No XP (Wiki). East to west mirrors it (not recorded). Script `karuulmPipe` (KaruulmPipe.Agility.js) |
| Rocks (Alchemical Hydra's lair, Karuulm Slayer Dungeon) | rsprox captures 1521 (rev 224) and local 1000143, 1000471, 1000473, 1000480, 1000497 (rev 227), all south to north: no requirement. The player faces the rocks (34548, two tiles wide on 1351-1352,10251); the next tick live teleports them into the lair's instance (`rebuild_region`); the tick after that comes climb-over 839 and an exact move two tiles north on the player's own column (1351 or 1352, cycle 0 to 60); 2 ticks after the move "You climb over the rocks." (spam) and the animation reset. Counted from the arrival that is +0/+1/+2/+4 when the player clicks beside the rocks (local 1000143, 1000471, 1000473, 1000497) and a tick later after a walk (1521, 1000480). Here there is no instance teleport tick between the face and the move (recorded difference). Live also moves the player into an instance of the lair as they climb; here the lair stays in the world and the Alchemical door makes the private chamber. North to south mirrors it (not recorded). Script `karuulmHydraRocks` (Kourend.Agility.js) |
| Rocks and Mysterious pipe (Karuulm Slayer Dungeon, out of the entrance chamber) | rsprox 227/910513 (Leagues V, the rocks; the pipe follows the Wiki): a player without heat protection first gets a warning box, then "Proceed regardless?" with "Yes." and "No". Content asks such a question through `agility:confirm` `{ player, objectId, location, confirm }`, setting `confirm` to `{ mesbox, question, yes, no }`; the answer counts only while the player is still at the obstacle; see [karuulm-slayer-dungeon.md](karuulm-slayer-dungeon.md) |
| Crevice, stepping stones and rocks (Crabclaw Caves), 18 | rsprox.com d174517363d44f45a4cc72e23763a6b9 (ticks 2157-2329, Agility 57 at the reward) and 8d60194028b5415c94bb8c95f77d07ad (ticks 1001-1135, Agility 68 at the reward), rev 243. Crevice: "You squeeze through the crevice.", `human_longcrawl` 2796 with sound 2454 (2 loops, delay 4), and 1711,9820 a tick later. Stones: "You attempt to cross the stepping stones." with the first of three hops (741 and sound 2461, delay 15; exact move cycles 30-45; the player is on the tile at once), two ticks apart, and "You successfully make it to the other side." two ticks after the last. A slip two ticks after the first hop: "You slip and fall into the water.", "Crikey!", 2581 and sound 2493 (10 loops) onto 1706,9799, a tick later the splash (68, sound 1658) and the swim, another tick on the swim to 1708,9799, and two ticks after that "You manage to swim back to the shore." and 5 damage. Rocks (31697, and 31698 in the Sand Snake's chamber): climb-over 839 over 60 cycles with sound 2454 (3 loops, delay 4), "You climb over the rocks." two ticks later; a slip is 846 with sound 2493 (5 loops), and a tick later "You slip and hurt yourself.", "Ouch!" and a tenth of current Hitpoints plus one (7 of 60, 6 of 53, 5 of 47, 8 of 73, 7 of 65). No XP. Ours: the chance of a slip (8 of 14 tries slipped; the Wiki has no chart), 5% plus 2 for the stones (5 of 74, 69 and 65), the ways back but for the rocks', that 31698 is never slipped on, and that the level is asked again after the wait before each crossing (a boost can run out in it) and a forced move by something else in it ends the crossing. A logout in the one tick between the boost's end and that check still lands the player across, as the shared runner lands every crossing at a logout. Scripts `crabclawCrevice`, `crabclawStones`, `crabclawRocks` (Kourend.Agility.js) |
| Rocky outcrop (Anglers' Retreat), 52 | rsprox.net 936 (rev 235, normal world), ticks 17154-17158 north and 17171-17175 back: one click on either stone crosses all the way. The first hop starts the tick after the arrival at 2475,2726 or 2475,2732, and the three hops (2728, 2730 and the far bank) are two ticks apart: 741 and sound 2461 (delay 15), exact move cycles 30-45, the player on the tile at once. No message, XP, BUSY or animation reset. From a boat the click only says "I can't do that from here!" (944 tick 2612). Builder `stoneHops`, shared with the Crabclaw Caves' stones |
| Cracks (Catacombs of Kourend) | rsprox captures local 1000456 tick 13944 (rev 227, north crack 1706,10077 to 1716,10056), local 1002223 tick 308 (rev 242, south crack 1648,10008 to 1646,10000) and local 1001988 tick 6017 (rev 242, 1646,10001 to 1648,10009): on the first tick "You squeeze through the narrow tunnel." (spam), BUSY (12393) set and `human_pipesqueeze` 746; the next tick the teleport and `human_pipeunsqueeze` 748; the tick after that BUSY clears. No XP. The north crack's way back (1716,10057) is not recorded and mirrors it. Levels 34 and 17 are the Wiki's |
| Rockslide (Vampyrium) | one way down outside Castle Drakan, from a recording of revision 243: the player walks to 2551,7826 or 2552,7826; sound 2489 (delay 20) and 14240 (`human_myq6_agility_hillslide_f`, delay 20) with a 1-tile exact move south-east in cycles 20-30; the next tick 14240 again from 2554,7823 to 2559,7818 in 30 cycles; a tick later the animation resets, and the XP comes a tick after that. The level (78) and the XP (27.5, or 550 when at least 7.5 minutes have passed since the last slide) are the Wiki's. The climb back up is not in: no recording shows it |
| Rocks (Vampyrium) | no recording. Down (60924) at 78 Agility for 27.5 XP, or 550 on the time shared with the rockslide; up (60925) at 61 for none (Wiki: Rocks (Vampyrium)). Ours: the movement and both ends, and that a climb up leaves the time alone |

## Below the level: the captured refusals

A shortcut with no `levelMessage` refuses with "You need an Agility level of at least N to
attempt this." Live sends each obstacle's own line instead, one tick after arrival and without
moving the player (rsprox captures, record ids below; "item box" is objectbox 193 with the item,
its text also logged as a mesbox chat line). The Fremennik Slayer Dungeon and Taverley Dungeon
strange floors and the Shilo Village stepping stone refuse at the click instead, from where the
player is once the loc is in reach: the Fremennik floor from 6 tiles and the stepping stone from 5,
both idle, and the Taverley floor mid-run, on the step to 2881,9813 (1000217 t12768, 1000359
t14761, 1000323 t8697-8699). Their entries say `"refusalTiming": "click"`. The Mount Karuulm rocks
(1000456 t15653, 1000473 t51), the tunnels and the Troll Stronghold and Crandor rocks refuse on
arrival:

| Shortcut | Live (record, tick) |
| --- | --- |
| Underwall tunnel (Draynor Village), 42 | game message "You need an agility level of 42 to negotiate this tunnel." (1001399, 1001445) |
| Underwall tunnel (Grand Exchange), 21 | game message "You need an Agility level of 21 to negotiate this tunnel." (1001438) |
| Obstacle pipe (Edgeville Dungeon), 51 | game message "You need 51 Agility to squeeze through the pipe." (1000186) |
| Jutting wall (Zanaris, advanced), 66 | spam "You try to squeeze past.", then game message "You need an agility level of 66 to negotiate this tunnel."; no sound (1000479) |
| Strange floor (Taverley Dungeon), 80 | game message "You need 80 agility to tackle this obstacle." (1000323) |
| Strange floor (Fremennik Slayer Dungeon), 43 | game message "You need an agility level of 43 to tackle this obstacle." (1000217) |
| Stepping stone (Shilo Village), 32 | item box, `agility_jump` (6514): "The stepping stone looks very small and slippery.<br>You'd better have an Agility level of 32." (1000359) |
| Rocks (Mount Karuulm, upper), 62 | game message "You need an Agility level of 62 to climb these rocks." (1000456, 1000473; climbing up only, the top rocks reuse it) |
| Caves (Meiyerditch Laboratories advanced), 93 | message box "You need an Agility level of 93 to do that." (rsprox 227/910252 t1717-1721, a Leagues world: 43759 with the rubble still there, two ticks after arrival, one later than here; a rev 241 members recording at the cleared strange wall; rsprox 227/01840 t10945-10947, a Leagues world, at the second cave from the laboratory side, 43763). Recorded difference: live holds BUSY (12393) while the box is up; here it is not sent |
| Pillar (Ruins of Mokhaiotl), 75 | item box, `agility_jump_area` (6518): "You need an Agility level of 75 to do that." (3285) |
| Tunnel (Asgarnian Ice Dungeon), 82 | item box, `agility_contortion` (6516): "The tunnel is very dark and dangerous.<br>You'll need an Agility level of 82 to try this." (1001401 t6484, rev 241; 1000361 t12466, rev 227, sends the same item box) |
| Colossal Wyrm advanced ladder, 62 | item box, `agility_climb` (6517): "You need an Agility level of 62 to use this course." (1106 t8114, a Leagues world) |

The successful Zanaris squeeze's "You try to squeeze past." is spam too (5 of 5 attempts).

## Still unverified, with what the captures show

- **When a grapple breaks:** one use in 25 destroys the mith grapple (Wiki, Mith grapple; `MithGrapple.Agility.js`),
  on every grapple shortcut, Dorgesh-Kaan's pylons and the God Wars Dungeon's Armadyl pillar, but not in the Hallowed
  Sepulchre or on Shayzien's course. The only one found on rsprox.net or rsprox.com is at Catherby Rocks (rsprox 357 tick 456): the message and the
  emptied slot as the player reaches the top, two ticks before the tabs are back. The others break it as the crossing
  ends, which is ours.
- **Crossbow Tree barehanded:** the 72-Agility crossing has no capture; it uses the same
  one-way route and lands on 2841,3433.
- **The grapple crossings' own barehanded locs:** Rough wall (62417 Yanille, 62418 and 62419 Falador) and
  Shore (62420 Karamja volcano, 62421 Water Obelisk Island), beside the grapple locs as Rocks (Catherby
  hilltop) is. None is recorded: the levels are the Wiki's and the ends the agent's `transports.json`. The
  walls use the barehanded climb of the grapple wall, the shores the swim recorded in rsprox 358 (4468).
- **Ditch (Pollnivneach) and Rocks (Tlati Rainforest):** not recorded; levels and ends as the entries say.
- **Log balance (Tirannwn, east):** 3933 is recorded going south (rsprox.com, rev 243,
  `6cbc34148cb44d7a987e99ce44e5965a` tick 3553 and `e64712f207864d4583157f584958b2fd` tick 431). It is the walk of the west
  and centre logs, which Regicide plays (rsprox.net 359, 1441, 2969). No recording of it going north
  was found, and Regicide's refusal is TSPS's wording.
- **Rocky outcrops (Laguna Aurorae, 60127 and 60128):** not recorded. The level and the stones are the Wiki's, the
  banks the cache map's, and the hops those of Anglers' Retreat (60126), three tiles long over the channel.
- **Wall (Darkmeyer):** recorded climbing up (39173, `human_reachforladder`, then a teleport to
  3595,3312 a tick later), but that half is on plane 1 and the other (39172) on plane 0; where the
  player stands needs another look. Not added.
- **No usable recording:** Crevices (Wilderness Slayer Cave) (5)-(8), Rocks (Trollheim hard and
  advanced).

## Loose railings

Four railings a player squeezes through, each on the edge of its own tile. A player beside that tile can
click it too: the server steps them onto it and they cross in the one click (local 1003073 tick 3037, at
Yanille). Ticks below count from the op, the tick after the player arrives, on which they turn to the railing.

| Railing | Captured |
| --- | --- |
| Yanille (2186) | both ways. From a standing start (rsprox captures local 1002873, 1002897, 1002949), a tick after the op: BUSY, "You squeeze through the loose railing." (spam), 3844 (`railing_squeeze`) and an exact move from cycle 15 to 90 facing the way they go; the player is on the far tile at once and BUSY clears 2 ticks later. A player who has just walked up (312, 1694, local 1001800, 1002235, 1003073, 1003208) squeezes a tick later (the arrive delay), with BUSY, and the step onto the railing's tile if any, the tick before |
| McGrubor's Wood (51) | rsprox captures local 1002816, 1002913, 1002981, 1003034, 1003106, 1003148, 1003155, all east, into the wood: the same line, sequence and move, on the tick after the op whether or not the player has just walked up, with BUSY on that same tick; all seven face the player west |
| Taverley Dungeon (28849) | rsprox captures 362, 3250, local 1002289, rsprox.com 41b45f22, 714ad099, both ways: Yanille's timing with its own "You squeeze through the fence." (a game message), 1237 (`regicide_tightfit`) and cycles 0-76. The player may act again on the squeeze's own tick: BUSY clears on it (from a standing start it is never sent), a click made right after squeezes back 2 ticks later (41b45f22 t823-825) and a walk click steps on the next tick (714ad099 t1415-1416) |
| Hemenster (19171) | none; it follows Yanille |

No sound and no Agility XP in any of them. Ours: the way west out of McGrubor's Wood (facing west, the way
they go), a click from beside that railing, and one from a standing start beside Yanille's: the step onto the
tile comes on the op and BUSY with the squeeze.

## Varrock broken fence (the lumber yard)

The "Broken fence (Varrock)" entry follows a revision 242 capture of a whole Gertrude's Cat run
(the user's own recording, ticks 375-382 north and 694-701 south) and rsprox.net recordings 3222
(revision 232, ticks 10828-10833 north and 11368-11370 south) and 3225 (ticks 55-57), which agree:

- **North (into the yard):** the player walks onto the fence tile 3308,3492, BUSY goes to 1, and
  two ticks later the exact move `to1` 3308,3493 (cycle 0) to `to2` 3308,3494 (cycle 104) plays
  with `human_walk_fence_north` (882). BUSY clears 3 ticks later.
- **South (out):** the player reaches 3308,3493, faces the fence a tick later, and two ticks after
  arriving the exact move 3308,3492 (cycle 0) to 3308,3491 (cycle 60) plays with `human_walk_style`
  (839), BUSY with it. BUSY clears 3 ticks later.
- **No message** either way; the entry used to say "You climb over the broken fence.".

The move starts one tile past the player, so the runner's `move` step takes a `from` tile. This
cache's collision blocks the fence tile itself (clipType 2), which live walks onto, so the north
crossing starts from 3308,3491 (`unverified` in the entry) and keeps live's distances from the
player's tile: the move runs from the fence (3308,3492) to 3308,3493, where the player lands. With
live's tiles from 3308,3491 the climb played a tile north of the fence and landed a tile further
on (issue 6772).

## Map mismatches found on the way

Every entry's `at` tile was checked against the rev-241 cache's placements.

- **Fixed:** the Yanille wall and its battlements are on 2556,3073 and 3074 (the entries said 3072
  and 3075), so grappling up and jumping down there did nothing.
- **Not fixed yet:** "Rocks (dense essence mine, north/south side)" point at 1761,3872-3873, where
  the rock is 34741, not their 27984/27985; and the 12 "Hole (Draynor Manor and Falador walls)"
  tiles have no hole in the cache at all (12656 is only placed at 2344,3651).
