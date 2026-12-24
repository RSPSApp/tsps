# Red X: an NPC over a player who is interacting stays put

An NPC fighting a player who stands under it can't reach them (`CombatRange.canReach`), so each tick it picks one of the
four cardinal directions at random and steps that way if it can (`Combat.processNpcUnderTarget`,
`server/tests/large-npc-under-target.test.cjs`). The exception is the Red X hold: it does not step while that player
is attempting an interaction and it is the NPC they last interacted with. Only that step-off is held; nothing else about the
NPC changes, and it still can't attack the player from over them.

Sources: the Wiki's [Red-X](https://oldschool.runescape.wiki/w/Red-X) page ("the monster in question will not attempt to
pathfind to the player" when "their most recent interaction with the game was a Red-X action"), and Jagex (Mod Kieren,
October 2022): an NPC "is told to stand still rather than move towards them when the player is attempting to interact with
something, but only if it is the NPC the player last interacted with; the code checks for any interaction".

## The rule

`Combat.holdsRedX(npc, player)`, checked before the random direction is drawn:

1. **The NPC the player last interacted with** (`Player.getLastInteractedNpc`) is the last NPC they clicked an option on, used
   an item on or cast a spell on (`NetworkBuilder` dispatch, `npc_option`, `item_on_npc`, `spell_on_npc`, an
   `inventory_use_on` aimed at an NPC), reached or not, or the last NPC they attacked, auto-retaliate included
   (`Combat.attack`). Only a click that gets to the NPC counts: one dropped before it is handled (the player dead or busy,
   the NPC gone, another player's, in another instance or out of sight; `NPCOptionPacketListener.clickDropReason`, the
   same checks an NPC option goes through) leaves the tag as it was. Examine is a separate packet and doesn't count. It is kept in memory only: it lasts through a
   teleport and ends at logout.
2. **Attempting an interaction**: a click with a red X (an NPC, an object, a ground item, a player, an item or a spell used on
   one; not an Examine, not an item used on another in the inventory) that is running or pending. A walk click ends it.
3. **The tick's clicks count already.** NPCs take their turns before players, and a player's clicks of the tick are acted on at
   the start of the player's turn, after the NPCs. Live has the NPC see them: it stands on the tick a Take is acted on and steps
   off on the next one. So the clicks still queued for the player (`PlayerSession.getQueuedWorldClick`) decide first: the last
   NPC click among them tags its NPC, and the last walk or red-X click says whether an interaction is being attempted (a walk
   click after a Take releases the NPC, a Take after a walk click holds it). With none queued, what the player's earlier turns
   left decides: a walk-to interaction still running (`TaskManager.hasWalkToTask`: walking to an item, an object, an NPC, a
   player), an attack, or a follow.

A click held back by an animation stall is not counted until it is acted on.

Also in this change: a Take (or any ground-item op) on the item the player stands on runs at once, and it now ends the
player's attack as any other interaction click does (`MovementQueue.walkToGroundItem`). Live: after one Attack, a Take
spammed on the item under the player shows no further swing.

## Evidence

Live captures recorded for this (revision 243, normal world, size-3 black demons in the Catacombs of Kourend and the Stronghold
Slayer Cave). The player stands under a demon and spams Take on an item they
cannot pick up (no inventory space, so the pickup runs and fails every tick), clicks items around the demon's footprint, clicks
an object (a firewall, a lift) and switches targets. Every tick where the player stood inside a demon's footprint and the demon
faced them was counted, with the steps it could actually take (the map, and other NPCs at the start and end of the tick);
"chance" is the stand-stills a random step into a blocked direction would give.

| The NPC last interacted with | What the player was doing that tick | Ticks | Stood | Chance |
|---|---|---|---|---|
| this one | a Take acted on or clicked | 366 | 363 | 123 |
| this one | an object click | 35 | 34 | 5.5 |
| this one | no click, still walking to an item or object clicked earlier | 64 | 64 | 7.2 |
| this one | no click, the interaction already done | 35 | 16 | 14.0 |
| this one | no click, a walk click since the last interaction click | 68 | 12 | 15.8 |
| this one | a walk click | 66 | 8 | 10.0 |
| another one | a Take acted on or clicked | 33 | 13 | 14.2 |
| another one | nothing | 59 | 10 | 18.2 |

- **The pickup tick holds, the next one doesn't**: in one stretch of 60 ticks the demon stood on every tick a pickup ran and
  stepped off on each of the 4 ticks without one, all four ways open. Over both captures, on the tick after a Take ran (the
  item picked up, or "no inventory space") with all four ways open, it stepped off 10 times of 10 (on 3 of them a walk click
  came in the same tick as the Take). The other 25 ticks of that row had a way blocked and stood about as often as chance
  says (16 against 14), as an NPC that isn't held does.
- **A click on another NPC moves the hold on its tick**: an Attack on another demon in the same tick as a Take, and the demon
  over the player steps off that tick (twice). An Attack on a demon about 8 tiles away, never reached or hit, released the one
  over the player for the next pickups.
- **The tag lasts**: a demon kicked once, then a home teleport and back, then only object clicks and walks: it was held
  again 200 to 300 ticks after that single hit.
- **Auto-retaliate tags**: a fresh login, no click on any NPC, auto-retaliate on; the player retaliated against a demon, and
  on the walk to the firewall that followed it stood three ticks with all four steps open.

The public rsprox.net Fortis Colosseum captures agree (Sol Heredit stood still over the player on 9 of 113 walk-out ticks, each
after an interaction click: an Attack on him that tick, or a Take under him, e.g. [237/1197](https://rsprox.net/download/1197)
t7948; a click on another NPC never held him, 8 of 8, see `docs/fortis-colosseum.md`).

## Not covered

- Whether following a player counts; it does here, as an interaction like any other (Mod Kieren: "any interaction").
- Whether the tag survives the NPC's death and respawn: here the respawn is a new NPC (a clone), so it starts untagged.
- Only size-3 NPCs were recorded; the rule doesn't depend on size.

Tests: `server/tests/red-x-hold.test.cjs`.
