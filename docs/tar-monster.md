# Tar Monsters

Five Tar Monsters live in Fossil Island's Tar Swamp. They wander under the tar as Tar Bubbles (npc 7801).
`server/plugins/npcs/TarMonster.plugin.js` brings them out.

## Captured (rsprox 708, 709, 710, 711 and 3038, rev 231, normal worlds)

| what | live |
| --- | --- |
| Rises | the tick after a player is within two squares of the bubbles, which are one tile: `fossil_npc_lavabeast_spawn` (7675), facing them (711 3539, 4381; 3038 7102; 710 386) |
| Comes out | 2 ticks later: transforms into the Tar Monster (7804, level 132), wherever the player is by then, and attacks on that tick or the next. It never moves from there |
| Attack | every 4 ticks: `fossil_npc_lavabeast_attack` (7678), sound 1649, projectile 1404 from its south-west tile (start 35, end 46 + 5 a square, angle 15, progress 32, heights 80 to 64) and sound 2285 as it lands. All 113 recorded shots fit |
| Hit | the landing cycle / 30, rounded down, in ticks |
| Goes under | 149 ticks after it came out, fighting or not: animation -1, and bubbles again at its spawn tile (711 4423 -> 4572, 710 634 -> 783, 3038 8745 -> 8894 and 9499 -> 9648) |

A rolled hoop snake stuns one: [hoop-snake.md](hoop-snake.md).

## From the Wiki

[Tar Monster](https://oldschool.runescape.wiki/w/Tar_Monster): 200 hitpoints, max hit 9, typeless ranged. It rolls against Ranged
defence. It cannot move, so a player under it is safe. One not killed in 90 seconds hides and comes back with full health.

## Ours

- It shoots from up to ten squares away. The recorded shots reach that far, and one eleven.
- It comes out for every player, however long they have been there.

## Not built

- Protect from Missiles lowers its highest hit slightly (Wiki, no number). Here the prayer changes nothing.
- Other players on the target's tile are hit too, with no accuracy roll (Wiki).
