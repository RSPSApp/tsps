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
  Technical plans have Read text, with a post-quest variant; only the guard at the underground
  checkpoint is protected from player attacks (ordinary camp guards remain attackable); inventory
  Ana's Look plays the imported barrel reply; each cave-side loc crosses to the opposite side
  regardless of later quest progress. The shared guard cache type still has an Attack menu option;
  the checkpoint's attack click and combat permission are refused server-side.
  Sources: imported transcript, cache placements/identifiers, the
  [Wiki walkthrough](https://oldschool.runescape.wiki/w/The_Tourist_Trap), and the
  [Technical plans Wiki text mirrored by OSRS Index](https://osrsindex.com/wiki/technical-plans?site=osrs_wiki).
  The active plans message is a concise rendering of that material requirement, not a captured UI.
  Native packet regressions cover these interactions, both cave directions at stages 17–24,
  the teleport route and the normal-guard control. Full natural playthrough remains pending.

- **fixed, automated checks only** Al Shabim's seven missing-material branches now distinguish
  all combinations of bronze bar, ten feathers and hammer. Finishing the plans conversation
  records tent permission, with a fresh inventory check on continue. The Bedabin guard
  accepts the plans, and the cache's Tent door at (3169,3046,0) walks across the tent wall
  in both directions. Exit remains available without permission; anvil use requires permission during
  the active quest. Bronze-bar-on-anvil and the anvil's Use option both make the tip.
  Source: [OSRS Wiki walkthrough](https://oldschool.runescape.wiki/w/The_Tourist_Trap),
  the imported transcript and active cache placements. Guard acceptance/refusal helper
  messages are explanatory server text, not captured retail wording; no new visual or
  sound IDs are invented. Covered by `server/tests/tourist-trap-dart.test.cjs`, including
  actual dialogue/door/item packets and negative inventory/permission cases. Full natural
  quest completion and real-client visual acceptance remain unverified.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q115); PRs: [#1180](https://github.com/RSPSApp/tsps/pull/1180), [#1250](https://github.com/RSPSApp/tsps/pull/1250).
