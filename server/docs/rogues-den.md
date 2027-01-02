# Rogues' Den

The Thieving/Agility maze under The Toad and Chicken in Burthorpe, its lobby, wall safes and
rewards. Plugin: `plugins/minigames/RoguesDen.plugin.js`; data:
`plugins/minigames/data/rogues-den.json`; units: `plugins/minigames/roguesden/`.

## Sources

- OSRS Wiki: [Rogues' Den](https://oldschool.runescape.wiki/w/Rogues%27_Den),
  [Wall safe](https://oldschool.runescape.wiki/w/Wall_safe),
  [Wall safe (lobby)](https://oldschool.runescape.wiki/w/Wall_safe_(lobby)),
  [Floor (Rogues' Den)](https://oldschool.runescape.wiki/w/Floor_(Rogues%27_Den)),
  [Wall (Rogues' Den)](https://oldschool.runescape.wiki/w/Wall_(Rogues%27_Den)),
  [Contortion Bars](https://oldschool.runescape.wiki/w/Contortion_Bars),
  [Ledge (Rogues' Den)](https://oldschool.runescape.wiki/w/Ledge_(Rogues%27_Den)),
  [Grill (Rogues' Den)](https://oldschool.runescape.wiki/w/Grill_(Rogues%27_Den)),
  [Door (Rogues' Den shortcut)](https://oldschool.runescape.wiki/w/Door_(Rogues%27_Den_shortcut)),
  [Temporary skill drain](https://oldschool.runescape.wiki/w/Temporary_skill_drain).
- Transcripts: `Transcript:Brian O'Richard`, `Transcript:Rogue's equipment crate`,
  `Transcript:Rogue kit` (also in `data/definitions/npc-dialogues.json`).
- Cache `osrs-241_2026-10-20`: object placements are read with `MapObjects` rather than
  hand-copied, so trap, blade, ledge, door and safe tiles are the cache's.
- RSProx lobby recordings **3131, 3142, 3247, 3248** (revision 232/233): the trapdoor at
  2905,3537,0 lands at 3061,4985,1; Brian, Martin, the bankers and the lobby safes are where the
  cache places them; the doorway at 3056,4991,1 is the maze entrance.
- The user's own RSProx recordings of the maze, 21 runs: **local 1001658** (revision 241, ticks
  19118-27400), **local 1001704** (revision 242, ticks 4939-7640) and one of 2026-12-07 (revision
  243, ticks 44-462). Every timing, animation, synth and message below is theirs unless marked
  "Ours". Replaying the last one's clicks tick by tick against the server walks the same tiles and
  drains the same 35 Agility and 1 Thieving by the last guards.

- Public recordings of the way out, all normal worlds: rsprox.com **fa773ae415914ad681d26a0f804c3c2e** (the jewel, ticks
  31-56), **d0f5dae7d0ce4268bf7a7566396860ab** (the safe, ticks
  2026-2038), **4621a1612cd5476cb58fbfe0bfd49257** (the
  safe, ticks 1530-1542), **ef3ac9a6ee9245f6afdce40dcc6918ac** (a slip, ticks 1729-1745),
  **0e3d621520d24155bf527bc04deceebd** (a guard, ticks 21017-21029) and **f6e7428673184f89ac318bfb27230a64** (the safe,
  then a Search over Brian's line, ticks 14496-14508).

## Rules implemented

| Area | Behaviour |
| --- | --- |
| Entry | Talk to Brian once for access. The doorway then needs base (unboostable) 50 Agility and 50 Thieving, an inventory containing only the mystic jewel, no equipment and no follower. Without access or with items he says the matching transcript line. |
| Start | The player walks onto the doorway's tile 3056,4991; a tick later "Brian O'Richard gives you a jewel as you enter the maze." (spam), one step to 3056,4992, the gate shown shut (7254) for two ticks with synth 84. Prayer is set to 0; Thieving and Agility to their normal levels. Natural restoration and temporary-boost decay pause for the run (generic `stats:*` custom events), so a drained or boosted level is held. |
| Leave | Whatever catches the player holds them; two ticks later (one or three in 3 of 24 recorded catches) the screen fades (a cracked safe fades at once, the jewel a tick after the last Continue), two more and they are at 3056,4988,1, one more (recorded: one in 16, two in 75, three in 24 of 115) and the levels are restored, the jewel, flash powder and tiles are taken, the experience is paid and Brian speaks, then a message box "You gained:". Busy (varbit 12393) is on from the catch, from the tick after a maze safe's message or from the jewel's first line, and falls on the tick Brian's talk closes: the last Continue, or a walk. A bond window left open over his talk keeps it until that window closes. A Search over his talk goes on under the same busy, which then ends with the crate (`roguesden/Busy.RoguesDen.js`). Logging out at any point pays the run and saves the player in the lobby. |
| Experience | Per drained level in each skill: 12 at the safes (cracked or not), 11 around the last guards (local 1001658 tick 21023, local 1001704 tick 5486), 1.8 at the gas vents (local 1001658 ticks 22646, 26818), 0.3 at the first floor traps (ticks 22414, 24755), nothing before the first pendulum. Ours: between those spots an area pays the last recorded rate before it (`xp.zones`). |
| Floor traps | Spikes (7227), springs (7245), explosives (7230); 7250 is inert. Running onto one and off again on the next tick is safe, also from trap to trap (150+ crossings). Two things set it off two ticks after arriving: stopping on it, and landing on it with one step left when that step is onto another trap (both recorded floor catches, local 1001658 ticks 22406 and 24748; 14 landings with a clear last tile were safe). ("You triggered a floor trap!", 1113, synth 1383). With run off, arriving is enough (Wiki: the run trick). Search: 1 Thieving, animation 2244 (walls 2246), synth 2387; two ticks later "You temporarily disarm the trap!" and a step onto it, safe until the player leaves the tile. |
| Wall traps | Gas (7229) and crushers (7249) act on the corridor tiles they cover, spikes (7228) on the tile in front, where rotation 0 faces west, 1 north, 2 east, 3 south. Same run/stop/search rules, "You triggered a wall trap!"; gas is 2241 with synth 1150; wall spikes are 1113, loc anim 2195 and synth 1383; a crusher is 1379, loc anim 2211 on it and on the crusher facing it two tiles on, and synths 1182 then 1181 (920449 ticks 9176, 28246). A crusher that gets the player also takes 5 Agility (Wiki). |
| Other obstacles | Contortion bars: 5 Agility, two tiles on the tick they are reached, walking again five ticks on. Pendulums (7241) and floor blades (7252): stopping against one dives the player two tiles through for 3 Agility (1115; synth 1233 / 1234), a pendulum then walks them off. Pendulums start one tick after arriving, or two after a two-tile run into a north-south one (all 23 recorded), floor blades two; running through the gaps in a blade room is free. Wall blades (7225) and saws (7248) the same for 10 (Wiki). Handholds (7240): a tile every two ticks, 1 Agility a tile after the first (4, or 7 on the long ones). Balancing ledge (7239): a tile a tick, 4 in all. Grills (7255) open one way, from their own tile across the edge they stand on; a wrong one only costs the walk back (Wiki). Passageways (7219) place the player four tiles on. Too little Agility refuses the bars with a message (Wiki: Contortion Bars); anywhere else a drain that would go below zero, Thieving included, ends the run (Wiki: Rogues' Den). Spinning blades on pedestals eject on contact. |
| Shortcut | The three 80-Thieving doors (7246) drain 10 Thieving for a step through. |
| Guards | Rogue Guards 3190-3192 notice a player they can see within three tiles, start walking two ticks later, a tile a tick, and knock them out beside them (422, area sound 2500, player 836). Flash powder (5559) is thrown from up to six tiles (929, projectile 408, spotanims 92 and 348, no message); the guard stands still and sees nothing for 12 ticks. |
| Death | In the maze it takes no items and leaves a Hardcore Ironman's status alone, but costs a Hardcore group a life and counts on a Hardcore World (Wiki 15379507) |
| Maze safes | Eight 7237 safes: "You start cracking the safe." (2247, synth 1243), the result two ticks later. Roll 0-199 against visible Thieving: at or under the level, loot; over it, half slip ("You slip and trigger a trap!", spikes on the player's tile, no loot) and half lose 1 Thieving and still loot. Loot is 3/8 Rogue kit (5558), 5/8 Rogue's equipment crate (21307). Brian's "Wow you even managed to get the prize" needs four items held at the safe. A cracked maze safe counts for the Falador diary. A full inventory refuses without ending the run. |
| Lobby safes | Four 7236 safes, 50 Thieving, 70 XP, 33.2%/62.9% success at 50/99 (41%/75.4% with a stethoscope). Loot is coins 10/20/40 or uncut sapphire/emerald/ruby/diamond at the Wiki's 128ths. Failure spawns a temporary floor trap and deals 2-6. |
| Rewards | The crate's Search menu offers one equipment piece or a kit; choosing a piece feeds the collection log and sets varbit 12012 when all five are owned. The kit's Build menu makes a spade, chisel, rope or tinderbox. |
| Cleanup | A disarmed trap is the searching player's own and re-arms when they leave its tile; temporary lobby traps deregister after 30 ticks; nothing from the maze but the reward leaves it. |
| Mosaic door | Four different tiles lie on the floor: Tile 5568 at 3018,5080 and Tiles 5569 at 3011,5082, 5570 at 3013,5090, 5571 at 3018,5086 (rsprox captures local 1001704 tick 5271). Open on door 7234 opens the cache's roguesden_mosaic (688) modal; clientscript 4119 shows each Select (688:5-8) only while its tile is held. Only Tile 5568 fits (Wiki: Tiles (Rogues' Den)). On its Select, busy (varbit 12393) is set; the next tick sends "A perfect match!", animation 2243 (roguesden_player_enchant_door), the door's loc animation 2205 (rogue_magic_door), the tile is taken, the modal closes and synth 1235 plays; two ticks later busy clears and the player steps from the door tile 3023,5082 to 3024,5082 (local 1001658 ticks 19511-19523, local 1001704 ticks 5300-5311). |

## Known gaps / follow-ups

- The gear door (7232) uses a small chat-menu stand-in rather than the cache's puzzle
  interface; it is an optional side room.
- Mosaic door: no recording places a wrong tile or opens the door without one, so "The tile
  does not fit the mosaic." (tile kept) and "You need a tile to repair the mosaic." are ours.
  The step through the door is the module's one-tile move, not a walk packet.
- Not recorded, so ours: crossing wall blades and saws, springs and explosives going off (the
  cache's sequences named for them, no synth), searching anything but a
  crusher, the 80-Thieving doors' movement, a grill tried from its far side ("Nothing interesting
  happens."), the long north handhold row (y 5090), and falling off a ledge. The short north row
  is recorded (local 1001658 ticks 21150-21166).
- The floor blade at 3003,5090 lands an eastbound player on the saw at 3005,5090, which then
  carries them on for another 10 Agility unless they move at once. That is the cache's layout;
  no recording crosses it.
- Wiki pages disagree on the Falador diary: "Falador Diary" says the maze safes do not count,
  "Wall safe" (edited 12 March 2026, after a player tried it) says they do. The newer one is used.
- The moving spin blades (NPCs 3195/3196) stand still and catch nobody: only part of their patrol
  is recorded (3044,5094 to 3058,5090), in an optional corridor.
- The viewing gallery (doors 7222, passageways 7220, ladders 7221 and the floor above) has no
  recording and is not enterable.
- Flash powder and tiles are placed on plane 1 by the plugin because
  `ground-items.json` (generated) has those spawns on plane 0.
