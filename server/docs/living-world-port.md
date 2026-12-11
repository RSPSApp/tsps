# Living World bots: what is ported

The Living World bots package (progressive bots, Living World, Auto-skill, Auto-bossing, GE hub,
gambling, Sailing, the PK brain) ran inside the PlayerBots framework and reached into the server's
classes. Here every behaviour is a bot script that uses the player SDK only
([bot-scripts.md](agents/bot-scripts.md)), and the "Living World" is plans over those scripts
([player-sdk.md](player-sdk.md#living-world)). This page says what is done, what is deliberately
different, and what is not done.

## Ported as scripts

| Was | Is | Notes |
| --- | --- | --- |
| Progressive `TrainCombat` | `train_combat` | stage bands by level, lowest melee skill and its attack style, eat/rest, bones, loot, best metal gear carried, nearest cluster of fitting monsters (`sdk.server.npcClusters("combatLevels")`), named target, stop on a game message. Not ported: earned-gear buying, Slayer-helm/BiS lists, Twisted bow rules, rune/ammo restock |
| `Slayer.PlayerBots` | `slayer` | masters by combat/Slayer level, the Assignment dialogue, task monster's spawns (`"attackableNames"`), `train_combat` until "completed your task". Not ported: teleports, the player-owned house, task swaps, Slayer gear |
| `Quests.PlayerBots` | `quest` | six free-to-play quests (Cook's Assistant, Sheep Shearer, Imp Catcher, Doric's, Witch's Potion, Rune Mysteries) played through the game: GE buys, dialogue, kills, objects. **Not ported on purpose:** the other "routes" and the members quests, which mark a part of the quest done on arrival by editing its stage in the core; that is not something a player does |
| Auto-skill methods (214 make methods) | `make` | cook, burn, tend, smelt, smith, fletch, craft, spin, dough, mix, clean, bury, scatter, grind, gem, runecraft. Not ported: farming (needs patch state), the 4 crafting gather methods, methods with quests |
| Auto-skill gather jobs | `skilling` + `gather` | already scripts; thieving stalls are `gather` (Steal-from) |
| Auto-skill Agility | `agility` | laps of a course: the next obstacle after the last crossed (`sdk.server.agilityLap`), back to the first after a fall, marks of grace picked up; the best course its level allows, never the Wilderness one. Not ported: the Agility Pyramid and courses with NPC or tile obstacles |
| Auto-skill pickpocketing | `thieving` | the best person its level allows (man to hero), eats, opens coin pouches, drops what it doesn't keep |
| Auto-skill trapping | `hunter` | bird snares and box traps where the creature lives (`"names"` NPC clusters), as many as its level allows, Reset on a catch or a miss, a collapsed trap picked up. Not ported: deadfalls, net traps, pitfalls, butterflies, implings, birdhouses, herbiboar, drift nets |
| Auto-skill farming (`farm.js`) | `farming` | allotments and herb patches: Rake, plant, Harvest/Pick, Clear, read from each patch's options; crop noted at the tool leprechaun; seeds from the bank or the GE. Not ported: compost, curing, trees, the other patch kinds |
| `MahoganyHomes.PlayerBots` | `mahogany_homes` | buys a starter house if it has none, Amy's contract at its tier, planks and steel bars from the bank or the GE, repairs/removes/builds each piece (`sdk.server.mahoganyContract`), the client's reward |
| `Sailing.PlayerBots` | `sailing` | boards its raft at The Pandemonium, steers at the helm for the nearest raised shipwreck its level allows, lowers the sails, deploys its hook, drops the salvage. Its boat is account setup (`sdk.server.giveBoat`, a raft with a bronze hook), as `::raft` is for players until boats can be bought. Not ported: upgrades, crew, the salvaging station, port tasks, charting |
| `bosses/nex` (`Bots.Nex`, `GroupFinder.Nex`) | `nex_teammate`, `::bot nex [count]` | teammates wait in the Ancient Prison's safe room, follow their player through the barrier (public chamber, or a private fight they join by name) and fight: Protect from Missiles in the shadow phase, Magic otherwise, Piety/Rigour, the called mage first (`sdk.server.nexFight`), brews and restores. Not ported: dodging her specials, spreading out, breaking ice prisons, the GE split of a rare, the boss-bot chatter |
| `Bossing.Living` (the fights) | `boss` | a boss fought like any monster, with banking and a protection prayer. Not ported: phase-by-phase fights (Nex, raids, Zulrah, Vorkath ...), team bosses |
| Pyramid Plunder | `pyramid_plunder` | enters through the panels and the Guardian mummy, crosses the trap, loots urns, chest, sarcophagus, picks doors, sells artefacts to Simon |
| GE hub | `ge_life` | bankstander, alchemist, crafter, bonfire, chatter. Not ported: visitors who teleport in and out, conversation groups |
| Living World director | `living_world` and plans | see player-sdk.md |
| PK brain | `pvp_fighter` | the PvP engine, not Luka's NH-model brain (GPL-3.0, tsps is BSD-2) |
| Minigame bots (`minigames/*/Bots.*.js`, deleted) | `pest_control`, `castle_wars`, `soul_wars`, `last_man_standing`, `bounty_hunter` | rewritten as SDK-only scripts in `plugins/bot-scripts/scripts/minigames`: they enter through the game's own NPCs and objects and read what the client shows. Their games are kept populated by plans with triggers (`plugins/bot-scripts/deploy/triggers/`): `pest-control`, `last-man-standing`, `bounty-hunter` armed, `castle-wars` and `soul-wars` armed by an admin, optionally asking the waiting player first (the empty-lobby prompt, now owned by the bot plugin, not the game). **Not ported on purpose:** Castle Wars practice opponents at Lanthus, the Pest Control repairer, bot-only countdowns and bot exemptions in scoreboards, fees and idle kicks: they needed the game to know about bots |

## Not ported, and why

- **Gambling hosts (dice and flower poker).** The package has them (`plugins/bots/gamble`, DiceBot and
  FlowerBot: bots that host dice and flower poker for players' money). Whether tsps wants gambling hosts
  is a decision for the maintainers, not a port; a host would be a script of trades and dialogue.
- **Theatre of Blood bots.** The package has their chatter (`King.TheatreOfBlood`) and their GE trip and split
  (`Split.TheatreOfBlood`), but not the bots that fight the rooms (`Bots.TheatreOfBlood.js` is named, not shipped).
- **Wintertodt, Tempoross, Zalcano, Barbarian Assault, Guardians of the Rift, Fishing Trawler, Giants' Foundry,
  Mastering Mixology, Blast Furnace and the raids** are in the server and have no script yet: each
  needs its own phase-reading script (the minigame's interface and state), written one at a time and
  tried in game over the agent MCP first (`pyramid_plunder` is the pattern). The director still plays
  them on paper.
- **Group Ironman teams, achievement diaries, near mode and the PvP worlds on paper, the `::wd`
  windows.** They belong to the old framework's services and windows.
- **Zezima and the earned-supply economy** (bots buying their own gear). Scripts take their gear from
  the account setup of the row or deployment instead.

## How well it is checked

The scripts are unit-tested against a fake SDK (what they ask for, in what order, when they stop;
`tests/bot-scripts-*.test.cjs`) and the plans and director against their rules.

Played in a running server over the agent MCP, each with a fresh account:

| Script | What the game showed |
|---|---|
| `train_combat` | Lumbridge cows: picked a target, fought, gained Attack XP; a named target (`^Chicken$`) kills and stops after `trips`. Caught: number params must be whole numbers. |
| `make` | `smelt-bronze` at Falador: banked, walked to the furnace, smelted a bag (86 Smithing XP). Caught: the SDK's bank withdraw-X sent the amount before the click (fixed in `sendBankWithdraw`/`sendBankDeposit`); a random furnace could be behind the Al Kharid toll gate (now the nearest reachable site). |
| `quest` | Cook's Assistant: bought egg, milk and flour at the Grand Exchange, talked to the Cook, stopped complete. Caught: chat text was not a reliable completion signal (now the quest log, `quest:is-complete`). |
| `slayer` | Turael's task, walked to the monsters (Dwarves) and gained Slayer XP. Caught: task monsters must come from the game's own task data (`slayerTask` clusters, `slayerTaskMonsters`); `train_combat` looked a named target up by level, not by name. |
| `boss` | Played against a chicken as the "boss": banked for food, walked, fought, stopped after one kill. The Giant Mole's lair is reached by digging, which `walkTo` cannot do, so real lairs behind digs, trapdoors or levers are **not** reachable yet (it logs that it cannot walk there). |
| `agility` | Gnome Stronghold: a lap (163 XP over level 1); Draynor rooftop at Agility 10: a full lap (+120 XP). |
| `thieving` | Lumbridge men: pickpocketed, coin pouches, Thieving XP. |
| `hunter` | Feldip Hills: laid two snares, a crimson swift caught and Reset (34 XP, feathers). |
| `farming` | Falador allotments: raked, bought potato seeds at the GE, planted both, harvested after `advance_time` (Farming 2). Caught: bots were left out of farming growth (`Patches.Farming` login), so their crops never grew; bots are tracked now. |
| `mahogany_homes` | Bought a starter house (the Falador estate agent is behind a desk, so it tried the next agent), took Amy's beginner contract for Jeff in Varrock, banked for planks, fixed and built everything, was paid (852 Construction XP). Caught: the hotspot locs aren't in the bots' object index and their options come from the home's varbits: the script finds them by id and clicks by option number. |
| `sailing` | Boarded its raft at The Pandemonium, sailed to a small shipwreck, deployed its hook: 22 small salvage, +220 Sailing XP. |
| `nex_teammate` | A melee and a ranged teammate followed their player into the public chamber, killed Fumus when she called him and took Nex from 3,400 to 2,670 while drinking brews and restores. `::bot nex 2` logs two in. |
| `pyramid_plunder` | Entered the tomb (it tries each of the four outer panels in turn), passed the speartrap, searched the urns and the Grand Gold Chest of room 1 for artefacts. Not yet played: the sarcophagus, the doors on to rooms 2-8 and selling to Simon. |
| `ge_life` | Bankstanders idle and bank at the Grand Exchange; the bonfire role burned logs (Firemaking XP). Alcher, crafter and social roles run but were not checked for their results. |

Everything else (the director picking these jobs for a whole account, the plans at their full size) is
checked against the rules and fake SDKs only. NPC names, item names on the Grand Exchange, dialogue wording
and walk targets are the first thing to check when a script is tried somewhere new (see
[bot-scripts.md](agents/bot-scripts.md#using-the-agent-mcp)).
