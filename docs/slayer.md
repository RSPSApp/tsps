# Slayer

Slayer is built from the cache's own Slayer tables, with the player's state in the client's
Slayer varps, so the cache's scripts (the Rewards interface, the task overlay) read it directly.
The plugin is `server/plugins/skills/Slayer.plugin.js`; its units are in
`server/plugins/skills/slayer/`, and the data the cache lacks is in `server/plugins/skills/data/`.

## Units

| Unit | Does |
| --- | --- |
| `Data.Slayer.js` | Reads the tables below, the masters file and the areas file |
| `State.Slayer.js` | Reads and writes the Slayer varps and varbits; saves them as one snapshot |
| `Tasks.Slayer.js` | Assigning, counting kills, completing, points and streaks |
| `Masters.Slayer.js` | The Assignment, Trade and Rewards options, and the masters' Wiki transcripts |
| `Choice.Slayer.js` | Mortimer's task choice |
| `Offer.Slayer.js` | A choice of tasks with a typed kill count, where content offers one (`slayer:task-offer`) |
| `Combat.Slayer.js` | The Slayer level needed to attack |
| `Checks.Slayer.js` | The enchanted (and eternal) gem's and slayer ring's Check |
| `Partner.Slayer.js` | Slayer Partners: the `slayer_partner` panel, the invitation, and the partnership |
| `PartnerStore.Slayer.js` | The partnerships, both sides in one file (`data/saves/slayer-partners.json`) |
| `Helper.Slayer.js` | The Slayer helper overlay: opened by the gem's Check, an assignment or a task kill |
| `Rewards.Slayer.js` | The Slayer Rewards interface |
| `Equipment.Slayer.js` | Protective gear; kurask and turoth weaknesses; monsters only harmed with an item worn or carried |
| `CaveHorror.Slayer.js` | Cave horrors' scream and magical melee |
| `WallBeast.Slayer.js` | Wall beasts' grab, the helmet repelling it, and the beast going back into the wall |
| `WarpedCreatures.Slayer.js` | Warped terrorbirds' shots and bites, and ringing the crystal chime |
| `SlaughterBracelet.Slayer.js` | Bracelet of slaughter effects, shared charges, Check and Break |
| `ExpeditiousBracelet.Slayer.js` | Expeditious bracelet: double kill credit, shared charges, Check and Break |
| `Molanisk.Slayer.js` | Molanisks on their walls, and the Slayer bell that brings them down |
| `Finishers.Slayer.js` | Rock hammer, bag of salt, ice cooler, fungicide spray |
| `Superiors.Slayer.js` | Superior monsters |
| `Keys.Slayer.js` | Brimstone and Larran's keys and the Slayer's enchantment from Konar's and Krystilia's task kills |
| `NotedDrops.Slayer.js` | Duly Noted: noted mithril bars from mithril dragons on assignment |

## From the cache

- **`slayer_task` (table 113):** every task: its id (the `slayer_target` varp's value), names,
  the combat level and stats it needs, its extension unlock and range, and the unlock that removes
  it.
- **`slayer_master_task` (114):** each master's tasks with weights and amounts, Konar's areas, and
  the unlock a row needs (Like a Boss for the Boss task).
- **`slayer_area` (115):** Konar's areas: their text ("in the Catacombs of Kourend") and hint.
- **`slayer_task_sublist` (116):** the bosses behind the Boss task.
- **`slayer_unlock` (117):** every unlock: its bit, cost, name and Rewards tab.
- **`slayer_master_task.modifier`:** Mortimer's modifiers per task as (id, min, max) triples; a
  negative range (`2,-15,-30`) shortens the task.
- **`slayer_modifiers` (131):** the five modifiers and the Mortimer tasks each needs: Slayer points
  and quantity from the start, clue scrolls at 15, superior uniques at 25, Slayer XP at 40.
- **`slayer_task_choice` (236):** Mortimer's choice, drawn by script 9739 from the
  `slayer_choose_*` varbits, with the amount range and a third choice at 50 Mortimer tasks.
- **NPC param 50:** the task a monster counts for. Mutated bloodveld count for Bloodveld. Each
  task's Slayer level is the most common level among its attackable monsters.
- **Enums 840-842:** the Rewards Buy tab's items, amounts and prices.
- **Scripts:** Slayer Rewards' confirm slots (414, 423, 426), the block costs (823), cancel costs
  (9741), and the block slots' quest point requirements (9738).

## Not in the cache

- **`slayer-masters.json`:** each master's names, requirements and points per task (Wiki, Slayer
  Master), the streak multipliers, the NPCs of the Boss task's bosses, and the sub-tasks whose
  monsters carry their parent's task id (fever spiders, metal dragons, araxytes), the monsters the
  Wiki lists for a task but the cache gives another one, or none (the revenants and the death wing for Ghosts,
  zogres, skogres and mogres for Ogres, frenzied ice trolls for Trolls, and the skeleton hellhounds
  of In Search of the Myreque, Vet'ion and Calvar'ion for Hellhounds), and the quests each task
  needs (Wiki, Slayer task). An entry is a name, or an NPC id where a monster that doesn't count
  shares the name: the Nightmare Zone's Skeleton Hellhound (6387) gives nothing.
- **Diary points:** a master's `diaryPoints` replace its points per task once that diary tier is
  complete (asked with `diary:is-complete`): Nieve and Steve give 15 with the elite Western
  Provinces Diary, Konar 20 with the elite Kourend & Kebos Diary. The streak milestones multiply
  the raised points (Wiki, Slayer reward point).
- **`slayer-areas.json`:** boxes around Konar's areas (`boxes`), and the lairs of the bosses the
  Wiki's Konar quo Maten lists as alternatives there (`bossBoxes`): a kill in either counts, but a
  league opens an area by its `boxes` alone. A lair that is a copy of the map (Amoxliatl's, Skotizo's) stands
  elsewhere, so no box holds it: its plugin answers `slayer:task-area-match`. Tests check that every Konar task has spawns inside
  each of its areas, and that the monsters the Wiki places in an area count there
  (`tests/konar-areas.test.cjs`).
- **`slayer-gear.json`, `slayer-finishers.json`, `slayer-superiors.json`:** protective gear,
  finishing items and superiors, from the Wiki.

## Client state

