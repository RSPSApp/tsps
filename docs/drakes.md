# Drakes

Drake combat (Mount Karuulm's Karuulm Slayer Dungeon, 84 Slayer), and its superior's, the Guardian Drake. Implemented in
`server/plugins/npcs/Drakes.plugin.js`, with its values in `server/plugins/npcs/data/drakes.json`.

## Sources

- OSRS Wiki, [Drake](https://oldschool.runescape.wiki/w/Drake): attack styles Ranged and
  "Ranged melee", max hit 15 each, attack speed 4; "normal ranged attacks" are blocked by
  Protect from Missiles; drakes melee from a diagonal as well.
- OSRS Wiki, [Ranged melee](https://oldschool.runescape.wiki/w/Ranged_melee): such attacks roll
  against ranged defence but are blocked by Protect from Melee, not Protect from Missiles.
- rsprox captures, recording 3014 (rev 231, ticks 217-229): three shots and one swing against a
  player south of a drake.

## What live sends (recording 3014)

| | Shot | Swing |
| --- | --- | --- |
| Animation | `drake_ranged` 8276 | `drake_melee` 8275 |
| Sounds at the attack | 4136 (delay 5), 1965 (delay 20) | 4130 |
| Projectile | `drake_range_proj` 1636: start 44, end 57 + 3 a tile, heights 80/90 as sent, angle 10, progress 128 | none |
| Hit | 2 ticks after the attack (at 2, 6 and 7 tiles) | the same tick |
| Prayer (Wiki) | Protect from Missiles | Protect from Melee (ranged accuracy and defence) |

- The shot starts one tile from the drake's centre toward the player (its head): 1311,10236 for a
  drake at 1308,10235. The landing cycle counts tiles from there (63 at 2, 75 at 6, 78 at 7).
- From range only shots. Beside the player both: a shot at tick 221 and a swing at tick 225 from
  the same tile.

## The specials (Wiki)

After seven attacks on a player the eighth is a special, then the count starts again.

- **Volcanic breath** ([Drake](https://oldschool.runescape.wiki/w/Drake)): a fireball at the tile the player stands on. If they are
  still there when it lands, it hits four times for 6-8 damage; a step to any other tile avoids it.
  [Dragonfire](https://oldschool.runescape.wiki/w/Dragonfire) protection: an anti-dragon shield (or a dragonfire shield or ward) or an
  antifire potion leaves 0-4 a hit, both of them or a super antifire potion nothing. Protection prayers do nothing.
- **The Guardian Drake** ([page](https://oldschool.runescape.wiki/w/Guardian_Drake)) breathes only at a player it isn't beside.
  Beside one its special is a blow that goes through prayer, "is capable of hitting over 30 damage" (39+ in its infobox) and stuns. A
  player who has stepped out of its reach when it falls isn't hit.

The cache names what they show: projectile `drake_burn_proj` 1637, impact `drake_burn_impact` 1638, sound `drake_special_range_attack`
4096 and animation `superior_drake_melee_special` 8762.

## Choices ("Ours")

1. I found no recording of a special on rsprox.net or rsprox.com, so its timing is ours. The breath has the shot's animation, flight and
   projectile heights, lands 2 ticks after it starts and hits on four ticks in a row. The blow falls 2 ticks after it starts, where the
   animation strikes, on whoever stands around where the Guardian Drake stood when it started.
2. The blow does 0-39 damage and stuns for 3 seconds. One that is dropped or blocked (a teleport, Spear Wall) doesn't stun.
3. The breath sends none of the protection messages other dragonfire has: the Wiki names none.
4. A Guardian Drake's ordinary attacks have a drake's animations, projectile and sounds, and are split as a drake's.
5. Only attacks on a player count towards the special.

Of the ordinary attacks:

- Beside the player (an edge or a corner) the swing is picked half the time. One capture shows
  one of each.
- The shot's reach is core's NPC ranged reach (6). No source states it.

## Not covered

- The hot dungeon floor (boots of stone) is a separate mechanic.
