# Combat Achievements

Combat Achievements live in `server/plugins/achievements/combatachievements/`. The 655 tasks, their tiers, points, monsters and the tier rewards are read from the cache. A player's finished tasks, claimed tiers, kill counts and the interfaces' last view are persisted per player.

## What finishes a task

- **Kill-count tasks finish themselves.** A task whose description is only a target and a count ("Kill the King Black Dragon 10 times.", "Open Obor's chest once.", "Kill a Black Dragon.") gets its target from the description. 156 tasks work this way. A kill counts for its monster when an NPC of that name dies with the player as killer. Content that isn't one NPC's death (Barrows chests, the Wintertodt, the Gauntlet, raids, the Fight Caves) is counted by its plugin through `combat-achievements:kill`.
- **Desert Treasure II's own kills count for no task.** The quest's kill of Vardorvis, the Leviathan, Duke Sucellus and the Whisperer is in the kill count, but "the kills will not count towards their respective Combat Achievements" ([Desert Treasure II](https://oldschool.runescape.wiki/w/Desert_Treasure_II_-_The_Fallen_Empire)), and each Adept task asks for a kill after the quest. rsprox 1703 shows all four: "Your ... kill count is: 1" and the kill count varp, with no task message, task varbit or points. The quest's plugins add `quest: true` to `combat-achievements:kill`. The kills are saved in `combat-achievements:quest-kills`, so the first kill after the quest finishes Adept and the Master tasks need 50 besides the quest's. A character that already has a task keeps it, and a quest kill from before this has no such mark.
- **An awakened kill of theirs is not one of these.** The four bosses' plugins count their kills by event and keep the awakened count themselves (rsprox 227/1751: Leviathan normal 52, awakened 1, normal 53). Saves from when the Leviathan's awakened kills were in this count are corrected at login: [leviathan.md](leviathan.md#kill-counts).
- **Fight rules derived from the descriptions.** For the phrasings the cache repeats, the rule comes from the description too: "Kill Vorkath in less than 54 seconds.", "... without a slayer task.", "Kill Skotizo without taking any damage.", "... without taking any damage from her.", "... with only magical attacks.", "... with the Protect from Melee prayer activated.", "... solo.", "... using only special attacks.", "... without equipping any weapon.", "... with a stab weapon." The description has to be exactly one of these. A prayer counts when it is on as the NPC loses its last hitpoint, whatever took it: the player's hit, poison or somebody else. A fight is timed from the first hit either way to the death (`Fights.CombatAchievements.js`, `DerivedRules.CombatAchievements.js`); this covers 14 tasks; the bosses with fight rules of their own judge theirs there.
- **Hand-written fight rules** for a few bosses, in `combatachievements/tasks/<Unit>.CombatAchievements.js`: the Barrows brothers, Bryophyta, Obor, the Kalphite Queen (Prayer Smasher, Chitin Penetrator, Insect Deflection), the Giant Mole (Hard Hitter, Avoiding Those Little Arms, Why Are You Running?, Whack-a-Mole), the Dagannoth Kings and Vorkath (melee only, fists only, the zombified spawn without magic), the Crazy archaeologist (I'd Rather Not Learn: his Rain of Knowledge stamps the tick a book last landed on any player, since its damage never reaches the fight log).
- **Whose kill it is.** A task about how a boss was fought goes to the player who got the kill: its killer, who also has the kill count and the loot (Wiki, Toppling the Diarchy: "Ensure you have kill credit on both Rex and the second Dagannoth king"). In the recordings, a task at a shared boss comes with the player's own kill count line. The rule still reads the whole fight, so one that depends on the other players (solo, Hoarder, Chitin Penetrator) sees them. Bosses that credit several players run their own plugins.
- **Defence drains and Vengeance.** The fight tracker credits a drop in an NPC's Defence to the player in the hit that was resolving when it fell: a special attack's or a curse's on the player's hit, a worn item's on the NPC's hit (`fight.loweredDefenceLast()`). `fight.killedByVengeance()` reads whether damage of origin `"vengeance"` (`HitDamage.getOrigin`) took the NPC's last hitpoints, and whose it was. Chitin Penetrator and Insect Deflection use them; a Broodoo shield's drain lands after the tracker has looked at the hit, so it is told with `combat:defence-lowered`; the black mask's drain isn't on this server yet.
- **Told after the kill's own lines.** A task is credited the moment its rule is met, but a kill's task lines, popups and `combat-achievements:completed` wait until its boss has told the kill count and the fight duration, and come before the loot, on the same tick (rsprox 227/910596 tick 2649, 241/911391 tick 1219). `Lines.CombatAchievements.js` holds them while an NPC's death is being dispatched (`npc-death:started` to `npc-death:finished`) and lets them go when the player's loot is rolled, so a new boss gets the order without doing anything. A boss with a line after its tasks emits `combat-achievements:tell` (the Phantom Muspah's duration, rsprox 227/910663 tick 799; the Royal Titans' "You are eligible to take loot from ...", 231/911269 tick 7267). One that ends outside a death, or tells its loot before its tasks, puts its kill between `combat-achievements:hold` and `combat-achievements:release`: Nex (count, duration, MVP line, tasks: 227/910541 tick 2184, 910376 tick 13266) and the Hueycoatl (count, duration, "The Hueycoatl dropped: ...", tasks: 234/03274 tick 7044, 237/04052 tick 192). The tier unlock line comes a tick after the task (227/910264 ticks 5210 and 5211). Echo kills and tasks finished outside a death are told at once. The Alchemical Hydra lies 10 ticks before it is taken away: its tasks about how it was fought are judged with the killing hit (`Fights.onFelled`, on `combat-achievements:felled`), its count and speed tasks as it goes (227/910504 ticks 11057 and 11067). A Barrows run's own tasks are told before the chest's other lines, and the ones for the chest count after it (227/910466 tick 16687, 237/04057 tick 4318).
- **Content plugins finish their own tasks**, as diaries do with `diary:task`, from a `CombatAchievements.<Plugin>.js` unit in their folder:

| Content | Tasks |
| --- | --- |
| Wintertodt | count, Why Fletch?, Cosy, Leaving No One Behind, Can We Fix It?, Mummy!, Handyman |
| Gauntlet / Corrupted | counts, speed, 3-2-1, Perfect Hunllef, Defence Doesn't Matter, Egniol Diet, Wolf Puncher, perfected armour |
| Fight Caves | count, speed, Facing Jad Head-on, No Time for a Drink, the Tz-Kih, Yt-MejKot and Yt-HurKot tasks, A Near Miss! |
| Inferno | count, speed, Half-Way There, The Floor Is Lava, Nibblers Begone!, Wasn't Even Close, Budget Setup, Nibbler Chaser, Facing Jad Head-on II, Jad? What Are You Doing Here?, No Luck Required, Playing with Jads |
| Chambers of Xeric | counts per mode, deathless raids, Solo, Trio and 5-scale speed tasks, Dust Seeker, Putting It Olm on the Line, and every room task: the Ice Demon, Crabs, Tightrope, Tekton, Muttadile, Vanguards, Vasa, Vespula, Guardian and Shaman tasks, Perfect Olm, A Not So Special Lizard |
| Tombs of Amascut | all 51 tasks wired, failure lines as captured where a capture has them (`CombatAchievements.TombsOfAmascut.js`). Seen failing in play: Perfect Crondis, Zebak, Het, Scabaras, Ba-Ba and Akkha, Chompington, All Praise Zebak. No completion was checked in play; the unit tests cover the modes, the composites and the speed tasks |
| Theatre of Blood | all 50, Entry and Hard included: counts per mode (`EM:`/`HM:` monsters), the speed tasks, Back in My Day, Morytania Only, Perfect Theatre and Pack Like a Yak from the raid's end; each room's own from that room. Rooms call `raid.failTask` / `raid.completeTask`; failures say "You have failed Task: reason", as captured. See [theatre-of-blood.md](theatre-of-blood.md) |
| Doom of Mokhaiotl | all 15: depth (3, 8, 16), Doom Crawler, Doom Chaser, Doom Racer, Exposed Doom, Mokhaiotl Drift, Mopping up, and what a run through delves 1–8 kept to: Grub Patrol, Perfect Doom, The Praying Mantis, Duel of Mokhaiotl, Darkness Is Your Ally?, Mine's Better; count = delves completed. Rules and readings: [doom-of-mokhaiotl.md](doom-of-mokhaiotl.md#combat-achievements) |
| Fortis Colosseum | count, speed (total of every wave), One-off, Reinforcements, Furball, Denied, I was here first!, Showboating |
| Phantom Muspah | Can't Escape, Walk Straight Pray True, Space is Tight, Phantom Muspah Manipulator, Essence Farmer, Versatile Drainer, More than just a ranged weapon. See [phantom-muspah.md](phantom-muspah.md) |
| Hespori | Hesporisn't, Weed Whacker, Plant-Based Diet |
| Zalcano | Perfect Zalcano, Team Player, The Spurned Hero |
| Vardorvis | count, speed (off a slayer task), Vardorvis Sleeper, Perfect Vardorvis, Axe Enthusiast, Budget Cutter. See [vardorvis.md](vardorvis.md) |
| Barrows | chest count, Pray for Success, Faithless Crypt Run, Can't Touch Me |
| Obor, Bryophyta | chest counts, Fighting as Intended (I and II) on a free-to-play world, Back to the Wall, Sleeping Giant, Quick Cutter (as the third growthling falls) |
| Dagannoth Kings | Death to the Archer King, Warrior King and Seer King (the other two attacking the player as he dies), A Frozen King, From One King to Another |
| King Black Dragon | Who Is the King Now? (kills in one rented lair) |
| Corporeal Beast | Hot on Your Feet, Finding the Weak Spot |
| Deranged archaeologist | I'd Rather Be Illiterate |
| Greater demons | Not So Great After All: the killing hit is a demonbane weapon's (holy water and the purging staff included) or a demonbane spell's. Not another spell cast with such a weapon in hand, nor a cannonball or a dragonfire shield's fire |
| Demonic gorillas | Hitting Them Where It Hurts, by the same rule |
| Thermonuclear smoke devil | Hazard Prevention |
| Lizardman shamans | Shayzien Protector (the Lizardman Temple's) |
| Undead thralls | Sit Back and Relax (the total is saved with the player) |
| The Nightmare | counts, Sleep Tight, the Solo and 5-Scale speed tasks (the team she woke to), Perfect Nightmare, A Long Trip, Terrible Parent, Explosion! |
| Phosani's Nightmare | counts, both speed tasks, Perfect Phosani's Nightmare, Crush Hour, Dreamland Express, I Would Simply React, Can't Wake Up (five kills in one dream) |
| Zulrah | count, speed (off a slayer task), Perfect Zulrah, Snake. Snake!? Snaaaaaake!, Snake Rebound |
| Vorkath | speed (timed from her waking), Faithless Encounter, The Walk, Dodging the Dragon and Extended Encounter (kills in a row without leaving her area; her specials' damage) |
| Yama | count, the three speed tasks (the last four kills' average, saved), Back so soon?, Shadow dancer, Fire fighter, Contract Choreographer, No toppings, no drinks, thanks and Contractually Unbound. See [yama.md](yama.md#combat-achievements) |
| Araxxor | count, the three speed tasks (N kills in 10:00 in one stay), Perfect Araxxor (I and II), Relaxxor, Let it seep in, Araxyte Betrayal, Arachnid Lover, Swimming in Venom |
| Moons of Peril | chest counts, Lunar Triplet, the two speed tasks, Back to Our Roots, Perilous Dancer, Fortified, Betrayal, High Hitter, The Clone Zone, Fat of the Land. See [moons-of-peril.md](moons-of-peril.md#combat-achievements) |
| Skotizo | counts, Demonic Weakening, Demonbane Weaponry, Up for the Challenge, Demon Evasion, Precise Positioning |
| God Wars generals | the 23 that aren't kill counts: Ourg Freezer (I and II), General Showdown, Defence Matters, Keep Away, Ourg Killer; Airborne Showdown, Collateral Damage, Swoop No More, The Worst Ranged Weapon, Feather Hunter; Commander Showdown, Reminisce, Moving Collateral, Animal Whisperer, Peach Conjurer; Yarr No More, Demonic Showdown, Demonbane Weaponry II, Demonic Defence, The Bane of Demons, Demon Whisperer, Ash Collector. See [god-wars-dungeon.md](god-wars-dungeon.md#combat-achievements) |
| Grotesque Guardians | the three speed tasks (from the statues coming down to Dusk finished; an Echo kill's time counts too), Don't Look at the Eclipse, Prison Break, Granite Footwork, Heal No More, Static Awareness, Done before Dusk, Perfect Grotesque Guardians (I and II), From Dusk... and ... 'til Dawn (10 and 20 kills in one visit to the roof) |
| The Mad Angel | count, Dancing Queen, Smite Fight, Juggling Act, Perfect Mad Angel, Mad Angel Speed-Runner (five kills in 10:00 of entering), This Is Madness (fifteen in one stay). See [wyrmscraig.md](wyrmscraig.md) |
| Maggot King | count, King-sized clobbering, Perfect Maggot King, Cordoned Off, Digging in, Trying to fit in, Maggot King Speed Chaser, Camping the King. See [maggot-king.md](maggot-king.md) |
| Shellbane gryphon | count, Dry Cleaning, Perfect Shellbane, Featherweight Fighter, Shellbane Speedrunner (ten kills in 12:30 of entering), Shellbane Survivor (25 in one stay) (`plugins/bosses/shellbane/CombatAchievements.ShellbaneGryphon.js`) |
| Brutus | count, Beef vs Beef, Smarter than a Cow, Brutus Speed-Trialist (three ticks from his entry to the killing hit); the quest plugin reports his fight, the rules are in `combatachievements/tasks/`. See [ides-of-milk.md](ides-of-milk.md) |

Echo boss kills (Leagues) finish only the fight tasks a recording shows them finishing: the Grotesque Guardians' speed tasks, Toppling the Diarchy, Rapid Succession and A Frozen King ([dagannoth-kings.md](dagannoth-kings.md)) and Ghost Buster ([echo-cerberus.md](echo-cerberus.md)). An Echo Corrupted Hunllef kill finishes no speed task: 38 recorded kills, in 1:46 to 3:44, left an open Corrupted Gauntlet Speed-Runner (under 6:05) undone.

That's 397 of the 655 tasks: Easy 27/41, Medium 40/64, Hard 42/89, Elite 107/166, Master 102/173, Grandmaster 79/122 (the Chambers of Xeric's 40 and the Theatre of Blood's 50 on the 305 before them). Most of the rest belong to content this server doesn't have yet (the Nightmare, the Desert Treasure II bosses) or need a boss's own mechanics reported (ToA's rooms, Doom's grubs).

From another plugin:

```js
api.emitCustomEvent("combat-achievements:complete", { player, task: "Perfect Zulrah" });   // name or id
api.emitCustomEvent("combat-achievements:kill", { player, monster: "Barrows", count });     // count: the plugin's own, optional
// The request comes back with `total`, the count it now holds; announce(total), when given, runs
// before any task finishes, so the plugin's kill-count message comes first (live's order).
api.emitCustomEvent("combat-achievements:kill", { player, monster: "Araxxor", count, announce: (total) => tell(total) });
api.emitCustomEvent("combat-achievements:has-task", request);                               // { player, task } comes back with `done`
api.onCustomEvent("combat-achievements:kill-count", ({ player, counts }) => { counts.Zulrah = kills(player); }); // at login
api.onCustomEvent("combat-achievements:personal-best", (request) => { request.best = bestTicks(request.player); });
api.onCustomEvent("combat-achievements:reset-best", (request) => { /* ... */ request.handled = true; });
```

Monster names are the cache's (enum 3970): "Zulrah", "DK: Rex", "Nightmare, The". The login kill-count answer is what makes kill-count tasks retroactive, as the Wiki says they were.

**Admin command:**
- `::ca complete <task name|id>` finishes a task through the real path;
- `::ca kc <monster> <n>` sets a kill count;
- `::ca reset` clears everything.

## The cache

| What | Where |
| --- | --- |
| Tasks | Enums 3981–3986, one per tier → task struct: 1306 id, 1308 name, 1309 description, 1310 tier (1–6), 1311 type (enum 3968), 1312 monster (enum 3970) |
| Tier rewards | Enum 3980 → struct: 1330 name, 1333 antique lamp, 1335 Ghommal's hilt, 1337–1339 the unlocks it shows |
| Bosses list | Enum 3987 → struct: 1313 name, 1315 monster, 1317 its coordinate (Locate) |
| Completion | Task N is bit N % 32 of `ca_task_completed_0..20` (varps 3116–3128, 3387, 3718, 3773, 3774, 4204, 4496, 4721, 5673; script 4834) |
| Boss kill counts, tasks done per boss | Scripts 4778 and 4780, one switch on the monster each: `yarn dump:ca-bosses` writes them to `plugins/achievements/combatachievements/data/bosses.json` |

A task is worth its tier in points. A tier unlocks at all the points of its own tasks and the tiers below: 41 / 169 / 436 / 1100 / 1965 / 2697 in our rev 241 cache, the same values live sent at login in the capture. Grandmaster is every task.

## From the captures

The rsprox captures used (https://rsprox.net/database): a 2026 capture of the interfaces being browsed, and recordings 3285 (rev 234), 1158 and 1107 (rev 237, Leagues VI) and 1693 (rev 226) for task completions and a tier being claimed.

**Login** sends every set value: the task varps; per tier `ca_tier_status_*` (0 locked, 1 unlocked, 2 claimed), `ca_lamp_claimed_*` and `ca_total_tasks_completed_*`; per boss `ca_total_tasks_completed_<boss>`; `ca_points` (14815); the six `ca_threshold_*`; and the view varbits (filters, `ca_boss_selected`, `ca_last_opened_interface`).

**A task finished**, all on one tick:
1. its `ca_task_completed_*` varp, its tier's count, `ca_points`, its boss's count, and the tier's status when the points cross its threshold;
2. `CA_ID:<id>|Congratulations, you've completed an elite combat task: <col=0cc919>{name}</col> (4 points).` The `CA_ID:` prefix is from rev 234 on; chat script 84 strips it and gives the line a "View" option;
3. on an unlock: `You've completed enough Combat Achievement tasks to unlock Easy Tier rewards! You can now claim your rewards from Ghommal.` (the captures were Leagues and Grid Master worlds naming their own NPCs; Ghommal is ours);
4. the popup: `notification_display` (660) and script 3343 `["Combat Task Completed!", "Task Completed: <col=ffffff>{name}</col> (4 points)", 14733725]`, with jingle 76 (4,974 ms). It closes 13 ticks later, and a waiting popup opens 2 ticks after that. Popups queue through `plugins/interface/Notifications.plugin.js` (`notification:show`), which the collection log uses too. `ca_task_popup` (varbit 12455) = 1 is taken as "no popup"; popups showed while it was 0.

**The interfaces**, all opened as the main modal (161:16). From the account summary (712:3, row 5, op1) the last screen used opens, after script 2524 `[-1, -1]`. The burger menu (slots 10 Overview, 12 Tasks, 14 Bosses, 16 Rewards) closes one screen and opens the next. Each sets `ca_last_opened_interface` (17940): 0 overview, 1 tasks, 2 rewards, 3 bosses, 4 boss.

| Screen | Group | Events (OP1 unless noted) | Clicks |
| --- | --- | --- | --- |
| Overview | 717 | burger 17 (12–16), tiers 8 (0–5) | a tier: Tasks at that tier (`ca_task_filter_tier` 12858 = tier; the monster filter cleared) |
| Tasks | 715 | tier 30 (1–8), completed 33 (1–4), type 31 (1–8), monster 32 (1–93), list 9 (0–655), burger 25 (10–16) | dropdown sub N → its filter varbit (12858 tier, 12859 type, 12860 monster, 12861 completed) = N − 1; a task row is the client's |
| Bosses | 716 | burger 23 (10–16), list 15 (0–71, pause button + OP1) | a boss (resume, sub = its position): `ca_boss_selected` (12862), its personal best in varp 261 (−1 "N/A"), then its page opens without closing the list |
| Boss | 713 | burger 27 (10–16), stats 23 (0–1), progress bar 24 (0) | "Boss list" (stats 0): every count re-sent, then Bosses; "Reset time" (stats 1); progress bar: Tasks filtered to the boss; "Locate" (713:9): the world map, then script 3331 `[595:3, coord, -1]`; "Collection-log" (713:13): the boss page closes and the log opens at its category |
| Rewards | 714 | burger 16 (10–16), tiers 17 (0–5) | a tier: `ca_last_reward_tier_selected` (17941) |

A collection log boss's **Combat Achievements** button (621:21) closes the log and opens that boss's page. There's no capture of that click, so the order is inferred.

**Claiming a tier** (rec 1107, from the Leagues tutor; Ghommal's lines are his Wiki transcript, already in `npc-dialogues.json`):
- "Can I claim some combat achievement rewards?" → "I've completed some more Combat Achievement tasks!" → "You'll be expecting your easy rewards?" → "Yes please!".
- Continuing past "Yes please!" sets `ca_tier_status_easy` 1 → 2 and `ca_lamp_claimed_easy` 0 → 1, and the inventory gets the antique lamp and Ghommal's hilt 1 as "There you go..." opens.
- Rubbing the lamp opens `xpreward` with varp 261 = 20 (its level), and the box says "<col=0000ff>Your wish has been granted!</col> You have been awarded 5,000 Runecraft experience!".
- Lamp experience and levels per tier are from the Wiki: 5k/20, 10k/30, 15k/40, 25k/50, 35k/60, 50k/70. Master also gives Ghommal's lucky penny (Wiki).

Ghommal plays the transcript's "combat-achievement-rewards" variant while a tier waits. Its conditions are answered here: the lowest waiting tier, and whether the inventory has room.

## Ghommal's hilts

`plugins/items/GhommalsHilts.plugin.js` (#7976) handles Ghommal's hilts 1–6 and Ghommal's avernic defenders 5 and 6, plain and locked.

- **Teleports.** Every hilt has Trollheim, and hilts 4–6 Mor Ul Rek too, in the inventory and worn (cache params 451 and 452). A defender has both worn, and behind Destinations: "Where would you like to go?" with "Trollheim." and "Mor Ul Rek." (rsprox 3284 and 819).
- **Per day** (Wiki): Trollheim 3 on hilt 1, 5 on hilt 2, unlimited from hilt 3; Mor Ul Rek 3 on hilt 4, 5 on hilt 5, unlimited on hilt 6. The hilts share one count per destination, sent in `ca_teleport_count_trollheim` and `ca_teleport_count_morulrek` (three bits each, so they stop at 7). Unlimited teleports count too (rsprox 3284: 0 → 1 on landing). The count clears at 00:00 UTC; the agent's `advance_time` moves it with the clock.
- **Lower tiers.** A hilt above the tier the points reach now teleports with that tier's allowance, and not at all where that tier has none (Wiki: Combat Achievements, "Higher-tiered versions of Ghommal's hilt can still be activated to teleport").
- **Mor Ul Rek** lands at 2554,5130 in the inner city (RuneLite Shortest Path; the Wiki says south-east of the bank). `MorUiRek.plugin.js` decides who may go there; without access the hilt says "You need to have shown a fire cape to Tzhaar-Ket to use this teleport." (Wiki).
- **The cast** (rsprox 3284 and 819): the tier's `combat_achievements_teleport_*` seq and spotanim with area sound 200 (delay 65, radius 10) on the click's tick; landing four ticks later with the reappear seq and spotanim; the animation reset the tick after. No busy varbit and no message. Female characters use the `woman_` seqs (rsprox 2606), defenders the `_avernic` ones. The seqs put the hilt or defender in hand themselves.
- **Wielding** needs the item's tier: its rewards claimed and the points still reaching it, as the other tier perks check. "You need to have completed the Master tier of Combat Achievement rewards to use this item." (Wiki: hilt and defender 5).
- **Losing the tier.** New tasks can raise a tier's points above a player's between two logins. A worn hilt or defender whose tier is no longer reached then comes off at the end of the login, into the inventory. With a full inventory it lies on the floor under the player a tick later, theirs, with "As you were no longer eligible to hold your hilt, it was dropped to the floor." (Wiki, Ghommal's avernic defender 6, the only page that tells of it; its line says "hilt", so the hilts and the other defenders do the same here). The Wiki quotes no line for the first case and none is sent. Preset copies stay on, and so does everything while the Combat Achievements plugin is off.
- **Combining.** Hilt 5 or 6 on an Avernic defender, or the locked one, makes the matching Ghommal's avernic defender under the same condition: "You need to have completed the Master tier of Combat Achievements to combine a Ghommal's hilt 5." (Wiki). Dismantle gives both back. The boxes' lines are the defender transcript's. Preset copies do neither.
- **Barrows.** A worn hilt 2–6, or a defender, stops the Prayer drain while the Medium tier is held (Wiki: Medium's reward; see [barrows-prayer.md](barrows-prayer.md)).

Ours, with no capture or Wiki line to go by:

- The limited teleports' lines, "You have used 1 of your 3 Trollheim teleports for today." and "You have already used all 3 of your Trollheim teleports for today.", follow the diary teleports' (Ardougne cloak 2's is captured). The unlimited one sends none (captured).
- Mor Ul Rek uses the `_red` spotanims. Trollheim's are the plain ones (rsprox 3284), and rsprox.net has the red ones only at tiers 4 and 6, tiers with Mor Ul Rek. No capture shows a Mor Ul Rek landing.
- Trollheim lands on a free tile of 2898–2899, 3709–3710: the smallest square holding both captured landings (2898,3710 and 2898,3709) and Shortest Path's 2899,3710.
- Hilt 6 and its defenders say "Grandmaster" where hilt 5 says "Master".
- Hilts 1–4 need their tiers to wield too, by the Wiki's "rewards for the appropriate tiers are disabled and become unequippable until the new point requirement is met".
- A teleport the current tier doesn't allow at all says the wield line of the first tier that has it.

### A Slayer helmet's look

Wiki: Transcript:Laidee Gnonock; Ghommal; the Tztok, Vampyric and Tzkal slayer helmets' pages. No recording was found of it.
`combatachievements/SlayerHelmets.CombatAchievements.js`; the helmet itself changes in `SlayerHelmet.plugin.js`.

- Laidee Gnonock and Ghommal give a plain Slayer helmet, imbued or not, the look of a boss: TzTok-Jad with the elite
  rewards claimed, Verzik Vitur with the master's and, from Laidee only, TzKal-Zuk with the grandmaster's. It is free, by
  their Combat Achievements talk or by using the helmet on them. An imbued helmet stays imbued, and a Nightmare Zone, Soul Wars or Emir's Arena one keeps its kind.
- A tier whose points the player no longer has (its threshold rose) gives no look, and a Tzkal helmet no boost: "rewards for
  the appropriate tiers are disabled" (Wiki, Combat Achievements).
- Such a helmet also can't be put on while its tier's rewards aren't held (the same page: they "become unequippable until
  the new point requirement is met"), from the inventory, the bank's worn-items panel or a preset. The refusal is the line
  the Wiki quotes for Ghommal's hilt 5; for a helmet it is ours.
- One already worn turns into the helmet it was made from at the next login and stays on, with "As you were no longer
  eligible to wear your helm, it was reverted to its default state." (Wiki, Tzkal slayer helmet (i)). It keeps its imbue and
  where that came from. One in the inventory or the bank keeps its look.
- Without a plain helmet they say "You don't appear to have any regular Slayer Helmets in your inventory.". Any other item
  used on them gets "What do you expect me to do with this?".
- A Tzkal helmet shown to TzHaar-Ket-Keh boosts in the Inferno and the Fight Cave without a task ([inferno.md](inferno.md)).
- **Ours:**
  - the Wiki says a worn helmet turns back only of the imbued Tzkal one, when new tasks release. Here every form of the three
    looks does, at a login;
  - the menu has only the looks whose rewards are claimed (the transcript lists all three);
  - the helmet changes as "There you go." opens, and not at all if he is gone, the player is dead or they are more than 5
    tiles apart when the look is picked;
  - a talk changes the first plain helmet carried, a helmet used on them that very one, also when it has been moved to
    another slot since;
  - while another tier waits to be claimed, both have only the claim talk (see above), and the option follows its one
    option there. The Wiki's transcript of Laidee has both in his one menu;
  - a helmet that already has a look gets no other: his transcript says "regular Slayer Helmets", though the Slayer helmet's
    page has it that "Players may freely change this recolour at any time by speaking with Ghommal";
  - Ghommal speaks Laidee's words and his option stands where Laidee's does: the Wiki has him offer it, but his
    transcript has no words for it.

Not modelled: the defender breaking on a PvP death.

## Not modelled

- **Tasks for content this server doesn't have,** and the per-boss mechanics no plugin reports yet (see above).
- **The other tier perks** (better clue chances, Slayer, GWD, cannon and Pest Control boosts). They belong to their own plugins. The hilts and the Slayer helmet's looks are above.
- **Replacing lost rewards** (Laidee's "Could I reclaim some rewards?" gives nothing yet), and handing in an older hilt.
- **The Combat Achievements settings** (`ca_failure_notifications_enabled` and the rest) and failure messages.

## Reward claim parity (26 October 2026)

- Both Ghommal and his post-While Guthix Sleeps replacement Laidee Gnonock run
  their canonical reward variants. All initial tiers work at the appropriate NPC;
  this does not implement the separate lost-hilt reclaim interface.
- Native confirmation retains the original nearby, registered reward NPC
  context. Death, trade, placement, teleport, forced movement, ownership changes
  or leaving the conversation's range cannot grant a delayed bundle.
- The lamp/hilt/penny bundle is planned in a real copied Inventory before either
  inventory or tier entitlement changes. Exact-fit bags work; failed bundles stay
  unclaimed. Master still includes the nonstackable lucky penny.
- Lamp confirmation rechecks the earned tier, exact item object/ID/slot, metadata,
  life/status/movement and skill requirement. Logout clears pending requests;
  refused XP keeps the lamp. Successful consumption requests a persistence save.
- Six new real-object native tests cover Ghommal tiers1–5, Laidee tiers1–6, duplicate
  continuation, full/exact-fit bags, delayed state changes, item replacement and
  logout. Together with the existing framework tests, the focused suite passes26.
- Independent Codex review found no gameplay blocker within this phase. It asked
  to narrow an inherited comment equating all worlds with a League recording; the
  comment now attributes only the observed LeagueVI tutor packet behavior.
- Sources: RSProx237/01107 for the Easy claim and lamp; current Wiki
  [Laidee Gnonock](https://oldschool.runescape.wiki/w/Laidee_Gnonock),
  [Ghommal](https://oldschool.runescape.wiki/w/Ghommal), and
  [Antique lamp](https://oldschool.runescape.wiki/w/Antique_lamp) for normal-world
  roles and reward rules. No generated dialogue/index data was edited.

Reclaim UI, current lucky-penny consumption/charge effects and other tier perks
remain separate follow-ups; this phase does not certify the whole tracker item.

Native worktree checks: the prepared QA account claimed Easy and then the remaining tiers through Ghommal’s complete canonical conversation, used its earned lamp for exactly5,000 Runecraft XP, and retained inventory/tier/XP state after relog. This uses a prepared completion-bit state, not a natural completion of655 tasks. The live walkthrough caught a lazy dialogue condition reading a cleared claim after the grant; its new regression fails before the fix and passes after it. The successful result is retained only until that condition is consumed, so the success text no longer becomes a false no-space warning. Codex re-review cleared it.

Laidee's spawn (13647) is a multi-NPC on the current cache: Laidee takes the place of Ghommal in While Guthix Sleeps, once all seven of the fellowship are recruited (played on 24 December 2026, with the quest done).

Final complete suite after the real dialogue regression and legacy thrall fixture update:8,670/8,670 pass,0 failures/skips (node --test --test-concurrency=4 tests/). All owned native QA worlds are stopped.
