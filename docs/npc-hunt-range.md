# NPC hunt range

The hunt range is how far an aggressive NPC searches for a target, from its current south-west
tile ([Aggressiveness, Hunt range](https://oldschool.runescape.wiki/w/Aggressiveness#Hunt_range)).
It is its own value per NPC: the Wiki's figure on that page draws a guard's hunt range apart from
its attack range and from "what attack range would be if the guard used projectiles".

## Rule

`NpcDefinition.getHuntRangeFor(attackDistance)`, used by `NpcAggression` and `NpcRivalries`:

- An NPC with a `huntRange` in `server/data/definitions/npc-combat-defs.json` hunts exactly that
  far, however far it can cast or shoot.
- Ours: an NPC without one hunts 3 tiles, or as far as it can attack if that is further (6 for
  ranged, 10 for magic). The Wiki gives no default and no per-monster numbers, and the recordings
  below show both kinds: monsters that hunt well inside their attack distance and monsters that
  hunt from as far as they attack (spinolyps). The fallback is kept so unmeasured monsters do not
  change.

Before this, every NPC hunted at `max(huntRange, attackDistance)`, so a magic NPC with a
measured range of 3 still took players from 10 tiles away.

## Measured ranges

From rsprox captures (revisions 223-243): every tick an NPC turns to face the local player,
with the Chebyshev distance from the NPC's south-west tile to the player at the start of that
tick (the method of the #3890 follow-up in
[audits/npc-wander-and-aggression.md](audits/npc-wander-and-aggression.md)). Dropped: NPCs the
player had clicked, and NPCs that had taken a hit or shown a health bar. The value is the
ceiling: reached in several recordings and not exceeded.

| Monster | Ids | huntRange | Engagements | Recordings | At the ceiling (engagements in recordings) | Beyond it | Recordings with most at the ceiling |
| --- | --- | ---: | ---: | ---: | --- | --- | --- |
| Dark wizard (level 7) | 512, 5086, 5087 | 3 | 7 | 4 | 4 in 4 | none | 1723, local 1000358, 1718 |
| Wallasalki | 5938, 5939 | 4 | 386 | 32 | 150 in 28 | 18 tiles, 1863 tick 8578; 15 tiles, local 1000371 tick 5318 | 1863, local 1000371, 91 |
| Wilderness Agility Course skeletons | 13495-13499 | 3 | 128 | 9 | 86 in 9 | none | 449, 458, 450 |
| Wilderness Agility Course skeletons | 13500, 13501 | 5 | 49 | 9 | 24 in 8 | none | 449, 459, 460 |
| Dagannoth (level 88) | 2259, 5942 | 4 | 379 | 36 | 186 in 29 | none | local 1000371, 1863, local 1000368 |
| Elite Dark Ranger | 13467, 13468 | 5 | 167 | 8 | 75 in 6 | 16 tiles, 476 tick 1354 | 471, 475, 472 |
| Elite Dark Mage | 13469, 13470 | 5 | 73 | 5 | 32 in 5 | none | 471, 475, 472 |
| Aberrant spectre | 2-7 | 2 | 103 | 21 | 77 in 18 | 3 tiles, local 1001304; 18 tiles, local 1001304 tick 754 | local 1000230, 83, 1858 |
| Thrower troll | 4135-4139 | 8 | 42 | 7 | 12 in 7 | none | 1633, 3279, 2960 |
| Locust rider | 796 | 7 | 26 | 5 | 10 in 3 | none | 3016, 3015, 3023 |
| Scarab Mage | 794 | 6 | 41 | 6 | 14 in 4 | none | 3015, 3016, 3023 |
| Frost Nagua | 13787, 13788 | 5 | 14 | 5 | 9 in 4 | none | 1147, local 1001302, 1148 |
| Warped terrorbird | 12491-12501 | 8 | 62 | 2 | 16 in 2 | none | 1694, rsprox.com 2325d95e5ef64b31aebeca3c6ba4ca78 |
| Bandit (Desert Bandit Camp), standing | 690, 695 | 5 | 22 | 2 | 4 in 2 | none (see below) | 1757, 1845 |

The four engagements at 15-18 tiles are single ticks further than the NPC can attack; they are
not hunts at the edge of a range and are not counted. The aberrant spectre's one engagement at 3
tiles is in the same recording as its 18-tile one.

Notes:

- The warped terrorbird has two recordings, not several: they are the only ones of the Poison Waste
  Dungeon on rsprox.net and rsprox.com.
- The hunt is not instant: an NPC can stand inside its range for a tick or two before it turns
  (a wizard in 1723 stood at 3 tiles on ticks 4730-4731 and turned at 2 on 4733, just after its
  last fight ended). The ceiling is therefore the furthest distance an NPC ever turned from, not
  the distance of every engagement.
- Many of the recordings are from Leagues and Grid Master worlds, including the four dark wizard
  ones. No relic or league rule is known to change an NPC's hunt range, but that was not
  checked against a main-world recording for each monster.
- Aberrant spectres 6 and 7 (Stronghold Slayer Cave) have no recorded engagement; they get the
  value of 2-5 as the same monster ([Aberrant spectre](https://oldschool.runescape.wiki/w/Aberrant_spectre)).
- The course's skeletons are measured in 448-461 (rev 233, main game).
- The camp's bandits are measured differently, by the tick each one first shouts (recordings 227/1757
  and 1845, Leagues V), since they only hunt a player who attacks one of them or wears a god item. 6023
  (tick 20258) and 6029 (tick 20361) join a fight from 5 tiles, and 6029 (tick 4547) and 6007 (tick
  4573) first shout at a god item from 5. None of the 22 first shouts at the recording player is from
  further. One at another, moving player is from 6 (6033, 1757 tick 21756), but the recording does not
  show where that player stood when the tick began. A wall still counts:
  6007 stands 5 tiles from the fight of 1757 out of sight and joins only after stepping to where it can
  see. One bandit (6009) stands 4 tiles away in that fight and never joins; the recording does not show
  why.
- Frost Naguas were recorded as 13788 on the tiles where this server spawns 13787, so both ids
  carry the value.

### Dark wizards

- **Level 7** (`young_dark_wizard` 512, `qip_ds_young_dark_wizard1/2` 5086, 5087): the wizard
  ignores a low-level player who stands further out, and turns on them on the tick they come
  within 3 tiles:
  - 1723 tick 2336: the player is 4 tiles away for 9 ticks; taken when the wizard steps to 3.
  - 1723 tick 4733: 4 tiles away for over 20 ticks; taken at 2, two ticks after coming within 3.
  - 1718 tick 8149: 8 tiles away for 10 ticks, then walks in; taken at 3.
  - local 1000358 tick 4323: 9 tiles away for 18 ticks; taken on reaching 2.
  - local 1000359 tick 4426 (5087, the Varrock stone circle): running in from 14 tiles; taken at 3.
- **Level 20** (`bearded_dark_wizard` 510, `qip_ds_young_dark_wizard3/4` 5088, 5089): 5. No
  recording has an unprovoked engagement by one (it needs a player of combat level 40 or lower).
  The value is LostCity's 2004 content (`bearded_dark_wizard`: `huntrange=5`; its
  `young_dark_wizard` has `huntrange=3`, which the recordings above match). That is RSPS data,
  not evidence of OSRS behaviour; replace it when a capture shows the range.

### Rivals: the Ice Troll Caves' militia

rsprox 3026, ticks 2925-3120, one recording: every turn of one fighter to another while a player
only runs past, with the distance between their tiles at the start of that tick.

| Fighter | Id | huntRange | Turns | At 5 tiles | Beyond |
| --- | --- | ---: | ---: | ---: | --- |
| Honour guard | 1892 | 5 | 160 | 15 | one, at 6 |
| Frenzied ice troll runt | 5823 | 5 | 147 | 8 | none |

The other frenzied trolls have too few turns to show a ceiling (grunt 25, at most 4 tiles; female 3;
male 2) and stay on the fallback. Recorded difference: the runts change target about every attack and
the guards every seventh tick, to any enemy in range; here a fighter keeps its target until one of
them dies.

## Attack range

The attack range is per NPC too
([Aggressiveness, Attack range](https://oldschool.runescape.wiki/w/Aggressiveness#Attack_range)).
Here a ranged NPC reaches 6 tiles and a magic one 10, unless `npc-combat-defs.json` gives it an
`attackRange` (`NpcDefinition.getAttackRange`, read by the ranged and magic combat methods).

| Monster | Ids | attackRange | Evidence |
| --- | --- | ---: | --- |
| Thrower troll (Trollheim) | 4135-4139 | 8 | 77 rock throws (`troll_rock_travel`, source to the target tile) across the 22 recordings that show the trolls: 26 at 8 tiles in 8 recordings, 24 at 7, none further. A troll throws on the tick it turns (1633 ticks 195-199; 3279 tick 1933; 3282 tick 3134; local 1001676 tick 5411). |

Their hunt range and attack range are both 8. With a hunt range beyond the attack range a thrower
would hold a player it cannot hit, as Trollheim keeps it on its tile while it has a target.

Recorded difference: on the path up from the west the throwers stay quiet until the player is at
about x 2882, although the player is already 5-8 tiles from the nearest one (1633 ticks 190-192;
1461 ticks 148-151; 1463 ticks 3640-3643). Here they throw as soon as the player is within 8
tiles, from every direction. The recordings do not show what holds them back there.

## Left on the fallback

- **Spinolyps** (5947, 5961, 5963): 681 of 1,237 engagements are at 10 tiles and 19 are at 15-17,
  so there is no clean ceiling. They hunt at 6 (their attack distance), likely too short.
- **Armoured zombies** (ranged, 12725-12729): at most 5 tiles in 274 engagements, but this
  server has no spawns of them.
- Bosses, raid, minigame and quest-fight NPCs: their targeting is scripted, so the first turn
  towards a player is not a hunt.
- Monsters with few engagements (Ogress Shaman: 7, at most 4 tiles; Deviant spectre: 6, at most 2)
  and every ranged or magic monster with none.
