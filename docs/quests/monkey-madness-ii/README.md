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
the Quick guide's "66" knockback is a real maximum (no recorded attack came near it, and the
knockback is the spell); his retreat cutscene between rooms (he transforms and teleports
on live; here he walks).

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) deferred (q076); PRs: [#1143](https://github.com/RSPSApp/tsps/pull/1143).
