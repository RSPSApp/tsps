---
quest: The Path of Glouphrie
key: the_path_of_glouphrie
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# The Path of Glouphrie

Listed in the PR index only; no native playthrough recorded.

## Findings

- The live quest recording `RSProx 1694` contains the full stage-0-to-completion route and
  confirms the stage varbit, dialogue, scene order and Hazelmere's post-rescue reward.
- The OSRS Wiki says unused lamps can be collected from Hazelmere after completion and that
  destroyed lamps can be reclaimed. The plugin now distinguishes unspent lamps from lamps
  already rubbed for XP, so missing rewards can be recovered without repeating XP.
- No new native playthrough was run for this change. The mandatory
  route, five ladders, gate and three quest terrorbirds are implemented. The terrorbirds and
  tortoises living in the other Poison Waste chambers are ordinary spawns (docs/slayer.md, "Warped
  creatures"), with other ids than the quest's three, so killing them doesn't move the quest.

## Runs

No native run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) other; PRs: [#1150](https://github.com/RSPSApp/tsps/pull/1150).
