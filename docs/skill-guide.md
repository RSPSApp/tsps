# Skill guide

`server/plugins/interface/SkillGuide.plugin.js` opens the skill guide (`skill_guide_v2`, interface 860) from the Skills tab. The cache's own clientscripts draw the guide and switch its tabs; the server only opens, re-opens and closes it.

The behaviour comes from rsprox captures: 76+ "View guide" clicks on stats across revisions 224–237, for example recordings 1039, 3946 and 3947 (Thieving) and 907/908 (Sailing). Ids are checked against the rev 241 cache.

## Opening it

The stats' second option is "View <skill> guide" (cache script 393 sets it; the first option, "Toggle <skill> XP", only exists on some world types). On that click, all on the same tick:

1. `if_opensub`: `skill_guide_v2` as an **overlay** in the game frame's floater (161:18).
2. `if_setevents`: the list (860:21) with no events, and the tabs (860:7, slots 0–200) with option 1.
3. `script skill_guide_v2_init` (1902) with `[skill, 0, 0, 0]`.

`skill` is the guide's own number for the skill, the fourth argument each Skills tab component gives script 393:

| Guide number | Skill | Stats component |
| --- | --- | --- |
| 1 | Attack | 1 |
| 2 | Strength | 2 |
| 3 | Ranged | 4 |
| 4 | Magic | 6 |
| 5 | Defence | 3 |
| 6 | Hitpoints | 9 |
| 7 | Prayer | 5 |
| 8 | Agility | 10 |
| 9 | Herblore | 11 |
| 10 | Thieving | 12 |
| 11 | Crafting | 13 |
| 12 | Runecraft | 7 |
| 13 | Mining | 17 |
| 14 | Smithing | 18 |
| 15 | Fishing | 19 |
| 16 | Cooking | 20 |
| 17 | Firemaking | 21 |
| 18 | Woodcutting | 22 |
| 19 | Fletching | 14 |
| 20 | Slayer | 15 |
| 21 | Farming | 23 |
| 22 | Construction | 8 |
| 23 | Hunter | 16 |
| 24 | Sailing | 24 |

The captures agree: Attack 1, Strength 2, Thieving 10, Farming 21, Sailing 24.

## Old-style guide (All Settings row 360)

All Settings' "Enable new-style skill guide interface" (row 360, varbit 15321 `option_skill_guide`) is on by default: live sends it as 1 at login. With it off, "View <skill> guide" opens the old guide instead (rsprox 236/3947, ticks 414-634; 230/339 on rev 230), all on the same tick:

1. `if_opensub`: `skill_guide` (214) as an overlay in the floater.
2. `script skill_guide_content_init` (9340) with the same `[skill, 0, 0, 0]` as the new guide.
3. `if_setevents`: the icons (214:32) with no events.

Its scripts draw it; close (214:30) closes it. The row is an ordinary `settings.json` toggle, saved and restored at login.

## Inside the guide

- **Tabs** (860:7): no server response in any capture. The guide's scripts switch them.
- **Close** (860:4): `if_closesub` on the floater.
- **Check materials** lists cache-backed Construction costs in chat in both guide styles. Scripts 9344 and 9345 send the display item ID. [RSProx 4190](https://rsprox.net/download/4190), tick 1174, shows the old guide enabling the trigger. [RSProx 3947](https://rsprox.net/download/3947), revision 236, tick 634, shows the Trailblazer rug and Suit of armour replies, with red material text and nonbreaking spaces around the quantities, and the longer armour reply split across two game messages. The recorded backpack contains none of the listed materials. The downloaded recording has SHA-256 prefix `61531089b227f97a`. The generic armour guide icon shares the Mithril armour build icon's model and uses that cache recipe. The guide colours materials red when the inventory is short, consistent with mixed-colour Sailing replies in RSProx 934 and 937. The fixed chat width reproduces the recorded armour split. The exact server-side wrap rule and the effect of Construction storage on live guide colour remain unverified.
- **Check materials on a boat's parts and facilities** (`skillguide/BoatMaterials.SkillGuide.js`), from the Sailing guide and from the Construction guide's rows for the same items: rsprox.net 934 (ticks 708-713), 3461 (1169-1457) and 3467 (5435-5833), with one reply each from 907 (9902), 908 (21573), 936 (18016) and 937 (928), revision 235, normal members world 367, as are 3792 and 948 below. A part has a line for each boat type that has one, named as its cache row is, "Teak base (raft)", "Teak hull (skiff)", "Teak hull (sloop)"; a raft has no keel. A facility has one line, and so have "Flags" and "Trims", with "1 x Mystery ingredient" for the material their options differ in. Script 9344 sends 23 and the item from the Sailing guide's rows, and the list gets the script trigger event as in the Construction guide (ours). Amounts have no thousands separator ("25000 x Air rune", 937 tick 928; in the Construction guide "Skeleton guard: 50000 x Coins", rsprox.net 2924, revision 230, normal members world 367). What is in the bank does not count: at 934 tick 709 nails and canvas there are red. Our replies to these, and to six more from 3792 and 908 with nails carried, are the recorded ones, line breaks included, but for what the cache has changed since: a steel hook takes 6 steel bars, not 8, the Eternal brazier 6 runite and 6 cupronickel bars, not 10 cupronickel, and the skiff's and sloop's teak and camphor sails are named canvas, not linen. Other recordings show the same kind of change for the dragon hook, the linen and cotton nets, the mahogany and ironwood sails and the name "Heart of ithell". **Mithril nails count for "Steel nails"**: with 336 Mithril and no Steel nails carried live leaves 16 and 32 of them plain (3792, ticks 14426 and 14433), and so with Mithril and Adamantite nails (908, tick 34018). That is only the colour: building still takes Steel nails. In the recordings no other kind counts for another: Iron is red beside Mithril and Adamantite (908, 34012), Bronze beside Steel and Mithril (3792, 14723), Mithril beside Steel (3792, 13984), Adamantite beside Rune (937, 928), Dragon beside Adamantite (948, 21652). The likely reason is that the Construction guide lists its "any nails" as "Steel nails" (item 32923); at 2924 tick 332 its "5 x Nails" is plain with 25 Mithril nails carried. If so, live would count every kind of nail for "Steel nails", but only Mithril is recorded, so here only Mithril counts. That Steel and Mithril nails are added up is ours. "Recolour sails: 10 x Dyes" is always red here, as nobody can carry its display item "Dyes"; live's reply is not recorded.
- **A link to another skill's guide** (860:18, sent by cache script 9190 with `if_triggeroplocal` and one int, the skill's number): the guide opens again on that skill, the same three steps as above.
- **"View-journal" on a Quest XP row** (860:17, sent by cache script 9189 with one int): script 9195 builds each row from a quest table row (table 0, whose column 33 lists the XP rewards) and passes that row's `id` column, the same id the quest list (399:7) sends. Live OSRS closes the guide, sets varp `latest_quest_journal` and opens that quest's journal. tsps closes the guide and runs the quest list's "Read journal": the overview for a quest not started yet, otherwise the journal. A quest tsps neither defines nor has start text for opens nothing, as in the quest list, and the guide stays open.

