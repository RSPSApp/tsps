# Smart NPC pathing (routefinding pursuit)

Some NPCs chase through the real route finder instead of the naive one-checkpoint pursuit. The
OSRS Wiki calls the ability "routefinding"; an NPC that has it walks around pillars and rocks
instead of being pinned on them, so it cannot be safespotted.

## Who routefinds

Flagged with `combat:smart-pathing` by the plugin that owns the NPC:

| NPC | Where it is set | Evidence |
|---|---|---|
| Araxxor | `Area.Araxxor.js`, at spawn | live capture (see below) |
| Tormented demons | `Temple.TormentedDemons.js`, on entering the temple | [Wiki](https://oldschool.runescape.wiki/w/Tormented_demon): "They possess the ability to routefind, allowing them to move around objects"; live capture |
| Vardorvis | `Fight.Vardorvis.js`, at spawn | [Wiki](https://oldschool.runescape.wiki/w/Vardorvis/Strategies): "he is able to chase after players with routefinding" |
| Fremennik warband berserker, seer, archer | `Enemies.Colosseum.js`, on spawn | [Wiki](https://oldschool.runescape.wiki/w/Fremennik_warband_berserker) (berserker): "able to use routefinding, and as such will move around pillars to reach players"; the seer and archer move as the berserker does. In the Colosseum their own `tendWarband` walk (each to its own tile beside the player) runs instead of the ordinary chase, so the flag does not change their arena movement |
| Minotaur, Fortis Colosseum, Red Flag only | `Enemies.Colosseum.js`, on spawn | [Wiki](https://oldschool.runescape.wiki/w/Minotaur_(Fortis_Colosseum)): with the handicap "minotaurs will gain the ability to routefind", "impossible to safespot". The plain minotaur is not flagged |
| Minotaur, Meat and Greet | `MeatAndGreet.Quest.js`, the fight's minotaur | [Wiki](https://oldschool.runescape.wiki/w/Minotaur_(Meat_and_Greet)): "this minotaur CANNOT be safespotted, as he can path around the pillars in the corner of the arena" |
| Balance Elemental | `Stone.WhileGuthixSleeps.js`, at the fight | [Wiki](https://oldschool.runescape.wiki/w/Balance_Elemental): "makes use of routefinding to avoid being safe-spotted in its melee form". The quest script holds the elemental in place today, so the flag only takes effect where it is let chase |
| Evelot | `Trail.SecretsOfTheNorth.js`, the fight | [Wiki](https://oldschool.runescape.wiki/w/Secrets_of_the_North): "she uses routefinding and therefore cannot be safespotted" |
| Yama | `Fight.Yama.js`, at the summon | no Wiki statement; public captures rsprox.net 799 and 3285 (below) |
| Amoxliatl | `Chamber.Amoxliatl.js`, at the rise | no Wiki statement; public capture rsprox.net 1140 (below) |
| Nex | `Fight.Nex.js`, at the spawn; kept through her forms | no Wiki statement; public captures rsprox.net 806 and 807 (below) |

Araxxor and the tormented demons have a live capture each replayed through the engine (local
recordings 1002648 and 1002653), and Nex, Yama and Amoxliatl a public one each (below); the rest are flagged from the Wiki. Sol Heredit is not
flagged: no Wiki statement and no capture of him.

## The engine rule

Every NPC that chases a target takes one step a tick toward
`PathFinder.naiveEntityDestination` - the tile beside the target's footprint on the NPC's side,
greedily, stopping at the first blocked step. That is what makes safespots work: a wall between
the NPC and the player pins the NPC for as long as the player stays put.

An NPC flagged `combat:smart-pathing` (`Combat.SMART_PATHING_FLAG`) pursues differently:
`PathFinder.calculateSmartPursuit` runs the same route finder a player's walk uses, from the
NPC's live tile with the NPC's own footprint size, against the target's footprint
(`locShape: -2`, `moveNear: true`, up to 25 waypoints). The route is rebuilt every combat cycle
from the pre-movement phase, and the movement queue walks the waypoints one step a tick with the
ordinary validated-step order (diagonal first, then x, then y). The dying-NPC chase takes its
last step the same way. Nothing else in the combat cycle changes: the under-target step-off, the
close-in walk, the retreat rules and the give-up rules are the naive chase's own.

The flag is a runtime flag, not a definition property, because live NPCs switch into it: a
plugin sets it on spawn for an NPC that is always smart and sets or clears it at a phase change
for one that switches. The plugin that owns the NPC sets it - never `Combat.ts`.

## What the recordings settle

Two full live captures (revision 243, anonymised; local recordings 1002648 and 1002653) - an
Araxxor kill in her lair (a 7x7 boss) and a tormented demon fight in the Ancient
Guthixian Temple (a 3x3 demon) - were replayed tick by tick through this server's own collision
map and route finder. Positions are end-of-tick, and a step at tick T is decided from the state at
the end of T-1.

- **The route finder, not the naive chase.** On pursuit ticks (the target further than adjacent)
  the recorded Araxxor takes 144 steps and the demon 50; the route-finder model reproduces 144/144
  and 50/50, down to the individual step. The naive chase reproduces 75 of the 144 and 23 of the
  50, and has no legal step at all on 7 (Araxxor) and 14 (demon) pursuit ticks - the temple's
  pillars pin a naive chaser exactly the way routefinding exists to unpin.
- **The whole footprint.** All 196 recorded Araxxor steps and all 88 demon steps are legal under
  the route finder's size-N movement (`RegionManager.canMove` with the NPC's size); 8 and 5 of
  them are illegal under size-1-at-the-south-west-tile semantics, so the model needs the full
  footprint, at both ends of the size range.
- **Rebuild every tick.** A lazier rebuild (only when the queue runs dry) mispredicts 13 of the
  Araxxor steps; recomputing each tick matches all of them.
- **The target is read one tick stale.** Reading the target's tile same-tick mispredicts 17 of the
  144 Araxxor steps and 1 of the 50 demon steps; the pre-movement phase's natural read (last
  tick's position) matches.
- **Stop rule.** Two stops, both the route finder's. When the target can be reached, the entity
  reach shape - any position whose footprint is within one tile of the target's - ends the
  route and the NPC stands. When it cannot (the player stands north of the rock cluster, where
  no footprint position can touch them), `moveNear` returns the closest-approach route and the
  boss walks to the nearest tile it can, then holds there: the recording hovers at footprint
  gap 2 for tick after tick while the player stays out of reach. All 19 of the recording's
  stands outside the scripted specials are this second case, so the capture covers the
  fallback.
- **The wall.** The clearest single example: the player north of the lair's rock cluster, the
  boss beside it. The naive destination is straight into the rocks with no legal step (the naive
  chase holds the wall, the safespot); the recording walks seven ticks west along the cluster's
  south face and comes around its west end - the route the finder returns.
- **The demons' stands are their own mechanic.** A tormented demon holds position while it tries
  to melee and keeps attacking from where it stands; when it does move, every step is the route
  finder's. The stand/move gate belongs to the TormentedDemons plugin's attack cycle, not to
  this flag.

## The public captures (Nex, Yama, Amoxliatl)

None of the three has a Wiki statement, so the flag rests on public rsprox.net captures (Nex 806 and
807, Yama 799 and 3285 at revision 234; Amoxliatl 1140 at revision 237), replayed the same way: each
tick where the boss took a step with the recorded player two to twelve tiles from its footprint
(further out, Yama's and Nex's own scripted moves, not pursuit) starts from the boss's and the
player's tiles at the end of the previous tick and must end on the recorded tile; the NPC's
footprint size (Nex 3, Yama 5, Amoxliatl 3) and the real collision map of each arena are used.

| Capture | Pursuit steps | Route finder reproduces | Naive chase reproduces | Naive: no legal step |
|---|---|---|---|---|
| Nex, 806 (12 spawns) | 435 | 434 | 328 | 14 |
| Nex, 807 (14 spawns) | 437 | 430 | 323 | 14 |
| Yama, 799 (11 spawns) | 54 | 45 | 14 | 0 |
| Yama, 3285 (9 spawns) | 25 | 21 | 1 | 0 |
| Amoxliatl, 1140 (47 spawns) | 99 | 99 | 32 | 0 |

- Where the two chases take a different step (108 and 112 Nex ticks, 39 and 22 Yama, 67
  Amoxliatl) the route finder's is the recorded one on 107, 109, 31, 20 and 67 of them; the naive
  chase's on 1, 2, 0, 0 and 0. In open ground the difference is the step shape - the recording
  walks the route finder's line, not the naive chase's diagonal first.
- Nex is the clear wall case: the naive chase has no legal step on 14 ticks in each capture,
  mostly with her in the room's south-east corner around (2932, 5192) and a few times on the west
  side around (2914, 5202); the route finder takes the recorded step on all 14 in both captures.
- Nex runs in the recording (two tiles a tick), so a two-tile step is replayed as two ticks. Of
  the steps the route finder does not reproduce are 1 and 7 of Nex's, 9 and 4 of Yama's and none of
  Amoxliatl's: 11 of those 21 recorded steps move away from the player (not a chase of it), 4 leave the
  distance unchanged, and 6 close it by one tile through a different tile than the route finder's.

## Tests

`server/tests/smart-pathing.test.cjs` drives both captures through the real Combat cycle, route
finder and collision map: a size-7 NPC in the lair's tiles and a size-3 NPC in the temple's tiles
replay every recorded pursuit step (144 and 50), the naive chase's counts on the same steps
(75 and 23 reproduced, no legal step on 7 and 14), the naive contrast at the wall, both stops
(reached, and the `moveNear` hold), the flag cleared mid-chase and the dying chase, and the public
captures of Nex, Yama and Amoxliatl (a size-3 and a size-5 NPC in their arenas, flagged and naive
over the same recorded steps). With the engine change reverted, 11 of its 13 tests fail (the
adjacent stand and the spawn-site test do not depend on it).

The flag on each NPC is asserted where the NPC is spawned: the real Araxxor and the real tormented
demons in the same file; Nex in `nex.test.cjs`, Vardorvis in `vardorvis-capture-gaps.test.cjs`, the
Colosseum's flagged and unflagged enemies (the plain minotaur and Sol Heredit stay naive) in `colosseum.test.cjs`,
Evelot in `remaining-north-parity.test.cjs`. Yama, Amoxliatl, the Meat and Greet minotaur and the
Balance Elemental spawn deep inside encounters and quest scenes, so their flag is pinned at the
spawn site in the source.

## Left out

- Sol Heredit: no Wiki statement and no capture of him, so he stays on the naive chase.
- Pets are untouched: they already route through `processFollowing`.
- The Balance Elemental's quest script blocks its movement, and the Colosseum warband trio's own
  walk preempts the chase, so the flag is set on them without changing today's arena behaviour.
