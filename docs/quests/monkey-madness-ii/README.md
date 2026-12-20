---
quest: Monkey Madness II
key: monkey_madness_ii
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Monkey Madness II

Deferred on 2026-10-23 as long/complex; no native playthrough recorded.

## Findings

### Glough (Chapter V), from live recordings (2026-12-10)

Five relived fights at Zooknock's brazier were recorded with rsprox (about 330 of his attacks,
51 spells). `scripts/rsprox-glough-attacks.cjs`, `rsprox-glough-pushpull.cjs` and
`rsprox-glough-timeline.cjs` read a transcript; `scripts/rsprox-excerpt.mjs` makes a name-free
excerpt of one. What they show, and the fight now follows:

| | Room one | Room two | Room three (he stands still) |
|---|---|---|---|
| Beside the player | melee | melee 1 : stamp 2 | melee 1 : stamp 2 : spell 1 |
| Further away | walks in | stamp | stamp 1 : spell 2 |
| Ticks between attacks | 6 | 6 | 5, 9 after a spell |

- **Melee** (4666): the hit lands a tick after the swing, with a splash on the player (95), the
  player knocked down (7210) and the camera shaking. Highest unprotected: 59 (Wiki/cache max 61).
- **Stamp** (7183): a splash on his tile, then rocks falling (60) tile by tile along the line to the
  player, 6 client cycles apart; the hit lands 2 ticks after the stamp. Highest: 43 unprotected,
  22 through Protect from Missiles.
- **Spell** (7176): the player is lifted (7208) and held for 5 ticks (busy varbit, screen glow);
  on tick 2 they are thrown away from him or pulled in, on tick 3 they get up (785), and the hit
  lands on tick 5. Highest: 39 unprotected.
  - It **pulls** the player up to 4 tiles closer (lined up with him first when that reaches him;
    beside him they don't move), unless **most of the last 7 hits he took were melee** (misses
    count), when it **throws** them straight away from him: to 6 tiles from him from 1 or 2 tiles
    away, 5 tiles further from 9 or 10 away. That rule fits all 51 spells, and was predicted before
    the last recording confirmed it.
- The right protection prayer halves every attack in every room.
- He stands at (2099, 5675) in room one and (2076, 5648) in room three.

Not recorded: a throw from 3 to 8 tiles away (taken as landing 6 tiles from him); whether
the Wiki's "66" is a real maximum (no recorded attack came near it); his retreat cutscene
between rooms (he transforms and teleports on live; here he walks).

#### Which source each value follows

- **From the Wiki** (the Glough infobox): 575 Hitpoints, melee max 61 (also the cache's), 6 ticks
  between attacks in rooms one and two. The magic reach of 11 is the plugin's (its header credits
  the Wiki); the infobox does not list it, and it was not re-checked here.
- **From the recordings, where the Wiki gives no figure or rule:** the attack choice per room, the stamp's
  rockfall timing, the spell's hold and push/pull rule, the stamp and spell maximum of 44, and his
  standing tiles.
- **From the recordings, against the Wiki** (OSRS Wiki, [Monkey Madness II](https://oldschool.runescape.wiki/w/Monkey_Madness_II),
  Chapter V; [Glough](https://oldschool.runescape.wiki/w/Glough) infobox; read 2026-12-20):

  | Here | The Wiki |
  |---|---|
  | Stamp through Protect from Missiles: max 22 (half of 44) | Phase 2: "reduced to a max hit of 21 with Protect from Missiles" |
  | Beside the player he casts the spell 1 attack in 4, damaged or not | Phase 3 Strategy #1: "Glough will only teleport you after he is damaged, or if the player is not directly adjacent to him." |
  | The pull moves the player at most 4 tiles; from further out they stay out of his melee reach | Phase 3 Strategy #1: "Glough's magic attack drags the player within distance of his melee attack" |
  | Room three: 5 ticks between attacks, 9 after a spell | Glough infobox: `attack speed = 6` |
  | Melee max 61, spell max 44; nothing hits 66 | Phase 3 Strategy #1: "Glough's melee attack can send you flying backwards and dealing up to 66 damage." (the Quick guide, Chapter IV: "Glough can hit 66 with his melee attack") |

**The recordings behind these values are the PR author's own and are not in the public
archive.** The project's rsprox index (revisions 223-243) has no recording of this fight: no
recording names Glough's demon NPC, and the two that have Zooknock (243/923545, 243/930086) have
no Glough. The author gave no recording ids, dates or world type; the only part a reviewer can
read is one excerpt in the PR (#7675), revision 243.1, name-free, of a throw and then a pull
in room three (condensed here; the full excerpt is in the PR body):

```
[434] player human_levitate (7208), delay 15; Glough (7102) giant_basic_spell_loop (7176), delay 15
[436] player moved (2076, 5651) -> (2076, 5655): exactmove delay2=24 (4 tiles), human_blown (368)
[437] player human_blown_end_getup (785)
[438] Glough sequence -1
[439] player hit 0
[453] player 7208, delay 15; Glough 7176, delay 15
[455] player moved (2076, 5651) -> (2076, 5650): exactmove delay2=6 (1 tile), 368
[456] player 785
[457] Glough sequence -1
[458] player hit 0
```

That excerpt matches the code tick for tick (lift T, move T+2, get up T+3, reset T+4, hit T+5).
The rest (the frequencies, the 7-hit rule, the 22, the 5/9-tick speed) rests on recordings the
project cannot read. The source rule
(`server/docs/agents/sources.md`) lets a recording beat the
Wiki only when it is of the same content on a normal world with no later Wiki-listed update. These
are rematches at Zooknock's brazier, not the quest fight, and their world type is not stated, so
until the recordings are added to the captures set these five values are the author's report,
not a checked recording.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) deferred (q076); PRs: [#1143](https://github.com/RSPSApp/tsps/pull/1143).
