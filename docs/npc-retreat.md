# NPC retreat

An NPC attacked from outside its aggression range does not fight back: it goes into retreat mode
(issue #8831). This is live behaviour, so a player standing outside the range can keep attacking
it, as live.

## Ranges

All measured from the NPC's static spawn (Wiki: Aggressiveness, Retreat).

- **Max range:** 7 tiles for almost every NPC (`NpcDefinition.combatFollowDistance`).
- **Aggression range:** max range + attack range, from the spawn footprint. A player standing past
  it can't be attacked by the NPC (`Combat.isOutsideAggressionRange`).
- **Retreat interaction range:** max range + 11 tiles, "the area in which the player must constrain
  its movement to for the NPC to still remain in retreat mode". Past it, the NPC walks home.

## Retreat mode

It starts on the tick a player attacks the NPC from outside its aggression range, before the attack
lands (`Combat.onPlayerAttack`, called from `executeAttack`), or when a hit lands from there on an NPC
already retreating. An NPC already fighting another player doesn't start one. It doesn't attack
while it lasts. Each tick it:

- faces the player;
- takes one step away from them, never past its max range from the spawn
  (`NPCMovementCoordinator.processEscape`). It tries the diagonal first: east when the player is
  level with it or to its west, otherwise west; north when the player is level with it or to its
  south, otherwise south. Then the east/west half, then the north/south half. Cornered, it stands.

Walking back into the range doesn't end it: the spider below keeps stepping away while the caster
runs in. It ends when:

- the player attacks it from inside the range, on that attack's tick, and it fights back. A hit
  landing doesn't end it, wherever the player stands by then: the spider turns on the cast, before
  it lands (`resolveRetreatOnHit`, called from `CombatFactory.handleRetaliation`; ours for a hit with
  no attack behind it, such as a cannon's). An attack or a hit from outside the range keeps it
  retreating, now from that player;
- the player is gone (logged out, dead, on another plane) or past the retreat interaction range;
- it is out of combat, it has been 8 ticks since the attack that started or renewed it (ours: this
  bridges the time until the attack lands), and the player no longer targets it. Then it walks home.

A target that walks out of range mid-fight, without attacking from there, still lets the NPC walk
straight home (`Combat.shouldRetreat`): every recording of the step-away starts with an attack from
outside the range, and none shows a player running off. So does a retreat from another NPC, from low
hitpoints (`doesRetreat`) or from a content leash; those ignore hits, as before.

Ours: an aggressive NPC retreating from a player hunts nobody until the retreat ends
(`NpcAggression.runAggression`). No recording shows an aggressive NPC in retreat mode.

Ours: a large NPC chooses its step from its south-west tile.

## Captures

rsprox captures, each with the player casting from outside the range. Normal worlds:

- **241/1001421 t7249-7267, giant spider** (spawn 3203,3239): cast at from 3219,3240 at t7249.
  It faces the caster from t7250, before the spell lands, and steps west, and north-west where the
  map allows, from 3210,3241 to 3197,3246 (its t7249 step, on the cast's own tick and with no facing,
  is its wander). It never goes past 7 tiles from its spawn.
  The caster clicks it again at t7255 and runs in: inside its range from t7259 (8, then 6, 4 and 4
  tiles from its spawn), and it keeps stepping away. They cast at t7262 from 3203,3245, and it turns
  on them at t7263, before that spell lands, then attacks. `tests/npc-retreat.test.cjs` replays the
  caster and repeats the spider's 13 steps of t7250-7262, tick for tick.
- **228/02316 t271-273, Barbarian Village goblin:** the caster is to its north-east; it steps
  south-west three times, then stands.
- **236/03920 t480-483, cow:** the caster is to its north, level with it east-west; it steps
  south-east, then east.
- **243/1003028 t2280-2322, Entrana zombie:** it stands about 7 tiles from where it was seen
  wandering, through eight casts from 17 tiles, and dies there.

Leagues worlds, so they only back up the above (server/docs/agents/sources.md):

- **227/1000359 t2059-2069, Varrock guard** (spawn 3215,3464): hit from 3213,3452, it steps
  north-east from 3213,3459 to 3216,3462. The caster comes back to 3213,3458 and casts at t2064, and
  it stands until t2067 before walking in to stab; the spider turns the tick after, which the rule
  follows.
- **237/01102 t11874-11884, jaguar:** it steps east, then south-east, then south once east would
  take it past 7 tiles.

Across the recordings no NPC chased a player standing outside its range.

## Sources

- Wiki: [Retreat](https://oldschool.runescape.wiki/w/Retreat): "Retreat mode is initiated by
  attacking an NPC from outside the aggression range"; "The retreat max range is the area in
  which the NPC is confined to when it is in retreat mode".
- Wiki: [Aggressiveness](https://oldschool.runescape.wiki/w/Aggressiveness), for the aggression
  range.
