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
- Its talks, the singing bowl, the lamps and two landings follow RSProx 1694 (revision 226) and 2325d95e (revision 243);
  the talks move the quest on with the recorded line. A test plays the whole quest with real packets, each step once.
- Inspect at the singing bowl retains the five-tick hold. Using the seed directly sings immediately,
  and Sing-crystal also sings immediately. These routes, stage 36 without the chime, and recovery from interrupted
  dialogue are local choices (no public recording).
- The tree heals over 24 ticks. The rescue starts after the last terrorbird and ends at Hazelmere's
  house. The machine has its return shot, but the village trip, full diary and nightmare scenes are missing.
- No new native playthrough was run for this change. The mandatory
  route, five ladders, gate and three quest terrorbirds are implemented. The terrorbirds and
  tortoises living in the other Poison Waste chambers are ordinary spawns (docs/slayer.md, "Warped
  creatures"), with other ids than the quest's three, so killing them doesn't move the quest.

## Runs

No native run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) other; PRs: [#1150](https://github.com/RSPSApp/tsps/pull/1150).
