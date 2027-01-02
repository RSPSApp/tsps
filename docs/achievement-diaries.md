# Achievement diaries

The diary framework lives in `server/plugins/achievements/diaries/`, and its data is `server/plugins/achievements/diaries/data/achievement-diaries.json`. It covers:
- progress and the diary tab;
- every diary's task list;
- claiming rewards from all 12 diary NPCs;
- the reward lamps;
- an admin command.

Gameplay integrations are added per action through `diary:task`. `Actions.AchievementDiaries.js`
handles successful Varrock tea thefts, Lumbridge pickpockets and Draynor sewer Zombie kills;
Runecrafting credits the essence-mine teleports of Sedridor, Aubury, Wizard Cromperty and Brimstail as
they are cast (rsprox 95, 70, 911540 and 923339).
`WesternProvincesDiary.AchievementDiaries.js` credits the Western Provinces tasks from the successful
actions other plugins emit. Other content plugins also emit task completions directly; the
catalogue alone does not wire an action.

The `AchievementDiaries` plugin switch controls the diary framework and its task modules.

The Western tasks' Chocolate bomb uses Cooking's ordinary gnome-bowl recipe chain, and Prissy
Scilla's protection credits from Farming's successful `farming:protected` event.

## Completing tasks from a plugin

```js
// Marks the task done (once); request.completed tells whether it was new.
api.emitCustomEvent("diary:task", { player, diary: "ardougne", task: "steal-a-cake-from-the-ardougne-market-stalls" });

// For effects: is a tier finished?
const request = { player, diary: "ardougne", tier: "hard" };
api.emitCustomEvent("diary:is-complete", request); // request.complete

// For capes that need them all: is every tier of every diary finished?
const all = { player };
api.emitCustomEvent("diary:all-complete", all); // all.complete
```

- **Diary keys:** `karamja`, `ardougne`, `falador`, `fremennik`, `kandarin`, `desert`, `lumbridge`, `morytania`, `varrock`, `wilderness`, `western`, `kourend`.
- **Task keys:** the task's text in lower case with dashes, cut at 48 characters, as listed in the data file.

## Admin command

| Command | What it does |
| --- | --- |
| `::diary <name>` | Shows each tier's progress |
| `::diary <name> <easy\|medium\|hard\|elite\|all> complete` | Completes the tier(s) task by task, with the messages and the tier-complete box |
| `::diary <name> <tier\|all> reset` | Clears the tier(s), claimed rewards included |

Names match like `::quest`: a key or name in any case, or a unique part of a name.

## From the captures

The rsprox captures cover opening every diary, completing ten Ardougne easy tasks, claiming the reward from Two-pints, and logging in afterwards.

**Completing a task** sends, on one tick:
1. The game message `<col=dc143c>Well done! You have completed an easy task in the Ardougne area. Your Achievement Diary has been updated.</col>`.
2. The tier's count varbit + 1 (`ardougne_easy_count`, 6291).
3. On a diary's first task, its started varbit.

OSRS also sets one bit per task in a varp (Ardougne: 1196/1197). No cache script reads those bits, so progress is kept server-side and the varps aren't sent.

