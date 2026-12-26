# Sins of the Father / Children of the Sun parity notes

Sources used for the route:
- RSProx recording https://rsprox.net/download/1637 (client revision 226.1). It contains both
  quests' start, completion, varbit transitions, the trek, mausoleum interface and finale.
- RuneLite Quest Helper pinned at [06da90f982518a093f2fe1c9cfac5547fa7053d3](https://github.com/Zoinkwiz/quest-helper/tree/06da90f982518a093f2fe1c9cfac5547fa7053d3)
  (`sinsofthefather/`, `childrenofthesun/`, `DoorPuzzleStep`, `ValveStep`).
- OSRS Wiki pages/transcripts for unrecorded branches; this checkout's cache
  for ids (`scripts/lookup-gameval.ts`).

## Validation status
Descriptive "native" below means the live/captured varbit values used by the plugin and its
focused tests; it is not a claim of full MCP acceptance. Native4 Sins of the Father is blocked
at stage 16: the crypt landing (3738,9700,1) is clipped while the canonical landing
(3738,9703,1) is walkable. Children of the Sun resumed from its earned stage-6 checkpoint and
its native4 route is ongoing. Neither quest has a full native pass. Current full native passes
across the issue are six (The Golem, Throne of Miscellania, Shades of Mort'ton, Tai Bwo Wannai
Trio, Scrambled!, Royal Trouble); no all-32 claim.

## Native stages

`SinsOfTheFather.Quest.js` uses the live myq5 varbit values: 2 start,
6 Hameln, 12 following Carl, 16 Kroy, 18 Kroy dead, 20 tables destroyed,
22 report, 24 Paterdomus, 34 meeting, 36 escort, 38 escort done, 40 boathouse,
44 graveyard, 48 mausoleum, 50 lock ready, 52 lock solved, 54 convincing, 56 convinced,
58 lab, 62 bloodveld, 64 Safalaan, 66 book, 68 book handed, 72 disguise brief,
78 disguise made, 80 Damien, 86 Damien dead, 88 Darkmeyer plan, 90 Darkmeyer,
92 Desmodus, 94 Mordan, 98 slaves, 100 Arboretum, 112 logs, 114 logs given,
116 Vertida, 120 flail, 122 Safalaan's walk, 126 ready, 130 Vanstrom,
132 dead, 138 complete. Kroy table varbits are 1 after Kroy dies and 2 after
each table is smashed (capture 10353/10354).

`ChildrenOfTheSun.Quest.js` uses vmq1 values 2 start, 4 delegation, 6 tail,
8 at the house, 10 report, 12 marking, 14 bandits arrested, 16 roof, 18 in the
cell, 20 left the cell, 22 Itzla departs, 24 complete (`vmq1_questcomplete_type`
= 2 at completion).

## Save migration

Both quests write a one-time schema marker (`quest.*.schema`). A save without
the marker is from the pre-native ladder and is mapped once before play:
Sins maps every supported old value (10→2, 20→6, 100→36, 130→54, … 300→138);
Children maps old completed 22→24. Mapping only changes the stage, so completed
saves never receive rewards again. Every native stage transition writes the
marker, so a new native stage 20/22 is never reinterpreted as old progress.

## Route coverage

| Node | Sins | Children |
| --- | --- | --- |
| Start/accept, requirements | Veliaf at Slepe; Taste of Hope + skills | Alina/Noah dialog choice |
| Dialogue branches | Wiki transcript variants by stage | 18 wiki variants + conditions |
| Carl follow | area-scoped Slepe route from NPC 9558's actual capture-1637 spawn/walk updates; captured start teleport (3754,3307); look-back pauses/view-cone and RegionManager edge-ray LOS hiding; seen/too-close and too-far reset/retry; persisted captured steps never infer from proximity; stairs require earned follow and captured Continue choice | — |
| Trek | rucksack knife, 3 short vines → long vine, vine swing, nail beasts, zombie axe, dead-tree logs, three bridge repairs, crossing, juvinates | — |
| Mausoleum | actionable per-player door overlays 38070/38071; captured interface 665 Kakurasu: row/col sums, dynamic OP1 buttons, solved grid advances 52 | — |
| Other objects | per-player barrel/boat/table/door overlays (owner objects re-synced on region load), crypt stairs landing 3738,9703→captured Kroy arrival, crypt gate 39512/39513, cracked wall, Arboretum valves/tree/shelves, hideout crate | bandit door, Varrock stairs/roof |
| Inventory | disguise set, 7 logs, ruby/sickle crafting, flail, tome reclaim | none |
| Combat | Kroy, bloodveld, Damien, Vanstrom phases: pets/darkness/orb and 0hp→200hp enrage + lightning | none |
| Finale | captured scene actors, Safalaan walk, fade out/in escape | cell actors/teleport/walk, roof recovery |
| Cameras | QuestScenes tracks for Carl, crypt/Kroy, Paterdomus, Icyene meeting, mausoleum, lab, Damien, prison, Castle Drakan, escape/hideout | delegation, eavesdrop and roof tracks |
| Completion | once; XP tome plus other rewards | once; quest point/Varlamore access |
| Saved state | schema migration, relog spawn/object recovery | schema migration, cell/roof recovery |

## Remaining differences (explicit)

- The Mort Myre trek still uses the overworld tiles rather than a separate
  instanced temple-trek region; item and object steps are implemented.
- The mausoleum puzzle uses the real interface/sums/buttons. A click cycles a
  tile blank -> marked (star) -> flagged -> blank, as cache clientscripts
  3437/3438 predict, and the server answers each click with
  `myq5_puzzle_tile_marked` (varp 2715) and `myq5_puzzle_tile_flagged` (varp
  2716) like live (rsprox captures 102, 1637, local 1000270, 1000414, 1001302).
  Only marked tiles count toward the sums (issue 6855: a tile clicked three
  times used to count as marked). The server tracks the grid in memory, so
  relogging mid-puzzle regenerates a fresh solvable grid.
- The mausoleum cutscene follows rsprox capture 1637 (ticks 3690-3757), counting from the
  solving click: sound 2419 and fade out at once, cutscene state, `fov_clamp` and Lament for the
  Hallowed at +2, a 13 x 13-chunk copy of the graveyard (from 3656,3144) with the open door 38072
  at +3, the cutscene NPCs (Safalaan 9539 at 3703,3188, Vanescula 9575 at 3705,3188), the camera
  and the player's walk to 3704,3192 at +4 (one tile a tick), fade in at +5, Safalaan through the
  doorway to 3703,3191 at +7 and Vanescula to 3705,3191 at +9, and "Well?" at +16 with the
  cutscene chatheads. Stage 54 is set as "Of course." is continued (tick 3749). After "Now, both
  of you leave" the screen fades out, the player is back on the real map at 3704,3188 two ticks
  later, and three ticks after that the screen fades in and the empty chatbox closes.
  Ours: a talk closed early (Esc) ends the scene the same way at stage 52, and at stage 52 the
  open door plays the scene again (also after a logout inside it); no capture shows either.
- Darkmeyer's rules for a human (bank, booths, the four shops, attacking the city's
  vampyres, the corpse cart) are `Access.SinsOfTheFather.js`: the newcomer talks while
  infiltrating, and undisguised before The Blood Moon Rises the one "slave pens" line
  (rsprox 1141 ticks 474-476, Leagues VI; rsprox 3052 tick 2028). The city-wall bounds of
  the cover rules and the banker who voices the newcomer talk at a booth are ours. The
  Hallowed Sepulchre/daeyalt entrances are outside this quest's mandatory route.
