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
| Dagannoth (level 88) | 2259, 5942 | 4 | 379 | 36 | 186 in 29 | none | local 1000371, 1863, local 1000368 |
| Elite Dark Ranger | 13467, 13468 | 5 | 167 | 8 | 75 in 6 | 16 tiles, 476 tick 1354 | 471, 475, 472 |
| Elite Dark Mage | 13469, 13470 | 5 | 73 | 5 | 32 in 5 | none | 471, 475, 472 |
| Armoured zombie (ranged) | 12725-12729 | 5 | 274 | 9 | 79 in 9 | none | 1836, local 1000444, 3227 |
| Aberrant spectre | 2-5 | 3 | 103 | 21 | 1 in 1 (77 at 2 tiles) | 18 tiles, local 1001304 tick 754 | local 1001304 |
| Thrower troll | 4135-4139 | 8 | 42 | 7 | 12 in 7 | none | 1633, 3279, 2960 |
| Locust rider | 796 | 7 | 26 | 5 | 10 in 3 | none | 3016, 3015, 3023 |
| Scarab Mage | 794 | 6 | 41 | 6 | 14 in 4 | none | 3015, 3016, 3023 |
| Frost Nagua | 13788 | 5 | 14 | 5 | 9 in 4 | none | 1147, local 1001302, 1148 |

The four engagements beyond a ceiling are single ticks at 15-18 tiles, further than the NPC can
attack; they are not hunts at the edge of a range and are not counted.

### Dark wizards

- **Level 7** (`young_dark_wizard` 512, `qip_ds_young_dark_wizard1/2` 5086, 5087): the wizard
  ignores a low-level player who stands further out, and turns on them on the tick they come
  within 3 tiles:
  - 1723 tick 2336: the player is 4 tiles away for 9 ticks; taken when the wizard steps to 3.
  - 1723 tick 4733: 4 tiles away for over 20 ticks; taken at 3.
  - 1718 tick 8149: 8 tiles away for 10 ticks, then walks in; taken at 3.
  - local 1000358 tick 4323: 9 tiles away for 18 ticks; taken on reaching 2.
  - local 1000359 tick 4426 (5087, the Varrock stone circle): running in from 14 tiles; taken at 3.
- **Level 20** (`bearded_dark_wizard` 510, `qip_ds_young_dark_wizard3/4` 5088, 5089): 5. No
  recording has an unprovoked engagement by one (it needs a player of combat level 40 or lower).
  The value is LostCity's 2004 content (`bearded_dark_wizard`: `huntrange=5`; its
  `young_dark_wizard` has `huntrange=3`, which the recordings above match). That is RSPS data,
  not evidence of OSRS behaviour; replace it when a capture shows the range.

## Left on the fallback

- **Spinolyps** (5947, 5961, 5963): 681 of 1,237 engagements are at 10 tiles and 19 are at 15-17,
  so there is no clean ceiling. They hunt at 6 (their attack distance), likely too short.
- Bosses, raid, minigame and quest-fight NPCs: their targeting is scripted, so the first turn
  towards a player is not a hunt.
- Monsters with few engagements (Ogress Shaman: 7, at most 4 tiles; Deviant spectre: 6, at most 2)
  and every ranged or magic monster with none.
