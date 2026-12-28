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

The whole quest (varbit 11479 from 0 to 60) follows a complete live playthrough recorded with RSProx: the Uzer Mastaba, the Trollweiss tunnels, Zemouregal's
Fort, his base with its vault, the fight with Arrav and the way out. What the recording leaves open is under Findings. It has not been played in a client
since this change.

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
| 44 | "Ready when you are." to Elias outside the base | t10812 |
| 46 | the base's inner door is opened with the key | t10884 |
| 48 | out of the sewer on the vault's side | t10995 |
| 50 | the code key is found | t11023 |
| 52 | the vault's doors unlatch; crossing the fire traps changes nothing | t11092 |
| 54 | Zemouregal's last line at the pedestal | t11157 |
| 56 | Arrav is beaten, two ticks after he falls | t11766 |
| 58 | Elias teleports the player out | t11811 |
| 60 | the reward | t11838 |

No save is migrated (table in [native-quest-state-a.md](../native-quest-state-a.md)). Every earlier saved stage keeps its meaning; 22, 24, 26, 28, 29, 40, 47, 53
and 54 are new, and having crossed the sewer is an attribute of its own.

- A saved 20 is a player who passed the tunnels when there was no rubble in them: it is still sent as 30, and nothing is left for them to mine.
- A saved 52 is a player who took the heart when there was no fight: only Elias' rescue is left, from the pedestal or the vault's doors.
- A finished player still gets everywhere they could, but needs what everyone needs there now: insulated boots in the sewer, and a mithril grapple and a
  crossbow to the vault's far side. The way back needs nothing.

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

## The base and the vault

- **Sewer and storage room** (`Base.CurseOfArrav.js`): 26 generators shock whoever comes near without insulated boots back to the kitchen. The chest is
  picked, with a chance to fail unless the player carries a lockpick (Wiki).
- **Code panel** (`VaultPanel.CurseOfArrav.js`): each player's code key has four letters, which the panel's own table and strips turn into the code. The
  recorded key EHBI gives the recorded 6309.
- **Fire traps** (`Vault.CurseOfArrav.js`): crossed with a mithril grapple and a crossbow.
- **Pedestal and rescue** (`Heart.CurseOfArrav.js`): Zemouregal's scene and Elias' rescue, each in the player's own copy of the vault.
- **Arrav** (`Fight.CurseOfArrav.js`): melee every five ticks, with a flying axe after one to four swings. Armoured zombies rise once he is below 480
  hitpoints, two at a time from 240, and leave venom where they walk. Whoever leaves or dies fights him again from the vault's doors, without the scene;
  dying as he falls counts as beating him (Wiki).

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
- **open** The four bookcases below the fort (50506, 50507) and the text of both Mahjarrat notes (30318, 30319) are the Wiki's; no recording has
  them. What a bookcase says is ours, after the east table's lines in the transcript.
- **open** What a wrong code does. Elias warns of an alarm after more than two, but no source shows it. Ours stays up until Back is pressed.
- **open** The Wiki's one example of a code (DAFE is 9449) does not agree with the panel's table and Quest Helper (4994). The table is used.
- **open** How the decoder strips move on the panel comes from the RuneScape 3 Wiki, and dragging them is not supported.
- **open** The chance to pick the chest without a lockpick (ours 1 in 2, from one failure and one success; the Wiki says only that a lockpick is there "to
  avoid small lockpick fails", so ours never fails with one) and for a generator to fire (ours 3 in 4, from 61 of 79), and the
  shock's damage, which was 13 and 12.
- **open** Walking into the fire traps or the detection spells does nothing. The Wiki gives about 14 damage and waking up far away.
- **open** Whether the grapple can break, and what the way back over the traps needs (ours: never, and nothing).
- **open** Everything about Arrav comes from one fight, with a crossbow and Protect from Melee. The axe hit twice (20 and 23): its roll of 1 to 26, and the same
  roll on him when it is caught, are ours. So is the first swing three ticks after he sets off, which was seen once.
- **open** How venom grows on a player who stands in it (recorded 3, 3, 4, 4; the Wiki has up to 20), and whether there is a limit to living zombies (ours: none).
- **open** The grave and a logout in the vault are in the kitchen. The Wiki says only "in the caves past the zombies".
- **open** Arrav's health bar appears two ticks earlier than recorded.
