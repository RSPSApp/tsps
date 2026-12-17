---
quest: Recipe for Disaster
key: recipe_for_disaster
status: in-progress
tested: 2026-12-16
tester: agent
model: claude-opus-5-5
commit: a1a4bb1ea0
cache: osrs-241_2026-10-20
start: fresh
travel: travel_to
---

# Recipe for Disaster

The opening (Another Cook's Quest, the feast and the frozen room) was played on a fresh account and matched to the RFD-Start capture. The rescues and the finale were not replayed in this run; the Mountain Dwarf rescue was played earlier.

## Findings

- **fixed** The opening against the RFD-Start capture (a full live run): the feast is now live's timed cutscene, tick for tick (camera, chat boxes, history, overheads, walks, the kick), and Continue no longer skips it. The player lands on live's tile. Aris's Talk-to is her own conversation, with no invented rescue menu. Inspect milestones are set on live's lines (Pirate Pete 1895=10 added). The Cook's time-bubble talk sets 1854 once. The quest-start message and the "Honestly, you must go…" message come where live sends them.
- **open** Transcript (osrsreboxed-db) differences from the capture: the Cook's "Angry! It makes me angry!" answer ends the chat (its `continue` jump has no body); the ingredient line loses its line breaks; the Cook's greeting and the end of his first-time time-bubble talk differ; Aris's "Who are you?" is missing live's extra lines.
- **fixed** The frozen-room Aris is live's multinpc 4847, showing Aris 11890 on varbit 1850 (it was the plain 11891).
- **open** The frozen room keeps its 24-tile offset from live's.

- **fixed** Sir Amik Varze's Wise Old Man briefing is accepted only after the canonical Strange beasts → The Evil Chicken lair warning. The unrelated generic-jobs option does not grant this quest milestone; cancellation leaves it available. Verified through imported transcript tests; no new whole-quest completion claim. [Wiki transcript](https://oldschool.runescape.wiki/w/Transcript:Recipe_for_Disaster/Freeing_Sir_Amik_Varze?oldid=15320992).

- **fixed** The Pirate Pete subquest claimed every Murphy, so the copies on the Fishing Trawler at sea (5608-5610) lost their own dialogue and the crew could not bail out. Only the Port Khazard Murphy (5607) is claimed now; the at-sea Murphy plays his standard at-sea dialogue and his wreck action ends the voyage as sunk. [Transcript:Murphy](https://oldschool.runescape.wiki/w/Transcript:Murphy). Fixed in #3796.
- **fixed** The opening feast and the dining dimension ([#3839](https://github.com/RSPSApp/tsps/issues/3839)): the Lumbridge kitchen door (`hundred_lumbridge_door`) now enters the same dimension as the large doors and the dimension's kitchen door (`elfdoor`) leads back to the kitchen; the feast camera frames each Wiki stage direction instead of staying on the hidden player; the frozen room shows the cache's time-bubble walls, doorway barriers (Pass-through leads out) and the rings on the Culinaromancer. No recording covers this cutscene, so the camera framing is ours.
- **open** Parked for a rescue-wire source correction; later loaded hash differs from the reviewed one.

## Runs

### 2026-12-16 · agent · claude-opus-5-5

- **Start:** fresh account with Cook's Assistant complete and Cooking 10, placed at the Lumbridge Cook with `::tele`. The four ingredients were supplied as setup, and Fishing Contest was completed as setup for the dwarf inspect.
- **Route:** Cook start conversation (live's choices), hand-in, kitchen door into the feast, frozen room (Aris Talk-to, Inspect the dwarf), out through the barrier, the Cook's time-bubble talk, relog.
- **Result:** 1850 1 → 2 → 3; quest-start message on the 100-coins line; opening point awarded once. The feast ran 340 ticks with Continue ignored, Osman as spymaster, the kick slide on the captured ticks, and the landing on 1866,5348. 1892 = 10 after the dwarf inspect, 1854 = 1 after the Cook's talk. All of it held after the relog. Rechecked after switching the frozen Aris to multinpc 4847: she spawns as 4847, resolves to Aris 11890 for the player, and Talk-to and the dwarf inspect both play.
- **Not checked:** rescues and finale; the Selim spymaster in game (covered by tests); a real client's view of the cutscene camera.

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


## Pirate Pete diving route — 10 December 2026

Murphy's existing dive receipt now lands at the revision 242 cache's actual anchor, `(2963, 9477, 1)`, rather than inside the northern cliff. The player can step off the anchor and walk to the kelp. The four authored rock piles stand on the accessible east edge of the cave's cliff, at `x=2948, y=9511–9514`; the cache map and its generated data are unchanged. The pen's north side begins at `y=9515`, beyond the cached doors at `y=9514`, so a click from the south approach enters instead of sending the player back out.

The existing equipment, weight, free-slot, pet, five-rock and Nung-unlock checks remain. Focused checks use the real cache map, World turns and decoded client object actions for rock collection and both pen directions, alongside the existing council/hand-in controls. The ordinary Murphy dialogue was also reproduced on the original source: it earned the gear, landed inside the cliff and could not walk out.

This is a reachable-route correction, not a new boat cutscene or a complete Recipe for Disaster parity claim. The missing departure cutscene in the follow-up report remains unverified. Refs #7599.
