# Task-only Slayer rooms

Three rooms whose monsters can only be killed on a Slayer task. Each has a guard who stops anyone else from attacking them.
Their ways in had no code, so nobody could reach them; the guards stood in the world without a word.
`server/plugins/areas/TaskOnlySlayerRooms.plugin.js` makes each room an Area, and `loc-teleports.json` has the doors.

| Room | Monsters | Guard | Way in and out |
|---|---|---|---|
| [Fremennik Slayer Dungeon](https://oldschool.runescape.wiki/w/Fremennik_Slayer_Dungeon?oldid=15411193) | 9 kurasks | Jelly | `kurask_steps` (29993) |
| [Asgarnian Ice Dungeon](https://oldschool.runescape.wiki/w/Asgarnian_Ice_Dungeon?oldid=15376429) | 14 skeletal wyverns | Steve, or Pieve after Monkey Madness II | `wyvern_steps` (8729) |
| [Brimhaven Dungeon](https://oldschool.runescape.wiki/w/Brimhaven_Dungeon?oldid=15385693) | 9 steel, 5 bronze and 8 iron dragons | Hieve | `brimhaven_slayer_dragon_tunnel` (30198) |

## Doors

- **Steps** (captured): rsprox 1834 and 1862 (Leagues worlds) cross the kurask steps, and 465 (an ordinary world) the
  wyvern steps both ways. The player is across two ticks after arriving, with no animation or sound.
- **The crevice** (captured only on the way in): the landings are the agent `transports.json`'s. It takes the steps'
  two ticks and plays nothing, which is ours.

## Guards

- **Rooms:** the rectangles hold every walkable tile the map joins to the way in, and none of the open caves beside them.
- **Konar's tasks** count here too: her areas in `skills/data/slayer-areas.json` reach over the kurask and wyvern rooms.
- **Attacks** on the room's own monsters by a player whose task doesn't cover them (`slayer:on-task`) are refused.
- **The refusal** is a game message, `<guard> wants you to stick to your Slayer assignments.`, and the guard's line, on
  the same tick. Steve's are captured with his head's `chatang2` (rsprox 4066, revision 237, t1138, a Leagues world), as
  the Steve who keeps the Stronghold Slayer Cave. Weave (1077, 1084), Breive (1510) and Weve (3038, 3040) refuse the same
  way in ordinary worlds. The others' lines are from the Wiki's transcripts; Jelly's, Pieve's and Hieve's game messages
  follow the captured pattern. Pieve has Steve's animation, and Jelly and Hieve the ordinary one: ours.
- **When they speak:** at a click on Attack, or at the first swing back at a monster that hits the player (rsprox 4066
  t1138: no click in the 30 ticks before it). Then they stay quiet for 100 ticks, whether the player clicks again or hits
  back. In ordinary worlds ten more clicks on Attack, 1-11 ticks after a refusal, bring no words and no XP (1077 t68; 1084
  t2526, t2529, t2956, t2959, t2961 and t3091 twice; 3040 t21686 and t21689). A click 138 ticks after one does (1084 t2950
  and t3088), and the [Stronghold Slayer Cave](stronghold-slayer-cave.md) has 35 quiet ticks of swings and a second refusal
  after 156. The 100 between is ours. Every
  Slayer guard keeps the same quiet time (`world/GuardRefusals.js`).
- **Where they speak:** where the player clicks from, as in the [Wyvern Cave](wyvern-cave.md); live it is on reaching the
  monster.
- **Permission checks** (minions, target scans, the cannon) are refused in silence, as in the [Wyvern Cave](wyvern-cave.md).

## Not covered

- The wyvern cave has two guard spawns, 6799 (Steve) and 1427, which the client draws as Steve until `mm2_slayer_master` (varbit
  5037) makes it Pieve. Nothing sets that varbit, so the cave shows Steve twice. Pieve's refusal does have her name and face.
