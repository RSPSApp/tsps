# Hoop Snakes

Hoop Snakes (npc 7802) live in Fossil Island's Tar Swamp. A player stuns one, picks the
stunned snake up, and then rolls or releases the hoop snake item (21624).
`server/plugins/npcs/HoopSnake.plugin.js` does this.

## Captured (rsprox captures 708, 709, 710, 3038 rev 231; 3215 rev 232)

| action | what live sends |
| --- | --- |
| Stun, non-crush style | "You need to use a blunt attack to stun the snake." (game message) on arrival (3038, 709) |
| Stun, miss | "The movement of the snake causes you to miss." (game message) on arrival, with no animation (708, 710) |
| Stun, hit | on arrival: transformation to `fossil_hoopsnake_stunned` (7803) and spotanim `stunned` (80). No player animation. The snake stands still |
| stun wears off | 10 ticks later, if nobody picked it up: telejump back to its spawn tile with seq -1, a Hoop Snake again (708 ticks 294 -> 304, 882 -> 892) |
| Pick-up | `human_pickupfloor` (827), synth sound 2582 (delay 10), the NPC is deleted, +1 `fossil_hoopsnake` (21624) (709 66; 708 2237, 2360, 3115, 3466) |
| respawn | 17 ticks after the pick-up, at its spawn tile (709 66 -> 83; 708 2237 -> 2254, 2360 -> 2377, 3115 -> 3132, 3466 -> 3483) |
| Roll | chat menu "Roll the hoop snake forward?" with "Yes." and "No." |
| Roll, Yes | `human_pickupfloor` (827), the item is removed, `map_projanim` 1408 from the player's tile to the tile 7 squares ahead in the direction they face: start 0, end 105, angle 127, progress 0, heights 0 (708 1866, 2249, 2464, 3150, 3475; 709 82; 710 434). One roll went 7 squares on both axes (708 3475) |
| Release | "You let the snake go." (game message), and the item is removed (708 2367, 3215 657) |

The recordings have 11 stuns and 17 misses in 28 blunt attempts.

## Tar Bubbles in the way

A rolled snake turns Tar Bubbles (7801) into the Passive Tar Monster (7805), which stands still and does
nothing for 22 ticks, then is Tar Bubbles again where it lies (708 2471 -> 2493; the emerged monster's
stun lasts as long, 709 91 -> 113, 710 435 -> 457). One of the five recorded stuns ended after 23.

Two animations go with it, both on the monster itself:

- `fossil_npc_lavabeast_spawn` (7675): on the Tar Bubbles on the roll tick, so they rise as the snake
  gets there. The client delay is 180 at 708 2464 and 210 at 708 3150, which is 30 for each tile up to
  the last one within one square of them (the 6th and the 7th). Only these two stuns of bubbles are
  recorded, so that rule rests on them. An emerged monster gets no animation at the roll.
- `fossil_npc_lavabeast_despawn` (7676): two ticks before it is bubbles again, in all five recorded stuns
  (708 2491, 3175, 3184; 709 111; 710 455). That is 20 ticks after the stun, 21 in the one that lasted 23. Nothing more is sent when it turns back.

The snake is on its Nth tile on tick 2N - 1, and catches a monster whose own (south-west) tile is within
one square of it. That gives all five recorded stuns:

| roll | monster at the roll | its tile | first tile within one square | stunned after |
| --- | --- | --- | --- | --- |
| 710 434, north from 3677, 3768 | emerged (7804) | 3676, 3769 | 1st | 1 tick |
| 708 3150, east from 3672, 3744 | emerged (7804) | 3676, 3744 | 3rd | 5 ticks |
| 708 2464, south from 3683, 3753 | Tar Bubbles (7801) | 3683, 3748 | 4th | 7 ticks |
| 709 82, south from 3683, 3752 | emerged (7804) | 3683, 3746 | 5th | 9 ticks |
| 708 3150, the same roll | Tar Bubbles (7801) | 3680, 3745 | 7th | 13 ticks |

The three rolls that stunned nothing (708 1866, 2249, 3475) pass no monster that closely. Whom the snake
catches is settled at the roll: varbit 252 (`fossil_activity_stuntarmonster`) goes to 1 then (708 2464),
and those bubbles had moved a square by the time they were stunned.

## From the Wiki

[Hoop Snake](https://oldschool.runescape.wiki/w/Hoop_Snake): a stun lasts about 10 ticks.
Stunning needs the player to be unarmed or to use a crush style, and it can fail. "Crush attack
bonus does not seem to have a noticeable impact on success rates". The snake respawns after 17
ticks.
[Hoop snake (item)](https://oldschool.runescape.wiki/w/Hoop_snake_(item)): Roll and Release. The
snake can be rolled anywhere, not only on Fossil Island. With a full inventory, the item "can
appear on the ground".
Both pages say the roll goes up to 6 tiles. The recorded rolls end 7 squares away, and the code
follows the recordings.

## Ours

- A stun succeeds 40% of the time (11 of 28 in the recordings). The Wiki gives no rate.
- The blunt check comes first, so a non-crush style never stuns.
- With a full inventory, the hoop snake is dropped where the snake lay.
- A player who has never faced a direction (just logged in, not moved yet) rolls it south.

## A Tar Monster that is out

Its stun is the same, with animation 7679, spotanim 80 at height 150 and area sound 2727 (range 10) on it (708 3155,
709 91, 710 435). What brings it out is in [tar-monster.md](tar-monster.md).
