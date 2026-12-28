---
quest: The Depths of Despair
key: the_depths_of_despair
status: passed
tested: 2026-10-23
tester: agent
model:
commit:
cache: osrs-241_2026-10-20
start: checkpoint
travel:
---

# The Depths of Despair

Library book, cave crossing, Artur, Sand Snake and the Accord were played naturally to the Lord Kandur hand-in. Rewards were paid once and persisted.

## Findings

- **fixed** Stepping-stone approach was fixed to use cache-backed movement.

## Against live

Compared from the first talk to the reward with the two public recordings that play the quest, both on normal worlds,
revision 243. They agree with each other wherever both show the same thing, but for one tick in the crevice: A sends "You squeeze
through the crevice." on the tick the crawl starts (2158), B a tick before it (1001, crawl 1002). Ours follows B.

| | Recording | World | The quest |
| --- | --- | --- | --- |
| A | [`d1745173`](https://rsprox.com/recordings/d174517363d44f45a4cc72e23763a6b9/?from=1560&to=2560) | 309 | ticks 1568-2552, Agility 57 at the reward |
| B | [`8d601940`](https://rsprox.com/recordings/8d60194028b5415c94bb8c95f77d07ad/?from=270&to=1290) | 566 | ticks 272-1278, Agility 68 at the reward |

The quest is `server/plugins/quests/quests/DepthsOfDespair.Quest.js` with `server/plugins/quests/depthsofdespair/`; the book's
shelf is `server/plugins/world/ArceuusLibrary.plugin.js`; the crevice, stones and rocks are
[Agility shortcuts](../../agility-shortcuts.md). Checked by `server/tests/depths-of-despair-capture.test.cjs` and
`depths-of-despair-exits.test.cjs` (real Player, packets, plugins, cache and map).

### Varbit 6027 (varp 1671)

| Value | Comes with | A | B |
| --- | --- | --- | --- |
| 1 | Lord Hosidius's "Thank you friend...", and the start message | 1592 | 302 |
| 2 | Olivia's "He's been spending a lot of time in the Arceuus Library recently..." | 1649 | 366 |
| 3 | Galana's "Many have tried and failed..." | 1819 | 512 |
| 4 | reading the Envoy to Varlamore | 1998 | 892 |
| 6 | "You climb down into the cave.", a tick before the player is there | 2107 | 950 |
| 7 | landing in the chamber, a tick after "You climb down the rope." | 2267 | 1067 |
| 8 | the player's "Typical. Fine, I'll kill the snake. Just wait here." | 2318 | 1124 |
| 9 | the snake gone, two ticks after its death animation | 2379 | 1175 |
| 10 | the Accord out of the chest, and with it varbit 12153: Artur is home | 2391 | 1185 |
| 11 | continuing the Lord's "...Now as for that reward I promised.", then varbit 6028 | 2544 | 1274 |

### Ours, for want of a public recording

- The chance of a slip on the stones and rocks, set from 14 recorded tries (8 slips); that the stones are not slipped on going
  back east, nor the rocks in the chamber; and the ways back through the crevice, up the rope and up the sand pile, which mirror
  the ways in.
- A player who logs out in the chamber comes back by the tunnel entrance above, and a grave is made there; the snake is whole
  again for one who left it alive.
- A line or option continued after the player was moved, teleports, dies or leaves goes no further. A bank, another window, a
  creation menu or a prompt opened over a talk ends it, and stays open; so does a prompt answered at once, and any other chatbox. The
  Lord's last question does not come if a window or a prompt was opened over the reward scroll, or a forced move had the player.
- Nothing stops a player who goes past Artur without a word: both recordings speak to him first. The snake killed then does not
  count, the chest stays shut, and there is a snake again once he has asked for it. The tunnel, like the caves, is shut before the
  Envoy is read.
- A boost to 18 Agility that runs out in the wait before the crevice, the stones or the rocks are crossed stops the player there.
  Not at a logout: the shared runner lands every crossing then, so one in the tick between the boost's end and the check still gets
  the player across.
- A forced move by something else ends a crossing in its wait, and lands as its own. The same, a teleport or a move onto the same tile
  ends a climb (caves, tunnel, rope) and the search of the chest while they wait their tick.
- Two clicks on a bookshelf in one tick are one search.
- The value of 6027 does not step back when the player leaves the caves.

From the Wiki alone: the refusals ("You have no reason to go in there.", the chest's two, the Envoy's two), the lost memoir page, the
talks with Jarvis and Elena, all talks repeated or after the quest, and pages 3 to 10 of the book, from its pictures. Those lines have
the default chat head.

## Runs

### 2026-10-23 · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q019); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** checkpoint: fresh stage 0, saved checkpoint continued after later restarts.
- **Result:** durable stage 9; varbit 6027 = 11, varbit 6028 = 1; QP 1->2, Agility +1,500 XP, coins +4,000, lunch book.
- **Checked:** repeat dialogue (Lord Kandur), relog, logout/offline.
- **Not checked:** Alternate branches, recovery and overlay unchecked; Invulnerability/HP1 aids after real crab hits.
- **PRs:** [#1109](https://github.com/RSPSApp/tsps/pull/1109).
