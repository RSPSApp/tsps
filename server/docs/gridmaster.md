# Grid Master

The October-November 2025 community event (https://oldschool.runescape.wiki/w/Grid_Master): a
fresh Ironman completes tasks on a 7x7 grid; every tile, row and column gives a reward.

A world runs it with `"pluginConfig": { "GridMaster:enabled": true }`: every login is then the
account's Grid Master character, saved apart from its other characters.

## What the rev 242 cache holds

- Interfaces `bingo_welcome` (925) and `bingo_overlay` (926); its onLoad is script 8093.
- DB table 119 `bingo_events`, row 6926 (`jagex_bingo_event1`): the grid (6927), the end date
  and the main-game reward shop (item, count, price triples).
- DB table 120 `bingo_grids`, row 6927 (`event1_grid1`): column 2 is the 49 tiles, row by row
  as the Wiki lays them out, each (task row of DB table 118, count, points, difficulty 1-3).
  Column 3 is 65 reward-selection rows: 7 rows, 7 columns, two empty rows (6928), then the 49
  tiles in order.
- DB table 121: a reward selection (one or more rows of table 122, a choice when more).
- DB table 122: a reward: name, description, XP boost, quest unlocks, items, event lamp, diary
  and combat achievement unlocks, league relic, combat mastery tiers, confirmation text, unlock
  graphic.
- DB table 118 (the table league tasks also use) gives most tiles their condition as data: boss,
  NPC kills, items to equip, total level, rare drops and so on.
- Varps `bingo_challenge_parent_0..13` (4883-4896), `bingo_challenge_complete_var_0/1`
  (4897, 4898), `bingo_rewards_perm_0..5` (4876-4881), `bingo_points` (4915); varbits
  `bingo_tutorial` (18034), `bingo_challenge_progress_0..51` (from 18037). Script 8281 reads a
  task's completion as bit `id % 32` of complete var `id / 32`; script 8280 maps ids 0-51 to the
  progress varbits.
  A tile's id is its place in the grid, 0-48, row by row (script 8142).

## What is built

Units are in `plugins/modes/gridmaster/`; numbers and names in its `data/`.

- **Character** (Account): starts in Lumbridge with the starter kit, Herblore 3 and the Wiki's completed
  quests, an Ironman for good, 5x experience. It never visits Tutorial Island, so Learning the
  Ropes is completed too (our addition to the Wiki's list of 30).
- **Grid data** (Data): the 49 tiles, 14 lines and 65 reward slots read from the cache. Nothing
  shows or changes them yet.

Coming in later changes: the grid interface and tile completion, rates, rewards and perks, reward
items, Nevet's reward shop and free-to-play worlds.

A new character's first login is recorded (rsprox 3275): start tile 3221,3219; "We've
Auto-completed 30 quests for you! Check your quest log for details"; no items until the 19 of the
starter kit (same ids and amounts as the server's) arrive at tick 41, after the tutorial's talk
(the server gives them at once); Herblore 3 (174 XP), and no other skill XP but Hitpoints'.