- Vanstrom uses the real stats, enrage, lightning, pets, darkness and orb
  mechanics; exact damage prayer interactions/animations are approximated.
- Children's tail uses captured corners joined by a real RegionManager
  collision route to the bandit door; his look-backs, what he sees and a failed
  tail are in [the quest's page](../../docs/quests/children-of-the-sun/README.md#the-tail).
  The cell walls and gate use the captured personal scenery replacements.
- Sins' camera tracks use the captured move/look coordinates and reset ticks, but
  dialogue-driven shot changes are scheduled by tick offset rather than bound
  to individual line confirmations, so a very fast/slow reader sees them at a
  slightly different line. Children's follow the lines.
- Native MCP has been attempted: Sins reached native3 stage 6 and native4 stage 16 before the
  clipped crypt landing; Children reached native3 stage 6 and native4 is ongoing. Focused tests
  exercise the real plugin/dialogue handlers but do not substitute for full native acceptance.

## Focused test

`server/tests/remaining-morytania-parity.test.cjs` (27 tests) covers start/accept,
Children marking/failure/cell scene/16-24 handoff/migration, Sins native myq5
values, Kroy table varbits, disguise conditions/Trader Sven, the full trek
item/object chain, the Kakurasu interface and native 52/54, save migration for
overlapping stages, Vanstrom enrage/lightning, all captured camera groups and
their resets/logout cancellation, per-player object isolation/packet lookup,
region-load resync, the collision-valid tail-to-door route, canonical crypt landing/Kroy route and
crypt gate, Carl follow/look-back too-close/far/retry, persisted-checkpoint vs
proximity/relog/logout cleanup, all captured Carl NPC steps walkable/connected and the first look-back wall hides the captured position, the captured Continue stairs gate, and the
132/138 finale with a single tome reward.


## Children of the Sun: issue #1830 correction

The official RSProx 1.0.5 decoder's full transcriber and `BuildArea` mapping were
checked against recording [1637](https://rsprox.net/download/1637), revision 226.1.
Compressed recording SHA-256:
`205845251c65c0674168a6de877cc19f7174d65f8c39aa756e2a8151de2787a0`.
Uncompressed recording SHA-256:
`d8bb6476c210cf18a2592c74f523175b29928d373109c102d3c46eb3e5570181`.
Raw account-bearing captures stay outside Git.

- Guard 57357/12661 starts at (3228,3430), follows 86 walk steps and finishes
  at (3259,3400). Its mapped corners and look-back coordinates replace the old
  route, whose (3240,3411) checkpoint was behind closed door 11780. That failed
  segment discarded the whole route and triggered repeated teleport recovery.
  Stalled walks now retry their queue without placement. The cache's normal
  rotation speed 32 and walk fallback handle turns; no animation definitions change.
- At tick 7968, the house actors are at (3260,3400), (3261,3398), (3263,3399),
  (3263,3401), (3261,3402). The player's final listening point is (3259,3398),
  outside the window. The plugin places the player directly at that listening point;
  the capture's preceding five-step approach is not replayed.
- Eavesdrop camera coordinates use the same mapped area. The roof-cell camera
  coordinates already matched the recording and remain unchanged. The missing
  five cutaway walls (44066) and gate (50053) are now personal overlays; the gate
  changes position three ticks later, as captured. Cutaway 44066 has real models
  and no clipping. Cleanup restores base objects and leaves shared clipping and
  map-removal state unchanged, including subsequent region reloads.
- Cutscene Tobyn 12649 has no cached Talk-to option. Closing the cell dialogue now
  restores normal interactive roof actors after one tick, preserving earned stage
  18; login does the same. Deferred closes only affect their original scene.
- The cell exit teleports directly to mapped (3203,3474,2). The old raw-instance
  source (10172,3399,2) was incorrectly used as an interim destination and could
  be saved by an immediate logout. Login recovers an already-earned stage 20+
  save at that exact legacy coordinate, without changing its stage or rewards.

Validation: both full existing parity suites pass (92 tests). New regressions use
native NPC movement for all 86 guard steps, real Player/PlayerSession/PacketSender
and cached action menus for interruption at stages 16/18/20/22, earned stage-20
logout with the actual saved location, legacy exit-position recovery, replacement actors after login, personal
scenery isolation, global clipping/removal-state preservation and region replay.
An independent native movement replay matches all 86 captured guard coordinates
and six pause-facing targets. A real Player/MovementQueue can leave the listening
point west or south, with both the route door 11780 and bandit door 50048 unchanged.
No dev/game server or live browser run was performed. These are offline checks,
not a claim of a fresh in-game quest completion or verified rendered sightlines.

## Children of the Sun: playthrough parity against capture 1637

A second pass over recording 1637 (ticks 7743-8148) against the plugin:

- **Stage 14** is set at the arrest (8076), not on the fourth mark; live keeps 12
  through the marks (8051). Unmarking or marking after the arrest does nothing.
- **Guard varbits** 9633-9644 are 3 (plain guard) at 10, 1 (Mark) from Tobyn's
  "Now get to it." at 12, 2 when marked, 0 for the four bandits and 3 for the real
  six at 14, and 0 from 16. Plain posts use cache ids 12670+3i.
- **Fades.** Every scene uses overlay 174 with controls and the minimap off: the
  delegation (7759-7763), the tail start (7800-7805), the eavesdrop (7964-7968),
  its end, the arrest (8073-8077), the escort (8085-8089), the cell (8100-8104),
  leaving it (8126-8130) and Itzla's exit (8139-8143). The transcript is held
  behind live's empty statement box until the scene is set. The prose lines of
  the arrest, escort and exit are statement boxes, not game messages, and the
  escort's box continues into "Ah, nilsal, sergeant." on the roof.
- **Delegation guard.** The bag guard walks out of the castle gate to Tobyn and
  later past Alina on the captured tiles, with the two captured camera shots.
- **Eavesdrop** starts by itself once the guard is inside (7964); the door is not
  clicked. The player is placed at (3254,3397) and walks to (3259,3398).
- **Music.** Children of the Sun (776) unlocks at 7761, Plots and Plans (774) at
  7806 and The Burning Sun (775) at 8102, each played with fades 60/60; the
  area track returns as each scene ends.
- **Speakers.** Wiki speakers named by description get live's chathead and name
  "Bandit": red hood 12663, woman 12664, tanned 12665, bearded 12666, cell 12667;
  "Guard" uses 12662.
- **Alina and Noah** are gone from the square from stage 8, so a finished
  player is not offered the start again.
- **Resume.** Talking to Tobyn or Itzla on the roof after a relog picks up where
  the stage left off: 16-18 the interrogation, 20 from Itzla's "I think we got
  what we needed there." (the Wiki's "same as above" there has no target in the
  dump), 22 Tobyn's last word.
- **Reward scroll** lists "Access to Varlamore".

Left as the Wiki has it: Itzla's "Kuaini" (live spells it "Kuani"). Not
captured: a failed tail, so the spotted/too-far rules are unchanged.
