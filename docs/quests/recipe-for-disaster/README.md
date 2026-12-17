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

## Freeing Evil Dave — 16 December 2026

Evil Dave's rescue now follows a full live recording of the subquest, from Aris's briefing to the reward scroll. Wiki transcripts supply the lines where the recording plays no branch.

- **Spices:** each use adds one dose ("You add some red spice to the stew.") and the shaker steps down to the empty spice shaker. A plain stew becomes a spicy stew in the same slot. Shakers of one colour pour together; other colours give the engine's refusal. A fourth dose of one spice is refused with our own message, because the recording never tries one.
- **Smell:** the spicy stew's Smell opens the recorded box ("The stew smells like it contains: …", red, yellow, orange, brown; No / A little / Some / A lot).
- **Hell-rats:** every catch drops one spice of 1-4 doses for the owner only, for 200 ticks, with no game message.
- **Tasting:** Talk-to with a spicy stew asks Dave straight away until he approves one. After that, "Could you taste this stew please?" is the fourth option. A hellcat at your heels adds Dave's "totally evil cat" line. Dave eats a wrong or plain stew and hands back the bowl, with the recorded animation and sound. He keeps his hands off the right one. Stage 4 is set on the player's "Now I just have to go back in time…" line, as recorded.
- **Dave's menus:** the first visit shows the recorded three- and four-option menus. The time-travel answers return to the explanations menu, and "*Dave shudders*" is a statement box. Stage 2 is set as the player continues past the recipe line.
- **Doris:** "How did Dave come to be evil?" plays her four recorded lines before Dave approves a stew; the Wiki lists none there. After the approval her menu is Yes / the wilderness / Dave, as recorded. The Wiki's "What's happened to my cat?" is left out because tsps does not yet turn the hellcat back.
- **Rescue:** Inspect on frozen Dave while holding the approved stew frees him, as in the recording. Using the stew on him, the Wiki's route, works too. An unapproved or wrong stew plays the Wiki's refusals. Completion plays Dave's lines, then the reward scroll, through the rescues' shared scroll from the Mountain Dwarf work (#8157), which opens here after Dave's lines and before Aris's: "You have freed Evil Dave!", the stew, 1 Quest Point, 7,000 Cooking XP and the recorded reward lines. Aris's "You only have 7 council members left to protect!" follows once the scroll closes, with the count from the player's rescues. Subquest tally varbit 1852 goes up as the scroll closes, as recorded. Re-inspecting Dave before the stew is ready replays Aris's reminder.

Not covered: the recorded cat messages ("The rat manages to get away!", the player's "Hey well done puss, you got it!", "Your cat suddenly transforms!") belong to the pets code, which still sends its own. The ashes beside each catch and the engine's "Nothing interesting happens." for an unhandled item on an NPC are also missing.

### 16 December 2026 · agent · claude-opus-5-5

- **Start:** checkpoint: a stage-4 account with Evil Dave not started, Gertrude's Cat and Shadow of the Storm complete, a pet cat and plain stews.
- **Route:** Aris briefing, Edgeville by travel_to, Doris, trapdoor, Dave's full first conversation, Doris's spices, hell-rats caught with the cat, wrong and right stews tasted, Doris after the tasting, then Lumbridge, Inspect and the scroll.
- **Result:** QP 3 -> 4, Cooking +7,000, varbit 1878 = 5, Dave gone from the frozen room after a relog. The completion was replayed once after resetting the rescue flag, to check the scroll's text.
- **Not checked:** the scroll's look in a rendered client (no WebGPU on the test machine; its packets were read from the client model). Hellcat colour revert at Doris.
