---
quest: Recipe for Disaster
key: recipe_for_disaster
status: in-progress
tested:
tester: agent
model:
commit:
cache: osrs-241_2026-10-20
start: checkpoint
travel:
---

# Recipe for Disaster

Only the Mountain Dwarf rescue was played naturally with its reward; the goblin generals route was started but not reached.

## Findings

- **fixed** The Pirate Pete subquest claimed every Murphy, so the copies on the Fishing Trawler at sea (5608-5610) lost their own dialogue and the crew could not bail out. Only the Port Khazard Murphy (5607) is claimed now; the at-sea Murphy plays his standard at-sea dialogue and his wreck action ends the voyage as sunk. [Transcript:Murphy](https://oldschool.runescape.wiki/w/Transcript:Murphy). Fixed in #3796.
- **fixed** The opening feast and the dining dimension ([#3839](https://github.com/RSPSApp/tsps/issues/3839)): the Lumbridge kitchen door (`hundred_lumbridge_door`) now enters the same dimension as the large doors and the dimension's kitchen door (`elfdoor`) leads back to the kitchen; the feast camera frames each Wiki stage direction instead of staying on the hidden player; the frozen room shows the cache's time-bubble walls, doorway barriers (Pass-through leads out) and the rings on the Culinaromancer. No recording covers this cutscene, so the camera framing is ours.
- **open** Parked for a rescue-wire source correction; later loaded hash differs from the reviewed one.

## Runs

### date not recorded · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) deferred (q094); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** checkpoint: continued a prior stage-4 account (Mountain Dwarf rescue only).
- **Result:** rfd stage 4 (unchanged); Mountain Dwarf rescue: QP 237->238, Cooking +1,000, Slayer +1,000.
- **Not checked:** Remaining rescues, finale, rewards, repeat/relog/offline and overlay unverified.
- **PRs:** [#1158](https://github.com/RSPSApp/tsps/pull/1158).

## Frozen council inspection — 10 December 2026

The frozen guests now use the cache's Inspect objects instead of seated NPCs whose client definitions have no menu actions. The original frozen-room map supplies each object's id, seat, shape and facing; the existing 24-tile room offset is retained. Aris remains an NPC. Inspecting a guest plays its existing canonical rescue briefing, with the same prerequisite and completion checks. Feeding the matching prepared food uses the existing rescue rewards and removes only that player's rescued guest; one slop still frees both generals. Ordinary exit, re-entry and login rebuild the remaining council.

Sources: the revision 242 cache's frozen room in map square 7507 and its loc definitions, and the Wiki's [Goblin generals](https://oldschool.runescape.wiki/w/Recipe_for_Disaster/Freeing_the_Goblin_generals) and [Pirate Pete](https://oldschool.runescape.wiki/w/Recipe_for_Disaster/Freeing_Pirate_Pete) inspection instructions. Generated dialogue and cache data are unchanged.

Focused checks use real client-message dispatch, World turns, owner objects and canonical dialogue Continues for both generals and Pirate Pete. They cover missing prerequisites, other guests' existing eligibility, completion, food handover, a full inventory, stale replay, another owner's council and ordinary exit/re-entry, alongside the existing wise-monkey controls. Native evidence is recorded separately; this correction does not establish all eight rescue walkthroughs or the finale. Refs #7598.
