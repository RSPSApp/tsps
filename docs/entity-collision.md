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
  stopped by neither NPCs nor players, nor by the full flag.
- **Followers (pets)** hold no NPC flag, but NPCs and players stop them.
- **The full flag** stops players, the NPCs the NPC flag stops, and shots. A shot at or from
  the NPC holding it is not stopped by it; a shot at another NPC standing on its tiles is.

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
  against 189 of 473, men 45 of 684 against 160 of 318 (recordings 2173 tick 1287, 769 tick 91,
  1166 tick 708, local 1000381 tick 2948).
- Arriving lowers nothing, leaving does. No NPC entered a tile while the player stood on it
  through their own arrival (0 of 308); entries follow the tick after the player leaves
  (recordings 1702 tick 7185, 821 tick 23344, local 1000328 tick 16544).

### Corners

A diagonal step of a size-1 NPC also needs the two tiles it cuts past free of the holds that stop it, as
with a wall: it takes one side, then the other, and waits while both are held. Recorded: 243/923272 ticks
990-996, a dwarf beside the player steps north, then north-west; 243/970379 ticks 6877-6880, the same
dwarf goes along the row. Diagonal steps past a held corner, against the mirror step away from the same
occupant (756 recordings; other players are not in them):

| Mover | Past a holding player | Past a raised NPC flag |
| --- | --- | --- |
| Size-1 NPC | 173 against 5,045 | 1,182 against 38,734 |
| Large NPC, tiles outside its next footprint | 5,408 against 4,368 | 16,141 against 15,130 (raised or lowered) |
| Pet | 595 against 419 | 335 against 663 |

