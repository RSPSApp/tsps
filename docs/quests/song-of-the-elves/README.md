---
quest: Song of the Elves
key: song_of_the_elves
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Song of the Elves

Deferred on 2026-10-23 as long/complex; no native playthrough recorded.

## Findings

- **fixed** (2026-12-27) Elena's cabinet (`sote_chemical_cabinet`, 2590,3337). Outside the chapter of
  her escape its Search did nothing; live answers with the game message "You search the cabinet but
  find nothing of interest." on the tick of the search (rsprox recording 1002577, revision 242, tick
  398, before Biohazard). In that chapter the menu's title is "Which would you like to take?", the
  chemical comes with an item box, and a first chemical no longer also plays the line about returning
  another one (recording 1001293, revision 236, ticks 1503-1511).
  Another clear liquid taken after Elena has hers no longer sets the escape back from 26 to 24.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) deferred (q107); PRs: [#1169](https://github.com/RSPSApp/tsps/pull/1169).
