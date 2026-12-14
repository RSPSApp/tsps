# Smart NPC pathing (routefinding pursuit)

Some NPCs chase through the real route finder instead of the naive one-checkpoint pursuit. The
OSRS Wiki calls the ability "routefinding" and names it on several NPCs: the [tormented
demons](https://oldschool.runescape.wiki/w/Tormented_demon) "possess the ability to routefind,
allowing them to move around objects", [Vardorvis](https://oldschool.runescape.wiki/w/Vardorvis/Strategies)
is "able to chase after players with routefinding", the [Fremennik warband
berserker](https://oldschool.runescape.wiki/w/Fremennik_warband_berserker) is "able to use
routefinding, and as such will move around pillars", the [Balance
Elemental](https://oldschool.runescape.wiki/w/Balance_Elemental) "makes use of routefinding to
avoid being safe-spotted", [Evelot](https://oldschool.runescape.wiki/w/Secrets_of_the_North)
"uses routefinding and therefore cannot be safespotted", and the Fortis Colosseum
[minotaur](https://oldschool.runescape.wiki/w/Minotaur_(Fortis_Colosseum)) "gain[s] the ability
to routefind and become[s] capable of moving around pillars" under the Red Flag handicap.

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

Two full live captures (revision 243, anonymised; they carry account details, so they stay
private) - an Araxxor kill in her lair (a 7x7 boss) and a tormented demon fight in the Ancient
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
- **Stop rule.** The route finder's entity reach shape - any position whose footprint is within
  one tile of the target's - is the observed stop: the recording hovers at footprint gap 2 for
  tick after tick while the player circles within a tile, standing still, and the route comes
  back empty exactly there.
- **The wall.** The clearest single example: the player north of the lair's rock cluster, the
  boss beside it. The naive destination is straight into the rocks with no legal step (the naive
  chase holds the wall, the safespot); the recording walks seven ticks west along the cluster's
  south face and comes around its west end - the route the finder returns.
- **The demons' stands are their own mechanic.** A tormented demon holds position while it tries
  to melee and keeps attacking from where it stands; when it does move, every step is the route
  finder's. The stand/move gate belongs to the TormentedDemons plugin's attack cycle, not to
  this flag.

## Tests

`server/tests/smart-pathing.test.cjs` drives both captures through the real Combat cycle, route
finder and collision map: a size-7 NPC in the lair's tiles and a size-3 NPC in the temple's tiles
replay every recorded pursuit step (144 and 50), the naive contrast at the wall, the stop rule,
the flag cleared mid-chase and the dying chase. With the engine change reverted, all six fail.

## Left out

- The other wiki-named routefinding NPCs (Vardorvis, Amoxliatl, Nex, Sol Heredit, the Fremennik
  warband, both minotaurs, the Balance Elemental, Evelot, Yama) are not flagged yet: each gets
  its own capture showing it route around an obstacle a naive NPC sticks on before it is.
- `moveNear`'s closest-approach fallback for a target no route can reach is implemented but
  untested: in both captures the player was always reachable whenever the boss was free to
  pursue.
- Pets are untouched: they already route through `processFollowing`.
