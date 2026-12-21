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

It starts when a player's hit lands on the NPC from outside its aggression range: until then it goes
its own way (`Combat.retreatReaction`, from `CombatFactory.handleRetaliation`). A magic splash never
lands, and the NPC reacts to it the tick after the cast instead (`Combat.onPlayerSplash`, from
`executeAttack`; each NPC a barrage splashed on, on its own). The splash's arrival afterwards neither
starts nor ends a retreat: an ice warrior and a hill giant splashed from out of range (rev 242
recordings) keep retreating after the caster comes into range, until the caster's next spell lands.
An NPC already fighting another player doesn't start one, nor does one flagged
`combat:no-retaliate` (a Castle Wars barricade never moves). It doesn't attack while it lasts.
Each tick it:

- faces the player;
- takes one step away from them, never past its max range from the spawn
  (`NPCMovementCoordinator.processEscape`). It tries the diagonal first: east when the player is
  level with it or to its west, otherwise west; north when the player is level with it or to its
  south, otherwise south. Then the east/west half, then the north/south half. Cornered, it stands.

Walking back into the range doesn't end it: the spider below keeps stepping away while the caster
runs in. It ends when:

- a hit from the player lands from inside the range, or they splash it from there, and it fights
  back. A hit or a splash from outside the range keeps it retreating, now from that player;
- the player is gone (logged out, dead, on another plane) or past the retreat interaction range;
- it is out of combat, it has been 8 ticks since the hit or splash that started or renewed it (ours:
  a splash doesn't put it in combat), and the player no longer targets it. Then it walks home.

A target that walks out of range mid-fight, without attacking from there, still lets the NPC walk
straight home (`Combat.shouldRetreat`): every recording of the step-away starts with an attack from
outside the range, and none shows a player running off. A hit landing from outside on the way turns
that walk into a retreat from them, and one from inside ends it and the NPC fights back. The same
holds for the walk home after a hit landed with the player past the retreat interaction range.

A retreat from another NPC, from low hitpoints (`doesRetreat`) or from a content leash also walks
straight home, and ignores hits, as before.

Ours: an aggressive NPC retreating from a player hunts nobody until the retreat ends
(`NpcAggression.runAggression`). No recording shows an aggressive NPC in retreat mode.

Ours: a large NPC chooses its step from its south-west tile.

## Captures

rsprox captures, each with the player attacking from outside the range. Normal worlds:

- **241/1001421 t7249-7267, giant spider** (spawn 3203,3239): Wind Strike from 3219,3240 at t7249,
  a splash (magic level 1). It faces the caster from t7250 and steps west, and north-west where the
  map allows, from 3210,3241 to 3197,3246 (its t7249 step, on the cast's own tick and with no facing,
  is its wander). It never goes past 7 tiles from its spawn. The caster clicks it again at t7255 and
  runs in: inside its range from t7259 (8, then 6, 4 and 4 tiles from its spawn), and it keeps
  stepping away. They cast at t7262 from 3203,3245, a splash again, and it turns on them at t7263,
  then attacks. `tests/npc-retreat.test.cjs` replays the caster and repeats the spider's 13 steps of
  t7250-7262, tick for tick.
- **235/03888 t290-294, wolf:** shot from its north-west at t290, it keeps walking its own way
  until the arrow lands at t294, then steps south-east, away. The same at t406 -> 410, an arrow
  that hit 0.
- **236/03914 t443-448, outlaw:** Fire Wave from its west, level with it, at t443. It stands until
  the spell lands at t448, then steps east, away.
- **231/00377 t2278-2286, tortured soul:** retreating from an archer, who shoots from inside its
  range at t2282. It keeps stepping away until that arrow lands at t2286, then turns on them.
- **243/1003028 t2280-2322, Entrana zombie:** it stands about 7 tiles from where it was seen
  wandering, through eight casts from 17 tiles, and dies there.

Leagues worlds, so they only back up the above (server/docs/agents/sources.md):

- **227/1000359 t2059-2069, Varrock guard** (spawn 3215,3464): hit from 3213,3452, it steps
  north-east from 3213,3459 to 3216,3462. The caster comes back to 3213,3458 and casts at t2064, and
  it walks in to stab at t2067, when that spell lands.
- **237/01102 t11873-11914, jaguar:** after a splash at t11873 it steps east from t11874, then
  south-east, then south once east would take it past 7 tiles. It turns and walks in when hits land
  from inside its range (t11885, t11902), and starts retreating when hits land from outside
  (t11896, t11914); at t11896 it had been walking home after the player left its range (t11891).

Across the recordings no NPC chased a player standing outside its range.

## Sources

- Wiki: [Retreat](https://oldschool.runescape.wiki/w/Retreat): "Retreat mode is initiated by
  attacking an NPC from outside the aggression range"; "The retreat max range is the area in
  which the NPC is confined to when it is in retreat mode".
- Wiki: [Aggressiveness](https://oldschool.runescape.wiki/w/Aggressiveness), for the aggression
  range.
