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
The door stays shut until it is clicked again afterwards (1796, 1878, 1959). Live takes the limb and sets the lock
as the scene ends; ours does both as the limb is fitted, so a logout in the scene leaves the door unlocked.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q032); PRs: [#1118](https://github.com/RSPSApp/tsps/pull/1118).
