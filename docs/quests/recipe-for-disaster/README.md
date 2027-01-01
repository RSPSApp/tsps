---
quest: Recipe for Disaster
key: recipe_for_disaster
status: in-progress
tested: 2026-12-17
tester: agent
model: claude-opus-5-5
commit: 7c116796bd
cache: osrs-241_2026-10-20
start: fresh
travel: travel_to
---

# Recipe for Disaster

The opening (Another Cook's Quest, the feast and the frozen room) was played on a fresh account and matched to the RFD-Start capture. The rescues and the finale were not replayed in this run; the Mountain Dwarf rescue was played earlier. The finale (Defeating the Culinaromancer) was played on 17 December 2026 and matched to the RFD-Finish capture ([below](#defeating-the-culinaromancer-parity--17-december-2026)).

## Findings

- **fixed** 21 December 2026: Sir Amik's inspection accepts Legends' Quest from its declared started state (currently stage 1), rather than requiring Gujuo's stage-5 agreement, and Quest Helper's Sir Amik route asks for the same. The 107 quest-point and completed-quest prerequisites remain enforced. The Cook also stops choosing Pirate Pete's partial recap after Pete has been rescued, so the complete common advice menu and Sir Amik's recipe remain reachable through More/Previous. Verified in `server/tests/rfd-dragon-token-bank.test.cjs`; these are targeted regression checks, not a new full-quest capture replay. [Sir Amik requirements](https://oldschool.runescape.wiki/w/Recipe_for_Disaster/Freeing_Sir_Amik_Varze).
- **fixed** The start ([#8296](https://github.com/RSPSApp/tsps/issues/8296)), against RFD-Start, RFD-MountainDwarf, RFD-LumbridgeGuide and RFD-Finish (rev 243.1):
  - "Angry! It makes me angry!" goes on to "I needed to test you and see if I could trust you..." like the other answer. Both share one continuation, which the Wiki writes only under the second; the dumper now follows it.
  - The hand-in opens Another Cook's Quest's own scroll on its tick (RFD-Start tick 354): jingle 152, "You have assisted the Lumbridge Cook... again!", the chef's hat at zoom 400 and 78,128, and four reward lines. The Cook's "You absolutely MUST go through..." and the game message come once it is closed (tick 364). It is at the hand-in, not after the feast.
  - From the feast until the last guest is freed, the quest's own journal row shows the council's portraits (script 3757) and a click opens that guest's journal ([quest-journal.md](../../quest-journal.md#a-journal-that-asks-which-part-to-read)). With all eight freed it is text again (RFD-Finish tick 63). Between the hand-in and the feast it is the recorded nine lines (rsprox 241/911429 tick 249).
- **fixed** Defeating the Culinaromancer follows the live recording RFD-Finish (rev 243.1): the dining room's own portal (12354) after Aris's warning, a copy of his room, the recorded summons and lines, the kill tally kept between visits, the death camera and Aris's call back, and completion on the return with the recorded scroll. Code commit 7c116796bd.
- **fixed** Freeing Sir Amik Varze follows the live recording RFD-SirAmikVarze, played start to finish on `5ef4393f23` (see [the run below](#freeing-sir-amik-varze-parity--16-december-2026)). The Wise Old Man's lair warning (1919 = 1) used to need a flag that the chat box cleared before the first choice, so it never fired in play; the transcript page alone gates it now. [Wiki transcript](https://oldschool.runescape.wiki/w/Transcript:Recipe_for_Disaster/Freeing_Sir_Amik_Varze?oldid=15320992).
- **fixed** Freeing the Goblin generals now follows a full live recording (RFD-GoblinGenerals, 1,669 ticks). Mudknuckles's explosion plays as a scene in copies of the kitchen, the village and the burnt kitchen instead of chat boxes; `100goblin_explosion` (1868) is 2, 55 ticks in, when the cauldron goes up; the village ladder reaches the intact kitchen until then. The generals and village goblins speak their RFD lines; 1867 is 10 on the charcoal line; the slop comes in an item box (35); the ingredients keep their slots and live messages (spice kept, jug or bucket of water); knife on an orange opens the cut menu. The generals' first menu has "So how is life for the goblins?" and "What? Why?" has three answers, as recorded (ticks 549, 555, 583; osrsreboxed-db#212), and the green goblin says "Ah. That'd be Mudknuckles again then." (tick 921). Code commit c44a88d1a3.
- **fixed** The opening against the RFD-Start capture (a full live run): the feast is now live's timed cutscene, tick for tick (camera, chat boxes, history, overheads, walks, the kick), and Continue no longer skips it. The player lands on live's tile. Aris's Talk-to is her own conversation, with no invented rescue menu. Inspect milestones are set on live's lines (Pirate Pete 1895=10 added). The Cook's time-bubble talk sets 1854 once. The quest-start message and the "Honestly, you must go…" message come where live sends them.
- **open** Transcript (osrsreboxed-db) differences from the capture: the ingredient line loses its line breaks; the Cook's greeting and the end of his first-time time-bubble talk differ; Aris's "Who are you?" is missing live's extra lines.
- **fixed** The frozen-room Aris is live's multinpc 4847, showing Aris 11890 on varbit 1850 (it was the plain 11891).
- **open** The frozen room keeps its 24-tile offset from live's.
- **fixed** After a Pirate Pete inspect, the Cook's first talk after the feast skipped his first-time time-bubble lines and went straight to the recap menu (his talk came from the pirate page's copy, which has none). Live plays them (RFD-Start ticks 1006, 1242, 1256); the pirate page's copy now serves only later talks.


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

Rechecked on 17 December 2026 on `3a7a54ad90`, after merging main (#8155, #8157, #8158, #8159, #8167, #8169):
- **Hand-in:** cooked jubbly on the frozen Skrach (12343). The scroll comes up on the same tick, as at tick 1868: jingle 152, the title, the jubbly model at zoom 400 placed at 78,128, and the 7 recorded lines. Varbit 1904 goes to 170 and 1863 to 0. The tally (1852) waits until the scroll is closed, then Aris says "...You only have 7 council members left to protect!". The recording says 2 here because that account had freed more guests.
- **Shared code:** the scroll now uses main's shared code and main's guest varbits. Skrach adds only his `scroll` row.
- **Eat prompt:** Eat on the cooked jubbly asks "Are you sure you want to eat this?". No gives "You decided not to eat the jubbly bird.". It now uses main's `food:confirm` event, not a `food.json` field.
- **Old saves:** progress is stored as `skrach-progress`. A save from before this change keeps main's `skrach-stage`, whose numbers meant different steps. They are read through a table that never moves a player past a step they had reached; for example, main's 130, the rock, reads as 110.
- **Logout:** a logout while the jubbly is on the spit gives back the raw jubbly. A logout just after the chompy is cooked still brings the boat.

The Inspect-again line "Skrach needs Jubbly chompy in order to be unfrozen, ..." is Aris, as recorded (ticks 88 and 1856, head 4847). The Wiki's transcript names her "Fortuneteller"; osrsreboxed-db#214 corrects the export, and tsps no longer renames her at runtime.

Review fixes on `0e11b15c25` (17 December 2026):
- **Old saves at 80:** main's `skrach-stage` 80, and its state bit 16, read as 100, because on main the boat had already come by then. A cooked chompy on the beach also replays the boat from 90, so a save made during the boat's lead-in is no longer stuck.
- **Holds:** the axe's box and Bugs's last line still hold the player until they are gone, as live does (ticks 692-698). Any close now releases them. Checked in game: with "You trim the roots of the tree back." up, dropping a bucket closed the box and freed the player (12393 back to 0). The next axe use hollowed the boat (70).
- **Brutal arrows:** brutal arrows with the comp ogre bow can now shoot the jubbly, as the Wiki's Items required says.
- **Revision:** the recording is revision 243.1.

Boat scene and bellows, 24 December 2026 (issue #8310):
- **The boat swims in:** at ticks 1021 to 1029 the boat (4859) moves two tiles every second tick, as NPC teleports with the jump flag clear, which clients walk it over in its walk animation (`100_jubbly_swimming`). Ours were plain moves, which drop the NPC for a tick and add it back, so Fycie and Bugs jumped from spot to spot. The swimming sound (998) plays 16 times over (tick 1018); ours played once. The boat leaves two tiles west along the shore, then out to sea (1032-1035); ours stayed where it was, held by the beach's collision under its 5x5 footprint.
- **Ogre bellows:** Suck fills one pair at a time (ticks 488, 495 and 500); see "Bellows on the bubbles" in the [Big Chompy Bird Hunting notes](../big-chompy-bird-hunting/README.md).

Tests: `rfd-skrach-hunt`, `swamp-bubbles`.

## Defeating the Culinaromancer parity — 17 December 2026

Played on `7c116796bd` (agent, claude-opus-5-5, slot 15, headless MCP). The account was set up with all eight council members freed (1850 4, 1852 8), Desert Treasure I and Horror from the Deep done and 175 quest points. It started beside the portal; no travel was needed. Checked against the user's live recording RFD-Finish (rev 243.1, its header) and [Defeating the Culinaromancer](https://oldschool.runescape.wiki/w/Recipe_for_Disaster/Defeating_the_Culinaromancer).

| Step | Varbits after | Matches the recording |
| --- | --- | --- |
| Use the portal (12354, 3209,3218): Aris's three warning lines; 1856 set as the third shows | 1856 1 | yes, text and heads |
| Continue: fade, Chef Surprise unlocked, arrival at 1900,5366,2 in a copy of the room | | yes |
| "You DARE come HERE?!?!", then Agrith-Na-Na summoned (book 4872 → 4873) | | yes |
| Agrith killed: "NOOOooo...", Flambeed summoned | 1855 1 | yes |
| Inside, the prayer tab is closed and its button disabled; it comes back on every way out | | yes (review 1) |
| Agrith casts fire blast across the room (flight 46 + 10 a tile) | | yes (review 2) |
| Agrith's telegrab (143, sound 192) queues no hit and pulls the player beside him when it lands | | yes (review 2) |
| After the pull both fight on with no click: his attacks and the player's crossbow (164-176) | | yes (review 3) |
| Karamel casts every 3 ticks: every stat but Hitpoints −3, special and run energy 0, a 2-tick stun | | yes (review 1) |
| Beside the player Karamel shoots (2075, max 20) and does not drain (Wiki) | | yes (review 2) |
| Exit portal (12356): back to 3210,3218; tally kept | 1855 1 | yes |
| Later visit at tally 5: no warning, "I still have a few tricks left!", the Mother | | yes |
| The Mother changes colour every 30 ticks with "The Gelatinnoth changes to blue..." and her sound | | yes |
| The Mother killed: grief line, the Culinaromancer (4878) attacks | 1855 5 | yes |
| His death: dead form, camera, Aris's "Good work..." line | | yes, see the timing note below |
| Continue: back on the way-in tile; four ticks later the quest completes, lamp and scroll | 1850 5 | yes |
| The portal after completion does nothing | | yes (shown only while 1850 is 4) |

Tests: `rfd-culinaromancer-finale` (a real world: the first visit, the last visit through completion, an old save in the old private room, prayer, Karamel's casts and ranged attack, Agrith's fire blast and telegrab), `quest-plugins` (RFD, Gelatinnoth), `qh728-q094`, `quest-helper-rfd`, `gelatinnoth-mother`, `gelatinnoth-mother-engine`, `npc-dialogue-event-entrypoints-feast-pandemonium` (RFD).

Edge cases:
- The exit tile is saved before the fade; a logout or server stop inside comes back beside the portal, and a move, teleport or death during the fade cancels it. A save from the old private room (1889-1910, 5345-5366, plane 2) comes back to 3208,3218; a save that killed the Culinaromancer but never completed completes on login.
- A death inside no longer resets progress: the tally is kept, as the varbit suggests.
- Older saves keep their tally in the old `culinaromancer-wave` attribute (tally + 1 once warned).

Differences left as they are:
- The desserts thrown during the death camera (+15) are not shown; the camera still moves.
- The death sequence's offsets count from the death hook (after the death animation), not from the killing hit.
- A grave from a death inside goes on the tile the player went in from.
- Agrith's telegrab is rolled at 1 in 5 of his casts (4 of 20 in the recording). It puts the player on the free tile beside him nearest them; the recording's four pulls land on his west side, once a tile further out. Both fights are taken up again a tick after the pull, so on a 4-tick pull his next attack (melee, the player now beside him) comes a tick after the recording's fire blast on the pull tick (164, 176). His fire blast impact (131) and max hit (16) are the Wiki's, since every cast in the recording splashed.
- Karamel's four lightbeam tile projectiles are not sent, and her hit lands a tick after the cast (0-6 in the recording).
- Karamel's ranged attack beside the player is from the Wiki (the recording never stood next to her): it sends no projectile, since none is recorded or named, and its accuracy is the engine's roll from her dump stats rather than the Wiki's "very inaccurate".
- The Cook's menus at 1850 4 and after the quest are not changed. Both add the generic "Could you give me some cooking advice?" talk, which main has at no stage, and the Lumbridge Cook's page differs from live beyond RFD (greetings, range lines). That is left for a separate Cook (Lumbridge) change.
- On completion this server also unlocks four RFD music tracks the recording's account did not get (it most likely had them already).
- osrsreboxed-db#214 brings the page's text in line with the recording: Aris's "Take care, I suspect the culinaromancer..." (lower case), the Mother's summon line "You've been lucky so far... but no more!" and the Cook's "Defeating" lines.
- Not checked in game: the Varrock Aris talk after the quest.

## Runs

### 2026-12-17 · agent · claude-opus-5-5

- **Start:** after merging main (dd89a34705). Fresh accounts: one with stage 1 and the four ingredients, placed at the Cook; others at stage 4 with the feast seen, for the Cook's talk.
- **Route:** hand-in, the feast, frozen Aris Talk-to, Inspect Pirate Pete (Cooking 40 as setup), the Cook twice.
- **Result:** the feast ran 344 ticks with Continue ignored and landed on 1866,5348; frozen Aris is 4847 showing 11890; the Pirate Pete inspect played. Before the fix, the Cook's first talk after that inspect skipped his first-time lines; after it (1edbbd6c25) they play and set the time-bubble flag, and the next talk opens the recap menu.
- **Not checked:** the dwarf inspect (no Fishing Contest on these accounts); rescues and finale.

### 2026-12-16 · agent · claude-opus-5-5

- **Start:** fresh account with Cook's Assistant complete and Cooking 10, placed at the Lumbridge Cook with `::tele`. The four ingredients were supplied as setup, and Fishing Contest was completed as setup for the dwarf inspect.
- **Route:** Cook start conversation (live's choices), hand-in, kitchen door into the feast, frozen room (Aris Talk-to, Inspect the dwarf), out through the barrier, the Cook's time-bubble talk, relog.
- **Result:** 1850 1 → 2 → 3; quest-start message on the 100-coins line; opening point awarded once. The feast ran 340 ticks with Continue ignored, Osman as spymaster, the kick slide on the captured ticks, and the landing on 1866,5348. 1892 = 10 after the dwarf inspect, 1854 = 1 after the Cook's talk. All of it held after the relog. Rechecked after switching the frozen Aris to multinpc 4847: she spawns as 4847, resolves to Aris 11890 for the player, and Talk-to and the dwarf inspect both play.
- **Not checked:** rescues and finale; the Selim spymaster in game (covered by tests); a real client's view of the cutscene camera.

### 2026-12-16 · agent · claude-opus-5-5 (Goblin generals)

- **Start:** checkpoint: a stage-4 account with the opening done, placed beside the generals at goblin stage 5 (1867=5) with an account setup.
- **Route:** generals (both branches) and a village goblin; village ladder to the intact kitchen; cook without charcoal (1867=10), then with it: the scene (15, then 1868=2 at +55 ticks, ending at 2987,9871); burnt cook recipe talk (30); bread and bucket, spice and bait, knife and orange (cut menu), dye on slices; slop hand-in (item box, 35); dropped slop re-given; ladders both ways; `travel_to` Lumbridge, large doors into the dining room, slop on General Wartface.
- **Result:** 1867=40, 1868=2, both generals gone; relog keeps them. A logout mid-scene comes back at the burnt kitchen (2981,9875) with 15/2 and movement free. Code commit c44a88d1a3.
- **Hand-in (shared rescue scroll):** with two rescues done, the slop on General Bentnoze opens "You have freed the Goblin Generals!" (slop at zoom 400, the six captured reward lines); QP +1 and 1,000 Cooking, Crafting and Farming XP; 1867=40 and 1859=0 at once; 1852 stays 2 until the scroll closes, then 3, and Aris says "...You only have 5 council members left to protect!", as live (ticks 1429-1439). Relog keeps them.
- **After merging main (#8155, #8157, #8158, #8167):** the goblin row uses main's shared scroll code and main's guest-visible varbits (1859 now comes from `syncRescueQuestVarbits`); the explosion scene's exit is restored by the quest's own login handler. The hand-in was replayed: same scroll, QP +1, XP, 1867=40 and 1859=0 at once, 1852 2 → 3 on close, Aris's "5 council members" line; relog keeps them.
- **Review 1 (tsps#8159):** the generals' menus follow the recording through osrsreboxed-db#212 (imported, this record only); the green goblin says the Mudknuckles line; charcoal given to the charred cook in the burnt kitchen (old saves) starts the scene on the kitchen's tile; `rfd-goblin-cook-scene.test.cjs` runs the real scene (1868 at t55, end tile, movement, area, exit attribute, recover). In game: an account at goblin stage 10 standing in the burnt kitchen talked to the charred cook; the scene played in the copied kitchen (on the cauldron tile after the walk), 1868 went to 2, and it ended on 2987,9871 with movement free and the exit cleared. With the #212 record imported, General Wartface's first menu was "Can I ask about what food you like? / So how is life for the goblins?", and the second option played his standard dialogue.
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


## Freeing the Mountain Dwarf parity — 16 December 2026

Played start to finish on `d2914912bd` (agent, claude-opus-5-5, slot 1, headless MCP). The account had Fishing Contest done and the opening feast seen. After the start, travel was by `travel_to` only. Checked against the live recording RFD-MountainDwarf and [Freeing the Mountain Dwarf](https://oldschool.runescape.wiki/w/Recipe_for_Disaster/Freeing_the_Mountain_Dwarf?oldid=15430315).

| Step | Varbits after (1892 / 1891 / 1890 / 1893) | Matches the recording |
| --- | --- | --- |
| Inspect the frozen dwarf | 10 / 0 / 0 / 0 | yes |
| Kaylee sells four ales in the talk (3 coins each, "You buy an Asgarnian Ale.") | 10 / 0 / 0 / 0 | yes |
| Kaylee's secret for 200 gold (item box) | 10 / 1 / 0 / 0 | yes; the stage no longer moves here |
| A coin on each ale (same slot, message, sound); drinking one is refused | unchanged | yes |
| Rohak's first refusal | 20 / 1 / 1 / 0 | yes |
| Four ales: an ale box, then the drunk messages; "Several beers later...." | 20 / 1 / 2 / 4 | yes; the fade was added later (#8301, below) |
| Drunk Rohak agrees | 30 / 1 / 1 / 4 | yes |
| Sober Rohak takes 100 gold (item box) | 40 / 1 / 2 / 3, then one less about every 100 ticks | his clock starts at the first ale, not at the fee (#8301, below) |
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
- Journal lines for stages the recording does not show are authored (marked `// ours`).

Tests: `qh728-q094`, `quest-helper-rfd`, `rock-cake`, `dialogue-handouts`, `dialogue-handouts-talk`, `barcrawl-drinks`.

### Rohak's scenes and Aris after the scroll — #8301, 22 December 2026

From rsprox captures 1003231 (RFD-MountainDwarf), 1003172 and 1003072, all revision 243 on a normal world.

- **Ales two to four:** the ale goes and 1893 rises as "Don't mind if I do!" shows (1003231 ticks 994, 1004, 1008). The "looks a bit drunk" messages come when it is continued.
- **"Several beers later....":** the fourth ale's line is continued at 1009 and the screen fades out. The box shows at 1011 with no continue. At 1015 drunk Rohak (npc 6255) takes over and the screen fades in; at 1018 the box closes with "Rohak the dwarf looks very drunk."
- **Drunk Rohak:** npc 6255 stands with seq 900 (`dwarf_drunkready`), a slump on his feet, and walks with seq 104. No recording has him lying down. In 31 recordings he keeps to x 2864-2866, y 9875-9878, and sober Rohak (6254) to x 2864-2866, y 9875-9877, so both spawns wander one tile.
- **Sobering:** he stands sober for the deal (1046) and is drunk again at his first sobering step (1089, 1003172 tick 755, 1003072 tick 1181), before the fee in the last two. Steps are 100 ticks apart, from the first ale, and wait for an open chat or window to close. The Wiki has him sober up before the deal too, so more ales are needed; all three recordings give the fourth ale within 70 ticks. "Rohak the dwarf looks a little more sober." comes as he goes from three to two with the player by his table (1003172 tick 855); four to three is silent (755), and nobody was near him for the last two.
- **The fee:** "100 gold, no less!", the ingredients line, then "You hand over 100 gold." No recording and no Wiki transcript has a choice to pay here. The choice ("Okay, 100 coins will be fine." / "No thanks.") belongs to the cake after the rescue (tick 1554).
- **The bake:** as the egg box is continued (1108) he is moved to (2866,9875). Three ticks later he faces (2865,9875) and plays seq 3398 with sound 1017. The ingredients go, and the cake is on the table, at +21 (1129). The recorded walk, talk and worn-item clicks do nothing meanwhile; ours also holds every teleport, the All Settings window's close button, and every other tab's clicks except Examine. He stays at the fire at 1555-1577 and in 1003072; at 1108 and in 1003172 he wanders as he cooks. We keep him there.
- **Aris:** her "council members left" line follows the scroll's close (1309), and the reward's level-ups follow her line (1316). The live client sends IF_CLOSE before the scroll's button; the web client sends it after, which used to close her line.

Ours: sobering below four ales before the deal puts him back on his feet until he gets another. Where a player logs in partway through his sobering, the next step is 100 ticks from the login.

## Freeing Sir Amik Varze parity — 16 December 2026

Played start to finish on `5ef4393f23` (agent, claude-opus-5-5, slot 9, headless MCP). The account had the Legends' Quest requirements, the opening feast seen and the other six rescues done. Checked against the live recording RFD-SirAmikVarze and the [Wiki transcript](https://oldschool.runescape.wiki/w/Transcript:Recipe_for_Disaster/Freeing_Sir_Amik_Varze?oldid=15320992).

| Step | Varbits after (1910 / 1911 / 1912 / 1913 / 1919) | Matches the recording |
| --- | --- | --- |
| Inspect Sir Amik: Aris's briefing | 5 / 0 / 0 / 0 / 0 | yes, 1910 moves as "To protect this noble knight…" shows |
| Inspect again | unchanged | yes, "Could you give me that recipe again, please?" / "Certainly, forgetful hero." and the full briefing (ticks 288-302); rechecked on the merge with main |
| Cook's recap: "Protecting Sir Amik Varze" | 10 | yes, after main's time-bubble talk; 1910 is 10 as "Oh yeah... I remember now..." shows (tick 599). Rechecked on the merge with main |
| Wise Old Man: Strange beasts, The Evil Chicken | 10 / 0 / 0 / 0 / 1 | yes, 1919 is 1 as "I would start in the lands of the fairies…" shows (tick 771) |
| Raw chicken on the shrine | … / 2 | yes, into the lair (tick 1121) |
| Kill the Evil Chicken: bones, raw chicken, feathers and the egg on the ground; take the egg | 10 / 0 / 0 / 1 / 2 | yes, 1913 on pickup (tick 1354) |
| Kill a black dragon: bones, hide and the token on the ground; take the token | 10 / 0 / 1 / 1 / 2 | yes, 1912 on pickup (tick 1499) |
| Milk + cream, cornflour (bucket back), vanilla, egg, ground dramen, cinnamon | 1911 1 → 5 | yes, messages and sounds as recorded; each mix plays human_herbing_vial (363) and the grind human_herbing_grind (364), added after review |
| Rub the token in the castle cellar | unchanged | yes, "doesn't seem to work here" |
| Rub in the kitchen: fade, scene, K'klik's entrance, horse / xp / keep the token | unchanged | yes, rebuild 3 ticks in, first line 8 ticks in, back on the rub tile with the token |
| Rub again: "Please flambe this creme brulee for me." | 1911 6 | yes, token gone and brulee supreme 7 ticks after the continue, home 6 ticks after the message |
| Hand-in: subquest scroll, QP +1, Cooking and Hitpoints +4,000 | 20 / 0 / 1 / 1 / 2 | yes; 1852 and Aris's "one council member" line come after the scroll closes; rechecked on the merge with main |
| Relog | 20, Sir Amik gone | yes |

The recording is rev 243.1 (its header). After merging main (with the opening, the Cook's time-bubble talk and the other rescues), the Cook's recap, Inspect again and the hand-in were played again on slot 9. The Cook's "If the player has inspected Sir Amik Varze" condition had no answer, so he always took Aris's time-paradox warning; it is now answered from 1910 (5 once Aris has briefed).

Edge cases checked (unit tests unless said):
- K'klik's scene: the rub tile is saved from the rub and the quest's own login handler restores it, so a logout or a server stop anywhere in the scene comes back there (no second login handler). A move, teleport or death during the 3-tick fade cancels the scene and gives the controls back. A second rub does nothing. Delayed steps check that their scene is still the one playing.
- Any close of K'klik's conversation, not only Continue, sends him off; the flambe swaps the token and brulee in one step, so no save lands between them.
- Full bag: the brulee steps never need a free slot (cornflour gives the bucket back in the pot's place); the egg and token are only flagged once picked up.
- Old saves: 1911 comes from the furthest brulee carried or banked, 1919 is 2 once the Evil Chicken is dead, and any later progress means the Cook's recap (10). Values only go up.
- Double hand-in is refused by the rescue flag, which is set before the scroll opens.

Differences left as they are:
- Resolved by osrsreboxed-db#214: the "again" variant now has the first briefing's two Aris lines and plays as it stands, and the hand-in variant is Aris's council line with no "Congratulations, you have saved Sir Amik Varze." message.
- The Cook goes straight into "Can we talk about what happened in the dining room?"; the recording opens with his "Hello there…" menu first (opening scope).
- Cinnamon's 1-tick delay is not copied. With ice gloves the flambe's fire lands as the recorded 0 hitsplat (+2) and 0 block (+8).
- The lair portal (12260) and rope (12255) did not take the player out in play; the recording also left by teleport.
- The no-gloves flambe is Wiki-only (the recording has gloves): the fire hits for up to 50, or up to 5 behind any shield the dragons count against dragonfire (anti-dragon, dragonfire shield or ward, ancient wyvern), with "Your shield absorbs most of the dragon fire!". The roll, and the +8 block without gloves, are ours. A death in the scene leaves the grave on the rub tile.

Tests: `qh728-q094`, `quest-plugins`, `quest-helper-rfd`, `recipe-for-disaster-dragon-token`, `rfd-dragon-token-bank`, `npc-drops-dragon-token-gate`, `rfd-kklik-scene`, `rfd-kklik-flambe`.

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

The recording is rev 243.1 (its header). On 17 December 2026 main was merged in (the opening, the shared rescue scroll and the other seven rescues). The scroll is main's code with Awowogei's own row; the all-freed scene now takes the place of Aris's count after the last scroll, and the count says "one council member" when one is left, as the Sir Amik recording does. 1914 is 5 on Aris's "Yes, of course." from Inspect, as main does for the other rescues. The Cook's "If the player has inspected King Awowogei" condition had no answer; it is now answered from 1914 (5 once inspected).

Edge cases checked (unit tests unless said):
- All-freed scene: the exit is saved as the scene starts and the quest's own login handler puts the player there, so a logout or a server stop anywhere in it comes back in Lumbridge (no second login handler). A move, teleport or death during the opening fade hands the controls back where the player is. A second start does nothing.
- The cook on the hot rock: the snake is remembered until it comes off, so a logout gives the raw snake back; a full bag puts the cooked one on the ground. One snake at a time.
- The walk across the coals runs on its own task, so a logout or a teleport mid-walk cannot leave the coal walls hidden or the player held.
- The hand-in keeps main's refusal with a full bag for the last council member. A double hand-in is refused by the rescue flag, set before the scroll opens.
- Old saves: 15 (both ordinary ingredients shown) reads as 20, the briefing and King bits stand for 20 and 10, and a corpse half-stuffed under main's one-filling-at-a-time stuffing keeps its filling. Values only go up.
- Wiki requirements: the greegree checks take every variant id of each greegree; the M'speak amulet is checked worn or carried.
Differences left as they are:
- Resolved by osrsreboxed-db#214: the wise monkeys' first talk through "Who are you?" ends with the recipe in the export, and the hand-in has no unavailable marker after the King's spell line; the runtime fill and skip are gone.
- No route from the rope landing to the crack (pre-existing on main): from the rope at 2807,9202 the click walks south to 2807,9194 and stops. Live walks round by the north to 2804,9199. A second click from there works.
- After all eight, the Lumbridge dining room doors lead into the real dining room until the quest is complete (RFD-Finish). Ours: after completion the large doors still open the frozen room, with its empty chairs and nobody in it.
- Not implemented: `100monkeyvisible`, the music changes, the type-115 chat echo of boxes, and the agility rope's fail and jail.
- Journal lines for stages the recording does not show are authored (marked `// ours`).

- **Review 1 (tsps#8187):** an ordinary banana or monkey nuts used on a wise monkey before the briefing now plays the first conversation, as Talk-to does (in the recording both showings come after the recipe, ticks 701, 706). One clue bit alone no longer reads as briefed. Checked in game: at 1914 10 the banana on Mizaru played the first conversation, 1914 went to 20 only with the recipe, and the banana then played its showing (1915 10). `rfd-awowogei-all-freed.test.cjs` plays the eighth hand-in, the scroll and the all-freed scene in a headless world, plus a logout mid-scene. `monkey-madness-greegrees-native` checks the off-island greegree message with the recording's Karamjan (4031) and small ninja (4024) greegrees. After a burn with no raw snake left, the journal says to stuff another (ours).

- **Issue #8321 (24 December 2026):** checked against local recording 1003229 (RFD-KingAwowogei) and rsprox.com recording 2004023, both revision 243.1.
  - The red banana tree bends (seq 3478 on 15580) as the gorilla pulls: from the tile beside it the player steps to 2696,2784 a tick after the use, and the banana comes three ticks after that (1003229 ticks 4080-4084 and 4097-4101; 2004023 ticks 1459-1463). The player is held meanwhile; leaving, dying or logging out gives no banana.
  - "Do you know anything about the King's favourite dish?" on the wise monkeys was missing from the Wiki transcript. It gives the recipe from "How do you know about that" on, and 1914 goes to 20 with the last line (2004023 ticks 810-866); filled in osrsreboxed-db. The reworded option after "Who are you?" ("...about Awowogei's favourite dish?") is not recorded and still ends the talk.
  - Eating the stuffed snake asks first (Wiki transcript, "Eating stuffed snake"). Not recorded.
  - The Elder Guards stand still, and they and the bearded Monkey Guard can't be walked through ([entity collision](../../entity-collision.md#the-full-flag)). The Monkey Guard without a beard can, as recorded.

Tests: `rfd-awowogei-ape-atoll`, `quest-plugins` (Awowogei, RFD), `quest-helper-rfd`, `rfd-snake-pit-rope`, `rfd-wise-monkeys-first-talk`, `rfd-awowogei-all-freed`, `qh728-q094`, `monkey-madness-greegrees-native`, `npc-dialogue-event-entrypoints-feast-pandemonium`.

## Pirate Pete diving route — 10 December 2026

Murphy's existing dive receipt now lands at the revision 242 cache's actual anchor, `(2963, 9477, 1)`, rather than inside the northern cliff. The player can step off the anchor and walk to the kelp. The four authored rock piles stand on the accessible east edge of the cave's cliff, at `x=2948, y=9511–9514`; the cache map and its generated data are unchanged. The pen's north side begins at `y=9515`, beyond the cached doors at `y=9514`, so a click from the south approach enters instead of sending the player back out.

The existing equipment, weight, free-slot, pet, five-rock and Nung-unlock checks remain. Focused checks use the real cache map, World turns and decoded client object actions for rock collection and both pen directions, alongside the existing council/hand-in controls. The ordinary Murphy dialogue was also reproduced on the original source: it earned the gear, landed inside the cliff and could not walk out.

This is a reachable-route correction, not a new boat cutscene or a complete Recipe for Disaster parity claim. The missing departure cutscene in the follow-up report remains unverified. Refs #7599.

## Freeing Evil Dave — 16 December 2026

Evil Dave's rescue now follows a full live recording of the subquest, from Aris's briefing to the reward scroll. Wiki transcripts supply the lines where the recording plays no branch.

- **Spices:** each use adds one dose ("You add some red spice to the stew.") and the shaker steps down to the empty spice shaker. A plain stew becomes a spicy stew in the same slot. Shakers of one colour pour together; other colours give the engine's refusal. A fourth dose of one spice is refused with our own message, because the recording never tries one.
- **Smell:** the spicy stew's Smell opens the recorded box ("The stew smells like it contains: …", red, yellow, orange, brown; No / A little / Some / A lot).
- **Hell-rats:** every catch leaves ashes (others see them after 100 ticks) and one spice of 1-4 doses for the owner only, both for 200 ticks, with no game message. Before Doris has been spoken to it leaves only the ashes (Wiki, Hell-Rat). They appear where the rat stands four ticks after the Chase click, as the rat goes; the player's praise comes three ticks later. Another Chase does nothing until the cat is back: eight ticks after an escape's click, seven after a catch's (RFD-EvilDave, revision 243, normal world, 44 chases, ticks 1194-1650 and 2395-3163; `server/plugins/npcs/pets/Chase.Pets.js`). A hell-rat is back 5 ticks after it goes (all 81 returns seen, in seven recordings, 243/930083 and 232/3216 among them). A logout between the rat going and the praise keeps the catch on the cat's count (ours: no recording shows one).
- **Hell-rat behemoths (31 December 2026):** once Dave is free, a cat goes behind one of the basement's four curtains, from the player's heels or from the pack, and fights the behemoth there for four doses of its spice: red north, orange north-west, yellow south-west, brown south. The way in, the round of four ticks, the feeding and the way out follow the one recording found (rsprox 3213, revision 232, a normal members world, ticks 87-321: a kitten that never wins); the words and the win are the Wiki's. Walking off calls the cat back; one that dies is gone (`server/plugins/npcs/hellratbehemoths/`).
- **Tasting:** Talk-to with a spicy stew asks Dave straight away until he approves one. After that, "Could you taste this stew please?" is the fourth option. A hellcat of any stage at your heels adds Dave's "totally evil cat" line. Dave eats a wrong or plain stew and hands back the bowl, with the recorded animation and sound. He keeps his hands off the right one. Stage 4 is set on the player's "Now I just have to go back in time…" line, as recorded.
- **Dave's menus:** the first visit shows the recorded three- and four-option menus. The time-travel answers return to the explanations menu, and "*Dave shudders*" is a statement box. Stage 2 is set as the player continues past the recipe line.
- **Doris:** "How did Dave come to be evil?" plays her four recorded lines before Dave approves a stew; the Wiki lists none there. After the approval her menu is Yes / the wilderness / Dave, as recorded. The Wiki's "What's happened to my cat?" is left out because tsps does not yet turn the hellcat back.
- **Rescue:** Inspect on frozen Dave while holding the approved stew frees him, as in the recording. Using the stew on him, the Wiki's route, works too. An unapproved or wrong stew plays the Wiki's refusals. Completion plays Dave's lines, then the reward scroll, through the rescues' shared scroll from the Mountain Dwarf work (#8157), which opens here after Dave's lines and before Aris's: "You have freed Evil Dave!", the stew, 1 Quest Point, 7,000 Cooking XP and the recorded reward lines. Aris's "You only have 7 council members left to protect!" follows once the scroll closes, with the count from the player's rescues. Subquest tally varbit 1852 goes up as the scroll closes, as recorded. If Dave's lines are cut short (Escape, walking off, a teleport), the scroll still opens once the chat is gone, and Aris's line follows its close. Re-inspecting Dave before he approves a stew replays Aris's reminder; after the approval, without the stew, it is the Wiki's "You should use the stew on Dave."

Not covered: the varbits live counts the hell-rats and the cat's first colour with (`hundred_dave_hellrats_caught`, `hundred_dave_original_cat_colour`) are not sent.

### 16 December 2026 · agent · claude-opus-5-5

- **Start:** checkpoint: a stage-4 account with Evil Dave not started, Gertrude's Cat and Shadow of the Storm complete, a pet cat and plain stews.
- **Route:** Aris briefing, Edgeville by travel_to, Doris, trapdoor, Dave's full first conversation, Doris's spices, hell-rats caught with the cat, wrong and right stews tasted, Doris after the tasting, then Lumbridge, Inspect and the scroll.
- **Result:** QP 3 -> 4, Cooking +7,000, varbit 1878 = 5, Dave gone from the frozen room after a relog. The completion was replayed once after resetting the rescue flag, to check the scroll's text. After review, it was replayed again, walking off after Dave's second line: the scroll opened with 1852 held, then Aris's line and 1852 rising on close.
- **Not checked:** the scroll's look in a rendered client (no WebGPU on the test machine; its packets were read from the client model). Hellcat colour revert at Doris.

## Freeing the Lumbridge Guide parity — 16 December 2026

Played start to finish on `6a338f9698` (agent, claude-opus-5-5, slot 8, headless MCP), from Traiborn's first ask at guide stage 1 to the hand-in. The account was placed by Traiborn at RFD stage 4. The kitchen range and the dining room were reached by teleport. Checked against the live recording RFD-LumbridgeGuide (2,407 ticks) and [Freeing the Lumbridge Guide](https://oldschool.runescape.wiki/w/Recipe_for_Disaster/Freeing_the_Lumbridge_Guide).

| Step | Varbits after (1896 / 1894 egg / 1898 milk / 1897 flour / 1899 given) | Matches the recording |
| --- | --- | --- |
| Traiborn's first ask ("Ask about helping the Lumbridge Guide.") | 2 / 0 / 0 / 0 / 0, at "An eggy peggy..." | yes, ticks 553-578 |
| Egg: rules, quiz track 577, vision room (chunk copy) with the person, spotanim, projectile and overlay 0; back in the room, "Name that person!" and five names | 2 / 0 / 0 / 0 / 0 (1900-1903 keep the count and picks) | yes, ticks 625-665 |
| Wrong name: "Nope, that's not right...", "Try again?", the rules again | count back to 0 | yes, ticks 665-675 |
| Three names in a row: win sting, "Congratulations!", the magic words; Traiborn keeps the egg | 2 / 1 / 0 / 0 / 0 | yes, ticks 787-1462 |
| Milk: "--- Question N ---", overlay 3, a wrong answer; the retry plays the rules again with track 577, then question 1; three right | 2 / 1 / 1 / 0 / 0 | yes, ticks 1529-1625 (retries 1536-1539, 1577-1580) |
| Flour: item sets on interface 264 (the continue button leads to the question), overlay 1, three right; all three enchanted items handed out | 3 / 1 / 1 / 1 / 1 | yes, ticks 1648-1858 |
| Relog mid-way (egg and milk done) | kept | yes |
| Enchanted milk lost: "I lost the milk!", another milk, "Thank you." | unchanged | yes, ticks 1874-1883 |
| Enchanted milk on the cake tin: pot, raw cake and bucket in place, tin gone, "You made an uncooked Cake of Guidance mix!" | unchanged | yes, tick 1945 |
| Cook on the Lumbridge Castle range: raw cake out, then cake and tin into the first free slots, 60 Cooking XP, "You successfully bake a Cake of Guidance." | 4 | yes, tick 1995 |
| Inspect after baking: "I have made the cake!" | 4 | yes |
| Cake on the Guide: scroll "You have freed the Lumbridge Guide!" (cake at zoom 400, the five captured lines), quiz varbits and 1861 to 0; Aris's "[number] left" after the scroll closes | 5 / 0 / 0 / 0 / 0 | yes, ticks 2403-2407 |

Differences left as they are:
- Milk questions 7 and 9-14 and their options, and Hetty's and Gronigen's egg answers, are the Wiki's: the recording asked only the others.
- Not recorded, ours: a partial mix says "Nothing interesting happens."; a replacement with a full inventory; the journal's stage 1 and 5 lines and the not-yet-enchanted ingredient lines.
- The Cook's and Traiborn's transcript gaps are left to the generated data.

Tests: `qh728-q094`, `quest-helper-rfd`, `quest-plugins` (RFD), `quests-login-death-hooks`.

Rechecked on 17 December 2026 after merging main (#8155, #8157, #8158): Inspect is now spoken by main's frozen Aris and still gives the baked-cake line; the hand-in sends the cake at zoom 400 once, clears 1861 (now from main's guest-visible varbits), holds 1852 until the scroll closes, then Aris says "7 council members left".

Review 1 fixes, 17 December 2026 (agent, claude-opus-5-5, slot 8, headless MCP):

| Check | Result | Recording |
| --- | --- | --- |
| Escape on the flour item set | 264 closes, 6719 to 0, no question, the pot kept; Traiborn has to be asked again | ticks 1711, 1726 |
| The 264:24 button | the question follows | tick 1700 |
| Mix with the tin between egg and flour (egg 7, tin 8, flour 9, milk 10) | pot 7, raw cake 8, bucket 9, 10 empty | tick 2161 |
| Bake with the pot dropped from 7 and the raw cake in 8 | cake 7, tin 8, 1896 = 4, 10648 up one | ticks 1995, 2201 |
| Bake with a full pack | refused, "You don't have enough inventory space." (ours), nothing lost | not recorded |

Unit-tested only: a wrong flour answer brings back the area track (tick 1705); a quiz won after its raw ingredient was dropped enchants nothing; a new quiz starts its count from 0.

### Who faces whom in the egg quiz, and the last rescue — #8302, 24 December 2026

From RFD-LumbridgeGuide and RFD-KingAwowogei, both revision 243.

- **In the vision:** the player lands at (2579,4625) and one tick later turns to (2580,4630), where the person hatches, as the camera moves (ticks 635-636, 791-792, 821-822, 854-855). It holds for the whole vision.
- **Back in the tower:** the player turns to Traiborn (3112,3162) with "Name that person!", and he turns to the player on the next tick (657-658, 813-814, 843-844).
- **The last rescue:** whichever guest is freed eighth, the scroll's close starts Aris's all-freed scene ("Now you've freed them all, I'll restart time..."). Only King Awowogei's and Evil Dave's did; the other six had her say "You only have 0 council members left to protect!" and time stayed stopped. The recording has the King last (scroll closed at 4532, her line at 4537). That the scene follows any last guest is the Wiki transcript's (Defeating the Culinaromancer): "A cutscene starts right after freeing the last council member." The reward's level-ups wait for the scene to end.
- **Only the frozen guests take their dish:** the Lumbridge Guide in Lumbridge (306) took the cake too, and Sir Amik in Falador (4771) the brulee supreme. Out there the last rescue could not start the scene.
- **Aris's count after every other scroll** holds with IF_CLOSE then the button (tick 2407), the button then IF_CLOSE (the web client), and either alone. That was fixed by #9363.

Not covered: the recording's first vision starts from (3111,3162) and comes back to (3111,3163), and every later one starts and ends there. We bring the player back to where they stood. Logging out with the last scroll open skips the scene: the player logs back in at its exit (3211,3223), with time running.

Checked in game (agent, claude-opus-5-6, slot 93, headless web client): three egg rounds, and the Guide freed last through Aris's scene to (3211,3223).

Tests: `rfd-lumbridge-guide`.

Review 2 fixes, 17 December 2026: a milk retry plays Traiborn's rules again before question 1 (ticks 1537-1539, 1578-1580), checked in game. Escape on the flour item set also resets the running count, as the Wiki says ("will reset that portion of the test"); no recording closes it with a count running (unit-tested).

## The generals' cauldron and the empty chairs — #8304, 24 December 2026

From the eight rescue recordings in the user's Recipe for Disaster folder, all revision 243.1 on a normal world (live's frozen room is 24 tiles south of ours).

- **Facing the cauldron:** live has the player on (2983,9910) facing (2982,9910) by tick 867, and Mudknuckles on (2981,9909) facing (2981,9910) by 866. Ours wanders further than live's, so a talk could end several tiles away; the scene's walk was then still going when the player turned, and its last step turned them north. From more than a step off, the scene now starts on the recording's tile (ours: no recording starts anywhere else). Mudknuckles's own turn went out with his last step and was lost; it now goes out with the camera cut, tick 867.
- **Empty chairs:** a freed guest's loc becomes `empty_chair` (12318) on the same tile and facing, Skrach's `empty_chair_ogre` (12319), on the hand-in and on every later entry. One more (1862,5319 on live) stands by the Culinaromancer from the start.
- **The generals' chair:** the frozen generals hold up `hundred_goblin_chair` (12335) between them. The slop removes both and swaps it for an `empty_chair` (RFD-GoblinGenerals tick 1430). Our room kept the feast's `100_goblin_vibrating_chair` (12313) from its map there, which stayed in the air.
- **The all-freed scene:** both halves have every empty chair (RFD-KingAwowogei ticks 4535 and 4569). Ours: a completed player who enters by the large doors sees them too.

Not covered: the web client turns an NPC at once and then lets the step it is still drawing override it, so there Mudknuckles can still stand side-on.

Tests: `rfd-council-chairs`, `rfd-goblin-cook-scene`.

## Swimming to Pirate Pete's crabs — #8306, 24 December 2026

From RFD-PiratePete, revision 243.1 on a normal world. Code: `Swimming.RecipeForDisaster.js`.

- **Swimming:** the stance is ready 3418 and 3415 for every walk, with no run animation. It is on from the dive (tick 588) and one tick after each kick-off (1049, 1301), and off on landing (917, 1174, 1578) and on the boat (1345). All 191 swimming steps between ticks 580 and 1341 are walks; the only runs are on the sea bed.
- **The restriction is the closed tabs:** the dive closes the inventory, worn items, prayer, spellbook and emotes and leaves combat (588); a kick-off closes combat and stats too (1049, 1301). The friends tab comes forward. They reopen four ticks after a landing, inventory in front (921, 1178, 1582), and at once on the boat (1345) or after a teleport out (1590).
- **The anchor:** the last step is at 1339, the player idles facing the chain at 1340, and the climb, its message and the camera come at 1341. Ours started the climb as the player arrived, while the client was still drawing the last step.
- **The doors hold the player** (busy) from the click's step until the player can move: 5 ticks into the cave (916-921) and out of the pen (1298-1303), 6 out of the cave (1045-1051) and into the pen (1172-1178). Walks clicked meanwhile are lost (1301, 1302). The kick-off is three ticks after the cave (1048) and two after the pen (1300). Ours: a click on a door does nothing either, and nothing can be wielded under the hold or while swimming. Also ours: a player whose pack cannot take their weapon and shield stays on the sea bed ("You don't have enough free space to do that."), and the fishbowl helmet and diving apparatus cannot be taken off anywhere under the sea.
- Ours: a login in the sea swims with combat and stats closed as well, and one on the sea bed stands with every tab. The recording has no login there. A second click on the chain during the climb does nothing.

Not covered, all in the recording: the bubbles (spotanim 603) about every 30 ticks, the cave's deeper overlay (170), the arrival's tint and sound (1004), the cave and pen door sounds (1000, 1005), the camera shots in and out of the cave (917-921, 1046-1051), the pen door swinging open (1172-1174, 1298-1300) and the busy varbit itself (12393). Setup on the quick-prayer orb still opens the prayer tab while swimming; no recording tries it.

Checked in game (agent, claude-opus-5-6, slot 96, headless web client): the dive, a login in the sea, the swim to the anchor and the climb on film, the dock with every tab back, and the pen in and out.

Tests: `rfd-pirate-pete-swimming`, `rfd-dragon-token-bank`, `quest-plugins`.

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

Tests: `qh728-q094`, `quest-plugins`, `rfd-dragon-token-bank`, `quest-helper-rfd`, `quests-login-death-hooks`, `npc-dialogue-event-entrypoints-feast-pandemonium`, `cooking`, `food-effects`.

After main's opening, Mountain Dwarf, goblin generals, Lumbridge Guide and Evil Dave parity were merged in, Pete uses the shared rescue code from main. The frozen Aris speaks on Inspect and sets 1895 to 10 on "Ooooh yeah... I'll be right back!". The scroll shows the diving apparatus (7535) at zoom 400, as recorded. Rechecked in game on a fresh account: Inspect (10), the "-again" and "holding fishcakes" variants, the hand-in (110, QP +1, four times 1,000 XP), the scroll's title, model, zoom and position, then Aris's "7 council members left" line, tally 1852 = 1 and guest varbit 1860 = 0 after it closes, and a relog.

Review 1 fixes, played in game:
- Carried mudskipper hides go on the way up the anchor, with main's line "The mudskipper hides slip away in the water. Nung wanted them before you surfaced.". A teleport out loses them too. This is from the Wiki only: no recording surfaces with hides.
- A quick out-and-in at the pen door no longer runs the exit's kick-off inside the pen. (Since #8306 the door holds the player, so the way back in waits for the kick-off.)
- A death underwater loses the pocket rocks and the sea-bed flag as a teleport does. This is inferred: no recording or Wiki page covers it.
- Taken rocks come back after 7 ticks, as all ten of the recording's pairs show.

No Pete line needs an osrsreboxed-db correction.
