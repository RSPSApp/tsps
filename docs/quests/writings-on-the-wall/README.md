---
quest: The Writing's on the Wall
key: writings_on_the_wall
status: in-progress
tested:
tester: agent
model: claude-opus-5-6
commit:
cache: osrs-243_2026-12-09
start: fresh
travel: not run
---

# The Writing's on the Wall

The whole quest, from Betty at Land's End to the reward and Hudson's amulet afterwards. The stages, clue varbits, scenes,
tiles, animations, sounds and timing follow a complete live playthrough. What that run did not choose or show comes from the
OSRS Wiki, or is ours and listed under [Findings](#findings).
`server/tests/writings-on-the-wall.test.cjs` plays it from start to finish; `server/tests/writings-on-the-wall-capture.test.cjs`
plays the scenes with everybody really walking; `server/tests/writings-on-the-wall-world.test.cjs` covers what depends on other
plugins (the areas and the two doors).

## Sources

1. **Live playthrough**: a local RSProx recording, `20261225T122747-4522a0d`, revision 243, a normal members' world. Quest ticks
   4060-5738, start to scroll. The recording itself is not in the repository; ticks below are its.
2. **Two public recordings** of the quest, revision 243, normal members' worlds: rsprox.com [7fa7beef](https://rsprox.com/recordings/7fa7beef7011493b8ac33c8112cbc548/?from=169&to=2404#t169)
   (2026-12-12, world 566) and [b73fd3aa](https://rsprox.com/recordings/b73fd3aa9f5b4b2ab651265d3e052e01/?from=189&to=2147#t189) (2026-12-14, world 513). Used for the way past the guards and
   the report to Hudson at Edwards' house.
3. **OSRS Wiki**, raw wikitext (`?action=raw`, fetched 2026-12-25), sha256 of the bytes used:

| Page | sha256 |
| --- | --- |
| [The Writing's on the Wall](https://oldschool.runescape.wiki/w/The_Writing%27s_on_the_Wall) | `c9bab5fbd0b4ee146dce68a7e76dc189e906360d9d1be66ba8d34def5742b424` |
| [Transcript:The Writing's on the Wall](https://oldschool.runescape.wiki/w/Transcript:The_Writing%27s_on_the_Wall) | `cea68966a405b3a2195257a32ad1db237c880a827d824b0136a2602dabbf96aa` |

## Stages

Varbit `wotw` (16800, bits 0-8 of varp `wotw_primary` 6242). Every value is recorded, and the cache keys NPCs and loc options on them.

| Value | Set when | Tick |
| --- | --- | --- |
| 2 | Betty's answer to "Of course." comes up; the quest starts | 4060 |
| 4 | Hudson says "then fine" | 4072 |
| 6 | the first Land's End clue is found | 4080 |
| 8 | the scene after the report to Hudson starts | 4291 |
| 10 | that scene ends; Betty waits to be spoken to | 4307 |
| 12 | she says where to meet her | 4318 |
| 14 | the talk outside her uncle's house; the window can be climbed | 4495 |
| 16 | the player follows her down the ladder | 4545 |
| 18 | "Yes... Do it."; the basement can be searched | 4563 |
| 20 | everything there is reported to Betty | 4763 |
| 22 | at Port Piscarilius; Hudson waits to be spoken to | 4770 |
| 24 | in the cell; Betty waits to be spoken to | 4783 |
| 26 | that talk ends; the plank can be removed | 4801 |
| 28 | out through the gap | 4810 |
| 30 | the menu of Jensen's body opens | 4851 |
| 32 | every clue in her house is found; Betty is gone from the cell | 4893 |
| 34 | the message on the cell wall is read | 4918 |
| 36 | the war tent scene ends | 5273 |
| 38 | the menu of Edwards' body opens | 5287 |
| 40 | everything there is reported to Hudson | 5389 |
| 42 | down the trapdoor | 5609 |
| 44 | the hideout scene ends; Hudson waits outside | 5711 |
| 46 | he departs | 5731 |
| 48 | complete | 5738 |

A save from before these stages is moved onto them at its next login, once (`writings-on-the-wall:stage-v2`). A logout at 46 goes
back to 44, so Hudson can be spoken to again.

## Clues

Each varbit is sent as its line or box comes up. The varbit that completes a crime scene also brings "You feel like you've probably
uncovered everything you can here." and the scene's `notify` varbit. Only Jensen's house also moves the stage; the other three wait for
the report.

| Crime scene | Clue varbits (highest level) | Notify |
| --- | --- | --- |
| Land's End | letter 16801 (1 taken, 2 read), hands 16802, wall 16803 (1 his eyes, 2 read), news 16804 (1 found, 2 read), knife 16805, Lan 16806, Betty's family 16807, her alibi 16808, Hugor 16809 | 16904, t4251 |
| Hosidius | head 16812 (1 missing, 2 found, 3 its letter read), certificate 16813 (1 found, 2 read, 3 Betty asked about the Lodge), drink 16814, shelves 16815, uncle's job 16816, his drinking 16817, Joyce 16818, the monk 16819 | 16905, t4742 |
| Jensen's house | head 16820, feet 16821, blood on the drawers 16822, torso 16823, dagger 16824, wardrobe 16825, bed 16826 | 16906, t4893 |
| Edwards' house | wall 16827 (1 his eyes, 2 read), shelves 16828, eyes 16829, Hudson on the victim 16830, Kyle 16831, hands 16832 | 16907, t5374 |

All of a scene's clues are needed: in all four, the message came with the last of its varbits to reach its level. One run cannot rule out
that live asks for fewer.

`wotw_found_window` is 16811 (t4505) and `wotw_plank_removed` 16834 (t4806).

## Scenes

All play in a private area on the real tiles, with the recorded cameras, casts and sounds. A line that closes ends the scene, and it can be played again.
Clicks, food, prayers and the run orb do nothing meanwhile (`holdSceneClicks`).

| Scene | Ticks | Notes |
| --- | --- | --- |
| Hudson and Betty at Land's End | 4289-4311 | The newspaper and the knife are taken; the letter is kept |
| The front door of the uncle's house | 4510-4549 | Betty comes in, goes down the ladder and cries out; the player runs after her |
| The war tent | 5230-5277 | Starts on 1496,3635; ends with the walk up to Edwards' house |
| The hideout | 5630-5715 | Starts when the message on the wall is closed, but not by a teleport, a death or another interface |

Four moves are told in a message box over a black screen, without a scene: to Port Piscarilius (4767-4772), to the cell (4780-4784), back to the cell
when a guard sees the player (4909-4913), and Hudson's leaving (5728-5733). The player moves three ticks after the fade starts. The reward follows once Hudson's box is gone, however it was closed.

Locs before a scene's camera are hidden from its owner, as live does: the uncle's bookcase, window and wall, and the hideout's west and north walls.

## Doors

Elementary (897) is the music of each crime scene while it is investigated: Land's End at stages 4-6, from the end of Hudson's leave; the
uncle's house at 16-20; upstairs at Captain Jensen's at 28-32; Edwards' house at 36-40; the hideout at 42 (rsprox 243/923220 and 243/923503).
How far it reaches past the tiles those players walked is ours.

The front door (50800, 1785,3520) opens on `wotw_hosidius_door_open` (50802) with sound 62, lets the player through and shuts two ticks later (4629-4632).
The back door (50801, 1788,3527) is taken to work the same; it is not recorded. Both are in Doors.plugin.js `PASS_THROUGH_GATES`.
Held open for the scene, the doorway is left without the blocking leaf (38848) it has while a player is carried through, or Betty could not come in.

## Cache facts

- Quest row 219 (`quest_writingsonthewall`): members, Intermediate, Short, Agility 22 and Thieving 20, 2,500 XP in each, completion value 48.
- The newspaper (interface 988) has no text of its own: the server fills 988:6 and 988:8. The other letters and wall messages are drawn by the cache.
- The cache blanks loc options outside `wotw` ranges, which the client applies and the server's loc definitions don't decode: basement body and bookcase 17-19,
  compost bin 17-41, cell wall 25-35, Jensen's body, wardrobe and bed 27-33, drawers 27-47. A stage change that moves a step must stay inside them.

## Recorded differences

The second answer in the report to Hudson at Edwards' house:

- **The option.** "There are a few potential things of note, but nothing obvious." in the live playthrough (2026-12-25, tick 5379), "I've found a few..." in
  the two older recordings ([7fa7beef](https://rsprox.com/recordings/7fa7beef7011493b8ac33c8112cbc548/?from=2033&to=2103#t2033) tick 2033, [b73fd3aa](https://rsprox.com/recordings/b73fd3aa9f5b4b2ab651265d3e052e01/?from=1842&to=1878#t1842) tick 1842). The newest is used.
- **The spoken line.** Only 7fa7beef chose it (tick 2040): "I've found a few potential things of note, but nothing obvious." The Wiki goes on with
  "that could lead us to the killer"; the recording is followed.
- **Hudson's reply.** He stops at "We need to work out where the killer is." (7fa7beef, tick 2044). The Wiki goes on with "If we can't, then I needn't remind
  you that you're still the prime suspect."; the recording is followed.
- The quest moves to 40 with this answer too (7fa7beef, tick 2103).

## Findings

Not recorded, from the Wiki:

- "Not yet I don't think." to Betty in the basement.
- "Was your uncle a big drinker?" is offered once his arms are inspected, and the Keystone Lodge question once the certificate is found.
- Betty's repeated lines, the soldiers' and Hudson's talks after the quest, and the second amulet for 1,500 coins.

Not recorded, ours:

- **open** The scene from the back door: its camera, zoom and tiles are matched by eye to quest footage.
- **open** How far Jensen's guards see. The recorded player was caught on guard one's own tile; the three tiles in front of each guard are a guess.
- **open** "It was you!" and "Just as I suspected!" in the hideout go on from "Of course it was me."
- **open** The war tent scene also starts on 1496,3636, and for a player who runs across the tile.
- **open** Breiman's line has "her" for a female player; "him" is recorded.
- **open** An unread letter, cutting, head or certificate that is lost can be found again where it was, but not while a copy lies on the floor.
- **open** With a full pack, the searches that give an item say "You don't have enough inventory space." and give nothing.
- **open** A death in a scene, or in one of the four moves, ends it at the stage reached.
- **open** The wording of the quest journal.
- **open** Talks the Wiki marks incomplete are not invented: those NPCs say nothing.
- **open** Nobody has looked at the scenes' cameras, hidden walls and animations in the game client since they changed.
- **open** A playthrough with normal travel between the places is still to be done (see Runs).

## Runs

2026-12-14: played to completion by a person in the web client, against quest footage, before the changes that follow the recording.

2026-12-25: played from a new account to completion by an agent on a running server (agent MCP, no client), with every talk, search, scene, door and ladder
used normally and `::tele` between places. Agility 22 and Thieving 20 were given at the start. The stages came in the order above, one of Jensen's guards caught the
player once, and the run ended with 2,500 XP in each skill, the amulet, and a second one bought from Hudson. It was resumed twice on the same account after the test
script stopped. Because of `::tele`, it does not count as a full playthrough. It was also before the last fixes: in the door scene Betty was kept out by the door and
the scene went on without her coming in. The scenes have been played since only by the tests.
