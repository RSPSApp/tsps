---
quest: Enakhra's Lament
key: enakhras_lament
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Enakhra's Lament

No native playthrough recorded; natural completion pending.

## Findings

The four limb-door scenes follow rsprox 243/923317 (main game, rev 243), ticks 1773-1792, 1833-1874, 1917-1955
and 1994-2021: a copy of the temple's top floor by each door, its cast, camera, spells, sounds and timed lines.
The limb goes and the lock is set at the scene's last tick (1792, 1874, 1955 and 2021); any other way out leaves
both as they were, and fitting the limb again plays the scene. The door stays shut until it is clicked again (1796,
1878, 1959), with sound 86 for the arm doors and 1555 for the leg doors. The sigil doors open the same way, with 1555
(2062, 2106, 2306); the sigil goes and its lock is set as its box is continued (923317, 2049-2053; 241/911550,
3287-3362). 241/911550, 243/970588, 243/971060 and 243/971230 agree on the limb doors.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q032); PRs: [#1118](https://github.com/RSPSApp/tsps/pull/1118).
