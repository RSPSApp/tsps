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

The first third, from Elias at the Uzer Oasis through the Uzer Mastaba and back to him (varbit 11479 from 0 to 20), follows a complete live playthrough
recorded with RSProx. The rest is as before: Trollweiss' tunnels, the sewer under Zemouregal's base, the vault's code and the fight with Arrav are
still shortened or left out (see the header of `CurseOfArrav.Quest.js`). It has not been played in a client since this change.

## Sources

- **Recording:** RSProx local capture `20261225T122747-4522a0d`, revision 243, a normal members' world, 2026-12-25, a level 120 player. "t9034" below
  is its tick. One run: what it shows once is not a rule, and what we made of it is under Findings.
- **Recording:** [rsprox.net 3168](https://rsprox.net/database), revision 232, a finished account's visit to the mastaba (messages, murals, the copy without tiles).
- **Wiki:** [The Curse of Arrav](https://oldschool.runescape.wiki/w/The_Curse_of_Arrav), [Golem guard](https://oldschool.runescape.wiki/w/Golem_guard) and
  the quest's transcript; the RuneScape 3 Wiki's [Missing My Mummy](https://runescape.wiki/w/Missing_My_Mummy) for the floor puzzle, which this one is
  (its cache names are `mom2_*`).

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

The saved stages are unchanged (table in [native-quest-state-a.md](../native-quest-state-a.md)), and no save is migrated.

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
