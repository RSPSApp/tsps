# Entity collision

Which NPCs and players stop each other from stepping onto a tile. Sources: osrs-docs
[Entity Collision](https://osrs-docs.com/docs/mechanics/entity-collision/) and rsprox captures
(6,908 recordings tracked tile by tile; ids below are rsprox.net recordings, `local` ones are
private).

## The rules

- **Checked at the step, never by a route.** A route is found as if no one stood anywhere. A step
  onto a held tile fails, the mover keeps its destination and tries again next tick.
- **Players** are stopped only by the full flag. They walk through each other and through
  ordinary NPCs.
- **Ordinary NPCs** are stopped by the NPC flag, by a player's tile and by the full flag.
- **NPCs outside entity collision** ("excluded NPCs") hold no NPC flag, lower none, and are
  stopped by neither NPCs nor players. Only the full flag stops them.
- **Followers (pets)** hold no NPC flag, but NPCs and players stop them.
- **The full flag** stops players, every NPC and shots.

### Stacking

The NPC flag is one bit a tile, not a count of who stands there.

- An NPC raises it on the tiles it steps onto and lowers it on the tiles it leaves, even under
  another NPC still standing there. The NPC left behind no longer stops others: a stack forms.
- A player lowers it on the tile they leave. Running lowers it on the tile run through as well.
- An NPC with somewhere to go raises its flag again every tick, moved or not. One held in a
  stack keeps its tile shut; one standing idle beside its target leaves it open.

  | Occupant, after an NPC left its tile | Another NPC entered |
  | --- | --- |
  | Idle, beside its target | 111 of 267, 67 of them six or more ticks later |
  | Out of reach of its target | 0 of 113 |

  Recordings 3323 (tick 1900), 90 (516), 1453 (54), 821 (4816), local 1002451 (213).

### Players

- A player holds their tile against NPCs from their first move after logging in.
- An NPC stepping off the tile a player stands on lowers that hold too: NPCs walk onto the
  player until the player next moves. Recorded with the same NPC onto a standing player, before
  and after an NPC left the tile: rabbits 18 of 927 against 1,088 of 2,527, rats 30 of 724
  against 189 of 473, men 45 of 684 against 160 of 318.
- Arriving lowers nothing, leaving does. No NPC entered a tile while the player stood on it
  through their own arrival (0 of 308); entries follow the tick after the player leaves
  (recordings 1702 tick 7185, 821 tick 23344, local 1000328 tick 16544).

## NPCs outside entity collision

`blockWalk: "none"` in `server/data/definitions/npc-combat-defs.json`, from the osrs-docs list:

| NPCs | Recorded |
| --- | --- |
| God Wars generals and their minions | stack on each other; a general onto an ordinary NPC 3 of 4 |
| Dagannoth Kings | stack on each other |
| Dusk and Dawn | stack on each other |
| Smoke devil, Thermonuclear smoke devil | onto a standing player 13 of 27 (1158 tick 418) |
| Jal-Nib | onto an ordinary NPC 43 of 61, onto a standing player 9 of 18 |
| Ravager, Splatter | onto an ordinary NPC 68 of 126 and 172 of 278, onto a standing player |
| Animated armours | not recorded |
| The Mimic | not recorded |
| Callisto, Venenatis, Vet'ion, Chaos Elemental, Chaos Fanatic, Crazy archaeologist, Scorpia | Venenatis over a standing player (3377 tick 920) |

None of them steps onto its own target: a chase ends beside it.

A plugin puts an NPC outside entity collision for a while with `NPC.WALK_THROUGH_ENTITIES_FLAG`
(a boss's charge, a scripted walk), and lets one pass players only with
`NPC.PASSES_PLAYERS_FLAG`.

**Recorded difference:** osrs-docs lists the Pest Control spinner as excluded. Recorded, it
stops at NPCs (0 of 39) and at the player (0 of 11) like a torcher or defiler, so it is left
ordinary.

## The full flag

`blockWalk: "all"`, or `NPC.BLOCKS_PLAYERS_FLAG` (with `NPC.BLOCKS_PROJECTILES_FLAG` for shots)
set by a plugin: Pest Control brawlers, Castle Wars and Soul Wars barricades, the Agility
Pyramid's blocks.

## Ours

- Thralls and the league summons keep passing NPCs and players: no recording shows what stops
  them.
- Every Pest Control pest passes NPCs and players while it walks its route to the knight or a
  gate, whatever its own rule.
- A wanderer no player can see drops a blocked destination, so its region can sleep.

## Not covered

- Full flag for the bearded monkey guards and the Elder Guard on Ape Atoll, the Stranger and
  Vanstrom Klause in Canifis and the sitting desert bandits (osrs-docs): which spawns they are
  is not settled.
- Chambers of Xeric NPCs and Hunter creatures as excluded NPCs (osrs-docs). Chinchompas were
  recorded walking onto a standing player (323 of 636).
- The Sulphur Mine's clouds (`passThru`): not spawned.
- Artio, Spindel and Calvar'ion: not on the osrs-docs list and not recorded.
- Other players are not in the recordings, so a pet's rule rests on the local player's own pet
  (onto its owner 1 of 1,845; onto a standing NPC 74 of 465 against 60% with nothing ahead) and
  on osrs-docs.
