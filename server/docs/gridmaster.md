# Grid Master

The October-November 2025 community event (https://oldschool.runescape.wiki/w/Grid_Master): a
fresh Ironman completes tasks on a 7x7 grid; every tile, row and column gives a reward.

**Not built yet.** What follows is the research for it.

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
  progress varbits. Which id each tile has is not traced yet.

## What it needs

1. A world mode with its own character saves (as leagues have), fresh Ironman, the Wiki's
   multipliers (5x XP, Slayer points and Farming; 8x listed drops; 4x listed minigames),
   unlimited shop stock, and the Wiki's auto-completed quests.
2. The tiles' triggers through the league task engine, which is keyed by league type today.
3. Rows and columns from the tiles; the rewards, among them relics (many are league relics this
   server has, gated on the league type today) and Raging Echoes' combat masteries.
4. The overlay's varps, checked in the client.

rsprox has recordings from Grid Master worlds (TSPS docs cite 821, 3282, 3315, 3329, 3432),
so unlike Leagues III there is live evidence for packets. They have to be decoded with rsprox,
and carry account details: record facts only (agents/sources.md).
