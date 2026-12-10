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

- **fixed, automated checks only** Al Shabim's seven missing-material branches now distinguish
  all combinations of bronze bar, ten feathers and hammer. Finishing the plans conversation
  records tent permission, with a fresh inventory check on continue. The Bedabin guard
  accepts the plans, and the cache's Tent door at (3169,3046,0) walks across the tent wall
  in both directions. Exit remains available without permission; anvil use is confined to
  the prototype phase. Bronze-bar-on-anvil and the anvil's Use option both make the tip.
  Source: [OSRS Wiki walkthrough](https://oldschool.runescape.wiki/w/The_Tourist_Trap),
  the imported transcript and active cache placements. Guard acceptance/refusal helper
  messages are explanatory server text, not captured retail wording; no new visual or
  sound IDs are invented. Covered by `server/tests/tourist-trap-dart.test.cjs`, including
  actual dialogue/door/item packets and negative inventory/permission cases. Full natural
  quest completion and real-client visual acceptance remain unverified.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q115); PRs: [#1180](https://github.com/RSPSApp/tsps/pull/1180), [#1250](https://github.com/RSPSApp/tsps/pull/1250).
