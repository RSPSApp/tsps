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

- **fixed** Freeing the Goblin generals now follows a full live recording (RFD-GoblinGenerals, 1,669 ticks). Mudknuckles's explosion plays as a scene in copies of the kitchen, the village and the burnt kitchen instead of chat boxes; `100goblin_explosion` (1868) is 2, 55 ticks in, when the cauldron goes up; the village ladder reaches the intact kitchen until then. The generals and village goblins speak their RFD lines; 1867 is 10 on the charcoal line; the slop comes in an item box (35); the ingredients keep their slots and live messages (spice kept, jug or bucket of water); knife on an orange opens the cut menu. Differences kept from the Wiki over the recording: "So how is life for the goblins?" sits under "What? Why?", and Goblin 1 says "Ah. That'd be Mudknuckles again then.". Code commit c44a88d1a3.
- **fixed** Sir Amik Varze's Wise Old Man briefing is accepted only after the canonical Strange beasts → The Evil Chicken lair warning. The unrelated generic-jobs option does not grant this quest milestone; cancellation leaves it available. Verified through imported transcript tests; no new whole-quest completion claim. [Wiki transcript](https://oldschool.runescape.wiki/w/Transcript:Recipe_for_Disaster/Freeing_Sir_Amik_Varze?oldid=15320992).

- **fixed** The Pirate Pete subquest claimed every Murphy, so the copies on the Fishing Trawler at sea (5608-5610) lost their own dialogue and the crew could not bail out. Only the Port Khazard Murphy (5607) is claimed now; the at-sea Murphy plays his standard at-sea dialogue and his wreck action ends the voyage as sunk. [Transcript:Murphy](https://oldschool.runescape.wiki/w/Transcript:Murphy). Fixed in #3796.
- **fixed** The opening feast and the dining dimension ([#3839](https://github.com/RSPSApp/tsps/issues/3839)): the Lumbridge kitchen door (`hundred_lumbridge_door`) now enters the same dimension as the large doors and the dimension's kitchen door (`elfdoor`) leads back to the kitchen; the feast camera frames each Wiki stage direction instead of staying on the hidden player; the frozen room shows the cache's time-bubble walls, doorway barriers (Pass-through leads out) and the rings on the Culinaromancer. No recording covers this cutscene, so the camera framing is ours.
- **open** Parked for a rescue-wire source correction; later loaded hash differs from the reviewed one.

## Runs

### 2026-12-16 · agent · claude-opus-5-5 (Goblin generals)

- **Start:** checkpoint: a stage-4 account with the opening done, placed beside the generals at goblin stage 5 (1867=5) with an account setup.
- **Route:** generals (both branches) and a village goblin; village ladder to the intact kitchen; cook without charcoal (1867=10), then with it: the scene (15, then 1868=2 at +55 ticks, ending at 2987,9871); burnt cook recipe talk (30); bread and bucket, spice and bait, knife and orange (cut menu), dye on slices; slop hand-in (item box, 35); dropped slop re-given; ladders both ways; `travel_to` Lumbridge, large doors into the dining room, slop on General Wartface.
- **Result:** 1867=40, 1868=2, both generals gone; relog keeps them. A logout mid-scene comes back at the burnt kitchen (2981,9875) with 15/2 and movement free. Code commit c44a88d1a3.
- **Hand-in (shared rescue scroll):** with two rescues done, the slop on General Bentnoze opens "You have freed the Goblin Generals!" (slop at zoom 400, the six captured reward lines); QP +1 and 1,000 Cooking, Crafting and Farming XP; 1867=40 and 1859=0 at once; 1852 stays 2 until the scroll closes, then 3, and Aris says "...You only have 5 council members left to protect!", as live (ticks 1429-1439). Relog keeps them.
- **Not checked:** journal text not compared.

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
