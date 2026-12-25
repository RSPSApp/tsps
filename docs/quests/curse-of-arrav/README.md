---
quest: The Curse of Arrav
key: curse_of_arrav
status: in-progress
tested:
tester: agent
model: claude-opus-5-6
commit:
cache: osrs-243_2026-12-09
start: fresh
travel: travel_to
---

# The Curse of Arrav

From the start to the plan for the heist (varbit 11479 from 0 to 42: the Uzer Mastaba, the Trollweiss tunnels and Zemouregal's Fort), the quest follows a
complete live playthrough recorded with RSProx. The rest is as before: the sewer under Zemouregal's base, the vault's code and the fight with Arrav are
still shortened or left out (see the header of `CurseOfArrav.Quest.js`). It has not been played in a client since this change.

## Sources

- **Recording:** RSProx local capture `20261225T122747-4522a0d`, revision 243, a normal members' world, 2026-12-25, a level 120 player. "t9034" below
  is its tick. One run: what it shows once is not a rule, and what we made of it is under Findings.
- **Recording:** [rsprox.net 3168](https://rsprox.net/database), revision 232, a finished account's visit to the mastaba (messages, murals, the copy without tiles).
- **Wiki:** [The Curse of Arrav](https://oldschool.runescape.wiki/w/The_Curse_of_Arrav), [Golem guard](https://oldschool.runescape.wiki/w/Golem_guard) and
  the quest's transcript; the RuneScape 3 Wiki's [Missing My Mummy](https://runescape.wiki/w/Missing_My_Mummy) for the floor puzzle, which this one is
  (its cache names are `mom2_*`).
- **Quest Helper:** its rubble solvers (commit 06da90f, `RubbleSolverOne` to `RubbleSolverFour`) name the same pieces on the same tiles as the recording.

## Stages (varbit 11479, `coa`)

| Sent | When | Recorded |
| --- | --- | --- |
| 2 | "Yes." to Elias | t8788 |
| 4 | he says "Good luck in there. I will meet you here once you are done." | t8803 |
| 6 | into the mastaba; the first lever changes nothing | t8848 |
| 10 | the second lever (live sends 8 and 10 on one tick) | t9034 |
| 12 | the golem guard is gone, three ticks after it falls | t9176 |
| 14 | down the stairs | t9188 |
| 16 | the recipe mural is read; finding the jar changes nothing | t9327 |
| 18 | the ring of life goes into the jar | t9350 |
| 20 | Elias says "The entrance is right on the top of Trollweiss..." | t9573 |
| 22 | into the tunnels | t9810 |
| 24, 26, 28, 30 | the piece at the far end of each roadblock is cleared, whatever else is left of it | t9869, t10021, t10190, t10425 |
| 32 | up the cellar's stairs into the fort | t10434 |
| 34 | Arrav is gone, three ticks after his master calls him | t10462 |
| 36 | the tapestry is searched | t10472 |
| 38 | Elias takes the plans | t10719 |
| 40 | he has shown the last view of the base | t10735 |
| 42 | "Elias departs." | t10753 |

No save is migrated (table in [native-quest-state-a.md](../native-quest-state-a.md)). The earlier saved stages keep their meaning; 22, 24, 26, 28, 29 and 40 are
new. A saved 20 is a player who passed the tunnels when there was no rubble in them: it is still sent as 30, and nothing is left for them to mine.

## The mastaba

Code: `server/plugins/quests/coa/`, one file each, with the recorded ticks in its header.

- **Levers** (`Mastaba.CurseOfArrav.js`): the map's own locs 50203 and 50204 with their varbits 11481 and 11482: 1 once the key is turned, 2 once pulled. The key
  stays turned after "No." and over a login.
- **Imposing doors** (same file): open, let the player through and shut again in four ticks, both ways.
- **Golem guard** (`Golem.CurseOfArrav.js`): each player who has yet to beat it has their own. After three to five attacks it slams the ground: the camera
  shakes and three swings follow that go through Protect from Melee and miss a player who has stepped away.
- **Floor puzzle** (`FloorPuzzle.CurseOfArrav.js`): the stairs lead to the player's own copy of the lower floor, with a new pattern each visit. Its lever moves
  them to the copy without tiles, where the stairs lead from then on.
- **Spear traps** (`SpearTraps.CurseOfArrav.js`): [curse-of-arrav-spear-traps.md](../../curse-of-arrav-spear-traps.md).

## The tunnels and the fort

- **Tunnels** (`Tunnels.CurseOfArrav.js`): the player's own copy, with four roadblocks of rubble. Each mining takes one layer off, and a side can be mined
  once. Some pieces cannot be mined, and five bring more rubble down to the east. Lamistard's four tablets lie there to be read.
- **Fort** (`Fort.CurseOfArrav.js`): Arrav is there at 32 only. The door behind him shuts two ticks after it opens, and trying it first starts his talk.
- **Plan** (`Plan.CurseOfArrav.js`): Elias goes through the plans over five views of the base, then leaves.

Tests: `server/tests/curse-of-arrav-*.test.cjs`.

## Findings

- **open** The damage of a tile in the wrong colour is 5 to 10. The OSRS Wiki says only "moderate damage", and the recorded player never stepped on one.
- **open** How live makes a pattern is not known. Ours has one way across in one pair of colours, as both recorded patterns had.
- **open** Which colours blue and green raise, and which changes of colour hurt, come from the RuneScape 3 Wiki. The recording shows yellow and red, and agrees.
  The messages for blue and green are worded after the recorded two.
- **open** When the golem slams is a guess from one fight, which had 3, 5, 3 and 3 attacks before the four slams.
- **open** The upper floor is the shared map. On live it is the player's own copy, so there nobody meets another player.
- **open** The copy without tiles shows the map's own (dead) tile colours; live sends a pattern there too, not the
  one the player crossed (t9266).
- **open** Not recorded: a logout or a death on the puzzle floor (ours: the top of the stairs), and whether killed scarabs come back there (ours: not until the
  next visit).
- **open** How often a swing clears rubble by level and pickaxe. At 88 Mining with a dragon pickaxe 41 of 63 clearings came on the first swing and 22 on the
  second, so everyone gets that.
- **open** Whether a roadblock starts again when the player leaves halfway. Quest Helper's lists suggest it; the recording has one visit.
- **open** What the game says for mining fallen rubble (ours: the line of the pieces that cannot be mined) and without a pickaxe (ours: Mining's own).
- **open** Not recorded: the stairs back down (50509), the way out (50585), and the tunnels once they are cleared (ours: the copy without rubble until
  the quest is done, then the map itself).
- **open** What Elias says to a player who left during the plan. Ours starts it again.
- **open** Two camera turns are recorded with a duration of 0, which our protocol refuses; they are sent with 1.
- **open** The words of three of the tablets are the Wiki's; only the granite one was read in the recording.
- **open** Not built: the fort's bookcases (50506, 50507) and the Mahjarrat notes (30318), which only the Wiki describes.