**The tier's last task:** 3 ticks later, the tier's complete varbit is set (Karamja's legacy easy to hard tiers use the value 2), and a message box says "Congratulations! You have completed all of the easy tasks in the Ardougne area. Speak to Two-pints at the Flying Horse Inn in Ardougne to claim your reward."

While a scene, a step or a quest's completion scroll keeps the player's level-ups back (`skill-level-up:hold`, [settings.md](settings.md)), the varbit and the box wait too, for the player to be let go and the chatbox to be free. A box still waiting when the player logs out does not come again; the tier is saved and the login sends its varbit. Ours: no public recording finishes a tier in one.

**Karamja's easy to hard tiers** finish their own way (rsprox 1102: ticks 16679-16680; 73: 2907-2908): the last task prints nothing on its own tick. On the next, "You have completed all of the easy tasks in the Karamja area. Speak to Pirate Jackie the Fruit to claim your reward." comes in place of "Well done!", with the complete varbit and the box. The elite tier finishes like the other diaries' tiers, and its box says "Speak to Jackie the Fruit" (910377).

**Sounds:** only Karamja's easy to hard tasks have one, in the tick of the line and delayed. No other diary has one, nor Karamja's elite tasks: silent in rsprox.com [`77c983cd` t273](https://rsprox.com/recordings/77c983cd23be420689c5e3ae1b978bdd/?from=273&to=273#t273) (elite Karamja; the 2238 beside it is the Fire cape put on), [`6fc84458` t1323](https://rsprox.com/recordings/6fc84458df884a7280e476c905a52600/?from=1323&to=1323#t1323) (easy Ardougne) and [`7646c4e1` t5334](https://rsprox.com/recordings/7646c4e14d7e433ca21e5b72a845aaeb/?from=5334&to=5334#t5334) (medium Falador), normal worlds.

| Tier | Sound | Delay, a task | Delay, the tier's last task | Recorded |
| --- | --- | --- | --- | --- |
| Easy | 3602 `atjun_easy_parrot` | 106 | 212 | rsprox.com [`8b9f6551` t15045](https://rsprox.com/recordings/8b9f655157b747699f45faec5b173a2e/?from=15045&to=15045#t15045), normal world 311; the last task [`86c02ac8` t12259](https://rsprox.com/recordings/86c02ac8957541919d5ae5831030ae45/?from=12259&to=12259#t12259), normal world 422 |
| Medium | 3601 `atjun_medium_monkey` | 300 | 530 | rsprox.com [`3800017d` t17466](https://rsprox.com/recordings/3800017d92d34e6ea60c906c2e69962d/?from=17466&to=17466#t17466), normal world 346; rsprox.net 1858 tick 21024, Leagues V |
| Hard | 3603 `atjun_hard_lion` | 255 | 470 | rsprox.com [`0a424708` t1740](https://rsprox.com/recordings/0a424708159e4db09f8971965a4b668a/?from=1740&to=1740#t1740), normal world 405; rsprox.net 1858 tick 21239, Leagues V |

The last medium and hard tasks are from Leagues worlds only, the others from normal worlds.

**Task stage progress:** an accepted intermediate step of a multi-stage task sends, on that tick, `<col=0040ff>Achievement Diary Stage Task - Current stage: x.</col>`, where `x` is the 1-based stage or count just reached; the step that completes the task sends only the completion line. Rsprox captures show this for the Fremennik tiara (102: ticks 5758, 5772), oak logs (102: 5922), snape grass (1710: 8432, 8436, 8440, 8445), Desert clay and potato cactus (1788: 7489-7498, 7707-7717), rock crabs (70: 3078-3205), adamantite (1851: 19546-19607), Dagannoth Kings (86: 22014, 22059), Stronghold emotes (1723: 10218, 10220, 10222), the Lumbridge amulet (1843: 4665, 4669), the pottery bowl (1757: 8430), Lumbridge oak (95: 4364) and Morytania mahogany (1846: 10997). Normal-world recordings (world flags 1) confirm the same line at revisions 241-243: 1003225 (rev 243) shows Wilderness eggs 1-4 then completion with no collected-count line; 1003168 (243) shows flax 1-4 then completion and workshop elementals 1-3 then completion; 1003101 (243) shows Desert clay 1-4 then completion; 1001450 (241) shows the Lumbridge oak chop at stage 1; 1001562, 1003054, 1003116 and 1003222 (241-243) show Kharedst's memoirs stages, with 1003116 and 1003222 starting at stage 2 from persisted city progress. The Wiki lists the Fremennik God Wars generals task as the exception with no stage update message. Karamja's counted steps (bananas, seaweed and palm leaves) use the older `Well done! A Karamja task has been updated.` line instead (rsprox 73, 1102 and 1710 capture bananas and seaweed).

**The task list** opens when a row of the diary tab (259:2, slot = the diary's index in cache enum 595) is clicked. The server:
1. sets `pagepos` (varp 334) to the line count and `busy` (12393) to 1;
2. runs script 6844;
3. writes the title (741:2) and every line (741:4 onwards):
   - tier headers are yellow, or green once the tier is done;
   - finished tasks are `<str>`, open ones `<col=000000>`;
   - each claimed tier gets the reminder "If I ever lose my … I can speak to …";
4. runs script 2524, opens the journal scroll (741) as the main modal, and runs script 6845 with the line count.

Each diary's layout differs slightly (blank lines, Kourend's `</col>` endings), so the data file keeps the captured lines around each tier. The test rebuilds all 12 captured lists line for line.

**When the side journal mounts the tab,** the rows get OP1 and OP2 (`if_setevents` on 259:2, slots 0–11).

**On login,** each diary's started, count, complete and reward varbits are sent, only those that are set.

**Claiming (Two-pints):**
1. The player: "I've completed all of the easy tasks in my Ardougne achievement diary!"
2. Two-pints: "I can see that, well done! You'll be wanting your reward then!"
3. The player: "Yes please!"
4. The reward varbit (`ardougne_easy_reward`, 4499) = 1, then Ardougne cloak 1 and an easy lamp, then the reward speech, "Wow, thanks!" and "If you ever lose your cloak, come back to me to reclaim it."

## Varbits

Script 56 reads started and complete; script 2200 reads count, the total and reward.

| Diary | Started | Count (easy–elite) | Complete | Reward |
| --- | --- | --- | --- | --- |
| Karamja | 3576 | 2423, 6288, 6289, 6290 | 3578, 3599, 3611 (= 2), 4566 | 3577, 3598, 3610, 4567 |
| Ardougne | 4448 | 6291–6294 | 4458–4461 | 4499–4502 |
| Falador | 4449 | 6299–6302 | 4462–4465 | 4503–4506 |
| Fremennik | 4450 | 6303–6306 | 4491–4494 | 4531–4534 |
| Kandarin | 4451 | 6307–6310 | 4475–4478 | 4515–4518 |
| Desert | 4452 | 6295–6298 | 4483–4486 | 4523–4526 |
| Lumbridge & Draynor | 4453 | 6311–6314 | 4495–4498 | 4535–4538 |
| Morytania | 4454 | 6315–6318 | 4487–4490 | 4527–4530 |
| Varrock | 4455 | 6319–6322 | 4479–4482 | 4519–4522 |
| Wilderness | 4457 | 6323–6326 | 4466–4469 | 4507–4510 |
| Western Provinces | 4456 | 6327–6330 | 4471–4474 | 4511–4514 |
| Kourend & Kebos | 7924 | 7933–7936 | 7925–7928 | 7929–7932 |

## Rewards

**From the Wiki:**
- **Items:** each tier gives "<diary item> 1–4" plus a lamp.
- **The lamps:** easy 2,500 XP (skill at least 30), medium 7,500 (40), hard 15,000 (50), elite 50,000 (70). Karamja's easy to hard tiers give Karamja's own lamps instead: 1,000 (any level), 5,000 (30) and 10,000 (40).

**The claim conversations** come from each NPC's Wiki transcript, stored per tier in the data file. Claiming works like this:
- **Which tier:** the lowest finished, unclaimed tier, as long as every lower tier is finished. Otherwise Talk-to plays the NPC's transcript as before.
- **Skill requirement:** Ardougne's elite reward needs 91 Smithing, per its transcript.
- **Upgrading:** a lower tier's item the player owns is turned into the new tier's item in the inventory or worn slot, and only the lamp is added. A copy in the bank is removed and the new item goes in the inventory with the lamp. Recordings 102, 1843, 1844, 1850 and 1857 (rev 227) show the bank case; 787 (rev 234) shows the carried case.
- **Reclaiming:** the transcript's "<NPC> gives you another …" line hands back the highest claimed tier's item only while the player owns none of it in the inventory, worn or bank. Otherwise the NPC says "You don't need another … right now."

## Areas that ask for a diary

- **Mining Guild amethyst cave** (Elite Falador): Belona gives access in her dialogue, see [mining.md](mining.md)
  (`server/plugins/areas/MiningGuild.plugin.js`).
- **Red chinchompa hunting ground** (hard Western Provinces, completed; the reward need not be claimed): the cave in the
  south-west of the Feldip Hills, 2525,2893. The Hunting expert tells everyone else "Sorry, but only those who've
  completed the hard set of the Western Provinces tasks may enter my private hunting ground." (Wiki transcript). Leaving
  asks for nothing. No recording goes through this cave, so the landing tiles in front of each cave object, and going
  through without an animation, are ours (`server/plugins/areas/RedChinchompaHuntingGround.plugin.js`).
- **Shilo Village's underground gem mine** (Medium Karamja): the ladder at 2825,2998 shows once the tier's reward is
  claimed. The cache binds it to `atjun_med_reward` (varbit 3598), which live sets as the reward is handed over (rsprox
  787 tick 1527, 1858 tick 21354), so finishing the tasks alone doesn't show it. The climb is rsprox 3030's, see
  [loc-teleports.md](loc-teleports.md#gates). The ladder up asks for nothing.
- **The Temple of Marimbo Dungeon's room with the monkey skull** (hard Western Provinces, completed; the reward need not
  be claimed, [Wiki](https://oldschool.runescape.wiki/w/Temple_of_Marimbo_Dungeon)): the bamboo door at 2777,9195 lets
  the player walk through and shuts two ticks later. Leaving asks for nothing. No recording has this door, and the Wiki
  gives no line for a player without the diary, so these are ours: "You need to complete the hard tier of the Western
  Provinces achievement diary to use this door." (worded like the Falador shortcut's recorded line), and the open leaf,
  sound 38 and ticks of Marim's warehouse door (`server/plugins/areas/TempleOfMarimbo.plugin.js`).

Tests: `server/tests/diary-area-gates.test.cjs` and `server/tests/diary-area-entrances.test.cjs`.

## Fremennik noted drops

From the Wiki ([Dagannoth bones](https://oldschool.runescape.wiki/w/Dagannoth_bones), [Aviansie](https://oldschool.runescape.wiki/w/Aviansie), [Thorodin](https://oldschool.runescape.wiki/w/Thorodin)); no capture covers them. `server/plugins/achievements/diaries/NotedDrops.FremennikDiary.js` marks the rolled drops on `npc-drops:roll`:
- **Elite:** the bones of Dagannoth Rex, Prime and Supreme drop as bank notes. Regular dagannoth are not affected.
- **Hard:** the adamantite bars of God Wars Dungeon aviansie drop noted. Wilderness aviansie always drop them noted, diary or not.
- **Not done:** Thorodin's option to switch the bones' noting off. His dialogue is generated and the Wiki gives no wording.

## Other noted drops

From the Wiki ([Desert Diary](https://oldschool.runescape.wiki/w/Desert_Diary), [Goat](https://oldschool.runescape.wiki/w/Goat), [Falador Diary](https://oldschool.runescape.wiki/w/Falador_Diary), [Giant Mole](https://oldschool.runescape.wiki/w/Giant_Mole), [Karamja Diary](https://oldschool.runescape.wiki/w/Karamja_Diary), [Wilderness Diary](https://oldschool.runescape.wiki/w/Wilderness_Diary), [Dragon bones](https://oldschool.runescape.wiki/w/Dragon_bones)); no capture covers them. `server/plugins/achievements/diaries/NotedDrops.AchievementDiaries.js` marks the rolled drops on `npc-drops:roll`, one rule per reward:
- **Desert, easy:** a goat's horn drops noted.
- **Falador, hard:** the Giant Mole's mole skin and mole claw drop noted.
- **Karamja, elite:** red dragonhide from red dragons, and the bronze, iron and steel bars of the metal dragons, drop noted in the Brimhaven Dungeon only.
- **Wilderness, elite:** dragon bones dropped in the Wilderness are noted, except the King Black Dragon's.
- **Not done:** Pirate Jackie the Fruit's switch for the bars, and the Lesser Fanatic's option for the Wilderness bones (the Wiki's drop notes also tie the lava dragon bones to it). Their dialogue is generated and the Wiki gives no wording, so the rewards are always on and the lava dragon bones are not noted.

## Kourend easy: Xeric's talisman drops

Completing the easy Kourend & Kebos diary doubles the chance of an inert Xeric's talisman from lizardmen, brutes and shamans from 1/250 to 1/125; the stone chest is unaffected. The shaman's 500-slot main table takes the two extra talisman slots from its fang entry (40 becomes 38), leaving all other entries unchanged. Normal lizardmen and brutes roll the talisman independently. The reward needs completion, not a claimed blessing. `KourendTalismanDrops.plugin.js` supplies the drop rules; the imported drop data is unchanged.

Sources: [Xeric's talisman](https://oldschool.runescape.wiki/w/Xeric%27s_talisman), [Lizardman shaman](https://oldschool.runescape.wiki/w/Lizardman_shaman), and [Kourend & Kebos Diary](https://oldschool.runescape.wiki/w/Kourend_%26_Kebos_Diary). No captured drop sequence establishes the rates; these exact rates come from the Wiki.

## Achievement diary cape

Once every diary tier is complete, Twiggy O'Korn's Talk-to conversation offers the cape and hood for 99,000 coins. The dialogue checks two free inventory slots before confirmation, and the server checks eligibility, coins and space again before transferring them. Twiggy offers another set or a hood through the existing owned-cape conversation. The cape is trimmed when the existing quest-cape requirement reports every quest complete.

The owned-cape route covers a cape in inventory or bank. With only a worn cape, the server uses the completed-diary conversation; the exact retail variant for that case is unknown. The words come from the imported Wiki transcript; the transaction checks and stale-confirmation message are server behavior. Exact live packet timing has not been verified.

The cape's own options are in `CapeOptions.AchievementDiaries.js`. Teleport, carried or worn, opens the menu interface (187, "Select a destination") listing the diary masters below in this order; the client numbers them 1–9 and A–G, the keyboard shortcuts the Wiki gives. Teleport's submenu entries, carried or worn, go straight to one; the cache labels them by region. Each teleport is the standard cast, refused deeper than level 20 Wilderness, and lands on a random free tile of the 3×3 around the tile below: the Wiki maps each landing area as that 3×3, and where an area is irregular (Two-pints, Jarr, Pirate Jackie the Fruit, Kaleb Paramaya, Toby) the tiles it leaves out are exactly the 3×3's blocked ones. Using the cape needs every diary complete. Trim needs every quest (the `quest-cape:can-use` answer Twiggy's sale uses) and Untrim needs nothing; both change the cape where it is, carried or worn. A cape on the house cape hanger teleports through the same menu.

| Submenu entry | Menu entry | Landing area centre |
| --- | --- | --- |
| Ardougne | 1. Two-pints | 2574, 3324, 0 |
| Desert | 2. Jarr | 3300, 3121, 0 |
| Falador | 3. Sir Rebral | 2977, 3345, 0 |
| Fremennik | 4. Thorodin | 2659, 3627, 0 |
| Kandarin | 5. Flax keeper (in place of The 'Wedge') | 2744, 3444, 0 |
| Karamja | 6. Pirate Jackie the Fruit | 2810, 3191, 0 |
| Karamja (Shilo) | 7. Kaleb Paramaya | 2861, 2995, 1 |
| Karamja (Jungle) | 8. Jungle forester | 2795, 2945, 0 |
| Karamja (Mor Ul Rek) | 9. TzHaar-Mej | 2455, 5133, 0 |
| Kourend & Kebos | A. Elise | 1647, 3666, 0 |
| Lumbridge & Draynor | B. Mikasi (the landing is nearer the Lumbridge Guide) | 3239, 3220, 0 |
| Morytania | C. Le-sabrè | 3465, 3477, 0 |
| Varrock | D. Toby | 3224, 3414, 0 |
| Wilderness | E. Lesser Fanatic | 3122, 3516, 0 |
| Western Provinces | F. Elder Gnome child | 2467, 3459, 0 |
| Twiggy O'Korn | G. Twiggy O'Korn | 3097, 3226, 0 |

Sources: [Achievement diary cape](https://oldschool.runescape.wiki/w/Achievement_diary_cape) (revision 15432057) for the list, its order and the landing areas; the cache for the options and submenu labels. No rsprox capture shows the cape's menu, a teleport with it, or Trim and Untrim.

## Lamps and the xpreward interface

Every lamp (the genie's lamp and the diary lamps) uses OSRS's "Choose the stat you wish to be advanced!" interface (xpreward, 240), through `server/plugins/interface/XpReward.plugin.js` and the `xpreward:open` event. As captured rubbing a genie's lamp:

| Step | What happens |
| --- | --- |
| Rub | `busy` = 1; varp 261 (the lowest level a skill can be chosen at; the diary lamp's level) and varp 262 (the skills offered, one bit each from enum 81, all set; a clear bit gives "This skill is not available.") are set; script 2524 runs with -1, -1; 240 opens as the main modal with its 24 skill slots (240:0) as pause buttons, and the title is written on 240:26 |
| Choose and confirm | Client-side (cache scripts 3804/3806/3809). Only the confirmed slot reaches the server, as a resume on 240:0. A resume made on an earlier chooser and a widget op choose nothing; slot + 1 is a key of enum 681, which gives the stat. Enum 680 names it ("Runecraft") |
| The reward | A message box ("Your wish has been granted!<br>You have been awarded 980 Runecraft XP!" for the genie's 10 × level), sound 2655, the interface closed; `busy` = 0 when the box is dismissed |

The lamp or tome that was clicked pays, from whatever slot it has been dragged to while the interface was open (`rewardSlot` in `server/plugins/interface/RewardItem.js`). Once it is gone, another copy does not pay for it. No recording shows either case.

## Unverified

- **The NPC locations in the tier-complete box and the reminder.** Only Ardougne ("Two-pints at the Flying Horse Inn in Ardougne") and the Karamja, Morytania and Western reminders are captured; the rest follow the Wiki's description of where the NPC stands.
- **The diary cape's menu and teleports.** No capture shows them. The title copies the max cape's captured teleport menu; the entries, their order and the landing areas follow the Wiki; the cast, the Wilderness limit, the diary requirement to teleport and the quest requirement to trim follow this server's other capes.
- **Server-written messages, not dialogue transcript lines:**
  - "You need 2 free inventory spaces to claim your reward."
  - "You can no longer claim this reward."
  - "You don't need another … right now."
  - "You don't have enough inventory space."
  - the diary lamps' message box, "You have been awarded … XP!" (the genie lamp's is captured).
  - "You need to complete every Achievement Diary before using your Achievement diary cape."
  - "You need to complete every quest before trimming your Achievement diary cape."
- **The task message's area name for the other diaries:** "… in the Kourend & Kebos area."
- **Stage numbers without a capture:** multi-stage tasks not listed above use the count or sequential step just reached (e.g. sharks 1-9, the Resource Area rune scimitar 1-4, and the Ardougne elite manta and crossbow steps); the Wiki gives the GWD generals exception. Varrock elite's rune darts counts tips + darts, so one bar's ten tips is stage 10; live may print a step number instead (unrecorded).
