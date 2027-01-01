# Mining rocks

`plugins/skills/Mining.plugin.js` mines the ore rocks (clay to runite, blurite, barronite, the essence mines) and the
skilling rocks below them: soft clay, lead, lovakite, nickel, rubium, sunstone, infernal shale, gem rocks, amethyst,
Daeyalt, the Cam Torum calcified rocks, Fossil Island's ash piles and the Weiss salt mine.
Pickaxe-specific rules are in `plugins/skills/mining/`.

`plugins/areas/MiningGuild.plugin.js` checks 60 current Mining at all four Falador entrance
ladders and the Dwarven Mine door; temporary boosts count. It also operates both doors into
the members' section, including the east door. Exits never require a Mining level, and those
inner doors only admit players on members' worlds. The Motherlode tunnel has its own level check.

## What live OSRS does

From rsprox captures (recordings 3139 and 3182, iron rocks, rev 232) unless another source is named.

| Moment | Live response |
| --- | --- |
| Click on a rock | The first swing lands the tick after the click (after arrival, if the player walked): `You swing your pick at the rock.` (spam) and the pickaxe animation, both at +1 |
| Each roll | The swing sequence is sent again on every roll tick, at the pickaxe's interval, hit or miss (recordings 1636, 3162, 3165; 468 with a bronze pickaxe: +2, +9, +17, +25). The ore that empties the rock resets it (-1) |
| Ore received | `You manage to mine some iron.` (spam; the ore's word; copper, tin, clay, silver, coal, gold, mithril and adamantite are recorded too, some on Leagues worlds), sound 3600, the rock turns into `rocks1`/`rocks2`, `tracking_ore_mined` goes up by one |
| Depletion | `add_overlaytimer_loc` (cache script 5474) is run for the miner with the depleted loc and the respawn in ticks (recordings 3139 and 3182: 9 for iron) |
| Infernal pickaxe | When the ore combusts: `smokepuff` (height 150), sound 2725, no ore and no `tracking_ore_mined` change; the usual mining message, sound 3600 and the Mining XP still come, and the Smithing XP is the Wiki table's (5.5 for iron, recording 3139) |
| Mining cape | `Your cape allows you to mine an additional ore.` (spam) after the ore line, a second ore with its XP, and `tracking_ore_mined` counts both (recordings 3139, 3165) |
| Click on a depleted rock | The swing stops (sequence -1), sound 2661 and `There is currently no ore available in this rock.` as a game message (recording 3139) |
| No usable pickaxe | Message box: `You need a pickaxe to mine this rock. You do not have a pickaxe which you have the Mining level to use.` (recording 73, iron rocks) |
| Level too low | Message box: `You need a Mining level of 55 to mine this rock.` (recording 3280, mithril, a Leagues world; the Wiki gives the same level) |
| Full inventory | Message box, `Your inventory is too full to hold any more <item>.`, with sound 2277 `pillory_wrong` (recording 70, rune essence, a Leagues world). An ore goes by its metal, without "ore": iron, coal, silver, gold and mithril are recorded (rsprox.com [`a1491cbe`](https://rsprox.com/recordings/a1491cbe1397486ebd1a83c75afc5fb2/?from=8933&to=8936#t8936), normal world 494, iron; [`4c9f15a7`](https://rsprox.com/recordings/4c9f15a795fd439cbd774cd76c0fcc83/?from=1443&to=1444#t1444), normal world 375, coal), the others follow |

Each pickaxe swings its own sequence (`human_mining_<pickaxe>`): dragon 7139, infernal 4482, crystal 8347 and
black 3873 are recorded (recordings 561, 1634, 3276 and 90); mithril 629 and adamant 628 follow the cache names
(mithril is recorded in 1098; the plugin had these two swapped, and gave dragon, crystal and infernal the rune
animation and black the steel one).

The depleted loc is named after the rock's own variant: `ironrock2` becomes `rocks2`,
`ironrock1` becomes `rocks1` (recordings 3139, 3182; copper and mithril rocks in Leagues recordings follow the same pattern). The plugin
reads the digit from the rock's gameval, so every rock with a `...rock<digit>` name follows without a table.

## Levels, experience and respawn

OSRS Wiki rock pages (https://oldschool.runescape.wiki/w/Iron_rocks, `/w/Copper_rocks`, `/w/Tin_rocks`,
`/w/Clay_rocks`, `/w/Silver_rocks`, `/w/Coal_rocks`, `/w/Gold_rocks`, `/w/Mithril_rocks`,
`/w/Adamantite_rocks`, `/w/Runite_rocks`). Respawn is seconds divided by 0.6, rounded to ticks:

| Rock | Level | XP | Respawn |
| --- | ---: | ---: | --- |
| Clay | 1 | 5 | 2 ticks |
| Copper, tin | 1 | 17.5 | 2.4 s (4 ticks) |
| Iron | 15 | 35 | 5.4 s (9 ticks; recordings 3139, 3182 agree) |
| Silver | 20 | 40 | 1 min (100 ticks) |
| Coal | 30 | 50 | 30 s (50 ticks) |
| Gold | 40 | 65 | 1 min (100 ticks) |
| Mithril | 55 | 80 | 2 min (200 ticks) |
| Adamantite | 70 | 95 | 4 min (400 ticks) |
| Runite | 85 | 125 | 12 min (1200 ticks) |

Recording 3280's live message agrees with mithril's level 55.

## Other rocks

OSRS Wiki rock pages (https://oldschool.runescape.wiki/w/Soft_clay_rocks, `/w/Lead_rocks`, `/w/Lovakite_rocks`,
`/w/Nickel_rocks`, `/w/Rubium_rocks`, `/w/Sunstone_rocks`, `/w/Infernal_shale_rocks`, `/w/Gem_rocks`,
`/w/Amethyst_crystals`, `/w/Daeyalt_rocks`, `/w/Calcified_rocks`, `/w/Limestone_rock`, `/w/Infernal_shale_deposit`,
`/w/Rubium_deposit`; pet base rates from `/w/Rock_golem`):

| Rock | Level | XP | Respawn | Before it goes |
| --- | ---: | ---: | --- | --- |
| Soft clay | 70 | 5 | 1.2 s (2 ticks) | 1 |
| Lead | 25 | 40.5 | 6 s (10 ticks) | 1 |
| Lovakite | 65 | 60 | 35 s (58 ticks) | 1 |
| Nickel | 74 | 80.5 | 2 min (200 ticks) | 2-16 ores |
| Rubium | 48 | 30 | 35.4 s (59 ticks) | at least 2 successes, then a 1/6 chance each |
| Sunstone | 53 | 23 | 5.4 s (9 ticks) | 1 |
| Sunstone monolith | 53 | 15 | never depletes | 1 per roll at the pickaxe's interval (estimated chance) |
| Infernal shale | 78 | 13.2-100 (one of ten values) | 9 ticks | 1 |
| Gem rocks | 40 | 65 | 99 ticks | 1 |
| Amethyst | 92 | 240 | 75 s (125 ticks) | 2-3 |
| Daeyalt | 20 | 17.5 | 28 s (47 ticks) | 3 (one stage each) |
| Calcified | 41 | 33 (shards), 36 (deposit) | 30 s (50 ticks) | about 70 s (117 ticks) of being mined, or the end of its water |
| Limestone | 10 | 26.5 | 5.4 s (9 ticks) mined out; part-mined, whole again after 23.4 s (39 ticks) or 11.4 s (19 ticks) | 3 (one stage each) |
| Infernal shale deposit | 78 | 13.2-100 (one of ten values) | never depletes; the minable one of two moves every 4.5-5 min | 1 per success |
| Rubium deposit | 68 | 10-100 a geode (one of eleven values) | when the other deposit runs out | 4-5 min (400-500 ticks) of being mined, then its next geode |

- **Mined-out locs:** the Sailing rocks have their own `<gameval>_empty` loc (`leadrock1_empty`, `nickelrock1_empty`,
  `rubiumrock1_empty`, all named "Rocks"); clicking Mine on one says there is no ore, like `rocks1`/`rocks2`. Amethyst
  becomes `amethystrock_empty` ("Empty wall"), and its respawn timer uses the wall's shape 0 (recorded, rev 233-234,
  a Leagues world). The timer always sends the depleted loc's own shape.
- **Rubium:** splinters stack, so a full inventory that already holds some keeps mining. Two splinters a
  success from Mining 72 (visible level).
- **Nickel:** only Varrock armour 4 adds ore (Wiki), so no `mining:extra-ore` (celestial ring, Mining cape). Gem rocks
  and infernal shale take no mining enhancers either: their ore comes from `outcomes`, which never asks for one.
- **Gem rocks** (recordings 1846 and 1858, rev 227, a Leagues world, Shilo Village): `You just mined an Opal!` /
  `a piece of Jade!` / `a Red Topaz!` / `a Sapphire!` / `an Emerald!` / `a Diamond!` (the ruby line follows the same
  pattern), sound 2655 instead of 3600, `tracking_ore_mined` counts the gem, and `gemrock` becomes `rocks2`,
  `gemrock1` `rocks1`. The Wiki table: opal 60, jade 30, red topaz 15, sapphire 9, emerald 5, ruby 5, diamond 4 of
  128. A charged glory changes the success chart itself (below). The recorded respawn timer was 19 ticks, a
  Leagues world; the Wiki's 99 is used.
- **Barronite** (recording 1636, rev 226, Camdozaal; Wiki Barronite rocks): wall swings
  (`human_mining_<pickaxe>_pickaxe_wall`), `You manage to mine some barronite shards.` / `... a barronite deposit.`, and
  the rock stays standing through its ores. It runs out 20 seconds (33 ticks of being mined) after it starts being
  mined, not on an ore: `camdozaalrock1` becomes `camdozaalrock1_empty`, with area sound 2661 (delay 10, range 1).
  The recorded XP packets give 16 for shards and 32 for a deposit, as the Wiki does.
- **Rune essence** (recordings 70 and 3027, Leagues worlds): no chat line for an essence, but sound 3600 and
  `tracking_ore_mined` go up with each one.
- **Sandstone** (recordings 3162 and 3165, rev 232): `You manage to quarry some sandstone.`, `rocks1` for 9 ticks.
  An infernal pickaxe combusts it: `smokepuff`, sounds 2725 and 3600, the quarry line and Mining XP, and
  Smithing 10.2 (1kg), 19.2 (5kg) or 28.2 (10kg), solved from the recorded XP drops. No recording combusts a 2kg
  piece, so 2kg is kept for now. Granite combusts for the Wiki's 7.2, 13.2 and 22.2. A Mining cape's extra piece is
  the same size (Wiki Sandstone rocks; recording 3165: two 1kg pieces).
- **Miscellania coal** (recording 1757, rev 227, a Leagues world): a regent's coal goes to Miner Magnus:
  `You manage to mine some coal, and give it to Miner Magnus.`, no coal, no sound 3600, no ore count,
  `misc_approval` up by one, and Magnus says "Thanks!". Managing Miscellania answers `mining:hand-over`.
- **Amethyst** (recordings, rev 233-234, a Leagues world): wall swings (`human_mining_<pickaxe>_pickaxe_wall`) and
  `You manage to mine some amethyst.`.
- **Daeyalt** (recordings, rev 226-231, Meiyerditch mine): sang wall swings (`sang_mining_wall_<pickaxe>_pickaxe`),
  sound 2998, `You manage to mine some ore.`, and the rock face steps down a stage with each ore,
  `area_sanguine_mine_minerocks_01` -> `_02` -> `_03` while the player mines on, then `_04` with
  `This rock face is now empty.`. It grows back as `_01`. Its ore line is a game message (recording 1637), where
  every other rock's is spam.
- **Limestone** (Wiki Limestone rock; issue #8341: nothing answered Mine): each limestone steps the rock down a stage,
  `limestone_rock1` -> `_2` -> `_3`, while the player mines on, and the third leaves `limestone_rock_noore` ("Pile of
  rock"), whole again 9 ticks later. A rock left with one or two gone grows back whole 39 or 19 ticks after its last
  limestone, and whoever is mining it carries on at the whole rock (`stageRegrowTicks`; the page's "23.4 seconds if
  one limestone depleted", "11.4 seconds if two"). The Pile of rock answers as `rocks1` does (ours).
- **Infernal shale deposits** (Wiki Infernal shale deposit, the Chasm of Fire): two deposits, one minable at a time;
  the minable one swaps with the depleted one every 450-500 ticks (`mining/InfernalShaleDeposit.Mining.js`, on
  `MovingRock.Mining.js`). Shale as the rocks give it, and the deposit never depletes. The way in is the fire at
  1462,10092 (`areas/ChasmOfFireBarrier.plugin.js`): Pass, once Yama's contract is signed (Wiki).
- **Rubium deposits** (Wiki Rubium deposit, the Charred Dungeon): the map places both active; at startup the second
  becomes `rubiumdeposit1_empty` ("Rocks"; ours: which one starts). Mining one runs a 400-500 tick timer, then its next
  geode depletes it and the other comes back (`respawnTicks: null` and `mining:rock-exhausted`,
  `mining/RubiumDeposit.Mining.js`). Varrock armour 2, the Mining cape and a charged celestial ring each add a geode.
  A geode's Crack-open, with a hammer (or an Imcando hammer) and a chisel, takes the first geode and gives 3-7 rubium
  splinters at 68-75, 4-8 at 76-83, 5-9 at 84-91 and 6-10 from 92 (Wiki Rubium geode, the visible level).
- **rocks3** ("Rocks", placed mined out at 18 spots) answers as `rocks1` and `rocks2` do.

### Ash piles

Fossil Island's ash piles (`fossil_ashpile`, "Ash pile"). Sources: the Wiki's
[Ash pile](https://oldschool.runescape.wiki/w/Ash_pile) and [Volcanic ash](https://oldschool.runescape.wiki/w/Volcanic_ash)
pages, and rsprox captures AshPile-MithrilPickaxe and AshPile-DragonPickaxe (the user's own, rev 242, a normal world,
Mining 73 with no boost, 789 rolls and 750 successes between them).

- **Wiki:** level 22 and 10 XP a success, whatever it gives. Each success is volcanic ash (19/20) or one soda ash (1/20).
  Volcanic ash is one at 22 and one more every 15 levels, six from 97 ("boosts can be used", so the current level
  counts). Each success has a 1/4 chance to empty the pile. Gems, clue geodes and the rock golem (base 741,600) apply;
  mining enhancers, Varrock armour, the Mining cape and mining gloves don't.
- **Recorded:** `You manage to mine some volcanic ash.` / `You manage to mine some soda ash.` (spam), sound 3600, the
  normal pickaxe swing, 10 XP for both. Four ash at 73, and `tracking_ore_mined` goes up by four; soda ash goes up by
  one. The captures had 39 soda ash in 750 successes, about the Wiki's 1/20.
- **Emptying:** the pile became `fossil_ashpile_empty` ("Empty ash pile") only on a success, never on a miss: 181 of
  750 successes, about the Wiki's 1/4. The respawn timer read 49 ticks every time, the empty pile's own shape (10 or
  11), and every pile came back 49 ticks later (179 of 179). The Wiki's 30 s would be 50.
- **First roll:** a full pickaxe interval after arrival, so one tick less than that after the swing message.
  Mithril: +4 after the swing in 76 of 76; dragon: +2 in 84 and +1 in 22 (its 1/6 fast roll). The last pile's timer
  never carries over. A pile emptied at tick 44 of the mithril capture, the next was reached at 48, and its first
  roll came at 53, not 49. Rocks without `freshRollTimer` keep the carried-over timer (below).
- **Success chart (estimate):** the Wiki has none. `[206, 255]` gives 243/256 (94.9%) at 73, which matches the
  captures' 95.1% (750 of 789 rolls). The assumption that success is certain at 99 sets the high value, so the low
  levels are only a guess.

### Weiss salt mine

Te, Efh and Urt salt rocks and basalt rocks under Weiss (`my2arm_saltrock_red`, `_blue`, `_green`, `_special`).
Sources: the Wiki's [Te salt](https://oldschool.runescape.wiki/w/Te_salt),
[Basalt](https://oldschool.runescape.wiki/w/Basalt) and [Rock golem](https://oldschool.runescape.wiki/w/Rock_golem)
pages, and rsprox recording 1634 (rev 226, a normal world, Mining 99, an infernal pickaxe, 29 rolls and 23 successes
over all four rocks).

- **Wiki:** level 72. Salt comes in chunks by level: 2-4 at 72-80, 3-5 at 81-89, 4-6 at 90-98, 5-7 at 99. Basalt
  comes one at a time. Every mine has a flat 1/7 chance to empty the rock ("No modifiers apply"), and "Mining
  enhancers do not work here". There is no rock golem from the salts. The Wiki names no rate for basalt, so it has
  none here either (ours).
- **Recorded:** `You manage to mine some Urt salt.` (`Efh salt`, `Te salt`, `Basalt`; spam) and sound 3600. A
  success gave 5 Mining XP whether it brought 5, 6 or 7 salt, so the XP is per success. The Wiki's "5 experience
  per salt" doesn't match what was sent.
- **Emptying:** the rock became `my2arm_saltrock_empty` ("Rocks") on a success, with the miner's sound 2661 and a
  9-tick respawn timer, and it was back 9 ticks later (5 of 5).
- **Rolls:** every 4 ticks (28 of 28 intervals), never the infernal pickaxe's 3 or 2. With the skilling timer clear,
  the first roll came 3 ticks after the swing. A rock clicked while the timer was still running rolled when it ran
  out (ticks 2201-2205). `rollTicks: 4` holds faster pickaxes to that pace, and slower ones keep their own (ours;
  only the infernal pickaxe was recorded).
- **Success chart (estimate):** the Wiki has none. `[100, 201]` gives 202/256 (78.9%) at 99, which matches the
  capture's 23 of 29. The low value is a guess.
- **Gems:** none. The rock pages carry no gem pre-roll and no gem came in the 29 rolls (`gems` is unset).

### Calcified rocks

Cam Torum mine (Wiki Calcified rocks; rsprox capture 1105, rev 237, a Leagues world, ten water cycles).
`plugins/skills/mining/CalcifiedWater.Mining.js` runs the water.

- **Mining:** wall swings (`human_mining_<pickaxe>_pickaxe_wall`). Each success is 1-3 blessed bone shards (74/75,
  33 XP) or a calcified deposit (1/75, 36 XP): `You manage to chip off some bone shards.` /
  `You manage to mine a calcified deposit.` (spam), sound 3600. `tracking_ore_mined` goes up by the number of
  shards (+3 for three). The gem pre-roll applies; mining enhancers don't. A full inventory stops mining even with
  shards in it (Wiki: shards stack, but a free slot is still needed).
- **Running out:** the rock stays through its ores and runs out on a timer that counts the ticks it is mined: the
  Wiki's "around 70 seconds" (117 ticks). In the capture each mined-out rock went with the first ore after
  121-127 ticks of mining (three of three), so the rock goes with the next ore once the timer is over. The rock
  becomes its own `_empty` loc (`varlamore_mining_rock` -> `varlamore_mining_rock_empty`,
  `varlamore_mining_rock02` -> `varlamore_mining_rock_empty02`, ...), with area sound 2661 (delay 10, range 1)
  and the respawn timer.
- **Water:** `<col=a53fff>Some cracks around the cave begin to ooze water.` (game message) and sound 2041, and
  `varlamore_mining_special_rock` is added as a wall decoration (shape 4) on four rocks' tiles, with each rock's
  rotation. Cycles started 117-146 ticks apart and the water lasted 38-54 ticks (the Wiki: every 1-2 minutes,
  for 20-30 seconds). When it stops the decorations go, and the next tick every one of the four rocks is mined out,
  mined or not, with sound 2661 and the respawn timer for the players there. Every recorded cycle wet two rocks
  of the west half (x 1497-1505) and two of the east half (x 1514-1521).
- **Boost:** the Wiki's 15% better success rate while a rock is wet.

Estimated, not recorded: the success chart (below); that the 15% multiplies the roll's chance (×1.15, capped at
1); that the water picks only standing rocks, at random within each half; the mine's area (x 1490-1528,
y 9530-9553, level 1). The capture's respawns were 11-14 ticks (timers of 12 and 13) on a Leagues world; the
Wiki's 30 s is used, as for gem rocks.

## Rolls and success chance

The pickaxe decides how often the game rolls, the Mining level decides the chance of each roll
(Wiki https://oldschool.runescape.wiki/w/Pickaxe and https://oldschool.runescape.wiki/w/Mining, quoting Mod Ash:
"Your level affects the chance of getting ore each time the game rolls; your pickaxe affects how often that happens.").

- **First roll:** with the skilling timer clear, the tick after the swing message, so +2 after arrival
  (recordings 3139 and 3182, iron, where a high level succeeds on every roll: the ore came the tick after the
  swing message in 33 of 34 attempts with infernal pickaxes; the one dragon pickaxe attempt, in 3182, two ticks after).
- **Ticks between rolls** (Wiki Pickaxe): bronze 8, iron 7, steel 6, black and mithril 5, adamant 4, rune 3,
  dragon and infernal 3 with a 1/6 chance of 2, crystal 3 with a 1/4 chance of 2. The early roll is members-only
  (Wiki Pickaxe changes, 4 May 2022).
- **The timer carries over:** a roll on the next rock waits for the previous roll's interval to run out
  (Wiki https://oldschool.runescape.wiki/w/Tick_manipulation, skilling timer).
- **Tick manipulation:** an action that delays the skilling timer (`skills:delay`, `SkillActions.delaySkilling`; a
  knife on teak or mahogany logs, 3 ticks) clears the interval the last roll left and sets the timer to its own
  delay, so a rock clicked meanwhile rolls when it runs out, whatever the pickaxe (Wiki Tick manipulation: an adamant
  pickaxe's 4 ticks become 3). While the timer is still running a delay does nothing (Wiki: it is set "if the
  timer is not positive"), so a delay used partway through an interval doesn't push the roll back and one already
  running is not extended; a roll's own tick counts as run out. Ash piles keep their own fresh timer.
- **Chance per roll** (Wiki https://oldschool.runescape.wiki/w/Skilling_success_rate):
  `(1 + floor(low × (99 − L) / 98 + high × (L − 1) / 98 + 0.5)) / 256`, capped to 0-1. The visible level counts
  up to 99; invisible boosts (the celestial ring's +4) add on top and count past 99 (Wiki Skilling success rate,
  Boosts over 99; https://oldschool.runescape.wiki/w/Mining_Guild).

Low and high values from each rock's Wiki skilling success chart (the rock pages above, plus
https://oldschool.runescape.wiki/w/Blurite_rocks and https://oldschool.runescape.wiki/w/Barronite_rocks):

| Rock | Low | High |
| --- | ---: | ---: |
| Clay | 128 | 400 |
| Copper, tin | 100 | 350 |
| Blurite | 90 | 350 |
| Iron | 96 | 350 |
| Barronite | 80 | 100 |
| Silver | 25 | 200 |
| Coal | 16 | 100 |
| Gold | 7 | 75 |
| Mithril | 4 | 50 |
| Adamantite | 2 | 25 |
| Runite | 1 | 18 |
| Lead | 112 | 278 |
| Gem rocks | 28 | 70 |
| Gem rocks, charged glory | 84 | 210 |
| Amethyst | -18 | 10 |
| Limestone | 95 | 350 |

The Wiki has no chart for the rocks below; these are estimates, to replace once there is one:

| Rock | Low | High | Estimated from |
| --- | ---: | ---: | --- |
| Soft clay | 128 | 400 | clay's chart; the Wiki says success is certain well before 70 |
| Lovakite | 16 | 100 | coal's chart |
| Nickel | 4 | 50 | mithril's chart |
| Rubium | 107 | 230 | the Wiki's splinters per hour at 48 and 99 |
| Sunstone | 69 | 301 | the Wiki's momentum rate (75% at 53, 100% at 80) |
| Infernal shale | 60 | 180 | the Wiki: "between iron and coal" to mine |
| Infernal shale deposit | -9 | 23 | the page's shale an hour with a dragon pickaxe (about 2,118 rolls an hour) |
| Rubium deposit | -47 | 26 | the page's geodes an hour with a dragon pickaxe at 76 and 99 |
| Daeyalt | 96 | 350 | iron's chart; recordings got ore on every roll |
| Calcified | 20 | 200 | the Wiki training rates (23,500-49,000 XP an hour at 50-99), and 46% at level 61 in capture 1105 (51% here) |
| Ash pile | 206 | 255 | the captures' 95.1% at level 73 (94.9% here), with success certain at 99 assumed |

The Runite rocks page checks the formula: 17/256 at level 85 and 19/256 from 97.

Sandstone and granite charts cascade (Wiki https://oldschool.runescape.wiki/w/Sandstone_rocks,
https://oldschool.runescape.wiki/w/Granite_rocks): the biggest piece is rolled first and each failed roll falls
through to the next size; failing them all gives nothing. Sandstone 10kg 4/50, 5kg 8/75, 2kg 16/100, 1kg 25/200;
granite 5kg 6/64, 2kg 8/75, 500g 16/100.

Rune essence rocks succeed on every roll (Wiki https://oldschool.runescape.wiki/w/Pure_essence, Mod Ash).

## Clue geodes

[Clue geode rates](https://oldschool.runescape.wiki/w/Clue_geode) use the rock's
base, the visible Mining level and each eligible clue tier. The matching Combat
Achievement reward applies its 5% bonus before the level and tier calculations;
beginner geodes do not receive a tier reward. The documented floor order is also
used without a Combat Achievement reward. The present ring-of-wealth effect for
geodes remains unverified here.

## Mining gloves

On members worlds, the equipped gloves keep eligible rocks standing for extra successful gathers before depletion.
Regular, superior and expert gloves respectively save copper, tin, iron, silver, lead, coal and gold rocks one,
two and three times. Superior and expert gloves save mithril and adamantite once and twice. Expert gloves save
sandstone, sunstone, runite and amethyst once. Amethyst retains its normal two or three gathers before that save;
the save budget is cleared when the rock depletes. Granite is unaffected.

The original tier changes are in Jagex's [Project Rebalance](https://secure.runescape.com/m=news/project-rebalance-skilling--poll-81-mta-changes?oldschool=1),
and its [follow-up](https://secure.runescape.com/m=news/minigame-tweaks-skilling-adjustments--more?oldschool=1)
restored the single sandstone save. The current [Mining enhancers](https://oldschool.runescape.wiki/w/Mining_enhancers),
[Lead rocks](https://oldschool.runescape.wiki/w/Lead_rocks) and [Sunstone rocks](https://oldschool.runescape.wiki/w/Sunstone_rocks)
pages cover the later rock entries. As elsewhere on this page, this is the source contract, not an in-game test result.

**Expert mining gloves** come from Belona in the Mining Guild ([Wiki](https://oldschool.runescape.wiki/w/Expert_mining_gloves)):
her "Can you combine my mining gloves?" option takes a pair of Mining gloves, a pair of Superior mining gloves and a
fee of 40 unidentified minerals. `plugins/areas/MiningGuild.plugin.js` answers the transcript's three prose
conditions (no gloves, fewer than 40 minerals, everything) and its "receive" step. Only gloves in the
inventory count (ours: the Wiki does not say whether worn gloves do). No rsprox capture covers the combine.
The Expert mining gloves then fill their slot in the collection log's Other > Miscellaneous page (the cache's
category), as the Mineral Exchange's purchases already do for the other two pairs.

## Varrock armour and extra ore

On members worlds the worn armour has a 10% extra-ore roll on the ordinary metal rocks supported here:
tier 1 or higher for clay, copper, tin, iron, silver, coal, gold and lead; tier 2 for mithril; tier 3 for
adamantite; tier 4 for runite. The Mining cape and charged celestial ring roll independently where each
is eligible. Each delivered bonus gives normal XP and counts as an ore; each must fit in the inventory
or an accepting storage path. A charged ring loses one charge on the base gather, including when its
bonus roll misses. Treat the single charge in a simultaneous multi-enhancer case as the implementation's
nonrecursive interpretation, not a captured retail observation. See the Wiki's [Mining enhancers](https://oldschool.runescape.wiki/w/Mining_enhancers),
[Iron rocks](https://oldschool.runescape.wiki/w/Iron_rocks) and [Lead rocks](https://oldschool.runescape.wiki/w/Lead_rocks).

## Bracelet of clay

Plugin `plugins/items/BraceletOfClay.plugin.js`; Mining asks `mining:ore-yield` for the ore and amount of each
success and calls the answer's `spend` once the ore is kept (not when it is handed over or combusted). Per the Wiki
([Bracelet of clay](https://oldschool.runescape.wiki/w/Bracelet_of_clay), [Soft clay rocks](https://oldschool.runescape.wiki/w/Soft_clay_rocks)):
worn, a mined clay is soft clay, and a soft clay rock gives two soft clay a success; one bracelet softens 28, the
count belongs to the player (`bracelet-of-clay:charges`) and the bracelet is gone at 0. A Varrock armour, Mining
cape or celestial ring extra from a clay rock is soft clay as well (the armour asks by the rock's own ore, clay
tier 1 per [Mining enhancers](https://oldschool.runescape.wiki/w/Mining_enhancers)).

No recording in the index has a bracelet of clay worn, so nothing here is from a capture. Not verified:
whether the second soft clay of a soft clay rock and an enhancer's extra use a charge (here the
bracelet's own soft clay each cost one, extras cost none), and the Wiki's soft clay armour tier (its table says 2,
its prose 3), so soft clay rocks are not yet in the Varrock armour table. The worn Check and crumble lines are the
ones RuneLite's Item Charges plugin matches.

## Prospector outfit

`plugins/skills/mining/ProspectorOutfit.Mining.js` adds the Wiki's Mining XP bonus (source: the Wiki's
[Prospector outfit](https://oldschool.runescape.wiki/w/Prospector_outfit) page): helmet 0.4%, jacket 0.8%, legs
0.6%, boots 0.2%, plus 0.5% for all four, 2.5% for the set. Pieces are matched by their cache name, so the golden
recolours and every other id the cache gives a piece count, and a golden/plain mix still completes the set.
[Varrock armour 4](https://oldschool.runescape.wiki/w/Varrock_armour_4) "acts as a prospector jacket in terms of
XP bonus", so it fills the jacket in the bonus and the set; the page names no other tier, so the lower ones do not.

The bonus multiplies the rock's XP (the server then keeps tenths, so iron's 35 becomes 35.8 with the set) and the
XP of each extra ore (the Varrock armour 4 page: "Additional ores gathered by Varrock armour now provide the bonus
experience from the Prospector's outfit"; the Mining cape's extra ore takes the same path here, which no fetched page states). Content that gives Mining XP outside
a rock session asks through the `mining:xp-multiplier` custom event: Motherlode pay-dirt (the Motherlode Mine page
lists the pieces' Exp boost in Percy's shop), stardust (the Shooting Stars page: 32 becomes 32.8 with the full kit)
and Volcanic Mine (its page: 3.8 Mining XP a point, "3.895 with the prospector kit bonus").
Rockfalls, Guardians of the Rift and quest rewards are not raised: no fetched page says the outfit applies there.

## Gems while mining

Before each ore roll on the ore rocks above (not sandstone, granite, essence, gem rocks, sunstone, Daeyalt or the
Weiss salt and basalt rocks, whose Wiki pages have no pre-roll; recording 1634 has no gem in 29 rolls), a 1/256 gem
roll; a charged
amulet of glory (glory(1)-(6), (t1)-(t6), eternal) adds a 3/256 roll when it misses
(Wiki https://oldschool.runescape.wiki/w/Template:MiningPreGemDropTable). A hit gives nothing (70/128), an uncut
sapphire (32), emerald (16), ruby (8) or diamond (2), never the ore, no XP, and the rock stays.

Recording 403 (rev 231): the roll after `You swing your pick at the rock.` gave `You just found a Sapphire!`
and `+uncut_sapphire`, with no mining sound or experience and the mining animation carrying on. Recording 90 (a
Leagues world) has `You just found a Sapphire!` while mining coal rocks, and the Leagues recordings have
`You just found an Emerald!`, `a Ruby!` and `a Diamond!` too. That find line is the only message. When neither
the inventory nor an open gem bag has room, the gem is dropped.

The gem discovery line is filterable spam. Normal-world revision 243 captures show the line and
the uncut gem arriving together for [sapphire](https://rsprox.com/recordings/d7b6a1d8aebe4f58b65c6c1bc12135bb/?from=4750&to=4764#t4762),
[emerald](https://rsprox.com/recordings/d7b6a1d8aebe4f58b65c6c1bc12135bb/?from=1011&to=1025#t1023),
[ruby](https://rsprox.com/recordings/d61678ec178543938e7709e258ebda14/?from=418&to=432#t430)
and [diamond](https://rsprox.com/recordings/c492dcff95d14ee585ea90771acc8749/?from=22355&to=22369#t22367).
The ruby tick also shows the Motherlode Mine sack notification as an ordinary game message.

## Mining Guild members' area

The part of the Mining Guild behind the two inner doors ([Wiki](https://oldschool.runescape.wiki/w/Mining_Guild)) is
the members' area. Its rules are `plugins/areas/MiningGuild.plugin.js`; Mining asks them through two events.

- **Invisible +7 Mining** (Wiki Mining Guild). The success rolls count it on top of the visible level capped at 99,
  with the celestial ring's +4 and any visible boost ("mining:level-boost"); requirements still read the visible
  level. It applies to the player's own tile, in the main cave and the two corridors behind the doors at 3019,9732
  and 3043,9729.
- **Rocks empty for half as long** ("mining:respawn-ticks", by the rock's own tile). The Wiki rock pages give iron
  5.4 s -> 2.4 s (9 -> 4 ticks), adamantite 4 -> 2 minutes and runite 12 -> 6 minutes; rsprox recording 3285
  (an event world) shows the guild's respawn timers: iron 4 ticks at 3028,9720 and 3030,9720, mithril 99 at
  3032,9716 against 199 at the free-to-play 3046,9733 and 3053,9737, adamantite 199 at 3039,9722 and 3030,9725.
  Every ore rock in the area takes the floor of half its Wiki time; the free-to-play half keeps the normal time.
- **Amethyst** keeps 75 seconds: its Wiki page gives that as the one time, and the crystals exist only in the guild.
- **The amethyst cave west of the bank** is for players Belona has let in. She does so when asked ("I'd like access to
  the cave.") once the Elite Falador Diary is complete, and it is kept with the save. Anyone else who steps into its
  mouth (x 3014 and 3013, y 9724-9725) walks back to x 3015 on the next tick, and the tick after she says "Hey, you!
  You're not allowed in there! Come speak to me first." (rsprox recordings 3239 and 792). Walking out is always free.
  Tests: `server/tests/diary-area-gates.test.cjs`.

The area is the tiles reachable from the cave with the inner doors shut, in the active cache: x 2999-3058 and y
9696-9728, x 3017-3021 and y 9729-9732, and x 3042-3044 at y 9729.

The amalgamations of the Scar essence mine are in [scar-essence-mine.md](scar-essence-mine.md).

## Not done

- Runite rocks in the Wilderness: the Wiki disagrees with itself. Runite rocks' info box gives 6 minutes there as in the
  Mining Guild; its own text, Runite ore and Lava Maze runite mine give 12, which is ours. A recording would settle it.
- The live respawn timers read one tick less than the Wiki times for the long rocks (mithril 199, recording 3285);
  ours send the Wiki's tick count.
- One skilling timer for Mining, Woodcutting and Fishing (`plugins/skills/SkillingTimer.js`, as the Wiki's Tick
  manipulation describes it), a rod at a deep sea shoal included: a roll in any of them, or a delay from
  `SkillActions.delaySkilling`, sets when the next gathering roll is allowed, so a roll while fishing makes a rock
  clicked next wait, as in the game. Delays sent (Wiki Tick manipulation): a herb on swamp tar, teak or mahogany logs on a knife, eating (3; a cooked karambwan 2),
  kebbit claws on vambraces (3), a moonlight antler on a chisel (3), raw hunter meat on a jarred butterfly (3, which
  also makes the mix), celastrus bark on a knife (4), a needle on leather (4), collecting snow at the Christmas
  dinner or from a pile a reindeer hat's Prance or a snow globe's Snow makes (3; `holidaytoys/Snow.HolidayToys.js`), and a player flinching (the retaliation delay, half the weapon's speed). A laid Hunter trap waits out the
  timer and sets it for 4.
- The first roll after the swing: main-game captures with dragon and infernal pickaxes have it the tick after the
  swing, but slower pickaxes were recorded later (bronze on gold, recording 468: seven ticks after the swing; steel
  and iron on Leagues worlds: interval minus one). Not enough to model; every pickaxe rolls the tick after, except on
  ash piles, whose captures show a full interval after arrival (above).
- Barronite's 1-minute respawn was 67 ticks in recording 1636, and the timer the client was sent read 86.
- Other plugins that mine rocks of their own (quests, minigames, stars, Motherlode) keep their wording.
- No recordings of a successful Mine on lead, nickel, rubium, soft clay, lovakite, sunstone, infernal shale,
  limestone or the deposits: the messages follow the recorded pattern (`You manage to mine some lead.`,
  `... soft clay.`, `... rubium splinters.`, `... infernal shale.`, `... limestone.`, `You manage to mine a rubium
  geode.`) and are unverified. No recording cracks a geode: it cracks at once with no chat line or animation, and
  without the tools says `You need a hammer and a chisel.` (the birdhouses' line; ours). Below 68 a geode gives fewer
  splinters, down to 0 (the Wiki); the bands go on down 8 levels at a time (ours). The rock golem can come from the
  deposits (the Wiki quotes Mod Yume), at no published rate, so they have no pet roll.
- Sunstone momentum (28 XP and a 20% extra chunk for 5 ticks after a success) is modelled in
  `Mining.plugin.js`; the only published success curve is the Wiki's momentum rate (75% at 53, 100%
  at 80, marked unconfirmed), used for every rock roll, so the separate non-momentum chance is not
  established. The Sunstone monolith never uses momentum and rolls at the pickaxe's interval; its
  success chart is unpublished, so the `[20, 70]` curve is an estimate fitted to the one recorded
  success in four rolls at level 86 (recording 1002257).
- Infernal shale's Wiki lists ten XP values at 1/11 each; one value must be twice as likely. The rocks weight all ten
  equally for now; the deposits weight 100 twice (ours, from the same table).
- Varrock armour is supported only on the ordinary ores listed above; other rocks and the armour 4 gem-table
  bonus remain unverified or unmodelled. Mining glove saves use a shared standing-rock budget; the precise OSRS
  behavior when miners compete or change gloves on a partly mined rock is not established here. Depletion
  hooks see a glove-kept rock as already handled. On ordinary iron, Power Miner stacks its four-ore budget
  with glove saves (up to seven). Other finite-yield rocks and stacking with other rock-saving effects remain unverified.
- Access isn't checked here: Shilo Village for the Shilo gem rocks, the Yama contract for
  infernal shale, Sailing islands for lead, nickel and rubium, the Charred Dungeon for the rubium deposits.
- A Daeyalt face only grows back once it is empty; a face left part-mined stays at its stage.
- Ash piles: no capture has a full inventory or a click on an empty pile. A full inventory holding ash mines on,
  because the ash stacks, and a soda ash with no free slot falls to the floor (ours). The empty pile answers with
  the rocks' `There is currently no ore available in this rock.` and sound 2661 (ours). The level the ash amount reads is
  the current one, without the celestial ring's invisible +4 (the Wiki doesn't say).
- Calcified rocks: the world-hop debuff (`Your pickaxe keeps slipping on the rocks as it's still wet from the last
  deposit.`) is not modelled. The red token they can give is in [varlamore-tokens.md](varlamore-tokens.md).
- Not mineable yet, each needing its own area or mechanic: the Tai Bwo Wannai gem rocks, the Fossil Island boulders,
  the Volcanic Mine's blocked chamber and the Easter egg rock. `tests/mining-parity.test.cjs` checks every cache loc
  with a Mine option by name, and `tests/mining-every-mine-option.test.cjs` clicks Mine on every loc the map places;
  both keep a list of the known gaps that fails once one is answered. Placed and still unanswered: the Catacombs of
  Kourend's rock shortcut, the Enchanted Valley's rocks (the rock golem), and, only in their own state, Lunar
  Diplomacy's stalagmites and Guardians of the Rift's parts and remains.
