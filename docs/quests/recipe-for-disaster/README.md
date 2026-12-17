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

## Freeing the Lumbridge Guide parity — 16 December 2026

Played start to finish on `6a338f9698` (agent, claude-opus-5-5, slot 8, headless MCP), from Traiborn's first ask at guide stage 1 to the hand-in. The account was placed by Traiborn at RFD stage 4. The kitchen range and the dining room were reached by teleport. Checked against the live recording RFD-LumbridgeGuide (2,407 ticks) and [Freeing the Lumbridge Guide](https://oldschool.runescape.wiki/w/Recipe_for_Disaster/Freeing_the_Lumbridge_Guide).

| Step | Varbits after (1896 / 1894 egg / 1898 milk / 1897 flour / 1899 given) | Matches the recording |
| --- | --- | --- |
| Traiborn's first ask ("Ask about helping the Lumbridge Guide.") | 2 / 0 / 0 / 0 / 0, at "An eggy peggy..." | yes, ticks 553-578 |
| Egg: rules, quiz track 577, vision room (chunk copy) with the person, spotanim, projectile and overlay 0; back in the room, "Name that person!" and five names | 2 / 0 / 0 / 0 / 0 (1900-1903 keep the count and picks) | yes, ticks 625-665 |
| Wrong name: "Nope, that's not right...", "Try again?", the rules again | count back to 0 | yes, ticks 665-675 |
| Three names in a row: win sting, "Congratulations!", the magic words; Traiborn keeps the egg | 2 / 1 / 0 / 0 / 0 | yes, ticks 787-1462 |
| Milk: "--- Question N ---", overlay 3, a wrong answer; the retry goes straight to question 1; three right | 2 / 1 / 1 / 0 / 0 | yes, ticks 1529-1625 |
| Flour: item sets on interface 264 (continue button and Escape both lead to the question), overlay 1, three right; all three enchanted items handed out | 3 / 1 / 1 / 1 / 1 | yes, ticks 1648-1858 |
| Relog mid-way (egg and milk done) | kept | yes |
| Enchanted milk lost: "I lost the milk!", another milk, "Thank you." | unchanged | yes, ticks 1874-1883 |
| Enchanted milk on the cake tin: pot, raw cake and bucket in place, tin gone, "You made an uncooked Cake of Guidance mix!" | unchanged | yes, tick 1945 |
| Cook on the Lumbridge Castle range: cake in its slot, tin back, 60 Cooking XP, "You successfully bake a Cake of Guidance." | 4 | yes, tick 1995 |
| Inspect after baking: "I have made the cake!" | 4 | yes |
| Cake on the Guide: scroll "You have freed the Lumbridge Guide!" (cake at zoom 400, the five captured lines), quiz varbits and 1861 to 0; Aris's "[number] left" after the scroll closes | 5 / 0 / 0 / 0 / 0 | yes, ticks 2403-2407 |

Differences left as they are:
- Milk questions 7 and 9-14 and their options, and Hetty's and Gronigen's egg answers, are the Wiki's: the recording asked only the others.
- Not recorded, ours: a flour retry repeats the rules; a partial mix says "Nothing interesting happens."; a replacement with a full inventory; the journal's stage 1 and 5 lines and the not-yet-enchanted ingredient lines.
- Not implemented: the empty chair (12318) left where the Guide sat. The capture places it for every rescue, so it belongs to the shared council code.
- The Cook's and Traiborn's transcript gaps are left to the generated data.

Tests: `qh728-q094`, `quest-helper-rfd`, `quest-plugins` (RFD), `quests-login-death-hooks`.
