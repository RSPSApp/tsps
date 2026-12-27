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
- **fixed** (2026-12-27) Planting the cadantine seed for Elena (`sote_herb_patch`, 2321,3151). The seed
  leaves the pack with the dibbing animation (2291) and its sound (2432), and three ticks later come "You
  plant the cadantine seed in the farming patch." (a filterable message), varbit 9016 = 78 and the talk,
  with the player held until then (rsprox 236/911323, world 514, ticks 4405-4420). Ours did it all at
  once, with no animation, sound or message. `busy` (12393) is on from the tick after the seed until the
  talk closes, and the talk's three lines have the recorded chathead animations.
  A player who finished Otto's planting lesson needs no seed dibber, and is still shown using one (Wiki,
  Song of the Elves, Trivia); ours asked for one. The refusals without a dibber and before Elena has
  prepared the patch are ours.
- **fixed** (2026-12-27) Making the inversion potion. All three steps are answered on the tick of the click
  with sound 2608 (rsprox 236/911323, world 514, ticks 4939, 4944 and 4948). The old crystal is ground with
  animation 364 and "You grind the crystal into dust." (a filterable message). The elder cadantine in the
  vial of water, and the dust in that, play animation 363 and say nothing. Each product takes the slot of
  the crystal, the vial or the unfinished potion, and the finished potion gives 5 Herblore experience (as
  the Wiki's Inversion potion page). Ours only swapped the items, into the first free slot, with a line of
  its own each time and no experience. Only the clicks herb on vial and dust on potion are recorded: the
  same slot for the reverse clicks is ours.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) deferred (q107); PRs: [#1169](https://github.com/RSPSApp/tsps/pull/1169).
