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
- What the client itself knows of the claimed perks (the spellbook, prayer, special attack,
  Slayer and shop screens and the grid's own list of perks ask script 8284): `feature_flags_cached` (4920) bit 0, varp `event_league_relics`
  (4910) naming the enum that gives each relic struct a bit (5737), and those bits in
  `event_rewards_temp_9` and `_10` (4908, 4909). All 217 recordings with the varps send 15 and 5737
  (revs 234 and 235); a finished grid is 33546175, every bit but Clue Compass's and Unnatural Selection's,
  which no reward gives. A claim's bit comes five ticks after the click, with its
  message (rsprox 3275 ticks 1414, 2166 and 3617). `Grid.deliver` sends it then. Ours: the server
  grants the perk itself at the click, so a logout in between loses nothing. The combat mastery
  scripts (7651, 7652) check bit 1 of the flags. The spellbook's redraw doesn't listen to these varps
  and live sends nothing to refresh it (rsprox 3275 tick 14607), so an open one changes at its next redraw.

## What is built

Units are in `plugins/modes/gridmaster/`; numbers and names in its `data/`.

- **Character** (Account): starts in Lumbridge with Herblore 3 and the Wiki's completed
  quests, an Ironman for good (the login sends `ironman` varbit 1777 = 1 and the Ironman
  chat icon 2, as rsprox 234/03275 and all 201 other Grid Master login captures with
  varbits show), 5x experience plus each claimed XP reward. It never visits
  Tutorial Island, so Learning the Ropes is completed too (our addition to the Wiki's list of 30).
  New characters see welcome → appearance designer → welcome, then open the minimap orb for
  the complete 19-item starter kit and the grid tutorial. The grid's final local tutorial page
  completes the centre tile. Progress and kit delivery survive relogs; returning characters from
  before this flow keep their original kit entitlement consumed. A kit that cannot fit is refused
  as a whole until the player makes room.
- **Grid** (Data, Grid): the 49 tiles and 65 reward slots from the cache, the client's variables,
  the grid interface (`::grid` or the minimap orb), its Claim and Complete Tutorial buttons, row and
  column rewards, the tile banner, and the claim flow (bank for items, a warning for quests, which complete with their prerequisites from the cache's quest table).
- **Closing the grid**: its X is child 11 of `bingo_overlay:frame` (926:3), made by the cache's
  steelborder script 228, and live enables only OP1 on that slot (rsprox 3275). Esc sends no
  IF_CLOSE while the grid is in the floater (script 2068); with "Esc closes the current interface"
  on, the X's own onKey (script 8184) triggers its Close op, which the client sends as a click on
  926:3 sub 11. With no Grid Master event active (bit 3 of varp `feature_flags_cached`, 4920,
  clear), the grid's onLoad (8093) instead leaves the frame empty but for a throwaway slot 0 and
  triggers Close on it; that slot has no op enabled, so it never reaches the server. `Grid.sync`
  sets the bit before the grid opens, so a Grid Master character never takes that path.
- **Tiles**: 48 complete from game events through the league task engine
  (`data/tile-triggers.json`); the 49th is the tutorial.
- **Rates and rules** (Rates): 5x Slayer points and farming growth, 8x listed drops, 4x listed
  minigame points and finds, unlimited shop stock, no experience bought with Pest Control or Soul
  Wars points.
- **Rewards**: items, quests, all diaries, all combat achievements, Event lamps, a tier of all
  combat masteries each.
- **The swarm** (Swarm): the first lesser demon killed on the Wizards' Tower's top floor after a server start says "Swarm the tower, my brethren" and calls more across all floors, each replaced where it dies (Wiki trivia; no recording, so the number and places are ours).
- **The Sage** (Sage): in the Lumbridge courtyard; hands back the Dramen staff, claimed relics'
  items, the corrupted shark and unread skill scrolls, and item rewards can be claimed beside them.
- **Perks**: 17 are league relics of the same name (modes/leaguerelics); Perks has Bottomless Brew,
  Exposure, Minimum Potential, Rune Saviour and Spiky Aura. Perk settings that differ by league use
  Raging Echoes' (effect league 5): Grid Master's Production Prodigy also batches headless arrows,
  arrows, bolts and gem-tipped bolts, darts and javelins, capped at 10 times the usual a cycle (the
  cache reward's own text, Wiki). Grimoire's Arcane grimoire (the Vorkath tile's reward) works for
  Grid Master characters too.
- **Reward items**: the three skill scrolls (Scrolls); the Battlehat, Thousand-Dragon Ward and
  Sunlit bracers (Items); the corrupted shark (items/data/food.json); the Gloves of the Damned
  (core Barrows); the Thunder khopesh, the dogsword and the Sunlight spear's stacks and Sol Slam (Weapons); the Devil's element
  (items/DevilsElement). The drygore blowpipe and Avernic treads are the server's own items; the
  Amulet of the Monarchs and Emperor Ring are only their cache stats.

## Added after a second pass

- **Guardian** (the Inferno speed tile's perk, modes/leaguerelics/Guardian.LeagueRelics.js, also
  Raging Echoes'): the Guardian horn, custom item 50001, a copy of the cache's
  `league_guardian_summon` under its live name. Lines, Toggle-modes menu, summon and leaving looks,
  each stance's attack, projectile and sounds, and the area attack's 3x3 reach are recorded
  (rsprox 801, 806, 821, 3286, 3299, 3365); numbers are the Wiki's. The thrall is the cache's
  `events_guardian_*` NPC for its stance: live dresses `league_guardian` in body models picked
  afresh at each summon, which the server cannot send, so Change-outfit calls a fresh guardian that
  looks the same. Echo Cuthbert is not in the cache. Ours: the ranged and magic reach, an automatic
  summon needing the horn carried, "(Disabled)", and the refusal where thralls are refused.
  On a free-to-play world the horn's options only refuse, with live's members-item line (chat
  type 4, rsprox 3205); the automatic summon still works (Wiki, Guardian horn).
- **Boosts**: 4x Guardians of the Rift abyssal pearls and Penance Queen kill count; the Queen's
  wave 10 honour bonus is boosted like the other waves'.
- **Thousand-Dragon Ward**: also stops swamp decay (areas/SwampDecay, rsprox 1635 and 1638) and
  the Trollheim chill (areas/Chill, the Wiki's numbers), which the server did not have.
- **Corrupted shark**: may be eaten under Tombs of Amascut's On a Diet.
- **Nevet's Events Reward Shop** (plugins/world/EventsRewardShop.plugin.js): at the Grand
  Exchange, selling the cosmetics from the cache's event row for the Grid Points of the account's
  Grid Master save, less what the main character spent. Trade and "Yes please." go through the Bank PIN (`events-shop`).
  Her first meeting is rsprox 1001397's: no menu, the met varbit with the explanation box, and "Yes please." before the shop opens.
- **Free-to-play worlds**: with the FreeToPlay plugin and `GridMaster:enabled`, the mode, leagues,
  diaries and item storage still load (`freeWorldPlugins`); members land, items and skills stay
  shut, which leaves the tiles the Wiki lists as free.

- **Gloves of the Damned** (Wiki): `Barrows.damnedMultiplier` is 2 with the gloves and 1 otherwise (the amulet alone never
  doubles). It doubles each chance in `BarrowsEquipment` (Verac's guaranteed hit, the base Guthan/Ahrim/Karil/Torag effects,
  and the amulet's Dharok recoil, Karil double hit and Ahrim 30%), Verac's +7 Prayer (14), Torag's Defence per missing
  Hitpoint and Dharok's damage bonus (194% at 1 Hitpoint). *Not doubled:* Guthan's 10 Hitpoints above the level (the Wiki's
  table still says 10).
- **Sunlit bracers and bloodbark**: the bracers double a Blood spell's base heal; bloodbark's scale is a modifier, so its
  extra is added undoubled (`stats:heal-doubled` carries what the bracers added, `stats:heal-modifier` marks the top-up).
- **The khopesh bolt** is centred on a large target's centre tile (rsprox 3267 tick 297) and shows its strike on every victim
  of the 3x3 (rsprox 91). What it takes counts as its caller's damage, so a bolt that is stopped counts nothing.
  **Sol Slam** leaves an NPC another player is fighting alone in single-way land (no recording of a slam outside ToB);
  its prayer bonus is `floor(max x (100 + 3 x prayer) / 100)`.
- **The dogsword** is a god item for all five factions: Bandos, Armadyl, Saradomin, Zamorak and Zaros (`godwars.json`;
  Wiki: all God Wars Dungeon factions).
- **The dogsword's Woof!**: 1 in 100 specials (ours) shout it, with the town dogs' bark (652).

## Not built

The first-login tutorial now follows recording 3275: welcome 925:13, designer confirmation,
second welcome, then orb 160:1 and the kit/grid at tick 41; 926:21 completes the centre at tick 47.
The three pages within script 8159 are local client pages, not additional server stages. This
repairs only issue #7361's tutorial report; its other four reports remain separate.
- Free-to-play: the Echo axe's Fletching (a members skill on a free world).
- The Thousand-Dragon Ward stops an icy breath's freeze, not its damage (the Wiki says neither way).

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

Still not understood: `event_rewards_temp_9`'s bits.

The Sunlight spear (rsprox 3299, 3285, 3314): varp 4600 is its stacks (+1 an attack, -7 a slam, -1 every 50 idle ticks, 0 on a teleport); Sol Slam is animation 11933, graphic 3079, and sound 10043 a tick later, when the hits land. Base damage is the player's max hit, +3% per prayer bonus, typeless (the user's word; the recorded hits are rolled, 5 to 205, none missed): no accuracy roll, no defence or protection prayer; it hits every attackable NPC in reach, in single-way land too. The stacks do not survive a logout.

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
- Stricter than the Wiki's guide: the blowpipe tile wants the blowpipe on Zulrah's final blow, where the
  guide only wants it equipped before the loot appears.
- The four Awakened bosses count through their combat achievements.
- The chaos altar and Wizards' Tower areas are this server's bounds around the Wiki's points.
