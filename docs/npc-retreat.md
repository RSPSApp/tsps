# NPC retreat

An NPC attacked from outside its aggression range does not fight back: it goes into retreat mode
(issue #8831). This is live behaviour, so a player standing outside the range can keep attacking
it, as live.

## Ranges

All measured from the NPC's static spawn (Wiki: Aggressiveness, Retreat).

- **Max range:** 7 tiles for almost every NPC (`NpcDefinition.combatFollowDistance`).
- **Aggression range:** max range + attack range, from the spawn footprint. A player standing past
  it can't be attacked by the NPC (`Combat.isOutsideAggressionRange`).
- **Retreat interaction range:** max range + 11 tiles. A retreat from a player standing past it ends.

## Retreat mode

It starts when the NPC's player target stands outside the aggression range: it was hit from
there, or its target walked out of range (`Combat.shouldRetreat` -> `retreatFrom`). It doesn't
attack while it lasts. Each tick it:

- faces the player;
- takes one step away from them, never past its max range from the spawn
  (`NPCMovementCoordinator.processEscape`). It tries the diagonal first: east when the player is
  level with it or to its west, otherwise west; north when the player is level with it or to its
  south, otherwise south. Then the east/west half, then the north/south half. Cornered, it stands.

It ends when:

- the player stands back inside the aggression range. The NPC stands, and fights again on the next
  hit from there;
- a hit lands from inside the range, and it fights back (`resolveRetreatOnHit`, called from
  `CombatFactory.handleRetaliation`). A hit from outside the range keeps it retreating, now from
  the hitter;
- the player stands past the retreat interaction range, or is gone (logged out, dead, on
  another plane);
- it is out of combat. Then it walks home.

A retreat from another NPC, from low hitpoints (`doesRetreat`) or from a content leash still walks
straight home and ignores hits, as before.

Ours: a large NPC chooses its step from its south-west tile.

## Captures

rsprox captures, each with the player casting from outside the range. Normal worlds:

- **241/1001421 t7249-7267, giant spider** (spawn 3203,3239): the caster is at 3219,3240. It steps
  north-west, and west where the map blocks north-west, from 3211,3240 to 3197,3246, facing the
  caster every tick. It never goes past 7 tiles from its spawn. The caster comes in to 3203,3245
  and hits it, and it walks back and attacks. `tests/npc-retreat.test.cjs` repeats its 14 steps
  tile for tile.
- **228/02316 t271-273, Barbarian Village goblin:** the caster is to its north-east; it steps
  south-west three times, then stands.
- **236/03920 t480-483, cow:** the caster is to its north, level with it east-west; it steps
  south-east, then east.
- **243/1003028 t2280-2322, Entrana zombie:** it stands about 7 tiles from where it was seen
  wandering, through eight casts from 17 tiles, and dies there.

Leagues worlds, so they only back up the above (server/docs/agents/sources.md):

- **227/1000359 t2059-2069, Varrock guard** (spawn 3215,3464): hit from 3213,3452, it steps
  north-east from 3213,3459 to 3216,3462. The caster comes back to 3213,3458 and it stands. Hit
  from there, it walks in and stabs. This is the only recording of an NPC standing once the player
  is back in range without being hit; the rule follows it.
- **237/01102 t11874-11884, jaguar:** it steps east, then south-east, then south once east would
  take it past 7 tiles.

Across the recordings no NPC chased a player standing outside its range.

## Sources

- Wiki: [Retreat](https://oldschool.runescape.wiki/w/Retreat): "Retreat mode is initiated by
  attacking an NPC from outside the aggression range"; "The retreat max range is the area in
  which the NPC is confined to when it is in retreat mode".
- Wiki: [Aggressiveness](https://oldschool.runescape.wiki/w/Aggressiveness), for the aggression
  range.
