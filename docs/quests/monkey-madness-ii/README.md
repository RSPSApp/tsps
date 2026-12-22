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

### Glough (Chapter V)

Glough attacks every six ticks. Melee (4666) lands one tick after the swing, with a splash
and knockdown. His stamp (7183) sends rocks along the line to the player and lands after two
ticks. His spell (7176) holds the player for five ticks, moves them on tick two and hits on
tick five. He keeps his target through the move.

| Room | Adjacent | At range |
|---|---|---|
| One | Melee | Walks into reach |
| Two | Melee or stamp, weighted 1 to 2 | Stamp |
| Three (stationary) | Melee or stamp, weighted 1 to 2. After taking damage he can also cast, with weights 1 to 2 to 1. | Stamp or spell, weighted 1 to 2 |

#### Which source each value follows

The [Glough infobox](https://oldschool.runescape.wiki/w/Glough_(monster)) gives 575 Hitpoints,
a normal melee maximum of 61 and a six-tick attack interval. The
[Monkey Madness II guide, Chapter V](https://oldschool.runescape.wiki/w/Monkey_Madness_II)
supplies the phase-specific rules below. The PR reviews checked these sources on 2026-12-20.

- In room two, Protect from Missiles limits a stamp to 21. The raw maximum of 42 is inferred
  from the plugin's half-damage prayer model.
- In room three, a damaging melee hit knocks the player back and can deal up to 66.
- He can cast from range. Beside the player he needs to have lost health since his last spell.
  Recoil counts and zero damage does not. A pull brings the player into melee reach unless
  blocked by terrain.

The attack weights, standing tiles, animation timing and direction of the spell use the
author's account of five brazier rematches (about 330 attacks, 51 spells). A melee majority
among the last seven incoming hits, including misses, produces a throw. Otherwise he pulls.
The exact throw distance, treating magic like ranged, the room-three stamp and spell maximum
of 44 and the 11-tile spell range remain estimates. Retreats still use walking.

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

The excerpt supports the five-tick sequence. It cannot establish the world type or dates of
the rematches. Under the source rules in `server/docs/agents/sources.md`, the Wiki
takes precedence on the disputed mechanics until qualifying evidence is available.

The local transcript readers are `scripts/rsprox-glough-attacks.cjs`,
`scripts/rsprox-glough-pushpull.cjs` and `scripts/rsprox-glough-timeline.cjs`.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) deferred (q076); PRs: [#1143](https://github.com/RSPSApp/tsps/pull/1143).
