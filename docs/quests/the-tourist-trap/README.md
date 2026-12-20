---
quest: The Tourist Trap
key: the_tourist_trap
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# The Tourist Trap

No native playthrough recorded; natural completion pending.

## Findings

- **fixed, automated checks only** Follow-up player reports (10 December 2026): the male slave
  gives his introduction before the clothing offer, whose state is saved separately; the guard's
  pineapple request saves stage 9 before walking out or teleporting; the seated Captain Siad's
  transform-parent spawn has zero wander radius, including queued spawns and respawn clones;
  Technical plans Read shows the live item box "Some technical looking plans..."; inventory
  Ana's Look plays the imported barrel reply; both halves of each mine cave mouth lead to the opposite side. From stage 17,
  the player’s side determines the landing: (3286,9415) going east and (3278,9415) going west.
  Sources: imported transcript, cache placements/identifiers, the
  [Wiki walkthrough](https://oldschool.runescape.wiki/w/The_Tourist_Trap), and two rev 243 recordings
  of Read mid-quest (923641 tick 2052, 923978 tick 5918), which outrank the Wiki's bronze bar/feathers text.
  No recording reads the plans after completion; the same line is used there.
  Native packet regressions cover these interactions, both cave directions at stages 17–24,
  the teleport route and the normal-guard control. Full natural playthrough remains pending.

- **fixed, automated checks only** Al Shabim's seven missing-material branches now distinguish
  all combinations of bronze bar, ten feathers and hammer. Finishing the plans conversation
  records tent permission, with a fresh inventory check on continue. Showing the plans to the guard leaves them in the inventory and plays his usual response.
  The tent curtain opens briefly for a crossing and then closes. A player standing diagonally inside
  can leave in a single step. Exit remains available without permission; anvil use requires permission during
  the active quest. Use gives instructions. Using the bronze bar or the plans on the anvil opens the crafting choice. Cancelling spends nothing.
  The forge keeps the existing success roll and retains the bar on failure; the rate of a more costly failure is unknown.
  Source: [OSRS Wiki walkthrough](https://oldschool.runescape.wiki/w/The_Tourist_Trap),
  the imported transcript and active cache placements. Guard interactions and the tent door use the existing dialogue renderer.
  Entry rechecks the plans, permission and position at the final dialogue step.
  Reading the plans uses the recorded item box. Covered by `server/tests/tourist-trap-dart.test.cjs`, including
  actual dialogue/door/item packets and negative inventory/permission cases. Full natural
  quest completion and real-client visual acceptance remain unverified.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q115); PRs: [#1180](https://github.com/RSPSApp/tsps/pull/1180), [#1250](https://github.com/RSPSApp/tsps/pull/1250).
