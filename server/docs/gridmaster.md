# Grid Master

The October-November 2025 community event (https://oldschool.runescape.wiki/w/Grid_Master): a
fresh Ironman completes tasks on a 7x7 grid; every tile, row and column gives a reward.

A world runs it with `"pluginConfig": { "GridMaster:enabled": true }`: every login is then the
account's Grid Master character, saved apart from its other characters. `::grid` opens the grid;
`::gridtile <0-48>` (developer) completes a tile.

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

- **Character** (Account): starts in Lumbridge with the starter kit and the Wiki's completed
  quests, an Ironman for good, 5x experience plus each claimed XP reward.
- **Grid** (Data, Grid): the 49 tiles and 65 reward slots from the cache, the client's variables,
  the grid interface (`::grid` or the minimap orb), its Claim and Complete Tutorial buttons, row and
  column rewards, the tile banner, and the claim flow (bank for items, a warning for quests).
- **Tiles**: 48 complete from game events through the league task engine
  (`data/tile-triggers.json`); the 49th is the tutorial.
- **Rates and rules** (Rates): 5x Slayer points and farming growth, 8x listed drops, 4x listed
  minigame points and finds, unlimited shop stock, no experience bought with Pest Control or Soul
  Wars points.
- **Rewards**: items, quests, all diaries, all combat achievements, Event lamps, a tier of all
  combat masteries each.
- **The Sage** (Sage): in the Lumbridge courtyard; hands back the Dramen staff, claimed relics'
  items, the corrupted shark and unread skill scrolls, and item rewards can be claimed beside them.
- **Perks**: 17 are league relics of the same name (modes/leaguerelics); Perks has Bottomless Brew,
  Exposure, Minimum Potential, Rune Saviour and Spiky Aura.
- **Reward items**: the three skill scrolls (Scrolls); the Battlehat, Thousand-Dragon Ward and
  Sunlit bracers (Items); the corrupted shark (items/data/food.json); the Gloves of the Damned
  (core Barrows); the Thunder khopesh, the dogsword and the Sunlight spear's stacks and Sol Slam (Weapons); the Devil's element
  (items/DevilsElement). The drygore blowpipe and Avernic treads are the server's own items; the
  Amulet of the Monarchs and Emperor Ring are only their cache stats.

## Not built

- **Guardian** (the Inferno speed tile's perk): the cache has no guardian horn.
- **Boosts** the Wiki lists with nothing here to boost: the Penance Queen's kill count (no hook), and
  abyssal pearls (the server's Rewards Guardian pays none yet).
- **Thousand-Dragon Ward**: also stops the freeze of the skeletal wyvern's and Vorkath's icy breath, Nex's ice prison, desert heat, the Karuulm floor and gas clouds. Not swamp decay or chill (the server has neither); the breath's damage is not stopped, only its freeze (the Wiki says neither way).
- **The dogsword's Woof!**: the rare special that shouts and plays another sound. The Wiki gives no chance and none of the 32 recorded specials did it.
- **Corrupted shark**: nothing special in Tombs of Amascut's On a Diet.
- **Free-to-play worlds** and the Grid Point shop on main worlds.

## Checked against recordings

rsprox has about 200 decoded recordings of Grid Master worlds (revision 234, October 2025;
https://rsprox.net/database). They carry account details: record facts only (agents/sources.md).

Matching what was built from the cache:

- The reward-slot and tile layout: 51 recorded claims each set the slot whose reward the message box
  then named, and all but one of 47 tile lines named the tile whose completion bit had just been set
  (the other shared a tick with it).
- `event_points_completed` equalled the completed tiles' points at all 25 changes in 3275 and 3285.
- The corrupted shark's message.
- Checked in the web client against them: the orb, the tile banner, the grid's point total, the bank
  refusal, a quest reward's warning and question, and a scroll's box, menus and result.

Taken from them (3270-3285): the tile lines, banner and jingle; no row or column line; the orb
(160:1) and its flash (`bingo_icon_flash`); the claim's bank rule, quest warning, sounds, five-tick
animation, graphic, delay and message boxes; the Event lamp's message; the scrolls' box, three list menus and result
(3275); the Sage's choices and lines (3276; the rest of their transcript is on the Wiki); the Thunder
khopesh's lightning graphics, sounds, special animation and 3-tick delay (3267). For the perks the
leagues share: Last Stand's two announcements, the Arcane grimoire's spellbook line and the Crystal of
echoes' recall line (modes/leaguerelics, so Raging Echoes characters get them too); Bottomless Brew's line; the dogsword special's animation, graphic and sound (829, all 32 specials the same); its 50% energy cost and the five godswords' effects are the Wiki's (Specialist's flat 20% is what 829 shows). The 20% their special
attacks cost under Specialist matches modes/leaguerelics.

Seen and not copied: the Guardian horn is obj 28769 there, which revision 242 reuses for the Minion
whistle; `bingo_misc`'s tutorial steps 1-3 come from the server; `event_rewards_temp_9`'s bits are
not understood.

The Sunlight spear (rsprox 3299, 3285, 3314): varp 4600 is its stacks (+1 an attack, -7 a slam, -1 every 50 idle ticks, 0 on a teleport); Sol Slam is animation 11933, graphic 3079, and sound 10043 a tick later, when the hits land. Base damage is the player's max hit, +3% per prayer bonus, typeless (the user's word; the recorded hits are rolled, 5 to 205, none missed): no accuracy roll, no defence or protection prayer; one case here is ours and unchecked: in single-way land it spares NPCs that are not fighting the player. The stacks do not survive a logout.

Still to read: perk and reward-item effects, shops, and the interface events the grid is opened with.

## Ours, with no source

A second read of a used scroll's choice, and a click on a picked or blank menu row; the refusals for a reward not earned or already
claimed; rewards handed over at the click, where live waits for the message box; the bank reach (4
tiles); Spiky Aura rounding its quarter up; the starter kit (a
Leagues VI character's); that the Rogues' Den safe boost is the lobby safe's; what the Sage does with a full inventory, and
plain boxes for their pictured ones.

## Looser than the tile

- The 30-minute Inferno tile accepts up to 30:59: a recorded 30:05 completed it (rsprox 3299), so
  live reads whole minutes, or something as lenient; one recording.
- A rare drop tile completes when the item is obtained; only Vorkath's also asks where from.
- The Barrows tile accepts any Barrows piece worn.
- The four Awakened bosses count through their combat achievements.
- The chaos altar and Wizards' Tower areas are this server's bounds around the Wiki's points.