## New unlocks after a level-up

From rsprox captures (rev 240–242: 123 of the user's recordings set a `levelup_list_<skill>` varbit, for example 1001453 t3790–3792 and 1001445 t613/t869):

- **Level-up:** the tick before the level-up message (after any conversation the experience came in, as the message waits), when the levels gained unlock something, live sets the skill's `levelup_list_<skill>` varbit (20161–20184) to the first new level, `oldLevel + 1` (Farming 1 → 9 sets 2), and `flashside` (3756) to 2, which flashes the Skills tab. A level that unlocks nothing sets neither (1001336: Attack 2, 3 and 4 send nothing; Attack 5 sets 5, then flashes), unless a level is already waiting, when the tab flashes again. A varbit already set is never changed by a later level-up: no capture shows one going from one level to another. tsps decides "unlocks something" from the same Wiki unlock table as the level-up messages and jingle (`unlockEntries`). It agrees with live on 687 of 737 level-ups in the rev 240–242 recordings.
- **View guide** on that stat: live clears the varbit, then opens the guide as above with `skill_guide_v2_init [skill, 31, first new level, current level]` (1001445 t869: `[21, 31, 2, 9]`), and the guide's scripts highlight what those levels unlocked. With nothing waiting the last three arguments stay `0, 0, 0`.
- **The Skills tab** (stone1: 161:60, 548:65, 164:53) clears `flashside` when clicked (about 200 captured clicks).
- Neither var is saved: 108 recordings end with one set, and none of the 900+ rev 240–242 recordings logs in with one.
- **All Settings' "Level-up guide list"** (row 494, varbit 20159 `option_level_up_guide_list_disabled`, set when off): the setting and the [Wiki](https://oldschool.runescape.wiki/w/Settings) tie the new-unlock list to it. With it off, tsps remembers no level and View guide highlights nothing (a level left waiting from before is cleared unhighlighted). No capture levels up with it off, so that comes from the setting, not a recording.

tsps does the same: `SkillLevelUp` emits `level-up:announced` `{ player, skill, oldLevel, newLevel, unlocks }` as it announces a level, and `SkillGuide` sets and clears the vars. Recorded difference: live sends the varbit a tick before the message; tsps sends both on the same tick.

## PvP worlds

While presets are enabled (PvP worlds), clicking a stat the player may set (combat skills; every skill for developers) opens `SetSkillLevel`'s "Set level" prompt instead of the guide, as since #418. SkillGuide offers that click (op 2) to other plugins as `skills:stat-clicked` (`{ player, childId, handled }`) before it opens the guide; `SetSkillLevel` claims it. On every other world, and for other skills, the guide opens.

So that the hover text says what the click does (#779), `SetSkillLevel` relabels those stats: op 2 becomes **Set <skill> level**, and View guide moves to op 3, which always opens the guide. IF_SETACTIONS replaces all of a component's ops, so op 1 is the cache's own (`SkillGuide.statOps`: blank, or "Toggle <skill> XP" where script 393 shows it), and the stat's events add op 3. Script 393 starts with `if_clearops` whenever it draws a stat, so the labels are sent once the tab is mounted (after login, the Welcome Screen's play button and `gameframe:tab-mounted`) and again each time the Skills tab is clicked. If the script redraws them in between, the hover says View guide while the left click still prompts for the level until the next Skills tab click.

## Not done yet

- **Clicking a list entry**: Construction icons without a verified recipe mapping remain unimplemented.
- **The clickable level-up chat line** (message type 118, "Check the skill guide to see what your new <skill> level unlocks!", a tick after the level-up message): the tsps client has no handling for that type, so it isn't sent.
- **The Skills tab flash with "Level-up guide list" off**: no capture shows it. tsps sets no level then, so the tab flashes only for a level left waiting from before.
- **Which levels unlock something**: tsps uses the Wiki unlock table, which differs from live on about 50 of 737 captured level-ups (live probably reads the guide's cache data).
- **The mobile gameframe (601)**: its Skills tab button isn't handled, so a level-up flash there stays until relog.
- **The old guide** (option off) after a level-up: no capture opens it with a level waiting; tsps opens it as before and leaves the varbit set.
- **The `IF_SCRIPT_TRIGGER` event** that live OSRS sets on the two link components is not sent: the tsps client doesn't check it before sending a script trigger.