- **Combat bracelet:** a charged one tells its wearer the count every 10 kills ([Wiki](https://oldschool.runescape.wiki/w/Combat_bracelet)),
  as the count changes to a multiple of 10 ([recorded](https://rsprox.com/recordings/9fea59ec00954c7b9f854a9521545510/?from=2875&to=2879#t2877)).
  Unrecorded, so silent: a partner's kill, and extra credit that steps over a multiple of 10.
- **Task:** varps `slayer_count`, `slayer_target`, `slayer_count_original` and `slayer_area`;
  varbits `slayer_master` and `slayer_target_bossid`.
- **Progress:** varbits `slayer_points`, `slayer_tasks_completed` and
  `slayer_wilderness_tasks_completed`.
- **Unlocks:** bits of `slayer_rewards_unlocks`, `..._unlocks1` and `..._unlocks2`, indexed by the
  unlock's bit. The unlock varbits (`slayer_helm_unlocked`, ...) sit on those bits.
- **Blocks:** varbits `slayer_blocked_<master>_1..6` and `_diary`.
- **Combat checks:** varbit `combat_level_reqs_disabled`.
- **Slayer helper:** varbit `current_helper` (3 while it shows; not saved) and the Settings toggle
  `slayer_helper_disabled`.
- **Mortimer:** varbits `slayer_modifier_id`, `_value` and `_negative` (the task's modifier),
  `slayer_choose_task_1..3` with `_boss_id`, `_modifier_id`, `_modifier_value` and
  `_modifier_negative`, `slayer_choose_rolled_master`, `mortimer_introduction`; varp
  `slayer_mortimer_tasks_completed`.

They are saved as one snapshot attribute (`slayer:varps`) and sent again on login. The old
plugin's attributes (`slayer:task`, `slayer:points`, `slayer:streak`) are cleared on login, so
old tasks are gone.

## Rules

### Assigning

A master only assigns rows the player qualifies for:

- the task's Slayer level;
- its combat level, unless combat checks are off (Krystilia never checks). `slayer:task-combat` lets content change it
  and set a highest level, which counts with the checks off too (Demonic Pacts);
- its stat requirements;
- its required unlock, and no unlock that removes it;
- its quests: any one of them complete (Abyssal demons take Priest in Peril or Fairytale II), or
  only started where the Wiki needs a quest partly done (Dragon Slayer I for the dragons, Olaf's
  Quest for brine rats...). A quest tsps doesn't have yet doesn't block its task, so Venators
  (The Blood Moon Rises) aren't in the list;
- not blocked with that master.

A row is picked by weight. Its amount is the row's range, or the extension's range with that
unlock. Konar also picks one of the task's areas. The Boss task picks a boss the player has the
levels for, 3-35 kills (Wiki; in OSRS the player chooses the amount). A master with a `bosses`
list in `slayer-masters.json` picks only from it: Krystilia's are the Wilderness bosses (Wiki,
Krystilia: not the Abyssal Sire or the King Black Dragon).

### Mortimer

- **Choice:** instead of assigning, Mortimer rolls two different tasks (three after 50 of his
  tasks), each with one modifier, and opens his choice. Closing it keeps the roll; he offers the
  same tasks until one is picked, and the other masters refuse while it waits (Wiki: "Hmm... It
  appears as though Mortimer has provided you with a task choice, you must go to them in order to
  pick.").
- **Modifiers:** one of the task's, from those the player has done enough Mortimer tasks for, its
  value a multiple of 5 in the task's range (Wiki).
  - Slayer points: the points the task gives on completion (his tasks give no others).
  - Quantity: added to, or taken from, the rolled amount.
  - Clue scrolls: clue scroll drops on the task are that much likelier.
  - Superior uniques: superiors on the task roll their unique tables that much likelier.
  - Slayer XP: kills on the task, superiors included, give that much more Slayer XP.
- **Completing:** his tasks add to his own streak and give their points modifier, with no streak
  multiplier.
- **Talk:** his transcript's assignment opens the choice; after the pick he says the line for the
  task's modifier, then offers tips, cancelling (100 points, only to a player who has them; "(0 Points)"
  where a league's relic makes it free, as at every master) or "Okay, great!". Cancelling takes the points and the task, then "Your task has been cancelled.", "Okay, great!" and
  the other masters' "Good luck! Don't forget to come back when you need a new assignment." (the Wiki has "when
  you when a new assignment" there, and the usual words two lines below).

### Offered choices (`slayer:task-offer`)

- Asked whenever a master other than Mortimer would assign (the Assignment option, the
  transcript's assignment step, Turael's replacement, a remote assignment). An answer gives how
  many tasks, the kill count range the player types, and whether one is a boss task (with a
  `bossAllowed(task)` filter). Demonic Pacts' Culling Spree answers it: three tasks, one a boss
  from the unlocked areas with Like a Boss, 5-200 kills (Wiki).
- The talk ends and a chatbox menu lists the tasks; a pick asks for the count (an amount
  prompt that takes 0 and negatives so it can refuse them). Out of range assigns nothing; the
  roll is saved (`slayer:offered-tasks`) and offered again until any task is assigned. A pick
  is set as the master would set it (Konar's area, the master's streak and points).

### TzTok-Jad and TzKal-Zuk (Hot Stuff)

- **The offer:** with Hot Stuff, a TzHaar task from Chaeldar, Nieve/Steve or Duradel/Kuradal (the
  three masters whose rows give it) is not said as a task line. The master offers the bosses in its
  place, with the lines and menu of rsprox 75 (Mazchna, Leagues V) and 198 (Duradel): "Ah... Tzhaar...
  as you are undertaking this task alone, for an extra reward you could choose to slay TzTok-Jad or
  TzKal-Zuk instead of the TzHaar.", then "Switch task to TzKal-Zuk.", "Switch task to TzTok-Jad." and
  "Keep current Tzhaar task.". Every such assignment is offered: the unlock's own text in the cache
  promises the chance, and both recorded TzHaar assignments came with it. TzKal-Zuk is offered only
  once the player's TzKal-Zuk kill count is at least 1 (Combat Achievements' count,
  `combat-achievements:count`); without it the line and menu name TzTok-Jad alone, as in 75. A task
  shared with a Slayer partner gets no offer, as the line's "alone" says. On Talk-to the offer comes
  without the praise (ours: both recordings use Assignment). `Tasks.tzhaarOffer`.
- **Keeping:** the TzHaar task is set before the offer, so "Keep current Tzhaar task." (or leaving
  the talk) keeps it. Keeping says its task line, then the menu after a new task (ours: no recording
  keeps it).
- **Swapping:** "Good luck!", then "Your new task is to kill 1 TzTok-Jad." and the menu after a new
  task (recorded). The task stays the same master's, for the streak and the points.
- **How many:** one kill. With the Master Combat Achievement rewards claimed and their points still
  held, up to 2, and up to 3 with the Grandmaster ones (Wiki: Combat Achievements). Then a swap ends
  the talk for the amount prompt "How many would you like to slay? (1-2)" (Offered choices' wording,
  ours: no recording shows more than one), and the talk's rest plays once a count in range is typed.
  Out of range says "You must choose an amount between 1 and 2." and keeps the TzHaar task.
  `Tasks.tzhaarBossMax`, `Tasks.takeTzhaarOffer`.
- **Tips:** TzKal-Zuk's is recorded (198): "You must complete the entire Inferno, including
  TzKal-Zuk. Beware, only those skilled in combat should attempt this and death will cancel your
  task." TzTok-Jad's is ours, the same line for the Fight Cave.
- **On the task:** every monster of the run, healers included, counts as on task
  (`slayer:on-task-match`, answered by the Fight Caves and the Inferno): the Slayer helmet's bonus for
  the whole run, and each kill's own Slayer XP without taking a kill off the task (Kills,
  below). TzTok-Jad gives 25,250 Slayer XP and TzKal-Zuk 101,890, each with its recorded line
  ([tzhaar-fight-cave.md](tzhaar-fight-cave.md), [inferno.md](inferno.md)). Losing the run (a death,
  the exit or leaving it any other way) ends the task without using points, and the streak is kept.

### Superior uniques

A superior rolls two unique tables, each at 1 in (200 - (Slayer level + 55)² / 125) (Wiki,
Superior slayer monster): an imbued heart (1/8), dust battlestaff (7/16) or mist battlestaff
(7/16) from the first, an eternal gem 1/8 of the time from the second. The Wiki also says either
table is equally likely; here each table is rolled on its own. Before the roll the plugin asks
`drops:chance` { player, source: "superior-slayer-monster", rules } and a rule whose pattern
matches one of a table's items multiplies that table's chance (a league's boosted drops,
[server/docs/leagues.md](https://github.com/RSPSApp/tsps/blob/main/server/docs/leagues.md)). Whether a task kill brings a superior at all
is asked first on `slayer:superior-spawn` { player, npc, unlocked, chance }: Bigger and Badder's
bit and 1 in 200, which a listener may unlock or shorten; the toggle-off always holds.

### Superiors waiting and leaving

- **Waiting:** a superior stands where it appeared until its player attacks it, except the Dreadborn Araxyte, which
  attacks first (Wiki, Superior slayer monster; `attacksFirst` in `slayer-superiors.json`). The Wiki calls the
  Basilisk Sentinel aggressive too, but the four recorded waited 14 to 17 ticks for their player's own attack (rsprox
  227/01862, ticks 10626, 12402, 13538 and 13696).
  In the recordings a King kurask stood 22 ticks (rsprox 971176, tick 28282) and an Abhorrent spectre 87 (921943,
  tick 1665) before their players swung. The King kurask and the Ancient custodian are aggressive in the NPC data, but
  start no fight as superiors. A goading potion still turns one on the player.
- **Someone else's:** attacking another player's superior is refused with "That is not your superior creature." (Wiki;
  rsprox 227/01862, tick 11449, and 227/910263).
- **Ignored:** it leaves after 200 ticks (2 minutes) without a hit from its player: seven that were never attacked
  left exactly 200 ticks after they appeared (rsprox 911856, 911884, 912038, 912123, 920480, 920866, 921402), and
  one 200 ticks after the last hit on it (921119, ticks 19429 and 19629). A hit already on its way lands first, so
  a killing one still counts (ours, also when its player is gone).
- **Left behind:** every 50 ticks (30 seconds) it looks for its player, and leaves if they have logged out, died or
  gone (Wiki, Mod Ash). A player back before that finds it still there and still theirs, also after logging in again
  (Wiki, update of 1 November 2017).
- **One at a time:** while a player's superior stands, their kills bring no other, though two may appear on the same
  tick (Wiki).
- **Ours:** the 50 ticks count from when it appeared, and a player more than 15 tiles away, or on another plane, has
  left it.

### Kills

- **Counting:** a kill counts when the monster counts for the task. Konar's kills must be in her
  area or one of its bosses' lairs, and Krystilia's in the Wilderness.
- **XP:** the monster's own Slayer XP (`Experience.Slayer.js`), which is often, but not always, its hitpoints: a dark
  beast has 220 and gives 225.4. It is `monsters-complete.json`'s `slayer_xp`, from the Wiki's infoboxes; the
  hitpoints stand in where that has none. `slayer-recorded-xp.json` holds the monsters whose recorded kills differ from
  it. Live tells each kill's worth in varbit 13670 (`xptracker_slayer_lastkillxp`, in tenths): over the 1,021
  recordings that send it, nearly every monster gives the Wiki's value, such as 107.6 from 1,045 suqahs (105 hitpoints),
  123 from 2,259 wyrms (120) and 153.6 from 1,498 level 109 fire giants (150).
  The table's recordings are mostly not from ordinary worlds: rsprox revision 227 is Leagues V, 234 and 235 are Grid
  Master and 241/911427 is a permanent Deadman world; only 241/911656 and 243/922394 are ordinary ones. The counter is
  the value before the world's multiplier (the XP drop was 16 times it on most Leagues V kills, 15 times on most Grid
  Master ones and the same on ordinary worlds), so the mode does not change it. A later update can: the Abyssal Sire
  gives 450 in the Leagues V recordings and 478 in 237/1156, so an older value can be out of date.
- **Shared by two players** (Wiki, Slayer/Experience table): half the XP goes to the player who dealt the most
  damage and half to the one who attacked last, each rounded down to one decimal; one who did both gets it all.
  Recordings agree: half the XP and one kill off the task for the last hit without the loot (rsprox 922948 tick 7867)
  and for a player who got the loot (900105 tick 18241).
  - **Attacked last** is the last attack made, not the last to land: a 0 counts, also while another player's arrow is
    still in the air. Burns, poison, recoil and thralls are no attack. `Combat.getLastToAttack`, sent with the death
    event as `lastToAttack`. Like damage, an attack counts for 60 seconds, and until its player leaves the world (ours).
  - **Each player's own task:** the kill takes one off each task it counts for, with that player's bracelet, unlocks
    and roll for a superior (Wiki, Superior slayer monster: any player with partial credit). A half whose player has no
    task for the monster goes to nobody.
  - **The loot** is still the most damage's alone, and so is the roll for a brimstone or Larran's key or a Slayer's
    enchantment (ours). A Chaos Temple zombie pirate's loot can go to an Ironman group instead (`docs/ironman.md`); then
    nobody has that roll.
  - **Ironmen** another player helped get half at most, even with the most damage and the last attack: `docs/ironman.md`.
    Content can lower a player's share the same way, on `slayer:kill-share` `{ player, damagers, share }`.
- **Counted as the task's by an encounter** (`slayer:on-task-match`: the Fight Caves' monsters on a
  TzTok-Jad task, the Inferno's on a TzKal-Zuk one): the monster's own Slayer XP, added to
  the task's XP for its completion line, and no kill taken off the task (Wiki, Slayer task/TzHaar:
  25,250 from Jad and 11,760 from the waves and healers; rsprox 83 and 198 give each of them XP).
  A minion the task's own names cover (Araxxor's eggs and araxytes, on Spiders) also answers `counted: false` to
  `slayer:target-eligible`, so its kill doesn't count twice ([araxxor.md](araxxor.md)). With a relic that counts every
  Slayer monster as on task, such a kill also sends `slayer:task-kill` (`offTask: true`), with no second XP.
- **Boss-door task requirements:** a boss door or lair that asks for a monster's Slayer task (`slayer:task-waived`) is waived by a relic that leaves the player always on task (Slayer Master): Araxxor's web tunnel and lair, and the Dagannoth Kings' Slayer entrance. The Wilderness boss lairs ask for the medium Wilderness Diary or a boss task of that boss, not a monster task, so the relic does not open them.
- **Morytania Diary:** a completed Morytania Diary tier gives 2.5/5/7.5/10% (easy to elite) more Slayer XP for a task kill in the Slayer Tower (a kill the Slayer Master relic counts as on task too), with the legs worn or not: the Wiki lists it as a reward of its own, apart from the legs (it says "completed" on the Slayer changes and "claiming" on the legs page; completion is used, as for the Karamja Tokkul perk). The tower is the floors (Slayer area 9's first box), the basement (`SlayerTower.plugin.js` bounds, inferred to count) and the Grotesque Guardians' roof, so Dusk's 1,350 XP is boosted too. Stacking with Mortimer's XP modifier is not on the Wiki; they multiply. `MorytaniaDiary.Slayer.js`.
- **Keys (Wiki: Brimstone key, Larran's key):** a kill that counts for a Konar task may drop a
  brimstone key, one for a Krystilia task a Larran's key, at a chance set by the monster's combat
  level (1 in 2,060 at level 1 up to 1 in 50 from level 350 for brimstone; 1 in 1,972 to 1 in 50
  for Larran's). Monsters with a Slayer level are 20% likelier, and Larran's keys a further 15%
  inside the Wilderness Slayer Cave. Ents never drop a Larran's key ([Wiki](https://oldschool.runescape.wiki/w/Ent),
  from Mod Ash: "they do not drop looting bags or Larran's keys"), though they do drop the enchantment below.
  A superior on such a task always drops its key. The keys are
  on no monster's drop table: `NpcDrops` strips the Wiki's "Konar task bonus" rows, which dropped
  a brimstone key from every superior kill, on task or not. A key is part of the kill's own loot, first in it, so
  whatever hears of that loot hears of the key: the loot tracker and the chat's loot messages (rsprox 2960 tick 1149,
  main game: "Untradeable drop: Brimstone key", and the key first in the kill's loot tracker entry; so on all 182 kills
  with a key in rsprox 3329 and 821, Grid Master event worlds, and rsprox.com 387b0757f46c45e29ae209dbb689dc90 tick
  4567, a Deadman world, for Larran's).
  It is rolled on `npc-drops:add`, before the kill is credited, and lies where the loot does: the Alchemical Hydra's
  comes 10 ticks after the Slayer credit, Vorkath's 6. A plugin that rolls a monster's loot itself on its death asks for
  it on `slayer:kill-drops` `{ player, npc, npcId, drops }` (the Wilderness bosses, the revenants). A Wilderness boss's
  lair is told of its other drops, not of a key: rsprox 829 tick 2901 (Artio) and 3376 tick 2796 (Venenatis) tell its
  owner alone. Where the loot comes later than the death (the Maggot King's, Araxxor's and the Royal Titans' corpses, a
  sea creature's harvest), the key still lies where the monster died, and the loot tracker isn't told. Only the Maggot
  King's lies elsewhere, in the player's arena ([maggot-king.md](maggot-king.md)).
- **Slayer's enchantment ([Wiki](https://oldschool.runescape.wiki/w/Slayer%27s_enchantment), from Mod Ash):** a kill that
  counts for a Krystilia task may also drop one, on a roll of its own beside Larran's key: 1 in 320 - floor(0.8 x
  hitpoints), hitpoints counted to 300 (so 1 in 80 at best), and 1 in 30 from a boss (NPC param 1361, which marks the ten
  bosses whose pages say so). A Slayer level, the cave or a superior changes nothing. rsprox 1545 tick 6262 (main game)
  shows one land after a bear's bones and before its meat and fur, so it comes second in the loot (no other recording
  found shows one beside other drops); rsprox.com c16ac862f61549bda93b1ec202095cef tick 4956 (a Deadman world, on
  Krystilia's task) tells the loot tracker of a giant spider's. `NpcDrops` strips the Wiki's rows for it from the
  imported tables: the level 130 bandit's, which dropped it on any kill, and the ent's, which isn't in use (the ent's
  loot is in the trunk it leaves). Leagues' `slayer:keys-anywhere` gives keys only: rsprox 820, 821, 829, 3376 and 3395
  (Grid Master event worlds) tell the loot tracker of 6,798 kills with 121 Larran's keys and no enchantment.
- **Duly Noted (Wiki, Slayer Rewards and Mithril dragon):** with the unlock, mithril dragons drop their
  mithril bars noted while they count for the assignment, whether it is mithril dragons or metal
  dragons. A bonus that only counts them as on task does not note the bars.

### Cave horrors

Sources: Wiki [Cave horror](https://oldschool.runescape.wiki/w/Cave_horror),
[Cave abomination](https://oldschool.runescape.wiki/w/Cave_abomination),
[Witchwood icon](https://oldschool.runescape.wiki/w/Witchwood_icon) and
[Magical melee](https://oldschool.runescape.wiki/w/Magical_melee); rsprox captures 4053 and 4066
(Leagues VI), 3279 (an event world) and 1846 (Leagues V). `CaveHorror.Slayer.js`.

- **Scream (no witchwood icon worn):** every attack is the scream. The horror plays its howl
  (`harmless_island_cave_horror_howl`, 4237), the player plays `steam_head_play` (2835) and the
  hit lands on that tick, every 4 ticks (recordings 4053 and 4066: howl, steam head and the
  hitsplat on one tick; recording 4053 has them 4 ticks apart; the sound 497 plays on almost
  every howl tick). It always hits for a tenth of the player's *base* Hitpoints level, rounded down, whatever
  they wear (Wiki). Protect from Melee turns it into a 0 (recordings 3279, 4053 and 4066 show a 0 splat on
  the scream ticks while the prayer is up). Unprotected, recording 1846 shows the splat three times, always 8;
  it does not show the base level, so the tenth is the Wiki's.
- **With the icon:** the horror picks the scream or a kick at random for each attack; a kick is
  followed by a 4-tick wait and a scream by a 5-tick one (Wiki). The scream then rolls as a regular
  attack. The kick is the horror's own attack animation (4234/4235 in the captures).
- **Regular attacks are magical melee:** accuracy rolls against the player's Magic defence, and
  Protect from Melee blocks them (Wiki: Magical melee). Banshees, icefiends, pyrefiends, pyrelords, bloodvelds, jellies
  and their superiors have it too (`plugins/npcs/MagicalMelee.plugin.js`). Dust devils and choke devils roll theirs
  against Ranged defence (Wiki: Ranged melee), in the same plugin.
- **The scream hits everyone beside the horror:** "any players standing next to the cave horror not already in combat
  with it", even in a single-way area (Wiki). It is the same scream for them: a tenth of their base Hitpoints level, a
  regular roll with the icon, 0 with Protect from Melee. Ours: "next to" counts corners, and it starts no fight with
  them: no auto-retaliation, and their own fight goes on. I found no recording of it. Whatever spares the horror's target from
  a hit spares them (a teleport under way, Spear Wall). Their hit is settled as the horror screams, before their clicks
  of that tick, so a prayer or teleport clicked on that very tick is too late for them; the target's is in time.
- **The cave abomination,** its superior (7401), has the same scream and magical melee (Wiki), but the icon nullifies its scream, for
  its target and for anyone beside it; its other attack still gets through. It has the horror's animations and
  sound (rsprox.net 75, ticks 35031-35084 and 35145-35207, and 4066). It attacks every 4 ticks (Wiki), after a scream too: seven
  of nine waits after one in 75, a Leagues V world, where most of the ordinary horror's are 4 as well; the horror keeps its page's 5.

### Molanisks

Ten molanisks cling to the walls of the Dorgesh-Kaan South Dungeon as locs of the map (22545), on the
Wiki's ten places (`Molanisk.Slayer.js`, `molanisks.json`). Ringing a Slayer bell within 3 tiles of one
(Wiki), with the 39 Slayer to fight it, brings it down: the loc plays the jump that starts from its pose
(6019) and becomes the empty wall (22544), and the molanisk attacks the ringer. A monster already
fighting them stops (Wiki), and in single combat no longer holds them. Other monsters are kept off until
the molanisk has them, for 8 ticks at most.

- No recording on rsprox.net or rsprox.com shows a molanisk, on a wall or off it: the ids are the cache's,
  by their reference names. One shows the bell rung, elsewhere and by another player (rsprox.com
  `f0c60b96fa0b4c73b4d2818a718b2f39`, revision 242, tick 80): the animation 6083, and no sound or message
  for the player watching.
- **Left out:** the bell's chat message. The Wiki mentions that there is one ("resounding loudly
  throughout the cavern"), not its words.
- It is aggressive towards the player who rang (Wiki) and leaves everyone else alone, as somebody below 39
  Slayer could not fight it off. When its ringer leaves it goes home. Another player who attacks it has a
  fight.
- **Ours:** a ring calls none while one is already out for that player; below 39 Slayer nothing comes
  down; the 8 ticks above; it climbs back 20 ticks after it was last fought, and is on its wall again
  20 ticks after it died or left (Wiki: "relatively quickly").
- **In a league** the dungeon is Misthalin's (Wiki, `league-areas.json`), so a master gives Molanisks only to a
  character with that area.

### Wall beasts

Sources: Wiki [Wall beast](https://oldschool.runescape.wiki/w/Wall_beast); rsprox captures 1000134
(an unprotected grab at tick 813, then a repel at 840), 1000140 (a repel at tick 410 and the fight),
1001671 (a repel at 6670) and 1001932 (a repel at 2391 while running). `WallBeast.Slayer.js`.

The seven holes in the Lumbridge Swamp Caves (`swamp_wallbeast`, from the spawns) face south (the
captures show `spawnangle=south` at five of them), so the tile below each is its front.

- **Stopping in front:** a player who ends a tick on a hole's front tile is held and faces the hole
  on the next tick, and the hand comes out the tick after that (recordings 1000134 and 1000140:
  `face_angle 1024` one tick, the grab or repel the next; 1001932: the `busy` varbit for that
  tick). Running over the tile without ending a tick on it is the Wiki's run trick and does nothing.
- **No spiny helmet or Slayer helmet** (`slayer-gear.json`'s `grab` row; any Slayer helmet
  recolour counts): the game message "A giant hand appears and grabs your head!", an in-place
  exact move (delay2 5, facing north), the player's `human_wall_beast_specialattack_start` (1809)
  and the hole's `wall_beast_specialattack_start` (1806) with sound 893; the next tick the
  `_ready` pair (1810, 1807); 9 ticks after the grab the `_end` pair (1811, 1808), the hit and the
  player is let go (recording 1000134: 813 to 822, a 15). The Wiki gives the grab a max hit of 18;
  the roll between 0 and 18 is ours. The hole never becomes attackable.
- **With the helmet:** the spam message "Your helmet repels the wall beast!", the same exact move,
  `wall_beast_specialattack_fail` (1805), sound `wall_beast_foiled` (895), and the hole turns into
  `swamp_wallbeast_combat` (Wall beast, level 49), which attacks the player. The player is not held
  any longer: in recording 1001932 the run carries on the next tick.
- **Back into the wall:** a beast that no player is attacking (from its front tile or from range;
  recording 1000140's fight is a crossbow one) for 18 ticks plays
  `wall_beast_specialattack_disappear` (1801) and is a hole again, healed (recordings 1001932:
  2391 to 2409; 1000134: 840 to 858 and 865 to 883). It never leaves its wall. Anyone still
  targeting it then stops: a hole has no Attack option.
- **Leaving mid-grab:** a held player who dies or is moved off the tile (a logout, a respawn) is
  let go without the hit, and the hole rests as after a grab. Ours: no capture shows it.
- **Its normal attacks** are ordinary: a player who took the helmet off mid-fight is not punished
  (Wiki: "Once it has started attacking normally, it can no longer grab the player's head,
  allowing a black mask to be used").
- **Coming back early** (Wiki): killing one brings back every other that is dead, as it leaves the
  world; the one by the entrance (3162, 9574) comes back when a player enters the caves, by the rope or a
  teleport. The rest wait out their ordinary respawn, the killed one included. A league world did it differently:
  in rsprox.net 75 (Leagues V, revision 227) one beast is killed five times and is back on the very tick it is
  removed each time (11848, 11899, 11949, 11992, 12035). No recording of a kill in the main game was found, so
  the main game's rule is kept, and a league world here gives its usual faster respawn.
- **Not built:** the Wiki's other way back, an uninterruptible animation begun while the beast dies, after which it
  "will respawn instantly"; the `level_change` (combat level 49) update the transformation sends; the 5-tick wait before the second grab in
  recording 1000134 (the player stood in front from tick 835, repelled at 840), which no source
  explains.

### Warped creatures

The Poison Waste Dungeon has 36 warped terrorbirds and 15 warped tortoises (`npc-spawns.json`). Their
tiles are the Wiki's. Two recordings show the dungeon: rsprox 1694 (revision 226, ticks 3918-4240) and
rsprox.com `2325d95e5ef64b31aebeca3c6ba4ca78` (revision 243, ticks 5732-6287, called 2325d95e here). In each
of them the creatures of the chambers around the quest's fight stand exactly on those tiles and the others
near them, which gives each tile its terrorbird id. One tortoise the Wiki puts on the upper floor (1476,
4237) is on the lower one in both. The Path of Glouphrie's fight has its own three birds (12499-12501),
which are not spawned with the world. They wait in the last chamber, behind the metal gate 49889 (1506,
4319, upper floor), which lets the player through and shuts (`Doors.plugin.js`, rsprox 1694 tick 4073,
2325d95e tick 6001). It works from both sides, during the quest and after it. Live moves the fight to a
copy of the chamber, with its own gate out (49891, Escape); there is no copy here.

- **Crystal chime:** without one in the inventory they take no damage (Wiki). `slayer-gear.json`'s
  `needsCarried`, applied where a hit is queued, so it pays no combat XP either. Ours: no message, since
  no recording or page has one, and the same rule for the two superiors.
- **Terrorbirds** (`warped-creatures.json`) shoot from up to 8 tiles and bite next to their target. An
  attack stopped by the right protection prayer makes them change style; one that can't reach a player
  after Protect from Missiles stops attacking (Wiki). They find players from 8 tiles and never become
  tolerant (Wiki, Mod Ash).
- **How hard:** the Wiki gives one max hit, 10, and 16 for the quest's birds and the superior. The formula
  for an NPC's max hit gives those numbers for their Strength, so they are the bite's. A shot's comes from
  the Ranged level by the same formula: 5, and 8 for the quest's birds. Both recordings stay under it: 119
  shots of the quest's birds at a player without ear protection never did more than 8 (2325d95e, ticks
  6007-6286), and a player in a Slayer helmet took no more than 2, half of 5, from the others (1694). The
  superior has no recording and follows the same rule (8).
- **Ear protection:** earmuffs or a Slayer helmet halve the shots' max hit (Wiki, Mod Ash), to 2 and 4.
  Without them the shots get through Protect from Missiles (Wiki, The Path of Glouphrie).
- **Ours:** next to an unprayed player they bite 4 times in 5 (28 of 35 in 1694); a fifth of a shot gets
  through the prayer without ear protection, so at most 1 (27 of 27 shots did nothing in 2325d95e, and a
  fifth is the least that leaves anything of a 5); the tortoises' attack is silent, as neither recording has
  one fighting back; recoil and Vengeance still hurt them without the chime.
- **The tar on the floor** (`areas/PoisonWasteDungeon.plugin.js`): running over it gives "You accidentally step in some
  sticky tar!" in red and switches run off (Wiki, The Path of Glouphrie, revision 15438957). Both come a tick
  after the running step, before the next one; that step may end on the tar or only cross it; walking does
  nothing. Four runs show it: rsprox.net 1694 (revision 226, normal world), ticks 3991 and 4050, and
  2325d95e (revision 243, normal world 394), ticks 5827 and 5923. The words and the red are the newer recording's
  (1694 has "accidently", in `e00a19`). The same runs pass a pool's thin edge
  (5826) and a loose puddle (1694, tick 4044; 5916) with nothing said. **Ours:** which of the edges they don't
  pass count: those that cover more than half their tile; a Ctrl-click's run ends as well.
- **The gas jets** (`areas/poisonwastedungeon/GasJets.PoisonWasteDungeon.js`): every 15 ticks they all blow for three
  ticks, and whoever stood on one as it blew gets "A jet of hot and sulphurous gas blasts into your face!", says
  "Ouch!" and takes 19 (1694, ticks 3929-4067; the Wiki has them hurting players). **Ours:** 19 every time, the
  only recorded hit (the Wiki gives no damage); the cycle's phase; somebody teleported onto a jet still blowing (it blocks its tile) is hit too, once a burst.
- **Leagues:** the dungeon and its creatures are Kandarin's (Wiki), so masters give the task with that area.
  The Poison Waste above, where the entrance is, is Tirannwn's (Wiki): getting there on foot needs both.

### Protective gear

`slayer-gear.json` lists the monsters that punish a player who lacks their protection. An
unprotected hit always lands (and goes through protection prayers where the Wiki says so), takes
the monster's unprotected damage and drains the listed stats.

- **Slayer helmets:** every recolour and imbued form protects like the plain helmet; the Wiki
  calls the recolours purely cosmetic (Wiki, Slayer helmet).
- **Sourhog** (Wiki, Sourhog): without reinforced goggles or a Slayer helmet its caustic saliva hits
  for 20-30, drains current Attack and Defence by 90% and the player shouts "Argh! My eyes!". Protected,
  its max hit is 6.
- **Fever spider** (Wiki, Fever spider): without Slayer gloves it hits for 12.5% of the Hitpoints
  level (the infobox's 1-12) and diseases them for 40, five times the 8 the Wiki's Disease page gives.
  rsprox.net 3034 (revision 231, a normal world) tick 64: the hit of 12, "You have become diseased!" and the
  varp at 40 on one tick. Ours: a repeated hit puts the varp back to 40 without starting the 30-tick drain
  over, or a spider's attacks would keep it from ever draining. No recording shows an unprotected sourhog hit.

### Bracelet of slaughter

[Wiki mechanics](https://oldschool.runescape.wiki/w/Bracelet_of_slaughter): while item
`BRACELET_OF_SLAUGHTER` is in the hands slot at the Slayer XP drop, a qualifying task kill has
a 25% chance to preserve the remaining count. Slayer XP, task XP accounting, superior rolls
and drops still run. TzTok-Jad and TzKal-Zuk are excluded. A preserved last kill leaves the task
active; the next kill rolls normally.

Charges belong to the player, shared by every bracelet of slaughter: the persisted attribute
`slayer:slaughter-charges` starts at 30. Only activations spend charges. Replacing, banking,
dropping or trading the bracelet does not reset the pool. The last activation resets it to 30
and removes the worn bracelet, except for a 10% regeneration roll once the Elite Combat
Achievements rewards are claimed from Ghommal (`combat-achievements:tier` answers `claimed`;
reaching the points alone is not enough). Sources: the
[bracelet page](https://oldschool.runescape.wiki/w/Bracelet_of_slaughter) (“the elite Combat
Achievements rewards add a 10% chance for the bracelet to regenerate rather than disappearing”)
and the [Elite rewards list](https://oldschool.runescape.wiki/w/Combat_Achievements#Rewards)
(“10% chance to fully recharge instead of breaking”); the Wiki says rewards are claimed from
Ghommal once the points are reached. Inventory Break consumes that exact
bracelet and resets the pool; Check works in inventory and while worn. Notes and bank
placeholders cannot use either action.

Evidence:

- User-supplied live rsprox capture `slayer/braceletofslaughter.txt`, inspected 2026-10-26:
  11 monster-kill counter increments, nine `slayer_count` decrements (54 to 45), and two
  preserved counts. At ticks 1042 and 1083 the server sends `message_game type=spam`:
  “Your bracelet of slaughter prevents your slayer count from decreasing. It has 26 charges
  left.”, then the same with 25. No `slayer_count` update occurs on those two ticks. The
  implementation sends the captured activation text on the same spam channel, after XP.
- Local `osrs-captures` index: `facts '*slaughter*'` finds the item in 103 recordings but no
  recorded item actions. It provides no Check/Break or terminal-charge transcript.
- Revision 241 cache (`osrs-241_2026-10-20`): item 21183 is the wearable bracelet, 21184 its
  note, 21185 its bank placeholder; inventory actions are Wear/Check/Break/Drop; item param
  451 is the worn Check action. No bracelet-charge varp or varbit exists by those names.
- Check, Break, depletion and regeneration **mechanics** follow the Wiki; their message wording
  (including “It then regenerates itself to full charge!” and singular-charge grammar) is not on
  the Wiki and remains unverified against live captures. No raw logs or
  account details are committed.

Regression coverage extends `server/tests/slayer.test.cjs`: real death handlers and named item
hook dispatch, 25% and 10% boundaries, last-kill XP/count behavior, shared charges, attribute
save/load, exact inventory removal, normal completion after depletion, Jad/Zuk exclusions,
and note/placeholder rejection.

Verification (2026-10-26, branch `fix/bracelet-of-slaughter`): server TypeScript build passed;
`node --test tests/slayer.test.cjs tests/slayer-helmet.test.cjs tests/combat-achievements.test.cjs`
passed all 78 tests. Omitting the bracelet kill-count integration made four new regressions
fail. The worktree client returned HTTP 200 on port 3149 and the game server listened on
43749. Live MCP checks were not completed: the OS rejected the assigned port 49849 with
`EADDRINUSE`, including an independent bind probe. No worktree port was overridden.

### Expeditious bracelet

[Wiki mechanics](https://oldschool.runescape.wiki/w/Expeditious_bracelet): while item
`EXPEDITIOUS_BRACELET` is in the hands slot at the Slayer XP drop, a task kill has a 25% chance
to count as two kills toward the task; no extra Slayer XP is given. A doubled kill that needs
only one more ends the task (the count stops at 0), and a doubled final kill is allowed. The Wiki lists
no excluded monsters.

Charges follow the bracelet of slaughter's model: the persisted attribute
`slayer:expeditious-charges` starts at 30 and is shared by every expeditious bracelet; only
activations spend one. The last activation resets the pool to 30 and removes the worn bracelet,
except for a 10% regeneration roll once the Elite Combat Achievements rewards are claimed (Wiki:
the message is “Your expeditious bracelet helps you progress your slayer task faster. It then
regenerates itself to full charge!”). Inventory Break consumes that exact bracelet and resets
the pool; Check works in inventory and while worn. Notes and placeholders (items 21178, 21179)
can use neither action.

Evidence and limits: the Wiki page above is the only source. The local rsprox index knows the
item in many recordings but has no recorded activation, Check or Break, so the wording of the
charges-left suffix, the crumble text, Check and Break is copied from the slaughter bracelet's
captured wording (recording-backed above) and is unverified for this bracelet.

Regression coverage extends `server/tests/slayer.test.cjs` (25% boundary, no extra XP, a
doubled kill finishing the task, shared charges, save/load key, Break, crumble and the 10%
regeneration boundary, note rejection); `tests/leviathan-rewards.test.cjs` initialises the unit
its task-kill path now calls.

### Completing

- **Streaks:** Krystilia's tasks add to the Wilderness streak, Mortimer's to his own. All others
  add to the standard streak.
- **Points:** none for the first four tasks. After that, the master's points (Turael, Aya and
  Spria give none), times 5, 15, 25, 35 or 50 on every 10th, 50th, 100th, 250th or 1,000th task.
  Both numbers are asked first on `slayer:task-reward` { player, master, freeTasks, multiplier }
  (Mortimer's completions ask too): a listener may lower the free tasks or multiply the points
  (a league's tier passive, [server/docs/leagues.md](https://github.com/RSPSApp/tsps/blob/main/server/docs/leagues.md)).
- **A Boss task** also gives 5,000 Slayer XP as it ends, however short it was
  ([Wiki](https://oldschool.runescape.wiki/w/Boss_Slayer)), but not to a Slayer partner who killed no boss for it (Wiki, Slayer § Changes).
  Ours: the completion line's XP stays what the kills gave. No recording on rsprox.net or rsprox.com shows a Boss task end.

### Other rules

- **Turael and Aya** offer to replace a task they wouldn't give, which resets the streak (Wiki).
  A Krystilia task always counts as one they wouldn't give, even when they assign the same monster
  (it has to be killed in the Wilderness), and replacing it resets only the Wilderness streak. The
  Wiki's Turael says such a request "will not work", but a user capture (rev 243, #8216) has Aya
  replace Krystilia's 85 skeletons with 19 cows.
- **Slayer level:** a monster with a Slayer level can't be attacked below it.

### Slayer helper

rsprox captures, rev 242 (recordings 1002084 t127, 1002067 t185-t2842, 1001683, 1001788):

- **Opens** when the enchanted gem's Check is clicked (after its two task lines), when a master
  assigns a task (the same tick as the assignment line), and on a task kill, each time only if
  it isn't showing already. The gem's Activate doesn't open it.
- **Opening:** `current_helper` 3, `helper_generic` (711) as an overlay on
  `toplevel_osrs_stretch:helper_content`, then scripts `helper_setup` [that component, 3, 148,
  308] and `helper_slayer_init`. The cache scripts draw the task from the task varps.
- **Closes** 501 ticks after it opened, however many kills came in between: `current_helper` 0,
  then the overlay closes. Completing the task doesn't close it; the next task kill after it
  closed opens it again (on the closing tick too, recording 1001788 t2702).

### Slayer Partners

Co-op Slayer (#6960): the `slayer_partner` panel (68), the invitation, and a partnership that
survives logging out. Sources: rsprox **67** (rev 227.1, a Leagues V world) and **724** (231.1),
which open the panel from the gem's inventory Partner and the worn ring's fifth op; the 2024
[update post](https://oldschool.runescape.wiki/w/Update:Slayer_Partners) and
[devblog](https://oldschool.runescape.wiki/w/Update:Re-introducing:_Slayer_Partners) with their
screenshots; Wiki [Slayer § Slayer Partners](https://oldschool.runescape.wiki/w/Slayer#Slayer_Partners).

- **Entry points:** the enchanted gem and eternal gem (`onItemAction` Partner), an equipped
  slayer ring (`jewellery:action` "Partner", from its Rub row and its fifth worn op — item param
  454), and the slayer helmet, whose item actions hand the click over as `slayer:partner`
  (`SlayerHelmet.plugin.js`).
- **Opening (captured, both recordings):** `runclientscript 2524 [-1,-1]`, `if_opensub 161:16
  id=68`, `if_settext 68:4` = `Current partner: <col=ff0000>(none)</col>`, `if_settext 68:5` =
  the rules, then `runclientscript 746 ["New partner"]`. Script 746 writes the button's label and
  its op (68:7), so the label is data, not a string sent as text.
- **Partnered:** the panel reads `Current partner: <col=ffffff><name></col>` (the name white after
  the line's orange label), drops the "Use the button" line, and
  the button's label becomes `Dismiss partner` (the devblog's partnership screenshot; live's own
  partnered panel was never recorded).
- **Inviting:** the button opens the chatbox name prompt and the typed name sends the offer. The
  inviter sees the chatbox statement `Sending partnership offer...`; the target gets a dialogue
  titled `Slayer Partner offer: <name> (<combat level>)` with `Accept.` / `Decline.` (both from
  the devblog's and the reporter's screenshots; the packets are uncaptured). Both boxes are owned
  by the offer (`withChatboxOwner` / `startDialogues(…, owner)`), so ending it — an answer, a new
  offer from the same inviter, a logout — closes those two and never a dialogue either player has
  opened since; an answer to an offer that has been replaced only tells the target it is gone.
- **Conditions (Wiki and update post):** neither player may hold a task or an unselected Mortimer
  roll, neither may already have a partner, and Irons may not partner (Group Irons may, with a
  member of their own group — asked of `ironman:mode` and `grouping:get`). A target holding a
  dialogue, an interface or a chatbox input prompt is refused with the trade request's own line (`That player is currently
  busy.`) rather than having their conversation taken over; the offer ends, and the inviter's
  statement goes with it, if the target closes it unanswered.
- **Ending:** either player dismisses from the panel. Mortimer rolling a player's tasks while
  their partner is offline or on another world ends it for both (Slayer changelog, 19 August
  2026): `Choice.Slayer.js` emits `slayer:tasks-rolled` and `Partner.Slayer.js` unpairs. Asking any
  other master for a task while the partner is offline or on another world ends it too, after a
  warning (Wiki): the first ask is refused with the warning, and asking again unpairs both and gives
  the task to the asker alone. The warning is per absence (not saved): a partner who comes back
  clears it.
- **Shared assignment** (Wiki, Slayer § Receiving a task; update post). Every master's assignment
  goes through `Tasks.assign`, which first asks `slayer:assignment-partner`:
  - **Same task, both players:** the row, boss, Konar's area and the rolled count (the asker's,
    with the asker's extension unlocks) are written to both players' task varps, and both tasks are
    marked with the other's key in the persisted `slayer:partner-task` attribute, which phase 3's
    shared kills will read. The partner, who wasn't at the master, gets a game message naming it.
  - **Which tasks:** rows the asker could get (their levels, quests, block list and unlocks, and
    content's `slayer:task-available`) that the partner can also do with their own Slayer, combat
    (their own combat-check setting) and stat levels and quests, with `slayer:task-available` asked
    for the partner too (a league's unlocked areas: the task, a boss, and for Konar an area open to
    both, which is the one picked). The partner's block list and
    unlocks don't count, except Like a Boss: a boss task needs it on both sides (changelog, 14 August
    2024), and a boss both can fight. At least 15 such rows (`MIN_PARTNER_TASKS`), or no task is
    given to either.
  - **Both without a task:** while the partner holds a task or an unpicked Mortimer roll, the asker
    is refused ("both you and your partner must cancel to receive another one"). Turael's
    replacement asks the partner gate and counts the shared tasks before taking the held task
    away, so either refusal leaves the task and the streak in place.
  - **Group Ironmen** are checked again at each assignment: a pair no longer in the same group is
    unpaired and both are told.
  - **Mortimer:** his pick is shared, modifier included, with a partner who has unlocked him
    (`Tasks.meetsMaster`) and is without a task; it skips the both-can-do filter (Wiki). A new roll
    waits while such a partner holds a task. An absent partner gets no warning there: the roll's own
    rule above ends it.
  - **Only the asker's task changes afterwards:** cancelling, blocking, completing, or storing it
    drops the mark on that player's task only, and a task unstored or swapped back in is never a
    partner task (Wiki: "stored tasks will no longer count as partner tasks when unstored").
  - **Content's choice of tasks** (`slayer:task-offer`, a league relic) is not offered to a
    partnered player, who gets the shared assignment instead (ours: the offer is one player's pick).
  - **TzHaar but not TzTok-Jad or TzKal-Zuk** (Wiki): a TzHaar task shared with a partner gets no
    Hot Stuff offer (the master's line offers it "as you are undertaking this task alone").
- **Shared kills** (Wiki, Slayer § Getting kills; update post: "within 30 tiles of one another and on
  the same world"). `Tasks.npcKilled` emits `slayer:partner-kill` after the killer's own count, and
  `Partner.Slayer.js` takes one off the partner's count (`Tasks.creditPartnerKill`) when:
  - both tasks still carry each other's partner mark and the two are still partners;
  - the partner is on this world, on the same plane, within 30 tiles (the larger of the x and y
    distances), and in the same private instance or both outside one;
  - the partner's task isn't done, and the monster counts for it (Konar's area, Krystilia's
    Wilderness included).
  Partners who split the kill's XP (§ Kills) have each had it counted already, so neither is credited again.
  The partner's credit is one kill: none of the killer's unlocks or bracelets, and no XP — Slayer XP
  stays the killer's (Wiki). A slaughter bracelet that keeps its wearer's count still lets the kill
  count for the partner. A partner who has finished cannot contribute to the other's task (Wiki).
  Too far (or another plane or instance) and the killer is told so, except in a solo private
  instance (a `core.PrivateArea` with one player; Wiki: "such as Brutus"); a partner who is offline
  or on another world gets no share and no line. A boss task's kill in a private instance is the
  killer's alone ("instanced boss Slayer Tasks, where only one player's kills will count").
- **Points split** (Wiki, Slayer § Reward points; update post). Each player keeps the count their
  own kills took off the task (`slayer:task-own-kills`, saved; reset with each new task). On
  first receiving or making a counted kill on a shared task saved before this counter existed,
  the player's previous personal credit is the adjusted assignment size less the remaining count.
  On completing a partner task:
  - under a fifth of the task killed themself: no points, no streak increment, and no
    `slayer:task-completed` (update post: "will only count as completed for both players if each of
    them has killed at least 20%");
  - otherwise the master's points times their share, a half rounded up (60% of 15 is 9, exactly 50%
    is 8, 100 of 150 is 10), plus a streak milestone's bonus beyond the task's own points, whole
    (Duradel's 10th task: 60 bonus "and up to 15 points from the shared task"); a league's points
    multiplier applies to the sum. The Wiki's worked example (150 elves, 70/50 shared, then 30 each)
    is a test and gives 10 and 68 points.
  - Mortimer's points modifier is split the same way (derived: no source speaks of it).
- **State:** `PartnerStore.Slayer.js` keeps both sides in `data/saves/slayer-partners.json`
  (git-ignored, `TSPS_SLAYER_PARTNERS_FILE` for tests), keyed `profile|encoded` the way the
  grouping store keys accounts, so a dismissal by one player is the same fact for an offline
  partner — the record of an offline partner cannot be read out of their save.
- **Ours:** the name prompt's wording, every refusal line, and the four offer-answer lines — the
  acceptor's `You accepted <name>'s partnership offer.`, the inviter's `<name> accepted your
  partnership offer.`, the decliner's `You declined <name>'s partnership offer.` and the inviter's
  `<name> declined your partnership offer.` — the line when a Mortimer roll ends a partnership
  (`Your Slayer partner wasn't here when your tasks were rolled, so you are no longer partners.`),
  the shared assignment's lines — the master's refusals `I don't have enough tasks that both you and
  your Slayer partner can do. Try another Slayer master, or unlock more tasks.` and `Your Slayer
  partner still has a task. You both need to be without one before I can give you a new task.`, the
  warning `Your Slayer partner isn't on this world. If you ask me for a task again, you'll get one on
  your own and your partnership will end.` (said by the master), and the game messages `Your Slayer
  partner wasn't on this world when you took a new task, so you are no longer partners.`, `You and
  your Slayer partner are no longer in the same Ironman group, so you are no longer partners.` and
  `Your Slayer partner <name> got you both a new task: kill <amount> <monster>.` — the shared kills'
  `Your Slayer partner is too far away to share this kill.` and `You didn't kill enough of this task
  yourself to earn Slayer points or add to your task streak.` (in the completion's red; the capture
  database has no partner or too-far game message: MESSAGE_GAME searches, 1 December 2026) —
  plus the redraw of the panel in place after a
  dismissal. No capture, Wiki page or transcript has any of them; nothing is said when a
  partnership is dismissed, since the panel itself redraws. The button's op is enabled with
  `if_setevents`, which live does not send: this client transmits an op only when its flag is set,
  and live's answers the click without one.
- **Not built:** showing how many kills a partner has on the current task; a partner's bracelets
  activating on a kill whose XP is split between the two (Wiki — tsps credits a kill to one player);
  the Slayer helper opening for a partner's kill (it redraws from the varps if already open; no
  source says it opens). Offers don't check the target's ignore list; no source says whether live does.

## Captured messages (rsprox captures)

- **Assigning:** "Your new task is to kill # X."
- **The first talk** ("Who are you?") is what Turael, Vannaka and Nieve say while `slayer_master` is 0, so to a player no
  master has given a task, by Assignment in every recording that shows the click. rsprox.com:

  | Master | Recording | Ticks | Revision, world |
  | --- | --- | --- | --- |
  | Turael | `c05ffc94f3a34b7ca9eaeff042f5feac` | 50-109 | 241, normal 327 |
  | Turael | `ece7460bb26a43fa997f550bff4bd456` | 9985-10038 | 242, normal 405 |
  | Turael | `9ad3209a55ce480bbf3fdcc8a19ac918` | 184-309 | 241, normal 327 |
  | Turael | `387b0757f46c45e29ae209dbb689dc90` | 1261-1287 | 241, Deadman 345 |
  | Vannaka | `74b588f8152b434897713ca3aa70e6e3` | 14744-14804 | 241, normal 309 |
  | Nieve | `728aadba6aac4523a418204b50b283c2` | 5849-5895 | 242, normal 406 |

  - "What's a slayer?" leads straight to the menu with "Wow, can you teach me?" (9ad3209a t194-206, 74b588f8
    t14753-14774). The Wiki has "That's because my foe never lives to tell of me." there too.
  - After "Okay, what's first?" one tick has the task, the enchanted gem in the pack and "We'll start you off hunting
    dwarves, you'll need to kill 18 of them."; then the line about the gem and the menu "Got any tips for me?" /
    "Okay, great!".
  - Left half-way, it starts over (9ad3209a, left at t206, from the start again at t294).
  - Later the master says "'Ello, and what are you after then?" (rev 243, normal world 357,
    `31a9052e37cf465e86c9ec9226ab5ea1` t19234).
  - Vannaka's and Nieve's pages here have only the later talk, so they play Turael's, which is the same word for word.
- **In a league that takes players below a master's combat level** (rsprox.net, rev 237, Leagues VI worlds) Duradel has the first
  talk too, the one on Chaeldar's page (237/01104 t18910-18937: the gem and the task on t18930). A player below the level the
  master asks elsewhere (100 at Duradel) hears "Normally I wouldn't consider you experienced enough to be taught by me,
  however during these strange times I will overlook your lack of experience in combat." in it (t18925, combat 73) and before
  every later task, which comes with its own line after that (237/01104 t23138 and t23145, by Assignment, combat 83; 237/04056
  t2355-2356, by NPC Contact, combat 96). Nieve, who asks 85, gives the same player tasks without it at combat 94, 98 and 101
  (237/04056 t813, t4736, t7589), and players of 124 to 126 don't hear it from Duradel, Nieve or Steve (18 recordings,
  e.g. 237/01144 t7254, 237/01142 t841 and t2417).
- **Assignment with a task** (recordings 424, 1445, 2965, 3434 and others): most masters say
  "You're still hunting X; you have # to go. Come back when you've finished your task." Turael
  and Aya say the short "You're still hunting X, you have # to go.", and for a task they wouldn't
  give go on with their transcript's offer to replace it, naming the standard and the Wilderness
  streak ("...standard task streak of 1. ... Wilderness task streak of 13."). Assignment plays that
  branch of their transcript. For a Krystilia task they say three lines the transcript lacks
  instead (user capture, rev 243, #8216, the same for every task in it): "You're still hunting X
  in the Wilderness on assignment from Krystilia, with # to go.", "Slaying in the Wilderness is
  hard - I could give you a new assignment, if you'd like." and "If I replace your assignment, you
  will reset your current Wilderness task streak of #. Is that okay? It won't affect your standard
  task streak of #."
- **Krystilia's first task** (recordings 3279, 3434): Assignment starts with her Wilderness warning
  ("Before I assign you anything, ..."), her transcript's branch for a player who has never had a
  Wilderness task.
- **Slayer level:** "You need a higher Slayer level to know how to wound this monster."
- **Completing:**
  - "You have completed your task! You killed # X. You gained # xp."
  - the points line ("You've completed # tasks and received # points, giving you a total of #");
  - the free-task line ("...will need # more before you start receiving Slayer points");
  - the line for masters that give no points.
- **Gem, ring and helmet Check** (recordings 1040, 1087, 2960 and 22 other task lines): the task
  line, red but for the task and its count ("<col=ef1020>You're assigned to kill </col>bats<col=ef1020>;
  only </col>17<col=ef1020> more to go."), with a Konar area after the task name; then the streak
  line. With no task, "You need something new to hunt."
- **Contact Master** (the ring's Rub row and worn "Master" option; no capture, so the Wiki's own
  transcripts): the master who assigned the current task, or, with none held, the most advanced the
  player may take tasks from (Wiki, Enchanted gem; Slayer ring) — that rung's combat and Slayer
  levels *and* the quest it needs (Wiki, Slayer Master: Mazchna Priest in Peril, Chaeldar Lost City,
  Duradel Shilo Village, Mortimer Fallen From Grace far enough to enter Wyrmscraig Cavern, the
  stage the quest first puts the player there). Konar during a task plays
  "via-an-enchanted-gem-or-a-slayer-ring-during-a-task" whole — "How am I doing so far?", "Who are
  you?", "Where are you?", "Got any tips for me?", "Nothing really." — and every other master plays
  "via-the-astral-contact-spell" with its assignment row taken out, since the ring cannot assign
  tasks, spend points or sell equipment. Nieve and Spria have neither variant: their page default
  plays, filtered the same way.
- **Slayer helmet** (recordings 1040, 95, 1864, 4099; 76 for the lock):
  - assembling: "You combine the items into a Slayer helm." (spam, sound 2241); without the
    Malevolent masquerade, "You have not unlocked the ability to combine these items.";
  - a recolour's head on an uncoloured helmet: "Combine the Kbd heads with your helm?" Yes/No, then
    "You combine the items into a Black slayer helmet (i)." (spam, sound 2241); without its unlock,
    the mesbox "You must first learn how to do this from a Slayer Master."; on a recoloured helmet,
    "Nothing interesting happens.";
  - Disassemble: "You disassemble your Slayer helm." (spam, sound 2241), the mask, the components and
    the head;
  - the Tztok, Vampyric and Tzkal colours come from Laidee Gnonock and Ghommal
    ([combat-achievements.md](combat-achievements.md#a-slayer-helmets-look)), and have no head to give back;
  - the Radiant colour is made with the Purifying sigil and 2,500 aether runes on an Oathplate helmet, any
    imbued copy included, and Revert makes it Oathplate again (`OrnamentKits.plugin.js`); Disassemble gives
    the demonic quill back with the components, never the runes (Wiki, Radiant slayer helmet). Ours: that
    Revert stops at the Oathplate helmet;
  - the Soul Wars imbued mask makes the Soul Wars imbued helmet, and its recolours stay Soul Wars
    copies.
- **Black mask Uncharge** (recording 2767, ticks 37-39): on Black mask (10) the chatbox asks
  "Remove the charges from this item?" with "Yes." / "No."; Yes turns that slot into the plain
  Black mask, plays sound 2672 and opens the objectbox "You remove the charges from the item." with
  the plain mask (its text in chat too). The other charge counts, (1) to (9), share the option and
  are handled the same. The imbued masks' Uncharge removes the imbue (Wiki, Black mask (i)). On
  Black mask (i) and (1) (i) to (10) (i) (the ids both the scroll and the Nightmare Zone make), it
  gives back the same plain mask, charges kept, and what the imbue cost. A mask the Nightmare Zone
  imbued carries the item meta `slayer-helmet:nmz-imbued` (kept through a Slayer helmet and back)
  and refunds the whole imbue price in points (1,250,000, or 625,000 with the Hard Combat
  Achievement rewards), refused when the points would pass the cap. Any other mask, a scroll imbue
  or one imbued before the mark, gives a scroll of imbuing back, refused with no room for it. No
  recording shows it, so it asks with the plain masks' prompt, plays sound 2672 and sends no line.
  A Soul Wars mask gives back its Zeal Tokens and an Emir's Arena one its scroll, asked with "Remove the
  imbue?" (`ScrollOfImbuing.plugin.js`).
- **Finishing items:** the gargoyle's "The gargoyle cracks apart." and the zygomite's "The Zygomite
  is covered in fungicide. It bubbles away to nothing!"
- **Who a finished kill is credited to** (ours; no source found): whoever had the kill at the last damage, however
  long the monster then waits for its item. Kill credit otherwise forgets damage after a minute.
- **Finishing thresholds** (Wiki pages Rockslug and Desert Lizard): a bag of salt finishes a
  rockslug at 4 or fewer hitpoints, an ice cooler a desert lizard below 5. Used above that, the bag
  or cooler is consumed with no effect.
- **Superiors:** "<col=ff0000>A superior foe has appeared...</col>"
- **Mortimer** (recording `mortimer-and-task-completion`):
  - Assignment with no task: the `slayer_choose_*` varbits and `slayer_choose_rolled_master`, then
    `slayer_task_choice` on the main modal, with `PAUSEBUTTON, OP1` on each offered slot (0, 10,
    20). No dialogue.
  - Closing it keeps the roll; opening it again sends nothing new.
  - Picking (resume_pausebutton on `content`, the choice's slot): the modifier varbits, the task with
    its rolled count, then the count with the quantity modifier; the choice varbits cleared; "Your
    new task is to kill 183 Aberrant Spectres."; the choice closes; then the tips / cancel (100
    Points) / "Okay, great!" menu.
  - Completing: `slayer_mortimer_tasks_completed` and `slayer_points` on the last kill's tick, then
    "You've completed 2 Mortimer tasks and received 5 points, giving you a total of 195; return to
    a Slayer master."
- **Rewards interface:**
  - opening it: `slayer_master_in_focus`, varps `if1`-`if3` (the task's count, id and boss), and
    the `if_setevents` ranges;
  - the task list popup (script 8059);
  - the block confirmation popup (script 4212);
  - a task list row (recordings 3421 and 3422, Krystilia): the row's slot is the master's
    `slayer_master_task` row in cache order. A task blocked with the master: "This task is currently
    blocked."; one the master can't assign: "This master cannot currently assign you this task.";
    otherwise the rewards close and a "Select an option" menu offers "Block Black Demons (100
    points)" and "Don't Block". Block fills the first free `slayer_blocked_<master>_*` slot and says
    "<col=ef1020>Black Demons</col> has been blocked." (or "You do not have any available slots in
    which to block this task."); either answer opens the rewards again.
- **Task storage** (Wiki: Slayer Rewards; cache scripts 9736 and 423): unlocked by
  `slayer_unlock_storage` (500 points). The Tasks tab's button is Store with a current task and
  nothing stored (slot 76), Swap with both (slot 76), Unstore with only a stored task (slot 77); all
  free. The tab shows the stored task from varps `if4`-`if6`. The stored master, boss and modifier
  sit in `slayer_master_stored`, `slayer_target_bossid_stored` and `slayer_modifier_*_stored`.

Konar's lines are the Wiki's.

## Ours

- **Below a master's requirements:** the master's line.
- **Slayer helmet:** the full-inventory line for Disassemble.
- **Preset copies** (untradeable, unbankable): "Preset items cannot be used for this." for a preset mask, part,
  scroll of imbuing, recolour's head or helmet used on another item, for Disassemble on a preset helmet and for
  Uncharge on a preset black mask (i), so none of them becomes a plain item. A preset black mask's imbue paid for
  in Nightmare Zone points is still refunded; a preset helmet's stays spent, as it can't be taken apart. A clicked
  preset scroll, head or helmet is always refused. For a clicked preset part or mask the plain copy may be used
  instead, if there is one; otherwise it is refused too.
- **Drains:** where the Wiki only says "greatly reduced", unprotected drains take 10% of the level
  per hit.
- **Gem:** its Activate gives the same answer as Check (live opens the master's chat, recording
  1002084 t121).
- **Slayer helper:** the eternal gem's Check opens it as the enchanted gem's does (same gem; its
  only captures are rev 227, before the helper). The Settings toggle keeps it shut for every trigger; an off-task kill (no task)
  doesn't open it; a kill whose count the bracelet of slaughter keeps still does.
  A kill on the closing tick that is processed before the close finds it showing, so it stays
  shut until the next kill (live closes and reopens it on that tick).
- **Mortimer:**
  - which modifier a choice gets: any of the unlocked ones, equally likely; every choice has one;
  - the completion line for a task without a points modifier ("You've completed # Mortimer tasks;
    return to a Slayer master.").
- **The first talk:**
  - a player who has had a task from one master gets the later talk from all of them;
  - a master the player is too weak for, or who sends them back to Mortimer's choice, plays the later talk, with the refusal;
  - Talk-to starts it as Assignment does (no recording shows Talk-to at a new player);
  - by NPC Contact only Turael has it, his page's own default, and the gem comes from there too; the others play the later talk;
  - in such a league Vannaka and Nieve play it with the line about the combat level, and every master whose level is lowered
    says that line before a later task (only Duradel is recorded with it), but not Mortimer, and not where the league offers
    a choice of tasks;
  - with a Slayer cape on, a player too weak for the master gets the talk about the cape instead, without the gem. In Demonic
    Pacts nobody is too weak, so the cape changes nothing there; the leagues that ask combat 5 still refuse a player of 3 or 4;
  - a full pack has the enchanted gem dropped (the recordings had room);
  - if a Slayer partner's assignment gives the player a task meanwhile, the master says the "still hunting" line instead;
  - where content offers a choice of tasks (`slayer:task-offer`), it ends in that choice; the gem and the line about it come
    with the picked task;
  - a TzHaar task that Hot Stuff has an offer for comes with the gem too, before the offer. "Keep current Tzhaar task." says
    the talk's own line ("We'll start you off hunting tzhaar, ..."), a swap the usual ones, then either the line about the gem.
- **Spria's cancelled task** (Wiki: she cancels one that "requires access to Morytania", "for free"): the tasks meant are
  those the masters hold back without Priest in Peril. Masters give none of them now, so it is one from an older save or
  a listener's. Before her quest any other player hears "I've only recently moved in and I'm still getting unpacked. Could
  you come back later?" (rsprox.com, rev 241, normal world 662, `554f05c8cb2a47e583ba6ae4fca47675` t471).
- **Combat level:** "Stop checking my combat level" and "In future, please don't give anything too tough." count as they
  are clicked, at every master. Mortimer's page has no stage direction for them.
- **A late answer:** a task given, replaced, swapped, picked or cancelled, Mortimer's roll of a new choice and the Rewards
  window or shop opened from a talk ask first whether the player is alive and, but for NPC Contact, still within five tiles of the
  master; if not, nothing changes and nothing is said.
- **Task storage:** the stored task's count, area and Slayer XP so far (no varp holds them) are kept
  in the `slayer:stored-task` attribute.
- **Task list:** blocking the current task from the list also ends it, as the Tasks tab's Block
  does. The Tasks tab's Block uses the list's "no available slots" line.

## Developer commands

| Command | Does |
| --- | --- |
| `::completetask` | Completes the current task, with its points, streak and messages |
| `::slayerpoints <amount>` | Sets the Slayer points |
| `::clearunlocks` | Locks every Rewards unlock and extension again |
| `::superior` | Spawns the current task's superior beside you |
| `::slayertask <amount> <task>` | Sets a task outright |
| `::mortimertasks <amount>` | Sets how many Mortimer tasks are done (modifier unlocks, third choice) |

## Slayer Kill Log

The gem's Log, the ring's Rub → Open Log and worn Log, the helmet's Log and the POH adventure log's
"Slayer log" all open the `kill_log` interface (549) with 54 Slayer rows
under the title "Slayer Kill Log" (Log.Slayer.js). Rows and columns are captured, not derived: rsprox
2905 (rev 230) shows the open (`if_opensub com=161:16 id=549`, `if_setevents_v1 com=549:16 start=0
end=49 OP1`) and script 1584's arguments — the 50 names in order, a kills array and a streak array —
which the server's cache (242) runs as script 9525. Rsprox 4083 (recorded on 237.1) passes the same
call 54 rows, adding Aquanites, Custodian stalkers, Frost Dragons and Gryphons; that list is the data file,
and the Reset flags follow its length rather than a fixed 49. A row is a Slayer task id, attributed
the way the task system attributes a kill: the NPC's param 50, or the task's listed monsters in
`slayer-masters.json` (`taskNpcs`) — Fever spiders, Brine rats, Brutal black dragons and Araxytes
carry another value there (4, 3, 27, 4), so their rows count through the named list alone. A name
filter splits a row where live splits one task into several (Basilisk knights out of
Basilisks, Spiritual mages/rangers/warriors out of Spiritual Creatures, Vyrewatch out of Vampyres)
and a separate row covers the superiors themselves. The log is not every Slayer task: Hellhounds,
Dagannoths, cows, goblins and the other low-tier tasks have no row on live either, so they have none
here. Every logged monster the player kills counts, on task or not (Wiki: the log records "every
kill"), kept per player in `slayer:kill-log`; the streak is the kills since that row's own Reset
Streak (`slayer:kill-log-bases`), the boss log's model. The collection log's Revenants page shows the
Revenants row's kills.

## Not built

- **Mortimer:** Partner Slayer's rules for his tasks; showing modifiers on the gem. His tips are
  the generic line, as for the other masters.
- **Slayer helper:** the slayer ring's and helmet's Check (no rev 242 capture of them) don't open it.
- **Equipment and monsters:** zygomites don't regenerate. Slayer Partners don't show a partner's kill count (Slayer Partners
  above).
