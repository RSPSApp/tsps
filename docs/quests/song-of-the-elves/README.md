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
  find nothing of interest." on the tick of the search (rsprox 242/900272, a normal world, tick
  398, before Biohazard). In that chapter the menu's title is "Which would you like to take?", the
  chemical comes with an item box, and a first chemical no longer also plays the line about returning
  another one (rsprox 236/911323, world 514, ticks 1503-1511).
  Another clear liquid taken after Elena has hers no longer sets the escape back from 26 to 24.
- **fixed** (2026-12-27) Elena in her cell, brought a chemical. "You show Elena the chemical you found." and
  "You give Elena the chemical." come in an item box of the chemical, where ours were game messages, and
  the menu's title is "Give Elena the chemical?", not "Select an option". The acid leaves the pack, and
  varbit 9016 goes from 24 to 26, on the tick of the second box, as before (rsprox 236/911323, world 514,
  ticks 1587-1600). Only the clear liquid is recorded: a wrong chemical in the first box is ours.
  The eight lines around the boxes have the recorded chathead animations. A Night at the Theatre's
  "Sulphuric acid" (25966) is no longer accepted for the clear liquid (23794), this quest's own acid.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) deferred (q107); PRs: [#1169](https://github.com/RSPSApp/tsps/pull/1169).