So a large NPC and a pet cut past. A lowered hold stops the size-1 NPC less (870 against 1,075 for a
player's); here it stops nothing, as on the tile itself.

**Recorded differences**, left ordinary here: ducks cut past other NPCs (5,746 against 2,637), and
Varlamore's wealthy citizens and house owners past the player (997 against 582).

## NPCs outside entity collision

`blockWalk: "none"` in `server/data/definitions/npc-combat-defs.json`, from the osrs-docs list:

| NPCs | Recorded |
| --- | --- |
| God Wars generals and their minions | stack on each other; a general onto an ordinary NPC 3 of 4 |
| Dusk and Dawn | stack on each other |
| Smoke devil, Thermonuclear smoke devil | onto a standing player 13 of 27 (1158 tick 418) |
| Jal-Nib | onto an ordinary NPC 43 of 61, onto a standing player 9 of 18 |
| Ravager, Splatter | onto an ordinary NPC 68 of 126 and 172 of 278, onto a standing player |
| Animated armours | not recorded |
| The Mimic | not recorded |
| Callisto, Venenatis, Vet'ion, Chaos Elemental, Chaos Fanatic, Crazy archaeologist, Scorpia | Venenatis over a standing player (3377 tick 920) |
| Maniacal monkey, the Hunter creature (7212) | not recorded |

None of them steps onto its own target: a chase ends beside it.

A plugin puts an NPC outside entity collision for a while with `NPC.WALK_THROUGH_ENTITIES_FLAG`
(a boss's charge, a scripted walk).

### NPCs that pass NPCs only

`NPC.WALK_THROUGH_NPCS_FLAG` lets an NPC step onto other NPCs and leaves it ordinary otherwise:
it holds and lowers the NPC flag, and players stop it.

| NPCs | Recorded |
| --- | --- |
| Scurrius | onto his standing giant rats while walking in after a step-off, then a swipe from over one (rsprox local 20261210T011657 ticks 115, 176 and 177); 249 times in 84, 1839 and 1845, nearly all on his runs. His rats are held behind him while he stands: 1845 ticks 6486-6501, a rat waiting on (3303, 9864) until his walk off cleared the tile it needed (docs/scurrius.md) |

## Followers

A pet holds no NPC flag: ordinary NPCs walk onto a standing pet (918 of 2,803) and pets onto
each other (47%, as with nothing ahead).

NPCs and players stop it. Recorded with nothing ahead a pet steps on 42% of the time; onto a
standing NPC whose tile no one had crossed 74 of 465, 56 of those Abyssal Sire parts; another
player's pet onto the standing local player 308 of 5,248 (held, then round: local 1001906 tick
217, local 1002163 tick 1311, local 1002150 tick 2566). Its owner crossing a tile lowers the
flag there, so a pet trailing its owner walks the same tiles.

**Recorded difference:** osrs-docs has followers read the NPC flag only, not a player's tile.

Ours: a pet held behind an NPC or player for five ticks, more than a tile from its owner, is
brought beside its owner (`movement:follow-blocked`, reason `held-by-entity`). Wiki Pet: a
stuck pet teleports close to the player; no recording times it.

The list covers only families that are recorded doing it or not recorded at all. Zilyana is
the one God Wars NPC recorded: onto an ordinary NPC 3 of 4, and ordinary NPCs onto her 5 of 11
(local 1000459 ticks 3996, 4061). Dusk and Dawn, the other generals and the wilderness bosses
had at most two chances.

### Recorded differences

osrs-docs lists these as excluded; recorded, they act as ordinary NPCs and are left ordinary:

- **Pest Control spinner:** stops at NPCs (0 of 39), at the player (0 of 11) and at brawlers
  (0 of 14), like a torcher or defiler.
- **Dagannoth Kings:** Rex chasing the player never stepped onto a spinolyp or dagannoth
  (0 of 8), Supreme 0 of 2, and no ordinary NPC stepped onto a king (0 of 6). The kings do
  stand on each other, which the stacking rules above also produce.

osrs-docs has only players lower a player's hold on a tile; recorded, an NPC stepping off the
tile lowers it too ("Players" above).

## Personal NPCs

A personal NPC (`ownerOnly`: a quest's own stray dog, guard, scene actor or monster) is out of the
world for every player but its owner, so collision goes by who sees whom (`World.seenTogether`):

- It neither stops nor is stopped by another player's personal NPCs.
- Players who cannot see it do not stop it, and its steps off their tile do not lower their hold;
  its steps off another player's personal NPC do not lower that NPC's flag.
- Shared NPCs and its owner's other personal NPCs stop it, and it stops shared NPCs: its owner
  sees both.

Recordings do not mark which NPCs are personal, and other players' personal NPCs are never sent,
so these rules follow from what each player can see, not from a recording.

## The full flag

`blockWalk: "all"`, or `NPC.BLOCKS_PLAYERS_FLAG` (with `NPC.BLOCKS_PROJECTILES_FLAG` for shots)
set by a plugin: Pest Control brawlers, Castle Wars and Soul Wars barricades, the Agility
Pyramid's blocks, and on Ape Atoll the bearded Monkey Guard (5276) and the two Elder Guards (5277, 5278).

- Bearded guards: "cannot be walked through" (Wiki Monkey Guard); the Elder Guards "block entry to the
  palace" (Wiki Elder Guard). No recorded player walked onto one, except in the Elder Guard's own scripted
  escort (local 1003229 ticks 406-408 and 596-598).
- The Monkey Guard without a beard (5275) does not hold it: players walked through it 13 times (local
  1003229 ticks 2202 and 2214, local 1003132 tick 5461).
- With the full flag the guards stop shots as well; no recording shoots past one.

It stops other monsters as well as players (Wiki Brawler: "this impassibility also affects
other monsters"): torchers, defilers, shifters and spinners never stepped onto a standing
brawler (0 of 73), nor onto one a player had crossed (0 of 91), so a player crossing does not
lower it.

NPCs outside entity collision do not read it (osrs-docs: checked by all NPCs but the excluded
NPCs): ravagers stepped onto a standing brawler 11 of 22 and splatters 36 of 60 (local 1001544
ticks 627 and 1146). The Wiki does not say which monsters it stops, so the recordings decide.

## Ours

- An NPC that holds the full flag never walks onto a player, even while it passes other NPCs
  (a Pest Control brawler in the horde): standing on a player it would refuse most of their
  steps. Live brawlers were recorded stepping onto a standing player 9 times in 27 recordings
  (4028 tick 383).
- Thralls and the league summons keep passing NPCs and players: no recording shows what stops
  them.
- Every Pest Control pest passes NPCs while it walks its route to the knight or a gate, whatever
  its own rule, and every pest but the brawler passes players (the item above). So in a match a
  brawler stops players and shots only. Sending
  ordinary pests round brawlers needs routes that go round what stands in the way.
- A personal NPC passes its own owner (a quest dog leading the way), unless it is fighting them: a
  chase still ends beside its target. In 60 recordings of escorts (Mudfoot following, Lucien's spy) 38
  steps ended beside or on the player and none on the player's tile; the quest dog stepped onto its
  player's tile twice in four recordings, on the tick the player moved. Live, a player standing on
  the dog's next step held it there for good (A Ruff Situation, 2026-12-22).
- A wanderer no player can see drops a blocked destination, so its region can sleep.
- Players stop Scurrius: no recording has a player standing in his way. He stepped onto a standing
  player 4 times in recording 1845 (of 181 steps ending beside one), below an ordinary rat's 30 of 724.
- `NPC.WALK_THROUGH_NPCS_FLAG` also passes the full flag, as `WALK_THROUGH_ENTITIES_FLAG` does;
  nothing in Scurrius' lair holds it.

## Not covered

- A player changing instance without moving still lowers the NPC flag in the instance they
  arrive in, as before; a walk or teleport lowers it only on the tile left.
- The full flag being lowered: osrs-docs has full-blocking NPCs remove it, so one brawler
  leaving a tile it shares with another would open it (local 1001541 tick 9413, a torcher onto
  the brawler left behind). Here it is never lowered.
- Full flag for the Stranger and Vanstrom Klause in Canifis and the sitting desert bandits
  (osrs-docs): which spawns they are is not settled.
- Chambers of Xeric NPCs and the other Hunter creatures as excluded NPCs (osrs-docs). Chinchompas were
  recorded walking onto a standing player (323 of 636).
- The Sulphur Mine's clouds, which players do not stop but NPCs do: not spawned, so there is no
  opt-out for players alone.
- Dusk's and Dawn's transition forms and Vet'ion's rebirth form have no entry.
- Artio, Spindel and Calvar'ion: not on the osrs-docs list and not recorded.
- Other players are not in the recordings, only their pets: a tile they crossed counts as
  uncrossed, which inflates every "uncrossed" rate above.
