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

## Freeing Pirate Pete parity — 16 December 2026

Played start to finish on `e9f0cd8411` (agent, claude-opus-5-5, slot 7, headless MCP). The account had the opening feast seen, Goblin Diplomacy done and Cooking 40. It entered the dining room by the large doors. After the start, travel was by `travel_to` and the Lumbridge Home Teleport only; Cook's Assistant was added as declared setup when the castle range refused. Checked against the live recording RFD-PiratePete and [Freeing Pirate Pete](https://oldschool.runescape.wiki/w/Recipe_for_Disaster/Freeing_Pirate_Pete).

| Step | 1895 after | Matches the recording |
| --- | --- | --- |
| Inspect Pirate Pete (Aris) | 10 | yes |
| Cook: recipe, then cod, kelp and breadcrumbs answers (1877, 1873, 1874, 1876 set), "Thanks!" | 20 | yes |
| Murphy's crab talk | 30 | yes |
| Fishbowl to Murphy: gear item box | 40 | yes (item box checked after a restart) |
| Dive: fade, boat copy at +3, two timed lines, slide at +18, sea bed at +24, weapon and shield unequipped, 1872 = 1 | 40 | yes |
| Kelp: pick animation, "You take some Kelp." two ticks later | 40 | yes |
| Rocks: five ground items into the pocket (1869 1 to 5), sixth refused, rocks respawn | 40 | yes |
| Cave before Nung: "You have no idea what is in there..." | 40 | yes |
| Nung: camera on the cave mouth for four ticks, then the talk goes on | 50 | yes |
| Cave: in with five rocks (1871 = 1), five mudskippers, out with the kick-off three ticks later | 50 | yes |
| Nung: hides handed over (1875 = 5), needle talk, needle and wire | 60, 70, 80 | yes |
| Pen: the guards' three lines once (1870 = 1), then on the sea bed with both messages; a giant crab killed | 90 | yes |
| Pen exit, kick-off, weapon and shield unequipped | 90 | yes |
| Anchor: "You have to drop all of your rocks to surface.", boat at +4, three timed lines, dock at +26, "You return to port." at +31 | 90 | yes |
| Grinding; combining before the Cook explains: "You do not yet know how to make fishcakes." | 90 | yes |
| Cook with all four ingredients | 100 | yes |
| Combine, cook on the range ("You manage to cook a fishcake.") | 100 | yes |
| Eat a fishcake: item box, then "I think I'll leave it." keeps it; "Yes, I'm hungry!" eats ("You eat the fishcake.") | 100 | yes |
| Inspect with a fishcake: "Stop messing about and use the fishcakes on him!" | 100 | yes |
| Fishcake on Pete: QP +1, Cooking, Fishing, Smithing and Crafting +1,000, scroll; Aris's line and tally 1852 once it closes | 110 | yes |
| Relog | 110 | yes |
| A second dive, one rock, then a home teleport: "You have lost all of the rocks you had collected." | 40 | yes |

Found in play and fixed: once Aris had been asked, the Cook always played the "I have all the ingredients" branch, which set the stage to 100 with no ingredients.

This replaces the authored rock piles and the instant dive in "Pirate Pete diving route" above: the recording's rocks are ground items on the sea bed, and the player lands at `(2964, 9478, 1)` after the boat scene.

Differences left as they are:
- The boat copy plays the Fishing Trawler's music area, so a new account unlocks Trawler there; the recording does not show it.
- The recording dives with a weapon only; a shield is unequipped too, as the recording does at the pen exit.
- The journal lines for stages 30 and 40 are authored.

Tests: `qh728-q094`, `quest-plugins`, `rfd-dragon-token-bank`, `quest-helper-rfd`, `quests-login-death-hooks`, `npc-dialogue-event-entrypoints`, `cooking`, `food-effects`.
