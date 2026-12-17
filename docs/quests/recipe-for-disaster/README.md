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


## Freeing the Mountain Dwarf parity — 16 December 2026

Played start to finish on `d2914912bd` (agent, claude-opus-5-5, slot 1, headless MCP). The account had Fishing Contest done and the opening feast seen. After the start, travel was by `travel_to` only. Checked against the live recording RFD-MountainDwarf and [Freeing the Mountain Dwarf](https://oldschool.runescape.wiki/w/Recipe_for_Disaster/Freeing_the_Mountain_Dwarf?oldid=15430315).

| Step | Varbits after (1892 / 1891 / 1890 / 1893) | Matches the recording |
| --- | --- | --- |
| Inspect the frozen dwarf | 10 / 0 / 0 / 0 | yes |
| Kaylee sells four ales in the talk (3 coins each, "You buy an Asgarnian Ale.") | 10 / 0 / 0 / 0 | yes |
| Kaylee's secret for 200 gold (item box) | 10 / 1 / 0 / 0 | yes; the stage no longer moves here |
| A coin on each ale (same slot, message, sound); drinking one is refused | unchanged | yes |
| Rohak's first refusal | 20 / 1 / 1 / 0 | yes |
| Four ales: an ale box, then the drunk messages; "Several beers later...." | 20 / 1 / 2 / 4 | yes; the fade overlay is not drawn |
| Drunk Rohak agrees | 30 / 1 / 1 / 4 | yes |
| Sober Rohak takes 100 gold (item box) | 40 / 1 / 2 / 3, then one less about every 100 ticks | yes |
| Ingredients: egg box, 21-tick bake, hot cake on the table, game message and box | 50 | yes |
| Take the cake in ice gloves: cool cake and message | 50 | yes |
| Bare hands: the cake is juggled, then burns for 2 and drops at the player's feet; leather gloves take it hot with "Your gloves sizzle..." (review fix, played) | 50 | yes, rsprox 3250 |
| Cake lost (it despawns after 50 ticks): Rohak bakes again from new ingredients | 50 | Wiki branch, now playable |
| Hand-in: subquest scroll, QP +1, Cooking and Slayer +1,000; 1858 0 | 60 | yes; tally 1852 and Aris's "[number] left" line wait until the scroll is closed |
| Relog | 60, dwarf gone | yes |
| Post-quest Rohak: 100 coins, 21-tick bake, double item box, cake on the table (500-tick despawn) | 60 / 1 / 2 / 0 | yes |

Found in play and fixed: the barmaids' 3-coin check was never answered, so every ale was refused. Rohak's lost-cake check missed his 4811/4812 ids. The remake ended on an unfollowable "same as above" jump.

Differences left as they are:
- The coin message follows Wiki trivia's "the coin"; the recordings (RFD-MountainDwarf, 1003231, 1003072, 1003172) send "a coin".
- Sober Rohak's "Oh my aching head...." has four dots in the recording and three in the generated transcript, which is not edited by hand.
- Not implemented: Rohak walking to his oven and the beers fade.
- Journal lines for stages the recording does not show are authored (marked `// ours`).

Tests: `qh728-q094`, `quest-helper-rfd`, `rock-cake`, `dialogue-handouts`, `dialogue-handouts-talk`, `barcrawl-drinks`.

## Freeing King Awowogei parity — 16 December 2026

Played start to finish on `e7fe4f6d90` (agent, claude-opus-5-5, slot 10, headless MCP). The account had Monkey Madness I done, the opening feast seen and the other seven rescues flagged, so this was the last rescue. `travel_to` was used on the island and in Lumbridge. Ape Atoll and the snake pit island have no route it can plan, so those legs used `::tele`. Checked against the live recording RFD-KingAwowogei and [Freeing King Awowogei](https://oldschool.runescape.wiki/w/Recipe_for_Disaster/Freeing_King_Awowogei).

| Step | 1914 after | Matches the recording |
| --- | --- | --- |
| Inspect Awowogei in the dining room (Aris) | 5 | yes |
| King Awowogei: "favourite dish" talk | 10 | yes |
| The three monkeys: first talk, "Who are you?" then "So What exactly...", up to the recipe; stage directions are boxes | 20 | yes, line for line |
| Show the ordinary banana and monkey nuts: both clues, items kept | 20 | yes |
| Red banana tree with the rope: gorilla greegree pulls it down, banana 3 ticks later; any other greegree gets "You're just not that great an ape!" | 20 | yes |
| Tchiki course (ninja greegree), vine hole, bush, "already have one" | 20 | yes |
| Greegree off the island: "You attempt to use the Monkey Greegree but nothing happens." | 20 | yes |
| Snake pit warning menu, pit at 3023,5488, snake drops a corpse, rope out with its box | 20 | yes |
| Slice, grind, stuff in one step | 30 | yes |
| Crack with the zombie greegree to 3068,5485, scripted walk across the coals, cook on the rock | 40 | yes |
| Hand-in: lines, fade around "it will take a while to explain...", scroll before Aris (red banana, zoom 400) | 50 | yes |
| All eight freed: Aris restarts time; the Culinaromancer leaves through the portal; out to 3211,3223 | 1850 4, 1852 8 | yes, each line within a tick or two of the recording |
| Rewards: 1 QP, Cooking and Agility +10,000 | | yes |
| Relog | 50, in Lumbridge | yes |

Differences left as they are:
- No route from the rope landing to the crack (pre-existing on main): from the rope at 2807,9202 the click walks south to 2807,9194 and stops. Live walks round by the north to 2804,9199. A second click from there works.
- After all eight, the Lumbridge dining room doors still open the empty frozen room. The recording stops before this.
- Not implemented: the empty chairs, `100monkeyvisible`, the music changes, the type-115 chat echo of boxes, and the agility rope's fail and jail.
- Journal lines for stages the recording does not show are authored (marked `// ours`).

Tests: `quest-plugins` (Awowogei, RFD), `quest-helper-rfd`, `rfd-snake-pit-rope`, `rfd-wise-monkeys-first-talk`, `qh728-q094`, `monkey-madness-greegrees-native`, `npc-dialogue-event-entrypoints`.

## Pirate Pete diving route — 10 December 2026

Murphy's existing dive receipt now lands at the revision 242 cache's actual anchor, `(2963, 9477, 1)`, rather than inside the northern cliff. The player can step off the anchor and walk to the kelp. The four authored rock piles stand on the accessible east edge of the cave's cliff, at `x=2948, y=9511–9514`; the cache map and its generated data are unchanged. The pen's north side begins at `y=9515`, beyond the cached doors at `y=9514`, so a click from the south approach enters instead of sending the player back out.

The existing equipment, weight, free-slot, pet, five-rock and Nung-unlock checks remain. Focused checks use the real cache map, World turns and decoded client object actions for rock collection and both pen directions, alongside the existing council/hand-in controls. The ordinary Murphy dialogue was also reproduced on the original source: it earned the gear, landed inside the cliff and could not walk out.

This is a reachable-route correction, not a new boat cutscene or a complete Recipe for Disaster parity claim. The missing departure cutscene in the follow-up report remains unverified. Refs #7599.
