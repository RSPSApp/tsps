# Land of the Goblins / The Path of Glouphrie parity

Implemented by `server/plugins/quests/quests/LandOfTheGoblins.Quest.js` and
`server/plugins/quests/quests/PathOfGlouphrie.Quest.js`.

## Sources

- OSRS Wiki: <https://oldschool.runescape.wiki/w/Land_of_the_Goblins>,
  <https://oldschool.runescape.wiki/w/The_Path_of_Glouphrie> and their transcripts.
- RuneLite Quest Helper, pinned [06da90f982518a093f2fe1c9cfac5547fa7053d3](https://github.com/Zoinkwiz/quest-helper/tree/06da90f982518a093f2fe1c9cfac5547fa7053d3):
  `helpers/quests/landofthegoblins/LandOfTheGoblins.java`,
  `helpers/quests/thepathofglouphrie/` (sections, monolith and Yewnock solvers).
- RSProx OSRS 226.1 recording https://rsprox.net/download/1694: captured stage varbits
  13599 and 15288, dialogue, menus and completion scroll. This cache's varbits 13599/15288
  and stage values agree with the capture.

## Validation status
Descriptive "native" below means the plugin path is implemented and focused-tested, not that a
full MCP route passed. Land of the Goblins native4 is blocked at stage 2: Dorgesh-Kaan doors
6919/6920 still swap leaves while leaving the doorway clipped, so mandatory city entry is not
passable. The Path of Glouphrie stopped at native3 stage 14 and its native4 route is ongoing.
Neither quest has a full native pass. Current full native passes across the issue are six
(The Golem, Throne of Miscellania, Shades of Mort'ton, Tai Bwo Wannai Trio, Scrambled!, Royal
Trouble); no all-32 claim.

## Route coverage

### Land of the Goblins (varbit 13599)

| Stage | Route node | Implementation |
| --- | --- | --- |
| 0 -> 2 | Grubfoot outside the Dorgesh-Kaan mine, accept | start hook checks Another Slice of H.A.M., Fishing Contest, 38 Agility / 40 Fishing / 45 Thieving / 48 Herblore |
| 2 -> 4 | Follow Grubfoot, talk to Zanik or Oldak in Oldak's lab, ask "What was this new dream?" | Grubfoot following flag, Zanik and Oldak transcript selector, stage 4 on the resume after the question (rsprox 1694 tick 439) |
| 4 -> 6 | Grubfoot's dream cutscene | captured camera/fade/minimap track, action `zSUlVq`/`YUdQ2P`, stage 6 at `YUdQ2P` (tick 509), then "So... What's Yu'biusk?" opens by itself 7 ticks later (tick 516) |
| 6 -> 8 | Grubfoot leaves | action `5Ck1fo` (tick 552): Grubfoot is gone and Oldak's "are you ready to leave?" follows |
| 8 -> 10 | Zanik's or Oldak's "I'm ready.": Oldak's spheres take the pair to the Goblin Cave, stage 10 on arrival | action `8mebE2`, the sphere break captured in rsprox 1694 |
| 10 -> 12 | Enter the real Goblin Cave (loc 2) and have the cave guards turn the human away | cave entrance, cave guards, Zanik-enters action `gge_be` |
| 12 -> 14 -> 16 | Makeover Mage and pharmakos berry recipe | mage line events |
| 16 -> 18 | Mix pharmakos berries into an unfinished toadflax potion (3 doses, rsprox 1694 ticks 736-738), then select and confirm the goblin (all equipment removed) | native interface 739, type varbit 13615, player appearance transform + varbit 13612, one graphic for each type (types 1, 5 and 6 inferred) |
| 18 -> 20 | Guard accepts the goblin name | `Yes, me ...` choice |
| 20 -> 22 | Enter the Goblin Temple | guard acceptance or staircase loc 43261 (2581,9852): walk to 2581,9851, fade, arrive at 3744,4305 (rsprox 1694 ticks 983-988, 1663-1672); humans get the guard's "Go away, human!" (tick 1654); stage 22 on entering the temple zone |
| 22 -> 24 -> 26 | Search sphere crate, talk to Zanik, free her | crate object, cell transcript, `Z18uaI`/`EPc9qL` |
| 26 -> 28 -> 30 -> 32 -> 34 | Bighead: Zanik's location, faith test (True/False/False), crypt lore, six keys | Bighead transcript selector, action `jarIa4`, crypt line |
| 34 -> 36 -> 38 | Six keys unlock the crypt; enter and summon Snothead | six keys in the inventory at the north door 43088: ten ticks to unlock (stage 36), "Enter the Crypt?", then under the door to 3742,4382 (stage 38); rsprox 1694 ticks 1868-1910. After that, and after the quest, it opens with no question (1702 ticks 4753-4780). Varbit 13608 `lotg_in_crypt` is 1 in the crypt and 0 on leaving it (1694 ticks 1909 and 2246, 1702 ticks 4779 and 5645) |
| 38 -> 40 -> 42 -> 44 -> 46 -> 48 | Defeat each high priest and ask the predecessor's name / Yu'biusk | grave objects, owned NPC fights, ghost lines |
| 48 -> 50 | Return to Oldak and Zanik; meet at the fungus ring | Oldak line, ring Oldak/Zanik spawns |
| 50 -> 52 | Adjust the 9-4-1 relay | object opens native interface 738, Add/Subtract widgets 21-26, Confirm 38, varbits 13603-13605, arrival action `UszKmx` |
| 52 -> 54 -> 56 | Open the strange box; Zanik is taken; complete | Yu'biusk and box camera tracks, `Eh5lL0`, portal `oeHSHw`, `dfkFWY` |

Checks: dyeing/bleaching mail with Aggie, whitefish, black mushroom dye, six enclave
guard `Pass` checks, six priest pickpockets, all crypt fights, one-time sphere crate and
relog restoration are implemented and covered by the focused test.

### The Path of Glouphrie (varbit 15288)

| Stage | Route node | Implementation |
| --- | --- | --- |
| 0 -> 2 | Start with King Bolren | start hook: Eyes of Glouphrie, Waterfall, Tree Gnome Village, 60 Strength / 56 Slayer / 56 Thieving / 47 Ranged / 45 Agility |
| 2 -> 4 -> 6 | Bolren's offer, Golrie's device, storeroom | each stage comes with its recorded line of the talk |
| 6 -> 8 -> 10 -> 12 | Tunnel, monolith pushes | tunnel object, owned monolith NPCs with Push/Reset |
| 12 -> 14 | Unlock the strongroom gate, read the diary | gate key/pass, three private scenes with the option to read the next chapter on return |
| 14 -> 16 | Sing the crystal chime, machine ready | bowl objects, seed/chime, three diary chapters |
| 16 -> 18 -> 20 | Solve Yewnock's machine, reveal and kill Dumpling | machine 848 and exchanger 849 with the disc side panel 852, as recorded (rsprox 243/970523), private village scene with Dumpling changing at the machine's signal, owned creature |
| 20 -> 22 -> 24 | Bolren, then Gianne jnr. | Gianne gives the coordinates at stage 24 (varbit 15288 = 26). The player's client then shows the single world spawn (12505) as Longramble (12466). |
| 24 -> 26 -> 28 | Meet Longramble and hear him out | Dialogue advances the quest to stage 28. Trading tangled toad's legs for mint cake is optional. |
| 26 -> 30 -> 32 -> 34 -> 36 | Spirit tree conversations | one talk with the dying tree, each stage with its line; the chime works after it |
| 36 -> 38 | Use the crystal chime on Incomitatus | `QJ5K9p`, capture camera track, tree object swap |
| 38 -> 40 -> 42 | Thank the tree, enter the Poison Waste sewer | tree object, sewer entrance |
| 42 -> 44 -> 46 | Sewer ladders, metal gate, Warped Depths, defeat three terrorbirds | real 49700/49701 ladders, pass-through gate 49889, owned terrorbirds, heavy door install |
| 46 -> 48 -> 50 | Rescue after the last terrorbird, Hazelmere, complete | the heavy door replays an interrupted rescue. Hazelmere resumes at home. The lamps ask before granting XP |

Checks: monolith pushes/reset, chests and lost discs, disc conversion, strongroom gate,
owned NPC recovery on relog and missing/unspent lamp recovery from Hazelmere are implemented.
Used lamps are marked redeemed and cannot be reclaimed for duplicate XP. The
focused test drives the mandatory stage route, puzzle gates, sewer/bird/final
cutscene order, camera/fade packets, logout interruption, relog restoration and
completion/reward-once.

The NPC talks, tree talks, bowl, lamps, gate box and reset question go through `pathofglouphrie/Talk.PathOfGlouphrie.js`: one ends when its player is taken
out of it or another box or window opens over it, and can then be had again. `path-of-glouphrie-exits.test.cjs` checks interruptions and replacement windows.

## Shared world objects

Loc 6311 ("Black mushrooms") is shared by Land of the Goblins, The Golem and normal world
picking. LOTG claims it only while its quest is active and the object is inside the Goblin
Cave (2560-2630, 9780-9870); every other placement is left unhandled so The Golem's handler
(registered later, per `Quests.plugin.js`) or ordinary picking can run. A regression loads
both quest plugins and dispatches the Uzer and Goblin Cave placements in real handler order.

## Save migration

On login, pre-capture odd/linear stages are migrated once and stamped with a version:
LOTG `10,15,20,25,27,30,32,35,40,49,50,51,52,55,60` map onto the captured stages, and
LOTG version 3 moves a save at stage 4 or 6 whose Grubfoot has left to stage 8;
POG `1..12` map onto the captured even stages. Migration only changes the stage varbit,
never calls completion, so quest points, XP and lamps are not replayed. Tests cover both
migrations, including completed old saves.

## Known approximations / gaps

- The Goblin Cave is mapped and walked (loc 2 at 2622,3392, chamber around 2617,9797,
  guards at 2580,9852). The temple staircase is loc 43261 at 2581,9852 (the earlier check
  looked at 2581,9853), and both it and guard acceptance use the captured walk, fade and arrival.
- Dorgesh-Kaan doors 6919/6920 are a current shared blocker: after the self-opening door fix
  the leaves rotate but both doorway tiles remain clipped, so native4 cannot walk into the
  city. This is not recorded as a Land of the Goblins pass.
- Goblin form uses the supported player appearance transform and native interface 739
  (six unarmoured goblin types), with relog restoration and removal on completion and as a high priest rises (rsprox 1694 tick 1923).
  Sunlight/combat reversal is not simulated; `[goblin name]` is a name bit.
- The storeroom is not instanced: the tree and monoliths are player-specific; the
  singing bowl's Inspect/Sing-crystal forms follow each player's varbit 15289.
- Yewnock's machine (848) and exchanger (849) open with the player's discs beside them (852), as in rsprox 243/970523 and
  226/01694 (`pathofglouphrie/Machine.PathOfGlouphrie.js`). Ours: which discs the machine may ask for, "Nothing happens."
  for a wrong set, and that closing the panel gives the discs back. Chest discs are a fixed set.
- The Poison Waste sewer uses its real entrance and five ladders; warped creatures take
  no damage without the crystal chime in the inventory (Wiki), and the final action arrives at
  Hazelmere's house. The creatures living in the sewer are ordinary spawns (docs/slayer.md,
  "Warped creatures").
- Recorded camera/fade/minimap tracks play for the captured cutscenes; walk-in follower
  movement and non-captured actor animations remain transcript/stage driven.
