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

- **fixed** Sir Amik Varze's Wise Old Man briefing is accepted only after the canonical Strange beasts → The Evil Chicken lair warning. The unrelated generic-jobs option does not grant this quest milestone; cancellation leaves it available. Verified through imported transcript tests; no new whole-quest completion claim. [Wiki transcript](https://oldschool.runescape.wiki/w/Transcript:Recipe_for_Disaster/Freeing_Sir_Amik_Varze?oldid=15320992).

- **fixed** The Pirate Pete subquest claimed every Murphy, so the copies on the Fishing Trawler at sea (5608-5610) lost their own dialogue and the crew could not bail out. Only the Port Khazard Murphy (5607) is claimed now; the at-sea Murphy plays his standard at-sea dialogue and his wreck action ends the voyage as sunk. [Transcript:Murphy](https://oldschool.runescape.wiki/w/Transcript:Murphy). Fixed in #3796.
- **fixed** The opening feast and the dining dimension ([#3839](https://github.com/RSPSApp/tsps/issues/3839)): the Lumbridge kitchen door (`hundred_lumbridge_door`) now enters the same dimension as the large doors and the dimension's kitchen door (`elfdoor`) leads back to the kitchen; the feast camera frames each Wiki stage direction instead of staying on the hidden player; the frozen room shows the cache's time-bubble walls, doorway barriers (Pass-through leads out) and the rings on the Culinaromancer. No recording covers this cutscene, so the camera framing is ours.
- **open** Parked for a rescue-wire source correction; later loaded hash differs from the reviewed one.

## Freeing Skrach Uglogwee parity — 16 December 2026

Played start to finish on `907ebc6610` (agent, claude-opus-5-5, slot 6, headless MCP), from the frozen Skrach to the reward scroll and Aris's count. The account had Big Chompy Bird Hunting done and the opening feast seen. Checked against the live recording RFD-SkrachUglogwee and [Freeing Skrach Uglogwee](https://oldschool.runescape.wiki/w/Recipe_for_Disaster/Freeing_Skrach_Uglogwee).

| Step | 1904 after | Matches the recording |
| --- | --- | --- |
| Aris: "Oh Ok then, I guess I'll talk to Rantz." | 10 | yes |
| Rantz's "Skrach...he big boss?" continued | 20 | yes, on the player's next line |
| "Ok, I'll do it." (Rantz by the tree appears, 1905=1) | 30 | yes |
| Tree scene ("Close!" held, fade, kick, 1906 1 then 2, "...very good...") | 40, then 50 | yes, same tick gaps |
| Axe on the tree: "You trim the roots of the tree back." / "You hollow out a bit of the boat..." | 60 / 70 | yes, box at +4 |
| Bow shot ("Rantz prepares to shoot the bow...", arrow, 1907=1) | 80 | yes, 80 at +10 |
| Skewered chompy on a Karamja beach fire; commotion box and boat scene | 90, then 100 (1908=1) | yes, 90 two ticks after the cook |
| Free ride: game message, minimap off, 11-tick ship journey, arrival game message (1909=1) | 100 | yes |
| Rantz's balloon toad line | 110 | yes |
| Rock pile, then bellows on a bloated toad ("You blow the bloated toad up into a balloon toad.") | 120 | yes |
| Drop the balloon toad ("You carefully place the balloon toad bait.") | 130 | yes |
| A jubbly arrives (hint arrow, 14192=7) | 140 | yes |
| Kill with the ogre bow, pluck (raw jubbly, big bones, feathers) | 150 | yes |
| Raw jubbly on Rantz's spit-roast (1770 6, 7, 0; cooked at +5) | 160 | yes, 160 at +6 |
| Cooked jubbly on Skrach: the scroll, then "You only have 7 council members left to protect!" | 170 | yes |

Also checked:
- The paid trip from the Feldip Hills to Karamja takes two chompies. No player line is spoken, and the arrival message is "The barely sea-worthy log arrives at Karamja beach."
- Eating the cooked jubbly asks "Are you sure you want to eat this?". No gives "You decided not to eat the jubbly bird."
- The journal follows the recorded log, with earlier lines struck.
- After a relog following the rescue, 1904 stays 170 and Rantz no longer stands by the tree.

Ours, not the recording:
- The scenes use a private area on the real tiles. Live builds an instance.
- If the bait roll fails, the toad floats off.
- The jubbly leaves after 100 ticks.
- A burnt jubbly says "You accidentally burn the Jubbly." The recording never burns one.
- Wool is used up 1 time in 15, as the Wiki says. The recording never used any.
- The journal's highlighted words are plain text.
- Where the Wiki and the recording word a line differently, the Wiki's wording is kept.

Travel: `travel_to` could not route Lumbridge to the Feldip Hills or the Feldip Hills to Karamja beach (canoe and charter legs), so those legs used `::tele`. Everything else used `travel_to`.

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


## Pirate Pete diving route — 10 December 2026

Murphy's existing dive receipt now lands at the revision 242 cache's actual anchor, `(2963, 9477, 1)`, rather than inside the northern cliff. The player can step off the anchor and walk to the kelp. The four authored rock piles stand on the accessible east edge of the cave's cliff, at `x=2948, y=9511–9514`; the cache map and its generated data are unchanged. The pen's north side begins at `y=9515`, beyond the cached doors at `y=9514`, so a click from the south approach enters instead of sending the player back out.

The existing equipment, weight, free-slot, pet, five-rock and Nung-unlock checks remain. Focused checks use the real cache map, World turns and decoded client object actions for rock collection and both pen directions, alongside the existing council/hand-in controls. The ordinary Murphy dialogue was also reproduced on the original source: it earned the gear, landed inside the cliff and could not walk out.

This is a reachable-route correction, not a new boat cutscene or a complete Recipe for Disaster parity claim. The missing departure cutscene in the follow-up report remains unverified. Refs #7599.
