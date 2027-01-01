# World configuration

World settings live in `server/data/definitions/world.json`. A deployment can override them in
`server/data/definitions/world.local.json`; ordinary top-level values in the local file
replace the shipped values (a nested object replaces the shipped one whole), while `pluginConfig`
and `plugins` merge by key.

## Plugin settings

Worlds start in members mode. Set `"FreeToPlay": true` in `plugins` to run a free-to-play
world. Its spawn must be inside a zone tagged `f2p`. The old `membersWorld` setting is ignored.

A `plugins` entry accepts a boolean or an object. A setting alone keeps the plugin's default
enabled state. The `enabled` field, when present, must be a boolean.

```json
{
  "plugins": {
    "BountyHunter": { "levelDifference": 10 },
    "Characters": { "maxPerAccount": 6 },
    "Prayer": { "enabled": true, "sequentialBurying": true },
    "Wilderness": { "pvpWorldLevelDifference": 10 }
  }
}
```

Use the plugin's exported name with its exact casing. When a plugin loads, the server warns about
scoped options that have no matching declaration. Within each file, scoped settings override
the equivalent `pluginConfig` keys. Then the local file overrides the shipped file. This merges the
individual switches and settings, with nested values replaced in full. For example, a local
`"Prayer": false` disables the plugin and keeps its shipped settings. Plugins can read
their options by short name, such as `api.getPluginConfig("sequentialBurying", false)`.

### Skilling action speed

Set `tickRateMultiplier` independently on each skill listed under **Action speed** below.
For example, this world speeds up Mining and Fishing while keeping Woodcutting at its default.

```json
{
  "plugins": {
    "Mining": { "tickRateMultiplier": 2 },
    "Fishing": { "tickRateMultiplier": 1.5 }
  }
}
```

The default is 1. Divide the action's usual wait by the multiplier after tool and league
adjustments, then round to the nearest tick (halves round up, minimum one tick). At 2×,
four ticks become two and five become three. At 0.5×, four ticks become eight.
Mining, Fishing and Woodcutting still honour a player's existing gathering timer when
switching activities. The next roll sets a new wait using the active skill's speed.

The setting affects the actions named in each option. Travel, animation lengths, combat,
resource respawns, trap lifetimes and crop growth keep their own timing. Success chances
and XP per action stay the same. One-tick actions and activities limited by another step
may see little or no change in output.

### Other plugin settings

On PvP worlds, `plugins.Wilderness.pvpWorldLevelDifference` sets the server's attack limit
on unlevelled ground. The client overlay still displays the standard 15-level range there.

The existing `pluginConfig` form still works. The Characters, LeagueMode, Quests and
RandomEvents entries map to the existing `characters`, `league`, `quests` and `random-events`
namespaces. Shared league readers keep using `league:*`. Core settings such as
`commands:permissions` stay in `pluginConfig`.
Settings literally named `enabled`, such as `Gravestones:enabled`, also stay there so they
remain distinct from the plugin switch. A legacy `disabledPlugins` list still takes priority
over the switches. The world config page saves its editable layer in the equivalent flat
format for compatibility.

## World config page

**Early version (v0.1).** This is a basic framework that does the basics: list the settings, edit
them, save through the update countdown, and restart. Expect rough edges, glitches and missing
pieces. It is meant to be built on by others, for example:

- more plugins describing their options and a one-line `description`;
- more control types;
- applying changes live, without a restart.

To make a plugin's options appear on the page, declare them in a `config` object on the plugin
module, keyed by the full `pluginConfig` key, and add a `description` (see
`server/plugins/skills/Prayer.plugin.js` for an example). The completeness test fails when a
plugin reads a `pluginConfig` key it does not declare.

Most of the settings below can be changed from a page the server serves itself, so you do not
have to find them in these docs: every world value, plugin switch and plugin option is listed by
area with its default and a short explanation, and saving writes `world.local.json` (never
`world.json`).

- **Open it:** open `http://localhost:<port>/?token=<token>`, with the token from
  `server/data/definitions/world-admin.token` (or your `WORLD_ADMIN_TOKEN`); the server log
  shows the URL and where the token is, never the token itself. The port
  is `WORLD_ADMIN_PORT` (default `49600`; a worktree made with `scripts/wt` gets `49600` plus its
  slot). The listener is bound to `127.0.0.1`, so it is not reachable from other machines.
- **On a VPS:** tunnel the port and open that URL locally:
  `ssh -L 49600:127.0.0.1:49600 <host>`.
- **Saving:** the page previews the change to `world.local.json`, then runs the in-game update
  countdown for online players, writes the file and restarts the server. In dev (nodemon) the
  server restarts by itself. Under a supervisor (systemd, pm2, docker) set `TSPS_SUPERVISED=1`
  and the server exits with code `75` so the supervisor restarts it. Otherwise the page offers
  save-only; restart the server by hand for it to take effect.
- **Restarting without a change:** `POST /api/restart` with `{"seconds": 300}` (1 to 86400,
  default 60) runs the same countdown for online players and restarts the server, or restarts it
  at once when nobody is online. Deploy scripts use it to switch to a new build: send the token
  as `Authorization: Bearer <token>`, for example
  `curl -X POST -H "Authorization: Bearer $(cat server/data/definitions/world-admin.token)" -H "Content-Type: application/json" -d '{"seconds":300}' http://localhost:49600/api/restart`.
  Under nodemon it writes `data/definitions/world-admin.restart.json` (gitignored) after the
  saves, since nodemon starts the server again only when a file it watches changes.
  It is refused (409) while another restart is pending, and when nothing would start the server
  again (neither nodemon nor `TSPS_SUPERVISED=1`). `POST /api/cancel` stops the countdown.
- **Broadcasting:** the page can send the yellow notice above the chat box. `POST /api/broadcast`
  with `{"message":"The poll is open! Click here to vote.","kind":"poll"}` sends chat type 14 to
  every online player. `kind` is `plain`, `poll` (adds `|p`, so the overlay offers Open) or
  `news` (adds `|4`, so the overlay offers Check). Curly quotes and long dashes are turned
  into plain ones; control characters, characters above U+00FF, and a `|` that is not one
  final link suffix are refused. The same notices are `::broadcast`, `::broadcastpoll` and
  `::broadcastnews` in game.
- **Hand edits during a countdown (dev only):** don't edit `world.local.json` by hand while a save's
  countdown runs. Under nodemon (`yarn start`), the file change restarts the server at once,
  before the countdown ends. The page's own write never happens, and the page may still report
  the save as successful. Reload the page after the restart and check the values. Under a
  supervisor (`TSPS_SUPERVISED=1`), a hand edit made during the countdown cancels the restart
  with "world.local.json changed since loaded" and leaves the file as you edited it.
- **The link:** the token is kept in `server/data/definitions/world-admin.token` and stays valid
  across restarts. Delete that file to get a new one.
- **Remote access:** set `WORLD_ADMIN_TOKEN` to choose your own token instead; only then does
  `WORLD_ADMIN_BIND` open the listener to other machines, and only when the token is at least 24
  characters of `A-Z a-z 0-9 _ -`. Otherwise the server logs why and stays on `127.0.0.1`.
- **https:** set `WORLD_ADMIN_TLS_CERT` and `WORLD_ADMIN_TLS_KEY` to PEM files, such as a Let's
  Encrypt `fullchain.pem` and `privkey.pem`, and the page serves https on the same port. Renewed
  files are picked up without a restart. A page opened beyond this machine needs it: the token
  would otherwise travel unencrypted, and a browser won't use http at all on a host whose domain
  sends HSTS (AMP's nginx does). If the files can't be used, the page stays closed and the log
  says why.
- **Spawn map:** the spawn point picker shows OSRS Wiki map tiles, which your browser fetches
  only while the map is open. Nothing else on the page makes an external request.

## Experience multiplier

`experienceMultiplier` sets the global experience rate for all skills. `1` is the normal rate;
`2` awards twice as much experience, and `5` awards five times as much. It must be a positive
number. It applies to every gain, reward XP included (lamps, tomes, the Book of Knowledge, quest
and minigame rewards), as a league's own rate does on live; the message still shows the base
amount. Only a league relic's bonus XP (Equilibrium, Barbarian Gathering) is added without it.

```json
{
  "experienceMultiplier": 5
}
```

## NPC view distance

`npcViewDistance` is how many tiles away players see NPCs and their projectiles (default `15`, the
OSRS distance; a whole number from 1 to 127). Content that sets its own distance for a fight,
such as the Doom of Mokhaiotl's 32, still does, and goes back to this one afterwards. NPCs aboard a
boat are seen for as long as the boat is, whatever this says.

```json
{
  "npcViewDistance": 32
}
```

## Boss drop rates

`pluginConfig` `"NpcDrops:bossRareMultiplier"` makes bosses' unique drops that many times likelier.
`1` (or leaving it out) is the OSRS rate; at `2` a 1/512 unique is 1/256, at `3` 1/171, at `5`
1/102. Eligible items are rarer than 1/10 and either listed in a unique section or in the cache's
boss collection log (including rings, pets, jars and visages). Rarity alone does not qualify:
ordinary supplies, equipment, clue scrolls and shared drop tables keep their rates.
The Collection Log plugin does not need to be enabled. Ordinary loot keeps its rate:
on the weighted main roll the boosted rows are rolled separately instead of taking chance from
the rest of the table, so a very high multiplier can drop a rare alongside the main roll. Bosses
are the NPCs the game cache marks as bosses, plus the few `npc-drop-overrides.json` lists
because the cache omits their marker. Raid chests (Chambers of Xeric, Theatre of Blood, Tombs of
Amascut) and other reward chests are not affected.

```json
{
  "pluginConfig": { "NpcDrops:bossRareMultiplier": 2 }
}
```

## Skilling pet rates

`pluginConfig` `"Pets:skillingPetMultiplier"` makes every skilling pet roll that many times likelier.
`1` (or leaving it out) is the OSRS rate: 1 in (base - level x 25) per action, fifteen times as
likely at 200M XP. At `10` a 1/5,000 roll is 1/500; a roll never gets better than 1/1. It covers
every skill's pet (Rift Guardian and the chinchompa colours included), not boss or minigame pets.

```json
{
  "pluginConfig": { "Pets:skillingPetMultiplier": 10 }
}
```

## Cross-floor visibility and combat

Enable the `CrossFloor` plugin to sync nearby players, NPCs, ground items and temporary
objects on your floor and lower floors. It also activates lower-floor NPC spawns and permits
Telekinetic Grab on lower floors.

Set the plugin's `combat` option to allow ranged and magic attacks between floors. Attacks
can go in both floor directions. Visibility is limited to your floor and lower floors,
including for projectiles. Melee remains on the same floor. Restart after changing the
plugin switch or combat option.

```json
{
  "plugins": {
    "CrossFloor": { "enabled": true, "combat": false }
  }
}
```

Older worlds can still use `pluginConfig` keys `CrossFloor:visibility` and `CrossFloor:combat`.
An explicit plugin switch takes precedence over legacy visibility in the same file.
`world.local.json` can override either form. The older `CROSS_FLOOR_VISIBILITY`,
`CROSS_FLOOR_COMBAT` and `CROSS_FLOOR_VISIBILITY_AND_COMBAT` environment flags remain
fallbacks. Both features default off with no configuration or environment flags.

## Hardcore World

`pluginConfig` `"HardcoreWorld:enabled": true` makes the server a Hardcore World: every login is
the account's Hardcore character, a save of its own, with one life. A death that counts is
announced to the world, and the character then resets or transfers out. The world list and the
client are told it is a Hardcore world. See [hardcore-worlds.md](hardcore-worlds.md).

```json
{
  "pluginConfig": { "HardcoreWorld:enabled": true }
}
```

## Welcome screen message

`pluginConfig` `"WelcomeScreen:messageOfTheWeek"` is the text on the scroll at the bottom of
the welcome screen. It defaults to `Welcome to <name>!`, using the world name below. The text can use the game's
`<col=rrggbb>` and `<br>` tags. League worlds show their own league message instead.

```json
{
  "pluginConfig": { "WelcomeScreen:messageOfTheWeek": "Double XP this weekend!<br>Have fun." }
}
```

## World name

`"name"` is the world's display name (default `Old School RuneScape`): the login screen, World
list, welcome messages and bank title use it. It is plain text of 1 to 64 characters, without
`<` or `>`.

```json
{ "name": "My World" }
```

## Display names

`pluginConfig` `"DisplayName:cooldownDays"` is how many days a player waits between
[display name](display-names.md) changes (default `28`; `0` lets them change at any time).
`"DisplayName:holdDays"` is how long a name given up stays held for its old owner (default `35`).

```json
{
  "pluginConfig": { "DisplayName:cooldownDays": 7, "DisplayName:holdDays": 14 }
}
```

## Spawn point

`spawn` sets the world tile where players start when they connect. The same location is used
as the default respawn point. Set `x` and `y` to the tile coordinates and `z` to the plane
(`0` is the ground level).

The shipped world starts in Lumbridge and runs Tutorial Island, as OSRS does: a new account
starts on the island and arrives at the spawn when it leaves. Turn the island off with
`"plugins": { "TutorialIsland": false }` and new accounts start at the spawn directly.

Lumbridge (the shipped spawn):

```json
{
  "spawn": { "x": 3222, "y": 3218, "z": 0 }
}
```

Edgeville example:

```json
{
  "spawn": { "x": 3089, "y": 3502, "z": 0 }
}
```

## Bot activities

`pluginConfig` `"Bots:allowedActivities"` limits what bots log in for. Unset, every kind
does. A list lets only those activities log bots in, and any other is refused: `world` (the
`Bots:population` startup bots and the PvP plan included),
`bounty-hunter`, `last-man-standing`, `castle-wars`, `soul-wars`, `pest-control` and `developer`
(`::bot`, `::bots`, the admin panels, plans deployed by hand, the agent MCP, `--stressTest`). The
minigames' own switches, such as `LastManStanding:seedBots`, still apply on top.

```json
{
  "pluginConfig": { "Bots:allowedActivities": ["bounty-hunter", "last-man-standing"] }
}
```

The shipped `world.json` lists every activity except `world`: OSRS has no bots of its own in the
world, and the minigames keep their fill-ins. To bring a startup population back (the
`wilderness-pvp` plan's hotspots and roamers, say), add `"world"` to the list in your
`world.local.json`, or set the key to `null` for every activity:

```json
{
  "pluginConfig": { "Bots:allowedActivities": null }
}
```

## PvP mode

The shipped `world.json` turns `PvpMode` off, as OSRS has none of it: no `::presets` or `::kits`,
no presets after a PvP death, prayers need their unlock quests and scrolls, and clicking a stat
in the Skills tab opens its skill guide instead of asking for a level. A PvP world turns it on:

```json
{
  "plugins": { "PvpMode": true }
}
```

## Plugin switches

The `plugins` object enables or disables individual server plugins. Set a switch to `true` to
enable that plugin for the world, or `false` to disable it. A plugin not listed uses its own
default.

A name that is not a plugin does nothing: the server ignores it and warns
`world.json names a plugin that does not exist` at startup. This includes the old Sailing part
switches (`SailingCommands`, `SeaCombat`, `PortTasks`, `Charting` and the rest): Sailing is now one
plugin, so `"Sailing": false` is the only switch that turns it off, and it turns all of it off.

```json
{
  "plugins": {
    "GrandExchange": true,
    "DuelStaking": true
  }
}
```

### Settings reference

Generated from the plugins' own declarations and the shipped `world.json`; do not edit by hand.
After changing a plugin's `description` or `config`, run `yarn --cwd server world-config-docs`
(a test fails while this block is stale).

<!-- world-config:generated:start -->
### Options

#### World settings (top-level keys)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `clientProfile` | json | `{"required":[]}` | **Required client plugins.** Plugin Hub IDs enabled while players visit this world. |
| `description` | string | `""` | **Description.** Short blurb shown with the world, at most 120 characters. |
| `experienceMultiplier` | number (> 0) | `1` | **Experience rate.** Global experience rate for all skills. 1 is the normal rate; 5 gives five times the experience. |
| `gameframe` | enum: `modern-resizable` (modern-resizable), `modern-fixed` (modern-fixed), `317-resizable` (317-resizable), `317-fixed` (317-fixed) | *Client default* | **Game frame.** Interface layout the web client uses for this world. |
| `name` | string | `"Old School RuneScape"` | **World name.** Shown on the world list. Plain text, 1 to 64 characters. |
| `npcViewDistance` | number (integer, >= 1, <= 127) | `15` | **NPC view distance.** How many tiles away players see NPCs and their projectiles. 15 is the OSRS distance. Content that sets its own distance for a fight still does, and goes back to this one after. |
| `spawn` | json | *Required: set in world.json* | **Spawn point.** Where new and stranded players appear, as { "x": 3222, "y": 3218, "z": 0 }. |

#### Core (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `commands:disableAll` | boolean | `false` | **Disable player-level commands.** When on, the player-level custom ::commands (for example ::home, ::ge, ::players) are refused as unknown. Staff commands, ::bank and any commands:permissions rank are unchanged. |
| `commands:permissions` | json | `{}` | **Command permissions.** Lowest rank that may run each command, e.g. { "items": "NONE", "teleports": "OWNER" }. Ranks: NONE, MODERATOR, ADMINISTRATOR, OWNER, DEVELOPER. |

#### Plugin area `accounts` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `characters:maxPerAccount` | number (integer, >= 1, <= 6) | `6` | **Characters per account.** How many characters one account may hold, 1 to 6. At 1 the picker is skipped. Worlds hosted in a browser without account saving always use 1. |

#### Plugin area `areas` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `RevenantCaves:entryFee` | number (integer, >= 0, <= 2147483647) | `100000` | **Revenant Caves entry fee.** Coins paid once to enter, lost on a death in the caves or to a player in the Wilderness. 100,000 as in OSRS; 0 lets everyone in for free. |
| `TutorialIsland:allowSkip` | boolean | `true` | **Allow skipping Tutorial Island.** The Gielinor Guide offers new players to skip the island, which misses some starter items and steps. Turn off to make everyone complete it. |
| `TutorialIsland:starterKit` | json | *The OSRS starter kit (bronze tools and weapons, runes, food)* | **Starter kit.** The items new players get on finishing or skipping the island, replacing the OSRS kit, e.g. [{ "id": 1351, "amount": 1 }, { "id": "COINS", "amount": 5000 }]. An id is an item id or an item name such as BRONZE_AXE; amount defaults to 1, up to 2147483647. What doesn't fit the inventory goes to the bank, or to the floor (noted where it can be) for an Ultimate Ironman. An empty list gives nothing; the 25 bank coins are still given. |
| `Wilderness:pvpWorldLevelDifference` | number (integer, >= 0) | `15` | **Unlevelled PvP combat level difference.** Maximum combat level difference on unlevelled PvP ground on PvP worlds. Levelled Wilderness tiles keep their usual range. |

#### Plugin area `bosses` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `WildernessBosses:entryFee` | number (integer, >= 0, <= 2147483647) | *50,000, as on the Wiki (wilderness-bosses.json)* | **Wilderness boss cave entry fee.** Coins the lairs and the Escape Caves share as their entry fee. Boss kills take up to this much off it. 0 lets everyone in for free, with nothing to lose to a player killer. |
| `WildernessBosses:requireDiary` | boolean | `true` | **Wilderness boss lairs need the diary.** As on the Wiki, each lair needs the medium Wilderness Diary or a Slayer task for that boss. Turn off to let anyone in. |

#### Plugin area `bots` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `Bots:allowedActivities` | json | *Every activity* | **Bot activities allowed.** A list of the activities bots may log in for; any other is refused, e.g. ["bounty-hunter", "last-man-standing"]. Activities: world (the startup population), bounty-hunter, last-man-standing, castle-wars, soul-wars, pest-control, developer (::bot, the admin panels, the agent MCP, --stressTest). |
| `Bots:population` | json | `[]` | **Bots at startup.** Started at startup: bot plans by id and bot groups, e.g. ["wilderness-pvp", {"script":"roam","count":5,"at":{"x":3164,"y":3416,"z":0}}]. |
| `Bots:retreatTeleportChance` | number (integer, >= 0, <= 100) | `25` | **PvP bot retreat teleport chance (%).** Percentage chance, rolled once when a PvP bot runs out of food, to teleport away (on the spot or after running for 3 to 5 seconds; at Wilderness level 20 or below); otherwise it flees on foot. A bot's own retreatChance parameter wins. |
| `Bots:smarterPrayer` | boolean | `false` | **PvP bots: smarter prayer.** On: a PvP bot uses its protection prayers only against a player it has seen use one in the fight, and Smite (if it can) against anyone else. Off: it always protects against its opponent's combat style. Smite-only spots (Edgeville, Bounty Hunter) are not affected. A bot's own smarterPrayer parameter wins. |

#### Plugin area `combat` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `HomeTeleports:cooldownMinutes` | number (integer, >= 0) | `30` | **Home teleport cooldown (minutes).** Minutes between home teleports, shared by every spellbook. 30 as in OSRS; 0 removes the cooldown. The spellbook greys the spell for the same time. |
| `PvpStatistics:countBotKills` | boolean | `false` | **Count bot kills as player kills.** Kills on bots and deaths to bots in the Wilderness and the Bounty Hunter crater also add to player kills, deaths, K/D and the player killstreak. Bot games elsewhere (Last Man Standing, Castle Wars, Soul Wars) don't, also on a PvP world. Bot totals are still kept, and Elo only changes between real players. |

#### Plugin area `commands` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `DisplayName:cooldownDays` | number (>= 0) | `28` | **Display name change cooldown (days).** Days a player waits between display name changes. 0 lets them change at any time. |
| `DisplayName:holdDays` | number (>= 0) | `35` | **Old display name hold (days).** Days a name a player gave up stays held for its old owner. |
| `DisplayName:newAccountScreen` | boolean | `true` | **New accounts set a display name.** New accounts pick their display name on the Set display name screen before designing their character. Off, they show their login name. |
| `DisplayName:sessionMinutes` | number (>= 1) | `10` | **Name changer session (minutes).** How long a Name Changer session lasts after Look up names, before it has to be started again. |

#### Plugin area `events` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `SeasonalRares:announce` | boolean | `false` | **Announce seasonal rares in chat.** On, players are told about ::rares when they log in during an event window and when a window opens. Off, nothing is announced; ::rares still works. |

#### Plugin area `interface` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `GrandExchange:maxTradeDelay` | number (integer, >= 5000, <= 2147483647) | `3600000` | **Longest offer wait (ms).** Upper limit, in milliseconds, on how long an offer takes to complete. Applies to newly placed offers. |
| `SkillLevelUp:interruptActions` | boolean | `true` | **Level-ups interrupt actions.** Follows each player's pop-up preference. Turn off to keep skilling and fighting through level-ups: the blocking pop-ups are skipped, chat messages, sounds and graphics stay. |
| `WelcomeScreen:messageOfTheWeek` | string | *Welcome to <world name>!* | **Message of the week.** Text on the scroll at the bottom of the welcome screen. Takes <col=rrggbb> and <br> tags. League worlds show their own message instead. |

#### Plugin area `items` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `Sigils:dropRateMultiplier` | number (>= 1) | `1` | **Sigil drop rate multiplier.** Deadman worlds only (DeadmanMode:enabled; ignored otherwise). Makes a sigil drop from monsters this many times likelier. 1 is the normal rate (1 in 100,000 divided by the monster's hitpoints). |

#### Plugin area `minigames` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `BountyHunter:levelDifference` | number (integer, >= 0) | `5` | **Rogue combat level difference.** Maximum combat level difference for attacks on players who are not your assigned target. |
| `DuelArena:pvpArenaWorld` | boolean | `false` | **PvP Arena world.** Makes this a PvP Arena world: Challenge in the Emir's Arena always starts an unranked duel, with no Legacy Duel choice. |
| `HallowedSepulchre:agilityRequirements` | boolean | `true` | **Floors need their Agility level.** As on the Wiki, entering needs 52 Agility and each floor's stairs the next floor's level (62, 72, 77, 87). Turn off to let any level in and down. The Grand Hallowed Coffin's Thieving or Agility requirement stays. |
| `LastManStanding:highStakes` | boolean | `false` | **High Stakes mode.** Opens the High Stakes mode, which costs 500,000 from the coffer to start. Closed when off. |
| `LastManStanding:minPlayers` | number (integer, >= 1) | *The mode's own minimum (24 for the competitive modes)* | **Players needed to start.** Lowest number of players a game needs. Cannot go above the mode's own minimum. |
| `SoulWars:minPlayers` | number (integer, >= 2, <= 2048) | *20, as on the Wiki* | **Players needed to start.** Lowest number of players a game needs. Never under 2, since both teams need a player. |

#### Plugin area `modes` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `DeadmanMode:enabled` | boolean | `false` | **Deadman source preparation.** Unfinished permanent Deadman world: permanent XP rates, and PvP by combat bracket and risk outside the guarded towns; not yet a playable Deadman world. Restart to change. |
| `DeadmanMode:iteration` | enum: `permanent` (Permanent (World 345)), `reborn` (Deadman: Reborn), `apocalypse` (Deadman: Apocalypse), `armageddon` (Deadman: Armageddon), `annihilation` (Deadman: Annihilation) | `"permanent"` | **Deadman iteration.** Which Deadman's rules apply while Deadman is enabled; each is its own ruleset (data/iterations.json). Restart to change. |
| `GridMaster:enabled` | boolean | `false` | **Grid Master world.** Runs this world as Grid Master: every login is the account's Grid Master character, kept apart from its other saves. Restart to change. |
| `HardcoreWorld:enabled` | boolean | `false` | **Hardcore world.** Every character on this world is Hardcore, with its own save (docs/hardcore-worlds.md). |
| `league:end` | date | *Not set* | **League end date.** When the league ends, as YYYY-MM-DD. The welcome message then shows how many days remain. |
| `league:start` | date | *Not set* | **League start date.** When the league began, as YYYY-MM-DD. Sets the client's league clock. |
| `league:type` | enum: `0` (Not a league world), `1` (Leagues I - Twisted), `2` (Leagues II - Trailblazer), `3` (Leagues III - Shattered Relics), `4` (Leagues IV - Trailblazer Reloaded), `5` (Leagues V - Raging Echoes), `6` (Leagues VI - Demonic Pacts) | `0` | **League.** Runs this world as a league: every login is the account's league character, kept apart from its main save. Not a league world is a normal world. The list follows data/leagues.json. Restart to change. |

#### Plugin area `npcs` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `NpcDrops:bossRareMultiplier` | number (>= 1) | `1` | **Boss unique drop multiplier.** Makes bosses' unique drops this many times likelier. 1 is the normal rate; values of 1 or less change nothing. |
| `Pets:skillingPetMultiplier` | number (>= 1) | `1` | **Skilling pet multiplier.** Makes every skilling pet roll this many times likelier. 1 is the normal rate; values of 1 or less change nothing. |
| `random-events:enabled` | boolean | `true` | **Random events.** Turn off to stop random events from appearing. |

#### Plugin area `quests` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `quests:equipment-requirements` | boolean | `true` | **Quest equipment and spellbook requirements.** Require quest completion, or the part of a quest, diary tier or training an item needs, for wearing or using items (antifire potions among them) and for spellbook access (including the Arceuus spells that need A Kingdom Divided and the Lunar spells that need Dream Mentor), and boss kills for ancient rings. Turn off to remove these restrictions. |

#### Plugin area `skills` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `Cooking:tickRateMultiplier` | number (>= 0.1) | `1` | **Action speed.** Speed multiplier for cooking and repeated food preparation after the initial recipe wait. 1 is normal. 2 halves the wait, rounded to the nearest whole tick (minimum 1). |
| `Crafting:tickRateMultiplier` | number (>= 0.1) | `1` | **Action speed.** Speed multiplier for making items and pottery. 1 is normal. 2 halves the wait, rounded to the nearest whole tick (minimum 1). |
| `Farming:growthMultiplier` | number (> 0, <= 60000) | `1` | **Crop growth speed.** Makes crops and seedlings grow this many times faster. 1 is the normal speed. A Grid Master world defaults to 5 here. Weeds, compost bins and Tithe Farm keep theirs. Crops already planted keep the growth they have done and continue at the new speed. |
| `Farming:tickRateMultiplier` | number (>= 0.1) | `1` | **Action speed.** Speed multiplier for raking and harvesting. 1 is normal. 2 halves the wait, rounded to the nearest whole tick (minimum 1). |
| `Firemaking:tickRateMultiplier` | number (>= 0.1) | `1` | **Action speed.** Speed multiplier for lighting retries and tending fires. 1 is normal. 2 halves the wait, rounded to the nearest whole tick (minimum 1). |
| `Fishing:tickRateMultiplier` | number (>= 0.1) | `1` | **Action speed.** Speed multiplier for catch attempts. 1 is normal. 2 halves the wait, rounded to the nearest whole tick (minimum 1). |
| `Fletching:tickRateMultiplier` | number (>= 0.1) | `1` | **Action speed.** Speed multiplier for fletching batches. 1 is normal. 2 halves the wait, rounded to the nearest whole tick (minimum 1). |
| `Herblore:tickRateMultiplier` | number (>= 0.1) | `1` | **Action speed.** Speed multiplier for mixing and grinding. 1 is normal. 2 halves the wait, rounded to the nearest whole tick (minimum 1). |
| `Hunter:tickRateMultiplier` | number (>= 0.1) | `1` | **Action speed.** Speed multiplier for idle trap lure checks. 1 is normal. 2 halves the wait, rounded to the nearest whole tick (minimum 1). |
| `Mining:tickRateMultiplier` | number (>= 0.1) | `1` | **Action speed.** Speed multiplier for mining attempts, including shooting stars, except dense runestone and saltpetre. 1 is normal. 2 halves the wait, rounded to the nearest whole tick (minimum 1). |
| `Prayer:sequentialBurying` | boolean | `false` | **Bury all bones with one click.** By default Bury buries one bone per click, as in OSRS. On, one click continues through the eligible unnoted bones in the inventory. |
| `Prayer:tickRateMultiplier` | number (>= 0.1) | `1` | **Action speed.** Speed multiplier for altar offerings and sequential burials. 1 is normal. 2 halves the wait, rounded to the nearest whole tick (minimum 1). |
| `Sailing:tickRateMultiplier` | number (>= 0.1) | `1` | **Action speed.** Speed multiplier for salvaging, sorting and trawling. 1 is normal. 2 halves the wait, rounded to the nearest whole tick (minimum 1). |
| `ShootingStars:announce` | boolean | `false` | **Announce landings.** Tells everyone online where a star landed. Useful on small worlds; OSRS has no such message. |
| `ShootingStars:intervalMinutes` | number (> 0) | *90* | **Minutes between shooting stars.** Time between stars; a random 15 minutes either way is added on top. |
| `Smithing:tickRateMultiplier` | number (>= 0.1) | `1` | **Action speed.** Speed multiplier for smelting and smithing. 1 is normal. 2 halves the wait, rounded to the nearest whole tick (minimum 1). |
| `Thieving:tickRateMultiplier` | number (>= 0.1) | `1` | **Action speed.** Speed multiplier for house robbery searches. 1 is normal. 2 halves the wait, rounded to the nearest whole tick (minimum 1). |
| `Woodcutting:tickRateMultiplier` | number (>= 0.1) | `1` | **Action speed.** Speed multiplier for chopping attempts and splitting logs. 1 is normal. 2 halves the wait, rounded to the nearest whole tick (minimum 1). |

#### Plugin area `tools` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `WorldAdmin:playerTools` | boolean | `true` | **Player tools.** Show live teleport, item, skill and quest controls in the Players panel. The panel token grants owner access. |

#### Plugin area `world` (`pluginConfig`)

| Key | Type | Default | Description |
| --- | --- | --- | --- |
| `CrossFloor:combat` | boolean | *Off unless enabled by a legacy environment flag* | **Cross-floor combat.** Allows ranged and magic attacks between floors while CrossFloor is enabled. |
| `Gravestones:enabled` | boolean | `true` | **Gravestones.** Player deaths in PvM leave a gravestone. Turn off for the older behaviour where lost items drop where the player died. |
| `RealWeather:preset` | string | `"Automatic"` | **World weather.** With shared weather on: Automatic follows the regional forecast. A Real Weather preset by name (Rain, Storm, Blizzard, Fog, Sandstorm, ...) is the weather everywhere, all the time. |
| `RealWeather:shared` | boolean | `false` | **Shared weather.** Share the forecast and time of day. To enable Real Weather for everyone, select it under Client → Required plugins. |

### Plugin switches

This table lists bundled plugins that have a description. The world config page also lists locally uploaded plugins. The switch key is what goes in `plugins` (matched ignoring case and spaces).

| Switch key | Plugin | Area | On by default | Effect |
| --- | --- | --- | --- | --- |
| `Characters` | Characters | accounts | no | Lets one account hold several characters and choose between them at login. Off unless the world turns it on. |
| `AchievementDiaries` | AchievementDiaries | achievements | yes | Achievement diaries: task lists, progress, tier reward claims and lamps, plus the ::diary command to inspect, complete or reset tiers. (members only) |
| `AdventurePaths` | AdventurePaths | achievements | yes | Adventure Paths with Adventurer Jon: the Combat and Gatherer paths, task claims, starter kits, the Combat voucher and the Lamp of the Gatherer. |
| `CollectionLog` | CollectionLog | achievements | yes | Collection log: records items obtained from drops and other sources, with the log and overview interfaces, new-item popups and a ::clog command. |
| `CombatAchievements` | CombatAchievements | achievements | yes | Combat Achievements: 655 tasks in six tiers with points, Ghommal's tier rewards, the five interfaces and boss kill counts. |
| `KourendTalismanDrops` | KourendTalismanDrops | achievements | yes | Doubles Xeric's talisman drops from lizardmen after the easy Kourend diary. (members only) |
| `AgentMcp` | AgentMcp | agent | yes | Runs an MCP server that lets a tool such as Claude Code drive an online player for testing. Active only when AGENT_MCP=1 is set. |
| `AgilityPyramid` | AgilityPyramid | areas | yes | Moves the Agility Pyramid's sliding blocks on floors 1 and 3, which push players down a floor for 8 damage. The course itself is a separate plugin. (members only) |
| `AncientPyramidMummies` | Ancient Pyramid Mummies | areas | yes | Ancient Pyramid mummy transformations: fire spells and lit fire arrows set them alight, water spells douse them. (members only) |
| `AuburnValleyGuide` | AuburnValleyGuide | areas | yes | The Mountain Guide's free walk between Quetzacalli Gorge and Nemus Retreat. (members only) |
| `BabaYagasHouse` | BabaYagasHouse | areas | yes | Baba Yaga's walking house on Lunar Isle: Go-inside, its camera shake, and the door back out beside wherever the house has walked. (members only) |
| `BarbarianBarrel` | BarbarianBarrel | areas | yes | Using a beer glass on the longhall beer barrel offends the Barbarian Village barbarians. |
| `BlastMine` | BlastMine | areas | yes | Blast mining in Lovakengj: excavate, load, light, deposit and collect. (members only) |
| `BrimhavenDungeon` | BrimhavenDungeon | areas | yes | Brimhaven Dungeon access: Saniboch's entry fee, the dungeon entrance, Banisoch's back entrance to the bronze dragons and the vines that need an axe to go deeper. (members only) |
| `Burthorpe` | Burthorpe | areas | yes | Animates the soldiers drilling, sparring and eating in Burthorpe's square, as captured. (members only) |
| `CatacombsOfKourend` | CatacombsOfKourend | areas | yes | Catacombs of Kourend access: King Rada's statue, the vine ladder back up, the corner vines and the surface holes they open, and bones restoring Prayer points while buried or crushed there. (members only) |
| `ChampionsGuild` | ChampionsGuild | areas | yes | Lets players into the Champions' Guild in Varrock only with 32 Quest Points, with the Guildmaster's refusal and greeting. |
| `CharredIsland` | CharredIsland | areas | yes | Charred Island's dark hole down to the Charred Dungeon (a rope tied once), and the dungeon's Old chest of Zamorakian paint, unlocked with the charred key. (members only) |
| `ChasmOfFireBarrier` | ChasmOfFireBarrier | areas | yes | The Chasm of Fire's fire barrier: Pass to the infernal shale once Yama's contract is signed, and back. (members only) |
| `ChasmOfFireLifts` | ChasmOfFireLifts | areas | yes | Reports which Chasm of Fire floor a lift ride ends on. (members only) |
| `Chill` | Chill | areas | yes | The cold north of Trollheim: every ten ticks each skill drains by 1 and the special attack energy empties, a hit of 1 follows, and the snow falls over the whole area. (members only) |
| `ColossalWyrmAgility` | ColossalWyrmAgility | areas | yes | Colossal Wyrm Agility Course rewards: termites spawning on the course and scooped up, and Worm Tongue's Wares. (members only) |
| `CooksGuild` | CooksGuild | areas | yes | Guards the Cooks' Guild door in Varrock (32 Cooking and a chef's hat, Cooking cape or Varrock armour, with the head chef's refusals) and its bank room door (hard Varrock Diary or 99 Cooking, members' worlds only). |
| `CorsairCoveResourceArea` | CorsairCoveResourceArea | areas | yes | Haris's Corsair Cove Resource Area: entry after Dragon Slayer I and his permission, past him, over the dungeon's pillars or up the Feldip rocks. |
| `CraftingGuild` | CraftingGuild | areas | yes | Guards the Crafting Guild door (40 Crafting and a brown apron or cape) and limits its bank chest to the hard Falador diary or 99 Crafting. |
| `CrombwickManor` | CrombwickManor | areas | yes | Crombwick Manor's front doors in Slepe stay locked. (members only) |
| `DaeyaltMine` | DaeyaltMine | areas | yes | The Daeyalt essence mine under Darkmeyer: the stairs behind Sins of the Father and Noranna Tytanin converting shards. (members only) |
| `DarkmeyerWall` | DarkmeyerWall | areas | yes | Darkmeyer's eastern wall shortcut: a long rope used on each wall attaches it for good, so the wall can be climbed (63 Agility). (members only) |
| `DeathsOffice` | DeathsOffice | areas | yes | Death's Office: the Death's Domain entrances, a private office per visit, Death's item retrieval for collapsed graves and Death's Coffer. |
| `DesertHeat` | DesertHeat | areas | yes | Kharidian Desert heat: a timer that hurts players outside the towns unless a waterskin, Desert amulet 4, circlet of water or choc-ice helps. (members only) |
| `DesertQuarry` | DesertQuarry | areas | yes | Desert Quarry's grinder and Drew: ground sandstone becomes buckets of sand that Drew sells for 50 coins each. (members only) |
| `DorgeshKaanAgility` | DorgeshKaanAgility | areas | yes | Dorgesh-Kaan Agility Course: Turgall's part requests, the spanner, the old generator's parts and the delivery bonus. (members only) |
| `DorgeshKaanLamps` | DorgeshKaanLamps | areas | yes | Dorgesh-Kaan's broken lamps: ten per player, fixed with a light orb for Firemaking and Crafting XP (52 of each needed). (members only) |
| `DorgeshuunGuides` | DorgeshuunGuides | areas | yes | Kazgar, Mistag and Dartog's guided travel through the Dorgeshuun tunnels. (members only) |
| `DraynorGuardTree` | DraynorGuardTree | areas | yes | The Draynor Village tree with a guard hiding in it: Chop down gets a complaint instead of logs, Talk to and the stew he asks for. |
| `EdgevilleDungeon` | EdgevilleDungeon | areas | yes | Edgeville Dungeon's brass key door, the Wilderness warning at its members' gate, and its achievement diary tasks. |
| `EdgevilleMonastery` | EdgevilleMonastery | areas | yes | Edgeville Monastery's order: joining it with Abbot Langley at 31 Prayer, and the ladders only its members climb. |
| `EnchantedValley` | EnchantedValley | areas | yes | Enchanted Valley's trees: chopping wakes a level-scaled tree spirit instead of cutting the tree. (members only) |
| `FeroxEnclave` | FeroxEnclave | areas | yes | Ferox Enclave: its barriers and safe ground, the Pools of Refreshment and the Clan Wars free-for-all arena behind the white portal. |
| `ForthosDungeon` | ForthosDungeon | areas | yes | Forthos Dungeon: the Spider's Den's multi-combat room, the grubby gate's 57 Thieving unlock and the Temple Doors, which the temple key unlocks for good. (members only) |
| `ForthosTempleKey` | ForthosTempleKey | areas | yes | Forthos Dungeon's temple key: Olbertus' coin for dragonstones, the Stone Relief, the Sacred Bone Burner's faith, ashes and the key. (members only) |
| `FossilBoneMachine` | FossilBoneMachine | areas | yes | Feed enriched bones into Fossil Island's strange machine for Prayer experience. (members only) |
| `FossilCollector` | FossilCollector | areas | yes | The Fossil Collector at the Museum Camp trades numulites for Fossil Island fossils. (members only) |
| `FossilIslandUnderwater` | FossilIslandUnderwater | areas | yes | Fossil Island rowboats and the sea floor dive, with an oxygen bar that drowns players lacking a fishbowl helmet and diving apparatus, and the merfolk trident's pufferfish charges. (members only) |
| `FossilStorage` | FossilStorage | areas | yes | Fossil Island Museum Camp's fossil storage crates and the cleaning bench that cleans unidentified fossils. (members only) |
| `GorakPlane` | GorakPlane | areas | yes | The Gorak Plane's cloud banks: through the inner rim into the ring of cloud and back, and lost in the outer rim. (members only) |
| `GrandTree` | GrandTree | areas | yes | Opens and shuts the Grand Tree's front doors and the stronghold's main gate and walks the player through, as captured. (members only) |
| `GrimstoneDungeon` | GrimstoneDungeon | areas | yes | Travel between Grimstone and its dungeon. (members only) |
| `GryphonCaves` | GryphonCaves | areas | yes | Stops anyone without a gryphon Slayer task from attacking the gryphons in the south-eastern Gryphon Cave, with Elder Kelmo warning them off. (members only) |
| `HarmonyTunnel` | HarmonyTunnel | areas | yes | Harmony Island's flooded tunnel: the water over the screen, run switched off on the way in, and diving gear that stays on. (members only) |
| `HouseOnTheHillChest` | HouseOnTheHillChest | areas | yes | Fossil Island's House on the Hill stone chest: numulites for the ten Fossil Island Notes, or a clunk or a spike. (members only) |
| `KalphiteCave` | KalphiteCave | areas | yes | Makes the Kalphite Cave multi-combat and lets only players on a kalphite Slayer task attack its kalphites, with Buggie warning the rest off. (members only) |
| `Karamja` | Karamja | areas | yes | Karamja volcano access: the rocks, cave entrance and climbing rope between the surface and the TzHaar city. |
| `KaruulmSlayerDungeon` | KaruulmSlayerDungeon | areas | yes | The Karuulm Slayer Dungeon's extreme heat: 4 damage a tick beyond the entrance chamber without boots of stone, brimstone or granite boots, or the elite Kourend & Kebos Diary reward. (members only) |
| `Keldagrim` | Keldagrim | areas | yes | Keldagrim: the cave exit to Rellekka, the cave-to-city passage, the house stairs, the ferrymen across the river and the Keldagrim tasks. (members only) |
| `KillerwattPlane` | KillerwattPlane | areas | yes | Opens Professor Oddenstein's portal to the Killerwatt plane after Ernest the Chicken, with his warning for players without insulated boots, and the plane's Portal Home back. (members only) |
| `KourendWoodland` | KourendWoodland | areas | yes | The Old Memorial in the Kourend Woodland: Inspect shows King Kharedst IV's inscription, then offers book recharging. (members only) |
| `LeagueNavigator` | LeagueNavigator | areas | yes | The League Navigator's free trip between Quetzacalli Gorge and the Stranglewood on Raging Echoes and Demonic Pacts worlds. (members only) |
| `LithkrenVaultMural` | LithkrenVaultMural | areas | yes | The Lithkren Vault's Mural tells how many of the vault's adamant and rune dragons the reader has killed. (members only) |
| `LizardmanTempleBarriers` | LizardmanTempleBarriers | areas | yes | Lizardman Temple mystical barriers: Pass into the shamans' chambers, with the barrier heating up on repeated passes. (members only) |
| `McGruborsWood` | McGruborsWood | areas | yes | Keeps McGrubor's Wood's main gate locked, so the wood is entered by the loose railing or a fairy ring. |
| `MeiyerditchLabCaveWall` | MeiyerditchLabCaveWall | areas | yes | The rubble-blocked strange wall beneath the Meiyerditch Laboratories: a pickaxe and 78 Mining reveal the cave for good, which needs 93 Agility. (members only) |
| `MemoriamCrystals` | MemoriamCrystals | areas | yes | Finds Prifddinas' memoriam crystals and adds them to the Memoriam Device. (members only) |
| `MiningGuild` | MiningGuild | areas | yes | Mining Guild entry needs 60 Mining; its members' area gives an invisible +7 Mining level, halves rock respawn times and rolls unidentified minerals; its amethyst cave opens once Belona grants access for the Elite Falador Diary; Belona combines mining gloves into Expert mining gloves. |
| `Misthalin` | Misthalin | areas | yes | Misthalin area interactions: the Edgeville dungeon ladder and trapdoor, Varrock's manhole to the sewers and the West Bank's locked back door, the Wizards' Tower basement, and the Lumbridge Swamp Caves dark hole and wall markers. |
| `MorUiRek` | MorUiRek | areas | yes | Mor Ul Rek (the TzHaar city): its cave exit back to the Karamja volcano and its hot vent doors. (members only) |
| `MotherlodeMine` | MotherlodeMine | areas | yes | Motherlode Mine: mining pay-dirt, washing it in Prospector Percy's machine and collecting ore from the sack, with its HUD. (members only) |
| `MuseumCamp` | MuseumCamp | areas | yes | Fossil Island Museum Camp's improvements: building the bank chest, well, cooking pot, spinning wheel and loom with Construction, and petting the camp's dog. (members only) |
| `MuseumEntrance` | MuseumEntrance | areas | yes | Guards the gate and south doors into the Varrock Museum cleaning area, including on free worlds. |
| `MyceliumPool` | MyceliumPool | areas | yes | Fossil Island's mycelium pool: the hopper, bobbing fossils, sluice gate and rinsing pool that turn fossils into enriched bones. (members only) |
| `MythsGuild` | MythsGuild | areas | yes | The Myths' Guild's statue down to its basement, the guild dog's Pet, its top floor's edges, its three guild portals and Primula's super antifire lesson. (members only) |
| `MythsGuildBarrier` | MythsGuildBarrier | areas | yes | The Myths' Guild magical barriers (bridge and basement) and the Lithkren Vault barriers: open after Dragon Slayer II. (members only) |
| `ParamayaInn` | ParamayaInn | areas | yes | Kaleb Paramaya's drinks and dormitory tickets, bought through his dialogue, and the tickets spent at the dormitory ladder. (members only) |
| `PoisonWasteDungeon` | PoisonWasteDungeon | areas | yes | The Poison Waste Dungeon's sticky tar, which switches run off, and its gas jets, which hurt whoever stands on one as they blow. (members only) |
| `PortPhasmatysBarrier` | PortPhasmatysBarrier | areas | yes | Port Phasmatys energy barriers and Ghost guards: a 2 ecto-token toll before Ghosts Ahoy, free passage after. (members only) |
| `PortPhasmatysGhosts` | PortPhasmatysGhosts | areas | yes | Port Phasmatys ghosts: understood only through ghostspeak; the ghost bankers' quick-bank (and collect) without it. (members only) |
| `RangingGuild` | RangingGuild | areas | yes | Lets players through the Ranging Guild door only with 40 Ranged, the doorman turning others away. (members only) |
| `RedChinchompaHuntingGround` | RedChinchompaHuntingGround | areas | yes | The red chinchompa hunting ground in the Feldip Hills: its cave takes players who have completed the hard Western Provinces Diary in and out. (members only) |
| `Rellekka` | Rellekka | areas | yes | Rellekka's tunnel entrance to Keldagrim's entrance cave. (members only) |
| `ResourceArea` | ResourceArea | areas | yes | Wilderness Resource Area gate: Mandrith's 6,000 coin entry fee, the gate swinging open and free exit from inside. (members only) |
| `RevenantCaves` | RevenantCaves | areas | yes | Revenant Caves entrances (100,000 coin fee), exits and teleport scroll, with the Wilderness rules applying inside. (members only) |
| `ScarEssenceMine` | ScarEssenceMine | areas | yes | The Scar essence mine: tainted essence from the amalgamations, turned into pure essence or runic extracts. (members only) |
| `ShantayPass` | ShantayPass | areas | yes | Shantay Pass: the gate into the desert, Shantay and his pass, his jail, and the passes the Ruins of Unkah guards sell. |
| `ShayzienCombatRing` | ShayzienCombatRing | areas | yes | The Shayzien Encampment's combat ring: duel the five soldiers with melee to earn Shayzien armour, one tier after another. (members only) |
| `SlayerTower` | SlayerTower | areas | yes | Slayer Tower's double-door entrance with its gargoyle statues, and the basement ladder with its dark overlay (lifted by a light source). (members only) |
| `SophanemBankLadder` | SophanemBankLadder | areas | yes | The Sophanem bank basement's ladder down to the Sophanem Dungeon: the Contact Dungeon Ladder warning screen (its light source and tinderbox questions), the Bank Guard's line, then the climb. (members only) |
| `StrongholdOfSecurity` | StrongholdOfSecurity | areas | yes | Stronghold of Security: its doors and security questions, ladders, ropes, portals, reward rooms, the dead explorer, the Stronghold notes and the skull sceptre. |
| `StrongholdSlayerCave` | StrongholdSlayerCave | areas | yes | Stops anyone without a Slayer task for them from attacking the Stronghold Slayer Cave's monsters, with Nieve (or Steve after Monkey Madness II) warning them off. (members only) |
| `SulphurMine` | SulphurMine | areas | yes | Lovakengj sulphur mine's poison gas clouds, which hurt nearby players, less so with a breathing filter. (members only) |
| `SwampDecay` | SwampDecay | areas | yes | Mort Myre's swamp decay: every two minutes in the swamp, 1-3 damage unless a blessed sickle or the Rod of Ivandis wards it off. (members only) |
| `TaskOnlySlayerRooms` | TaskOnlySlayerRooms | areas | yes | Stops anyone without the right Slayer task from attacking the kurasks, skeletal wyverns and metal dragons kept for tasks, with each room's guard warning them off. (members only) |
| `TaverleyDungeon` | TaverleyDungeon | areas | yes | Taverley Dungeon's key doors, dusty key, animated suits of armour and Slieve's task-only black-dragon lair. (members only) |
| `TempleOfLight` | TempleOfLight | areas | yes | The Temple of Light: the beam across its entrance walks players through. (members only) |
| `TempleOfMarimbo` | TempleOfMarimbo | areas | yes | The Temple of Marimbo Dungeon's locked room: its bamboo door lets players who have completed the hard Western Provinces Diary in, and everyone out. (members only) |
| `Trollheim` | Trollheim | areas | yes | Holds Trollheim's thrower trolls in place while they throw rocks at players passing below their ledge. (members only) |
| `TutorialIsland` | TutorialIsland | areas | yes | The Tutorial Island onboarding for new players: guided steps, starter items and the route to Lumbridge. |
| `VarlamoreTokens` | VarlamoreTokens | areas | yes | The seven red tokens hidden around Varlamore by day and name length, the Collector's nice key for them, the chest it opens and Cobado's reward. (members only) |
| `WarriorsGuild` | WarriorsGuild | areas | yes | Warriors' Guild in Burthorpe: Ghommal's door, the token-earning rooms, token payouts and cyclopes dropping defenders. (members only) |
| `WaterbirthPressureDoors` | WaterbirthPressureDoors | areas | yes | Waterbirth Island Dungeon's pressure-pad doors: two held pads (a second player or a dropped pet rock) open them, and they let players back out. (members only) |
| `WerewolfAgility` | WerewolfAgility | areas | yes | Werewolf Agility surroundings: the Ring of Charos trapdoor and guard, the stick-throwing Agility Boss and the trainers' dialogue. (members only) |
| `WerewolfSkullball` | WerewolfSkullball | areas | yes | Werewolf Skullball minigame: kick a skullball through ten goals for Agility XP, with the Skullball Boss and a timed scoreboard. (members only) |
| `WhiteWolfMountain` | WhiteWolfMountain | areas | yes | The rock slide at the Ice Queen's Lair on White Wolf Mountain: Investigate, and Mine with a pickaxe and 50 Mining to clear it and walk through. (members only) |
| `Wilderness` | Wilderness | areas | yes | The Wilderness: PvP attack rules, the overlay, teleport limits and web slashing. |
| `WildernessGodWarsBoulder` | WildernessGodWarsBoulder | areas | yes | Lets players with 60 Strength move the boulder blocking the Wilderness God Wars Dungeon corridor, gaining 5.5 Strength XP going in. (members only) |
| `WildernessObelisks` | WildernessObelisks | areas | yes | The six Wilderness obelisks and the house obelisk: activating one teleports everyone on its pad (the house one, its user) to a random or chosen obelisk, with Set Destination after the hard diary. (members only) |
| `WildernessSlayerCave` | WildernessSlayerCave | areas | yes | Only a matching Slayer task lets a player attack the Wilderness Slayer Cave's abyssal demons, dust devils, Greater Nechryaels and jellies; Peeve refuses everyone else. (members only) |
| `Wyrmscraig` | Wyrmscraig | areas | yes | The cave under Ardeaglais on Wyrmscraig, with its Fallen From Grace cliff state; its shortcuts and the Mad Angel are separate plugins. (members only) |
| `WyvernCave` | WyvernCave | areas | yes | Stops anyone without a Fossil Island wyvern Slayer task from attacking the wyverns in the northern Wyvern Cave, with Weve warning them off. (members only) |
| `AbyssalSire` | AbyssalSire | bosses | yes | The Abyssal Sire in the Abyssal Nexus: its chambers, lungs, tentacles and miasma fight, the kill, the Font of Consumption and the Overseer. (members only) |
| `AlchemicalHydra` | AlchemicalHydra | bosses | yes | The Alchemical Hydra in Karuulm Slayer Dungeon: its private chamber, four-phase fight with vents, poison, lightning and fire, the kill, its brimstone ring pieces in order, and Orrvor quo Maten's item retrieval service. (members only) |
| `Amoxliatl` | Amoxliatl | bosses | yes | Amoxliatl beneath the Ruins of Tapoyauik: her door after The Heart of Darkness, a private chamber, the fight with unstable ice, and the kill. (members only) |
| `Araxxor` | Araxxor | bosses | yes | Araxxor in the Morytania spider lair: a solo instance with eggs, acid specials, the 25% enrage, a harvestable corpse and Combat Achievements. (members only) |
| `Brutus` | Brutus | bosses | yes | Brutus beyond the quest fight: Slayer experience, item messages, the Cow31337Killer message and Demonic Brutus's second phase. |
| `Cerberus` | Cerberus | bosses | yes | Cerberus in her lair: the winches, arenas, fire wall and exits, the triple attack with souls and lava, and the kill. (members only) |
| `ChaosElemental` | ChaosElemental | bosses | yes | The Chaos Elemental's special attacks: discord, disarm and teleport. (members only) |
| `ChaosFanatic` | ChaosFanatic | bosses | yes | The Chaos Fanatic's attack mix of explosions, a disarming projectile and standard magic. (members only) |
| `CorporealBeast` | CorporealBeast | bosses | yes | The Corporeal Beast's lair under the Wilderness, the Beast, its dark energy core and the spirit shields made from its drops. |
| `CountDraynor` | CountDraynor | bosses | yes | Count Draynor's coffin fight: the coffin raises him, with regeneration, garlic weakness and his hit modifiers, and the candles of his crypt. |
| `CrazyArchaeologist` | CrazyArchaeologist | bosses | yes | The Crazy archaeologist's ranged and exploding-book attacks, with his shouted quotes and death lines. (members only) |
| `DagannothKings` | DagannothKings | bosses | yes | The Dagannoth Kings of Waterbirth Island Dungeon: the public and Slayer-task lairs, Prime's magic, Supreme's ranged, Rex's melee and the spinolyps. (members only) |
| `DerangedArchaeologist` | DerangedArchaeologist | bosses | yes | The Deranged archaeologist on Fossil Island: melee up close, ranged books at distance, and the 'Learn to Read!' exploding-book special. (members only) |
| `DoomOfMokhaiotl` | DoomOfMokhaiotl | bosses | yes | The Doom of Mokhaiotl: the ruins' entrance, the lobby and the delves. |
| `DukeSucellus` | Duke Sucellus | bosses | yes | Duke Sucellus: his site, the preparation, the kill records and the fight. (members only) |
| `Elvarg` | Elvarg | bosses | yes | Elvarg for Dragon Slayer: her lair, melee and dragonfire breath checked against antifire protection, and her kill state. |
| `FossilWyverns` | FossilWyverns | bosses | yes | Fossil Island wyverns: slash melee, the spit or typeless ranged attack and the icy breath with its freeze. (members only) |
| `GemstoneCrab` | GemstoneCrab | bosses | yes | The Gemstone Crab world boss in the Tlati Rainforest: a ten-minute timer that burrows between three mines and leaves a shell to mine for gems. (members only) |
| `GiantLairs` | GiantLairs | bosses | yes | Obor and Bryophyta: their key-locked lairs, fights, chests and giant bones. |
| `GiantMole` | GiantMole | bosses | yes | The Giant Mole in the Falador Mole Hole: melee only, burrowing to fixed resurface spots between 5% and 50% hitpoints. (members only) |
| `GodWars` | GodWars | bosses | yes | God Wars Dungeon: the dungeon and its essence, camp crossings, the generals' shared or private chambers, and the generals' and bodyguards' fights; the Wilderness God Wars Dungeon's followers attack on sight. (members only) |
| `GrotesqueGuardians` | GrotesqueGuardians | bosses | yes | Dusk and Dawn on the Slayer Tower roof: the key, bell and exit, the four-phase fight, the kill and the magical chest that keeps a death's items. (members only) |
| `Hueycoatl` | Hueycoatl | bosses | yes | The Hueycoatl in the Darkfrost, Varlamore: a public or private fight with five body segments, Rain Fire, pillars, the half-health shield and a final phase. (members only) |
| `IceTrollKing` | IceTrollKing | bosses | yes | The Ice Troll King (The Fremennik Isles): melee, a freezing Magic attack, thrown rocks and the knockback special. (members only) |
| `KalphiteQueen` | KalphiteQueen | bosses | yes | The Kalphite Queen fight, run entirely from its encounter unit. (members only) |
| `KillCountMessages` | KillCountMessages | bosses | yes | Tells the kill count on a kill for bosses whose count is kept only by Combat Achievements. (members only) |
| `KingBlackDragon` | KingBlackDragon | bosses | yes | The King Black Dragon: the Lava Maze ladder, the spider room's lever into the lair and the lair's lever out, and the fight with dragonfire checked against antifire protection. (members only) |
| `Kraken` | Kraken | bosses | yes | The Kraken and cave krakens in Kraken Cove: disturb the whirlpool to surface them, four tentacles beside the boss, and Magic-only damage. (members only) |
| `Leviathan` | Leviathan | bosses | yes | The Leviathan: its site, the fight and the rewards. (members only) |
| `LizardmanShaman` | LizardmanShaman | bosses | yes | The Kourend lizardman shamans' attacks: ranged, melee, acid spit, jump and exploding spawns. (members only) |
| `MadAngel` | MadAngel | bosses | yes | The Mad Angel in Ardeaglais on Wyrmscraig: the cathedral doors and pew, a private cathedral, the fight and the kill. (members only) |
| `MaggotKing` | MaggotKing | bosses | yes | The solo Maggot King lair, entered through Vampyrium's darkwood trees after The Blood Moon Rises. (members only) |
| `Mimic` | Mimic | bosses | yes | The Mimic, the elite clue casket boss: the Strange casket dialogue and the fight. (members only) |
| `MoonsOfPeril` | MoonsOfPeril | bosses | yes | The Moons of Peril: the Blood, Blue and Eclipse Moons under Cam Torum, Neypotzli's camps and fishing, the Lunar Chest and Eyatlalli's offerings. (members only) |
| `Nex` | Nex | bosses | yes | Nex and the Ancient Prison: public and private fights, five phases, loot and reclaim chests, the Ancient Forge, Torva repair and Combat Achievements. (members only) |
| `Nightmare` | Nightmare | bosses | yes | The Nightmare and Phosani's Nightmare in the Sisterhood Sanctuary: dreams, phases, totems, sleepwalkers, loot and Shura's and Senga's item keeping. (members only) |
| `PhantomMuspah` | PhantomMuspah | bosses | yes | The Phantom Muspah past Secrets of the North: a private lair, its five forms and spikes, lightning clouds, shockwave, corruption and loot. (members only) |
| `PrifddinasRabbit` | PrifddinasRabbit | bosses | yes | The Prifddinas rabbit in the Elven rabbit cave: its 6-hour respawn, Defence-based Magic defence, slow regeneration, walking under players, no thralls, freeze and Monster Examine immunity, and the reset when a player leaves. (members only) |
| `RoyalTitans` | RoyalTitans | bosses | yes | Branda and Eldric in the Asgarnian Ice Dungeon: a 1-2 player instance with stomps, elemental rows, Elemental Blast and per-player corpse claims. (members only) |
| `Sarachnis` | Sarachnis | bosses | yes | Sarachnis in Forthos Dungeon: the multi-combat lair, boss HUD, webs, rented private instances, and the fight with spawns at 66% and 33%. (members only) |
| `Scurrius` | Scurrius | bosses | yes | Scurrius in the Varrock Sewers: the public and private lair, the fight, food piles, kill count, loot and Historian Aldo's lamps. (members only) |
| `ShellbaneGryphon` | ShellbaneGryphon | bosses | yes | The Shellbane gryphon: its private cave under the Great Conch, its attacks, knockback, spit and whirlwind specials, the kill, and Elder Nama's clue-step entry and Statistics scoreboard. (members only) |
| `SkeletalWyvern` | SkeletalWyvern | bosses | yes | Skeletal wyverns: bite and tail swipe, the iceball and the icy breath with its freeze. (members only) |
| `Skotizo` | Skotizo | bosses | yes | Skotizo in the Catacombs of Kourend: dark totems, the altar that opens the lair, awakened altars, spawns, the kill and Combat Achievements. (members only) |
| `Whisperer` | The Whisperer | bosses | yes | The Whisperer: its site and the fight. (members only) |
| `ThermonuclearSmokeDevil` | ThermonuclearSmokeDevil | bosses | yes | The Thermonuclear smoke devil boss room by Castle Wars: crevice entrance, 93 Slayer requirement, facemask rule and its single ranged-magic attack. (members only) |
| `TormentedDemons` | TormentedDemons | bosses | yes | Tormented Demons in the Ancient Guthixian Temple: three styles, shield and defenceless phases, fire bombs, 1-3 demon rooms, kill count and Combat Achievements. (members only) |
| `UniqueDropSounds` | UniqueDropSounds | bosses | yes | Plays the unique-drop sound when Nex or a boss released since the Phantom Muspah drops one of its uniques. |
| `Vardorvis` | Vardorvis | bosses | yes | Vardorvis at the Stranglewood ritual site: a private instance, tendril barrier, slashes, axes, head gaze, spikes, strangle and the kill. (members only) |
| `Vorkath` | Vorkath | bosses | yes | Vorkath after Dragon Slayer II: wake her on Ungael, fight her fireballs and acid, rapid-fire and freeze specials, with Torfinn returning items on death. (members only) |
| `WildernessBosses` | WildernessBosses | bosses | yes | The Wilderness bosses: Callisto, Vet'ion, Venenatis, their Artio, Calvar'ion and Spindel variants, shared entry fee, Escape Caves, Scorpia, and Madam Sikaro's Voidwaker assembly. (members only) |
| `Yama` | Yama | bosses | yes | Yama at the bottom of the Chasm of Fire: the Voice of Yama, a solo instance, the three-phase fight with the Judge of Yama, the loot, and his contracts. (members only) |
| `Zalcano` | Zalcano | bosses | yes | Zalcano under Prifddinas: the platforms and barrier, the shared fight, mining, refining, imbuing and throwing tephra, and contribution rewards. (members only) |
| `Zulrah` | Zulrah | bosses | yes | Zulrah: the sacrificial boat from Zul-Andra, the fight at its shrine and what it leaves behind. (members only) |
| `Bots` | Bots | bots | yes | Bots that play through the player SDK alone: each runs one bot script (PvP, skilling, minigames), acting only through client clicks. |
| `AnimationOverrides` | AnimationOverrides | combat | yes | The league reward scrolls' death, Vengeance, alchemy and Astral Contact animation overrides, and their animation picker. |
| `AnimationStalls` | AnimationStalls | combat | yes | Holds a place for fully stalling animations, where movement and hits freeze, that the cache cannot express. It has no entries yet. |
| `ArceuusQuestLock` | ArceuusQuestLock | combat | yes | Blocks the Arceuus combat and utility spells until A Kingdom Divided is done, except Ghostly Grasp, Inferior Demonbane, teleports and reanimation. |
| `Bleed` | Bleed | combat | yes | Bleed on players: Vardorvis's and the Emissary Enforcer's bleeding and its cures. (members only) |
| `Burns` | Burns | combat | yes | Player-inflicted burns on monsters: a 4-tick damage hitsplat that stacks up to five times, with boss immunities, and the incendiary cannonball's, which doesn't stack. (members only) |
| `ChargeFade` | ChargeFade | combat | yes | Tells the player 'Your magical charge fades away' when the Charge spell expires after 700 ticks. (members only) |
| `Disease` | Disease | combat | yes | Disease: the disease varp, its skill drain every 18 seconds, its immunity, and the cures that end it. (members only) |
| `DorgeshuunSpecialsQuestLock` | DorgeshuunSpecialsQuestLock | combat | yes | Refuses the bone dagger's and Dorgeshuun crossbow's special attacks until Death to the Dorgeshuun is done. (members only) |
| `ElementalSpells` | Elemental Spells | combat | yes | Elemental combat spells: strike to wave casting, elemental weaknesses and the fragment effects. |
| `EnchantedBolts` | EnchantedBolts | combat | yes | Enchanted crossbow bolt effects: gem proc chances, graphics, sounds, poison, drains and leech, plus a ::boltproc testing command. (members only) |
| `EquipmentEffects` | EquipmentEffects | combat | yes | Worn-gear combat effects: Dharok's, obsidian, Inquisitor's, Justiciar, the Salve amulet, dragon hunter, demonbane and golembane gear, the confliction gauntlets, the smoke staves' standard-spellbook bonus, the Virtus robes' Ancient Magicks damage, the bloodbark armour's Blood spell healing, the Aquanite hopper's second crossbow shot, Dinh's bulwark's Pummel and Block, and similar sets. |
| `FlatArmour` | FlatArmour | combat | yes | NPC flat armour from the Wiki: each landed melee or ranged hitsplat a player deals to a listed monster loses its flat armour (to no less than 0), or gains it when the value is negative; magic, thralls and recoil are unaffected. |
| `Freezes` | Freezes | combat | yes | Freeze aftermath: red messages for ice spells, expiry warnings, and releasing a player-applied freeze when the two stray over 10 tiles apart. |
| `Frostweaver` | Frostweaver | combat | yes | Blue Moon set effect: binding and ice casts sometimes add an instant spear attack. (members only) |
| `HomeTeleports` | HomeTeleports | combat | yes | The free home teleport of the standard, Ancient, Lunar and Arceuus spellbooks, with the long cast and one shared 30-minute cooldown. |
| `KillStreaks` | KillStreaks | combat | yes | PvP kill streaks with rewards and glow effects, plus commands to view them. |
| `LunarCures` | LunarCures | combat | yes | The Lunar spells Cure Me, Cure Other and Cure Group, which remove poison and weaken venom. (members only) |
| `MonsterInspect` | Monster Inspect | combat | yes | The Lunar Monster Inspect spell, which opens a monster's stats panel for 30.5 Magic XP. |
| `MultiHitWeapons` | MultiHitWeapons | combat | yes | Twin-hit weapons such as sulphur blades, tecpatls and Torag's hammers: independent accuracy rolls and two hitsplats on the same tick. |
| `NpcPoison` | NpcPoison | combat | yes | Ordinary poisonous NPCs start their poison at the starting damage the Wiki lists for them, instead of the same default severity for every monster. |
| `PlayerHitSounds` | PlayerHitSounds | combat | yes | Plays the hurt sound to players struck in combat, in the voice their Hit sounds setting chooses, and their armour's block sound for a 0. |
| `PvpStatistics` | PvpStatistics | combat | yes | Tracks PvP kills, deaths, kill streaks and Elo rating, separating player and bot opponents. |
| `PvpTutorial` | PvpTutorial | combat | yes | Tells the client at login that no PvP tutorial is running, so spells count the player's own runes in instances and on boats. |
| `RecoilImmunity` | RecoilImmunity | combat | yes | Exempts the Wiki's list of monsters immune to recoil from ring of recoil, ring of suffering and vengeance rebound damage. (members only) |
| `Retribution` | Retribution | combat | yes | The Retribution prayer: when its user dies, nearby enemies take damage up to a quarter of their Prayer level, with its graphic and sound. |
| `SkullPrevention` | SkullPrevention | combat | yes | The PK Skull Prevention setting, which refuses attacks that would skull the player. |
| `SpecialAttacks` | SpecialAttacks | combat | yes | Weapon special attacks, one handler per weapon from the dragon dagger to the Osmumten's fang, each with its own combat method and drain. |
| `SpellExemptNpcs` | SpellExemptNpcs | combat | yes | Exempts the Wiki's lists of monsters from Death Charge's special attack energy and from the healing of Blood spells and the amulet of blood fury. (members only) |
| `SpellTeleports` | SpellTeleports | combat | yes | Teleport tablets and spell teleports, including house tablets and redirected scrolls, from the teleport-tablets data file. |
| `StandardBindings` | Standard Bindings | combat | yes | Standard-spellbook Bind, Snare and Entangle rules, including Swampbark armour. |
| `StandardCurses` | Standard Curses | combat | yes | Standard-spellbook Confuse, Weaken and Curse, Vulnerability, Enfeeble and Stun stat drains. |
| `TeleBlock` | TeleBlock | combat | yes | Tele Block follow-up: warns 30 seconds before it expires and keeps it on in the Ferox Enclave. |
| `Teleother` | Teleother | combat | yes | The standard-spellbook Teleother Lumbridge, Falador and Camelot spells, and the window Tele Group spells ask with. (members only) |
| `ThrallPlaces` | ThrallPlaces | combat | yes | The places where thralls can't be resurrected. (members only) |
| `AdminCommands` | AdminCommands | commands | yes | Staff commands: teleporting, items and spawns, levels, kicks, mutes and bans, reloading data, and logging and debug tools. |
| `ClickTeleport` | ClickTeleport | commands | yes | Lets staff teleport to a clicked tile with Ctrl+Shift click; for everyone else the click is a plain Ctrl-click walk. |
| `DisplayName` | DisplayName | commands | yes | The ::displayname command, setting the name other players see within the 12-character, 28-day and 35-day reservation rules, and a new account's Set display name screen. |
| `ExactMoveCommand` | ExactMoveCommand | commands | yes | Developer ::exactmove command that makes a spawned NPC glide across tiles, to test exact moves. |
| `HeadbarColourCommands` | HeadbarColourCommands | commands | yes | Developer commands ::headbar and ::ifcolour, to try NPC headbars and recolour interface components. |
| `MaxGear` | MaxGear | commands | yes | Developer ::maxgear command that banks worn gear and equips best-in-slot melee, ranged or magic sets for boss testing. |
| `PlayerCommands` | PlayerCommands | commands | yes | Everyday player commands: ::home, ::players, ::claim, ::yell, ::title, ::skull, ::changepassword, ::lockxp and ::timeplayed. |
| `PluginPerfCommand` | PluginPerfCommand | commands | yes | A command that reports and logs how much time each plugin takes per tick. |
| `SaveHistory` | SaveHistory | commands | yes | Owner commands ::snapshots and ::rollback, which list a player's saved copies and restore an earlier one. |
| `SeasonalRares` | SeasonalRares | events | yes | Hands out discontinued seasonal rares during the world's own event windows, with ::rares to list what a player can claim. |
| `AcceptAid` | AcceptAid | interface | yes | The Accept Aid setting that controls whether Lunar spells, cures and shared boosts can affect the player, refused for Ironmen. |
| `AccountManagement` | AccountManagement | interface | yes | The Account Management tab's Account, Community and Useful Links buttons, with the chosen page kept between logins. |
| `ActivityAdviser` | ActivityAdviser | interface | yes | The Activity Adviser: the minimap button opens its quest suggestions, built from the cache quest table. |
| `AlchemyWarningThreshold` | AlchemyWarningThreshold | interface | yes | Settings option for the item value above which casting Alchemy asks first. |
| `AntiDragDelay` | AntiDragDelay | interface | yes | Settings option for the Anti Drag delay, asked as a number of milliseconds. |
| `BankPin` | BankPin | interface | yes | The Bank PIN: the Banker settings, the keypad, the bank lock, and the guard on other PIN-protected actions. |
| `BankSettings` | BankSettings | interface | yes | The bank settings menu: its toggles, tab display, placeholder release, bank fillers, potion storage and deposit locks. |
| `BankSpace` | BankSpace | interface | yes | Bank capacity: 900 slots for members, bonuses from a PIN, and extra slots bought from a Banker with coins. |
| `BankTutorial` | BankTutorial | interface | yes | The bank's tutorial button: the 16-step screen highlight walkthrough of the bank. |
| `BossHud` | BossHud | interface | yes | The boss health bar overlay, driven by custom events from boss plugins for health, colours, fade and hide, and the normal health overlay for any other NPC a player attacks. |
| `BossKillCount` | BossKillCount | interface | yes | Sends boss kill-count lines as filterable spam when the player's All Settings row asks for it. |
| `BuffBarStart` | Buff Bar Start | interface | yes | Starts the buff bar's freeze, Staff of the dead, poison and Abyssal Sire stun timers. |
| `BuffTimers` | Buff Timers | interface | yes | Sends the effect countdowns the buff bar reads (potions, spells, ammo, group woodcutting) and the client's antifire, Tele Block and stamina infobox timers. |
| `CameraShake` | CameraShake | interface | yes | Camera shake effects, sent only when the player's combat and atmospheric camera shake settings allow them. |
| `Clans` | Clans | interface | yes | Clans: the Clan Hub, the player's own clan, // clan chat and the Your Clan tab. |
| `CloseButtons` | CloseButtons | interface | yes | Makes cache Close buttons that have no client script, such as the book and minigame panels, close their interface. |
| `Commands` | Commands | interface | yes | A searchable in-game list of the commands available to the player, opened with ::commands. |
| `CustomCharacterSummary` | CustomCharacterSummary | interface | no | Our own Character Summary tab for the side journal. Off unless the world turns it on; needs SideJournalDefaults. |
| `CustomShops` | CustomShops | interface | yes | A ::shops interface for browsing this server's custom shops, loaded from custom-shops.json. |
| `DestroyItem` | DestroyItem | interface | yes | The destroy-item confirmation and its 1/Y and 2/N keys, with the destroy sound and each item's own warning; other options (Uncharge, Dismantle) can ask on it too. |
| `DuelStaking` | DuelStaking | interface | yes | Adds the staking interface and item stakes to duels. The Duel Arena itself is a separate plugin. |
| `Emotes` | Emotes | interface | yes | Emotes tab: plays the emote animations, locks emotes until earned, and restores unlocked emotes at login. |
| `EquipmentStats` | EquipmentStats | interface | yes | Equipment stats screen opened from the worn-items tab, with the inventory beside it, so gear can be compared and swapped. |
| `FreezeTimer` | Freeze Timer | interface | yes | Sends the remaining freeze time and spell for the client's freeze-timer overlay. |
| `FriendsList` | FriendsList | interface | yes | Friends list and friends chat: private messages, chat filters and friends-chat channels. |
| `GrandExchange` | GrandExchange | interface | yes | The Grand Exchange: offers, offer collection and the item-price resource it uses. |
| `GroupStorage` | GroupStorage | interface | yes | Group Ironman's shared group storage at the Group storage chests: 80 spaces (up to 200 with unlocks), one member at a time, Save to keep changes, deposit-only for leavers, members' items fixed on free-to-play worlds. |
| `Grouping` | Grouping | interface | yes | Player groups of up to five with their own chat-channel, and the Grouping tab's activity chat-channels: ::group to form, invite, accept, promote, kick, leave or disband, kept across logins. A Group Ironman's group takes only Group Ironmen and keeps leavers for seven days. |
| `HitpointsXpRate` | Hitpoints XP Rate | interface | yes | Tells the client the player's Hitpoints XP rate, so XP drops predict hits correctly. |
| `Hotkeys` | Hotkeys | interface | yes | Mobile hotkey bar assignments, loadouts and Hotkey Settings varps, saved from the varps the cache scripts write. Customise opens Hotkey Settings; Clear slot, Make active and Clear loadout are still unfinished. |
| `IgnoreList` | IgnoreList | interface | yes | The ignore list is handled by FriendsChatManager and PlayerRelations. |
| `ItemsKeptOnDeath` | ItemsKeptOnDeath | interface | yes | Items Kept on Death screen showing what you would keep or lose, with skull, Protect Item, PvP and Wilderness level toggles. |
| `KillLog` | KillLog | interface | yes | The Boss Kill Log: each boss's kill count and the player's resettable streak, opened from the ring of wealth and the POH adventure log. (members only) |
| `LoginTips` | LoginTips | interface | yes | Sends a 'Did you know?' tip after the login greeting, following the All Settings row that turns them off. |
| `LootTracker` | LootTracker | interface | yes | Feeds the client's loot tracker with the loot other content reports. |
| `MaxHitThreshold` | MaxHitThreshold | interface | yes | Settings option for the lowest damage that shows a max hit hitsplat. |
| `MaxHitsInterface` | MaxHitsInterface | interface | yes | Adds the ::maxhits command, an interface of live melee, ranged and per-spell max hits for the player's current gear and levels. |
| `MinigameTeleports` | MinigameTeleports | interface | yes | Minigame Teleport spell: opens the minigame list, checks requirements, plays the home teleport cast and applies the 20-minute cooldown. |
| `Notifications` | Notifications | interface | yes | Shows the pop-up banner at the top of the screen for collection log and Combat Achievements, queuing them one at a time. |
| `NpcContact` | NpcContact | interface | yes | NPC Contact's contact list (interface 75) and the conversation each contact opens. (members only) |
| `Omnishop` | Omnishop | interface | yes | Opens Jagex's shared reward shop interface from the cache's shop data, tracks currency balances and handles buying and selling for other plugins' shops. |
| `OpenWindowItems` | OpenWindowItems | interface | yes | Gives back items a player had in an open window when they were saved with a full inventory. |
| `PoisonTimer` | Poison Timer | interface | yes | Sends the poison and venom state to the client so the poison timer shows the seconds until the next damage hit. |
| `PopoutPanel` | PopoutPanel | interface | yes | Popout panel buttons (mobile): open and close the XP tracker, loot tools and hiscores in the panel. |
| `PriceChecker` | PriceChecker | interface | yes | Price checker opened from the worn-items tab: deposit items to see each value and the total, and get them back on close. |
| `ReportAbuse` | ReportAbuse | interface | yes | Report option on players and the chatbox Report button open the report form; submitted reports are written to a JSON-lines file. |
| `RunAutoEnable` | RunAutoEnable | interface | yes | Settings option to turn run back on by itself once energy recovers to a chosen threshold after running out. |
| `ScreenHighlight` | ScreenHighlight | interface | yes | Step-by-step highlight walkthrough overlay with text and Continue button that other content, such as the league tutorial, can trigger. |
| `SetSkillLevel` | SetSkillLevel | interface | yes | On PvP worlds with presets, clicking a Skills tab stat you may set (combat skills; every skill for developers) prompts you to set that skill's level, with checks against gear, combat and the Wilderness. Its hover text says "Set <skill> level", and View guide is the next option. |
| `Settings` | Settings | interface | yes | All Settings browser, keybindings panel and game client layout dropdown, saving the chosen settings and XP drop options per player. |
| `SideChannels` | SideChannels | interface | yes | Tab bar of the social tab, switching between chat channel, Your Clan, grouping and (for Group Ironmen) the Group Ironman tab, remembering the chosen tab between logins, and the UTC clock under it. |
| `SideJournalDefaults` | SideJournalDefaults | interface | yes | The side journal's tabs and the custom Character Summary, with buttons that follow each player's commands. |
| `SkillGuide` | SkillGuide | interface | yes | Opens the skill guide (new or old style, as All Settings chooses) when you pick View guide on a Skills tab stat, highlighting what your level-ups since you last looked unlocked (the Skills tab flashes until clicked), opens a quest's journal from the Quest XP tab, and lists the materials of what Construction and Sailing build. |
| `SkillLevelUp` | SkillLevelUp | interface | yes | Level-up feedback: chat message, unlock messages, graphic, sound and the level-up pop-up, which pauses skilling until you press Continue. |
| `SpellbookSublist` | SpellbookSublist | interface | yes | The spellbook's Jewellery Enchantments View and Back buttons, which show the Enchant spells in the Magic tab. |
| `StaffCrowns` | StaffCrowns | interface | yes | Shows rank crowns or account-mode icons before player names. |
| `TabFilters` | TabFilters | interface | yes | Prayer and spellbook filter menus that hide prayers or spells, saved per player, with unusable spells hidden for new accounts. |
| `TeleportInterface` | TeleportInterface | interface | yes | Adds the ::teleports command, a searchable teleport list with tabs, favourites, recent teleports and a Wilderness warning. |
| `Teleports` | Teleports | interface | yes | Handles the home, training, PvP and boss teleport buttons and their dialogue menus, including boss instance destinations. |
| `Trading` | Trading | interface | yes | Closes a player-to-player trade when its offer, confirmation or inventory interface is closed, or an activity takes its items back. |
| `ValueWarnings` | ValueWarnings | interface | yes | All Settings value warnings (drop, Alchemy) and loot drop notifications, and their thresholds. |
| `VengeanceTimer` | Vengeance Timer | interface | yes | Keeps the client's 30-second Vengeance cooldown overlay in sync with the player's cooldown. |
| `VoiceChat` | VoiceChat | interface | no | Proximity voice chat: signalling between nearby players on the same plane and private area. Voice also needs client support and browser microphone permission. |
| `WasdCamera` | WasdCamera | interface | yes | Lets web client players turn on WASD camera in All Settings > Controls: W, A, S and D turn the camera like the arrow keys, and Enter opens chat. Off for each player until they turn it on; turn the plugin off to remove the option. |
| `WelcomeScreen` | WelcomeScreen | interface | yes | Welcome screen at login with the message of the week, an rsps.app banner and a Play button, with the text set by the world's plugin config. |
| `WorldMapPlayers` | World Map Players | interface | yes | Gives admins a live dot on the world map for every online player, with bots marked differently, refreshed every few ticks. |
| `WorldMapPosition` | WorldMapPosition | interface | yes | Keeps the world map's player marker up to date while the map is open, on land or aboard a boat. |
| `XpReward` | XpReward | interface | yes | The 'Choose the stat you wish to be advanced' interface used by experience lamps, with level and unlock checks before granting the XP. |
| `AbyssalTentacle` | AbyssalTentacle | items | yes | Abyssal tentacle: 25% chance to poison on hit, 10,000 charges, one used per attack, plus Check, Dissolve and whip-plus-tentacle combining. (members only) |
| `AccursedSceptre` | AccursedSceptre | items | yes | Accursed sceptre and Thammaron's sceptre: powered-staff casting on revenant ether charges, Wilderness NPC bonus, Check, Swap and Uncharge. (members only) |
| `AhabsBeer` | AhabsBeer | items | yes | Ahab's beer in the Rusty Anchor can't be taken by hand or with Telekinetic Grab. |
| `AlwaysKeptOnDeath` | AlwaysKeptOnDeath | items | yes | Keeps the items the Wiki lists as always kept on death (the skavid map, the crystal chime, the giantsoul amulet and others) in the inventory, beyond the three kept items. (members only) |
| `AmuletOfBloodFury` | AmuletOfBloodFury | items | yes | Amulet of blood fury: made from a Blood shard and amulet of fury, 30,000 charges, heals from damage dealt with its proc graphic, counts down every 500 hits, with Check and Revert. (members only) |
| `AmuletOfChemistry` | AmuletOfChemistry | items | yes | Amulet of chemistry: 5% extra-dose chance with five charges. Alchemist's amulet: 15% chance, charging, noted refunds and persistent item charges. (members only) |
| `AncientRingCrafting` | AncientRingCrafting | items | yes | Desert Treasure II ancient rings: break Fremennik rings with a chisel, combine icons with vestiges and craft the finished rings at a furnace. (members only) |
| `AncientRings` | AncientRings | items | yes | Stops the Ultor, Bellator, Magus and Venator rings being worn until the player has killed the matching Desert Treasure II boss. (members only) |
| `AncientSceptre` | AncientSceptre | items | yes | Ancient sceptre passive: boosts the Ancient magic smoke, shadow, blood and ice spell effects by 10%, for the quartz sceptres too; the blood ancient sceptre's Blood spells overheal by 10%; the ice ancient sceptre's Ice spells are 10% more accurate against targets that can be frozen; the shadow ancient sceptre's Shadow spells also drain Strength and Defence. (members only) |
| `Arclight` | Arclight | items | yes | Arclight: made at an altar from the Darklight, charged with ancient shards, and infused per sword for extra damage against demons. (members only) |
| `AscensionCrossbows` | AscensionCrossbows | items | yes | Ascension crossbows: fires ascension bolts and alternates the left and right firing animations on every shot. (members only) |
| `AshSanctifier` | AshSanctifier | items | yes | Ash sanctifier: Tyss gives it after the hard Kourend & Kebos diary; charged with death runes, it scatters the ashes demons drop for Prayer XP. (members only) |
| `AvasAccumulator` | AvasAccumulator | items | yes | Ava's attractor, accumulator and assembler: recover 60% to 80% of fired ammunition, blocked by metal body armour. |
| `AvernicDefender` | AvernicDefender | items | yes | Avernic defender: combine the hilt with a dragon defender, dismantle it back, and inspect the hilt, with confirmations and preset-item protection. (members only) |
| `AvernicTreads` | AvernicTreads | items | yes | Avernic treads: add primordial, pegasian and eternal boots for demon tears, gaining Magic and Runecraft XP, and dismantle them back. (members only) |
| `BarrowsEquipment` | BarrowsEquipment | items | yes | Barrows armour and weapons: durability that degrades over time, repairs, and the Dharok, Guthan, Verac, Torag and Karil set-effect combat modifiers. (members only) |
| `BasaltTeleports` | BasaltTeleports | items | yes | Icy basalt teleports to Weiss, and stony basalt to the Troll Stronghold entrance or roof, after Making Friends with My Arm, as live. (members only) |
| `BladeOfSaeldor` | BladeOfSaeldor | items | yes | Blade of Saeldor: uses one charge per swing and handles the inactive form, built on the shared crystal-weapon charge code. (members only) |
| `BlightedSpellSacks` | BlightedSpellSacks | items | yes | Blighted spell sacks (ice, entangle, teleblock, surge, vengeance): each supplies a spell's entire rune cost where blighted items are allowed. (members only) |
| `BoltPouch` | BoltPouch | items | yes | Adds the bolt pouch: four slots of up to 10,000 bolts, stored with Use, the Open interface's Remove and Unwield, and Hirko's sale. (members only) |
| `Bonds` | Bonds | items | yes | Old school bonds: tradeable and untradeable forms, bond pouch interface, redeeming for membership days, converting and gifting bonds. |
| `BoneSeeds` | BoneSeeds | items | yes | Opening a pot of bone seeds raises a Skeleton Mage that does a random emote and dies. (members only) |
| `Bonecrusher` | Bonecrusher | items | yes | Bonecrusher and bonecrusher necklace: while charged and active, crushes the bones a kill drops for Prayer XP, in full with the elite Morytania diary. The necklace also restores Prayer while worn. (members only) |
| `BonesTablets` | Bones tablets | items | yes | Bones to bananas and Bones to peaches tablets: Break uses up one tablet and turns each bone carried that the spell accepts (bones, big, bat, wolf and similar; not dragon bones) into fruit, without the spell's level or runes, or tells the player they hold no bones. (members only) |
| `BottomlessMilkBucket` | BottomlessMilkBucket | items | yes | Bottomless milk bucket: holds up to 10,000 uses of one kind of milk, with Check, Fill and Empty; quests and dairy cows use it a use at a time. (members only) |
| `BountyHunterDeath` | BountyHunterDeath | items | yes | Gives a player killer the activation coins of Bounty Hunter equipment, or the plain form of an imbued weapon; the victim keeps the inactive item or the imbue scroll. (members only) |
| `BountyHunterWeapons` | BountyHunterWeapons | items | yes | Restricts imbued Bounty Hunter weapons, like the dark bow (BH), abyssal daggers (BH), barrelchest anchor (bh), dragon longsword (bh), dragon mace (bh), Zuriel's staff (bh) and Morrigan's javelin and throwing axe (bh), to permitted PvP minigames and combat rings. Keeps Morrigan's two from being used up. (members only) |
| `BowOfFaerdhinen` | BowOfFaerdhinen | items | yes | Bow of Faerdhinen: uses one charge per shot, hit or miss, and has its inactive form, built on the shared crystal-weapon charge code. (members only) |
| `BraceletOfClay` | BraceletOfClay | items | yes | Bracelet of clay: softens mined clay and gives two soft clay per success at the soft clay rocks, crumbling after 28 uses. (members only) |
| `BrimstoneRing` | BrimstoneRing | items | yes | Brimstone ring: combine the Hydra's eye, fang and heart, with a confirmation and a Proceed or Cancel prompt. (members only) |
| `BrokenItems` | BrokenItems | items | yes | Untradeable items that break on a PvP death, and Perdu, who repairs, locks and unlocks them. |
| `BroodooShields` | BroodooShields | items | yes | Gives charged Broodoo shields their 10% chance, when you are damaged, to drain the attacker's Attack, Strength or Defence. (members only) |
| `BryophytasStaff` | BryophytasStaff | items | yes | Bryophyta's staff: charged with up to 1,000 nature runes, Check, bank Configure-Charges, and worn it pays spells' nature runes with a 1/15 chance to save one. |
| `BucketOfSap` | BucketOfSap | items | yes | A knife on an evergreen, pointy, snowy, Tirannwn or Prifddinas tree fills a held bucket with sap. (members only) |
| `BurningClaws` | BurningClaws | items | yes | Burning claws: use one Burning claw on another to combine them after 4 ticks, with the captured animation, sound and item box. (members only) |
| `CalcifiedMoth` | CalcifiedMoth | items | yes | Crushing a calcified moth teleports to Cam Torum once Perilous Moons has opened the city. (members only) |
| `Camulet` | Camulet | items | yes | Camulet: teleports to Enakhra's Temple or the quarry entrance using charges, recharged with ugthanki dung. (members only) |
| `CapeOfSkulls` | CapeOfSkulls | items | yes | Cape of skulls: warns before you wear it, then skulls the player for 20 minutes, again on re-equip or login. (members only) |
| `Chinchompas` | Chinchompas | items | yes | Chinchompa weapons: fuse-based accuracy by distance, area explosion hitting nearby targets in multicombat, and one chinchompa used per throw. (members only) |
| `ChristmasCracker` | ChristmasCracker | items | yes | Pulling a Christmas cracker with another player: both wish for a partyhat and a trinket and both get them. |
| `Chronicle` | Chronicle | items | yes | Chronicle: teleports to the Champions' Guild for one charge, charged with teleport cards up to 1,000, with Check charges. |
| `ChuggingBarrel` | ChuggingBarrel | items | yes | Chugging barrel: assemble and dismantle it, store five potions at 100 doses each, and drink one dose of every potion in one click. (members only) |
| `CircletOfWater` | CircletOfWater | items | yes | Circlet of water: charged with water runes up to 500,000 charges, uncharge, and stands in for drinks against desert heat. (members only) |
| `CombinationRunes` | CombinationRunes | items | yes | Counts combination runes (mist, dust, mud, smoke, steam, lava) and aether runes as both of their runes in spell costs, and sunfire runes as fire runes, spent before plain runes. (members only) |
| `CosmeticWeapons` | CosmeticWeapons | items | yes | Weapons with an ornament kit, dye or paint fight as their plain weapon does: the same special attack, cost and weapon profile. |
| `CrabClaw` | CrabClaw | items | yes | Claw weapons cannot be wielded while a crab claw is worn on the hands. (members only) |
| `CrystalArmour` | CrystalArmour | items | yes | Crystal armour in every colour: boosts crystal bow and Faerdhinen accuracy and damage (melee and powered staves too with the crystal blessing), loses charges when hit, takes shards and reverts to seeds. (members only) |
| `CrystalBowAndShield` | CrystalBowAndShield | items | yes | Crystal bow and crystal shield charges: Check, one charge per bow shot and per hit the shield takes, crystal shards up to 20,000, and the inactive form when empty. (members only) |
| `CrystalHalberd` | CrystalHalberd | items | yes | Crystal halberd: starts with 2,500 charges, loses one per hit, takes crystal shards up to 20,000 and goes inactive at zero. (members only) |
| `CrystalRecolour` | CrystalRecolour | items | yes | Crystal equipment recolours: the Elven Clan crystals recolour crystal armour, the crystal crown and the corrupted blade of Saeldor and bow of Faerdhinen, keeping their charges. (members only) |
| `CrystalRevert` | CrystalRevert | items | yes | Revert on crystal tools (back to the dragon tool and a crystal tool seed) and crystal bows, halberds and shields (back to a crystal weapon seed). (members only) |
| `CrystalSaw` | CrystalSaw | items | yes | Crystal saw: an invisible +3 Construction boost from the inventory for saw-and-hammer furniture, 28 charges (56 with the medium Western Provinces Diary), Check. (members only) |
| `CrystalSinging` | CrystalSinging | items | yes | Crystal singing at the singing bowls of Prifddinas, Brimstail's cave and the Tree Gnome Village dungeon: turns crystal seeds and shards into crystal armour, tools, weapons and teleport crystals for Smithing and Crafting XP, and corrupts or reverts the Blade of Saeldor and Bow of Faerdhinen. Conwenna and Reese sing for half the shards again. (members only) |
| `Dawnbringer` | Dawnbringer | items | yes | The Dawnbringer's built-in spell: a powered staff with no charges, for Verzik Vitur's first phase. (members only) |
| `DeadmanCosmetics` | DeadmanCosmetics | items | yes | Nigel's Deadman cosmetic unlocks (Armageddon weapon scroll, cape fabric and Annihilation weapon scroll), switching between normal and Deadman forms, and reverting Deadman cosmetics to normal on PvP death. (members only) |
| `DevilsElement` | DevilsElement | items | yes | The Devil's element's effects: Demonic Pacts' 30% weakness to every element on every target, and the older doubled weakness (Raging Echoes, Grid Master). (members only) |
| `DiaryRewards` | DiaryRewards | items | yes | Achievement diary reward items: their daily teleports, Falador shield prayer restore, Explorer's ring energy and the other diary rewards. (members only) |
| `DizanasQuiver` | DizanasQuiver | items | yes | Dizana's quiver: an extra ammunition slot with Fill, charges, Open, Empty and Uncharge, plus its death rules and the Shrine of Ralos blessing. (members only) |
| `DragonHunterLance` | DragonHunterLance | items | yes | Lets players combine a Hydra's claw with a Zamorakian hasta into a Dragon hunter lance, after a warning and a Proceed or Cancel menu. (members only) |
| `DragonboneNecklace` | DragonboneNecklace | items | yes | Dragonbone necklace: while worn, burying or crushing bones restores Prayer points. (members only) |
| `DragonfireShield` | DragonfireShield | items | yes | Dragonfire shield, ward and ancient wyvern shield: charges, Inspect, Check, Empty, absorbing dragonfire, the blast special and bonus defence. (members only) |
| `DrakansMedallion` | DrakansMedallion | items | yes | Drakan's medallion: teleports to Ver Sinhaza, Darkmeyer, Slepe and Castle Drakan from the inventory or worn option, capped at Wilderness level 20. (members only) |
| `DrakeBoots` | DrakeBoots | items | yes | Lets players combine a Drake's claw with boots of stone into Boots of Brimstone, or a Drake's tooth with holy sandals into Devout boots, after a Proceed or Cancel menu, and dismantle Devout boots. (members only) |
| `DrygoreBlowpipe` | DrygoreBlowpipe | items | yes | The Drygore blowpipe: its attack, its double accuracy roll in Leagues V and VI, and its burn in Leagues VI. (members only) |
| `DwarfCannon` | DwarfCannon | items | yes | Dwarf multicannon: setup, cannonballs, turning and firing, decay and repair, Nulodion's replacements, restricted areas and the ornament kit. (members only) |
| `DyeMixing` | DyeMixing | items | yes | Mixes red, yellow and blue dyes into orange, green and purple dye, and dyes capes. |
| `EchoBoots` | EchoBoots | items | yes | Echo boots: made and charged with echo crystals, 1 recoil damage to adjacent attackers, Check, Toggle-activity and Revert. (members only) |
| `EclipseAtlatl` | EclipseAtlatl | items | yes | Eclipse atlatl: a short-range thrown weapon using atlatl darts, with its own attack speed and combat method and the Eclipse Moon set bonus. (members only) |
| `Ectoplasmator` | Ectoplasmator | items | yes | Ectoplasmator: carried in the inventory, killing a spectral creature gives Prayer XP equal to 20% of its max health. (members only) |
| `EfaritaysAid` | EfaritaysAid | items | yes | Efaritay's aid: 200 charges, one per successful hit on a vampyre, with Check and Break. (members only) |
| `ElementalTomes` | Elemental Tomes | items | yes | Tomes of fire and water: charged with burnt or soaked pages, boosting spell damage and saving runes, with page-storing and bank options, and the plinths that reinvigorate desiccated pages into tome pages. (members only) |
| `ElementalStaves` | ElementalStaves | items | yes | Elemental staves, battlestaves, the Kodai wand, the twinflame staff, the Shadowflame quadrant and the Devil's element supply their element's runes to spells automatically. |
| `Emblems` | Emblems | items | yes | Mysterious emblems: they downgrade a tier when you die to a player and are dropped on the ground instead of kept. |
| `EmptyContainers` | EmptyContainers | items | yes | Empty option on filled buckets, pots, jugs, bowls and plant cure, and on burnt food in a dish, bowl or mould: leaves the empty container and sends the captured message and sound. |
| `EnchantedLyre` | EnchantedLyre | items | yes | Enchanted lyres: teleports to Rellekka, Waterbirth Island, Neitiznot and Jatizso, for a charge each unless the lyre is imbued. (members only) |
| `EquipmentRepair` | EquipmentRepair | items | yes | Repairs damaged Barrows and Moon equipment at Bob, Aneirin, Dunstan, Tindel Marchant, the Void Knights' smith squire and the house armour repair stand, on one menu, with Smithing experience at the stand. |
| `EscapeCrystal` | EscapeCrystal | items | yes | The escape crystal outside the Theatre of Blood and Tombs of Amascut: teleport, firing on a hit and where it works. |
| `EtchedFangs` | EtchedFangs | items | yes | Etches the Elder venator and Araxyte fangs with a chisel, and crafts the etched fangs into the Necklace of rupture (with a Necklace of anguish, near a bank, 84 Crafting) and the Amulet of rancour (with an Amulet of torture, 86 Crafting), 500 XP each. (members only) |
| `EternalTeleportCrystal` | EternalTeleportCrystal | items | yes | Eternal and charged teleport crystals: Lletya and Prifddinas teleports, with Toggle swapping the left-click destination. (members only) |
| `EyeOfAyak` | EyeOfAyak | items | yes | Eye of Ayak: powered staff charged with demon tears or runes, with Check, Uncharge and Dismantle, casting every 3 ticks. (members only) |
| `FangOfTheHound` | FangOfTheHound | items | yes | The Fang of the hound: its attack and inspect animations, and in Leagues VI its Flames of Cerberus casts. (members only) |
| `FerociousGloves` | FerociousGloves | items | yes | Ferocious gloves: the Lithkren Vault machinery makes them from hydra leather and reverts them, with a hammer, after Dragon Slayer II; the broken machinery by the Alchemical Hydra's door; and the leather's Inspect. (members only) |
| `Fishbowl` | Fishbowl | items | yes | Fishbowls: seaweed on a bowl of water, Empty, and a pet fish's Talk-At, Play-With and Feed. (members only) |
| `Food` | Food | items | yes | Eating: heals, boosts, drains and cures from data/food.json, with eat delays, multi-bite foods, combo foods and the food-eaten counter. |
| `FoundBooks` | FoundBooks | items | yes | Search finds the books that lie in crates and on shelves: the Farming Guild's seven volumes of Gielinor's Flora, Ohn's diary in Zul-Andra and the Ballad of the Basilisk in Rellekka. (members only) |
| `GhommalsHilts` | GhommalsHilts | items | yes | Ghommal's hilts and avernic defenders: Trollheim and Mor Ul Rek teleports with the tiers' daily limits, Destinations, the Combat Achievement tier check on wielding and combining, and combining with or dismantling from an Avernic defender. (members only) |
| `GiantEggSac` | GiantEggSac | items | yes | Giant egg sac: cut open in a bank for 100 red spiders' eggs, Remove-eggs, Check-eggs and bank Empty. (members only) |
| `GiantsoulAmulet` | GiantsoulAmulet | items | yes | Charges the giantsoul amulet with big bones and law runes and teleports to Bryophyta's, Obor's or the Royal Titans' lairs, one charge each. (members only) |
| `GoadingPotion` | GoadingPotion | items | yes | Drinking a goading potion starts a six-minute timer during which nearby monsters within four tiles turn on the player, with the worn-off warnings. (members only) |
| `GoblinBook` | GoblinBook | items | yes | Lets players read the Goblin book, which opens its pages in the book viewer. (members only) |
| `GoblinMail` | GoblinMail | items | yes | Dyes goblin mail, stops it being worn unless the player is in the Land of the Goblins goblin form, and unequips it if they stop being one. |
| `GodBooks` | GodBooks | items | yes | Adding pages to the damaged god books, checking which are missing, and preaching from the complete books. (members only) |
| `GracefulOutfit` | GracefulOutfit | items | yes | Gives each graceful piece its run-energy restoration bonus, plus the full-set bonus, and counts an Agility or max cape as the graceful cape. (members only) |
| `Greegrees` | Greegrees | items | yes | Wielding a monkey greegree on Ape Atoll turns the player into a monkey, calms the island's monsters and removes the greegree on leaving. (members only) |
| `GuardianBoots` | GuardianBoots | items | yes | Lets players use a black tourmaline core on Bandos boots to make guardian boots, after a confirmation. (members only) |
| `Hallowfell` | Hallowfell | items | yes | Hallowfell cleaves up to two additional nearby enemies, with independent accuracy and half-maximum damage rolls. (members only) |
| `HandFan` | HandFan | items | yes | Chill on the hand fan wields it. |
| `HarmonisedNightmareStaff` | HarmonisedNightmareStaff | items | yes | The Harmonised nightmare staff autocasts standard-spellbook combat spells in 4 ticks, and dismantles into the Nightmare staff and Harmonised orb. (members only) |
| `HolidayToys` | HolidayToys | items | yes | Plays the animations and chat lines of permanent holiday toys such as Santa's list, the Zombie head and other event reward items. |
| `IbansStaff` | IbansStaff | items | yes | Charges Iban's staff (120, or 2,500 for the upgraded staff), spends charges on Iban Blast, and lets the Dark Mage recharge it for coins. (members only) |
| `ImbuedHeart` | ImbuedHeart | items | yes | Adds the imbued and saturated hearts' Invigorate Magic boost with its seven-minute (five for saturated) shared cooldown, and the saturated upgrade. (members only) |
| `ItemDefinitionLoader` | ItemDefinitionLoader | items | yes | Loads custom item definitions and models from the custom-items and custom-models content files and sends the custom items to players at login. |
| `ItemInspects` | ItemInspects | items | yes | Inspect on the sailing keys and shipbuilding parts (stormy, fetid and serrated keys, barrel stand, bottled storm, captured wind mote, Heart of Ithell, the three Barracuda Trial fabric rolls), the unscented vyre noble disguise, Vorkath's head, the inert sailors' amulet and the black tourmaline core shows the item's line in an object box, and so does Read on the rune pouch note and the Trouver parchment; the looting bag note's is a chat message. (members only) |
| `ItemStyles` | ItemStyles | items | yes | Opens the native style chooser for holiday cosmetics whose Change, Colour, Carve or Paint option alters their look, and applies the chosen style. |
| `Jewellery` | Jewellery | items | yes | Runs charged and eternal jewellery such as dueling rings, games necklaces and glories: Rub and worn-option teleports, charge counts and Check messages. (members only) |
| `KaruulmNotes` | KaruulmNotes | items | yes | Karuulm Slayer Dungeon: Search the seven stone chests for the old notes, Read them, and Combine all seven into the Mount Karuulm diary. (members only) |
| `Keris` | Keris | items | yes | Gives the keris family extra damage against Kalphites and Scabarites, with a rare triple-damage hit, and Amascut's partisan its own boost and its higher stats in the Tombs of Amascut, and the sun partisan's Tombs of Amascut accuracy and kill heal. (members only) |
| `KingsBarrage` | KingsBarrage | items | yes | The King's barrage crossbow: in Leagues VI, a second ice bolt that freezes, with a toggle. (members only) |
| `KnightsNotes` | KnightsNotes | items | yes | Reading Knight's notes breaks the seal and shows Sir Gerry's message. (members only) |
| `KourendTravelItems` | KourendTravelItems | items | yes | Adds Kharedst's memoirs, the Book of the Dead and Xeric's talisman teleports to Kourend, with charges and Wilderness limits. (members only) |
| `LightSources` | LightSources | items | yes | Lets a tinderbox light unlit torches, candles and lanterns at the right Firemaking level, and lets lit torches, candles, candle, emerald and bug lanterns and mining helmets be put out again (not your last light in the dark). (members only) |
| `Lightbearer` | Lightbearer | items | yes | Makes a worn Lightbearer ring restore special attack energy every 25 ticks instead of every 50. (members only) |
| `LithicSceptre` | LithicSceptre | items | yes | The Lithic sceptre: its built-in spell, rune charges, Shatter stacks for Explosive Shatter. (members only) |
| `LithkrenVaultNotes` | LithkrenVaultNotes | items | yes | Lithkren Vault notes: Inspect the vault's machinery, incubators and stone crate for the seven old notes, Read them, and combine all seven into the Lithkren vault notes book. (members only) |
| `LootKeys` | LootKeys | items | yes | Adds Wilderness loot keys dropped by player kills, which hold the victim's loot until opened at the loot chest, with the settings and unlock interface. |
| `LootingBag` | LootingBag | items | yes | Adds the looting bag: items go in only in the Wilderness, come out at a bank, and are lost on death, with Deposit, Check and settings. (members only) |
| `MagicFang` | MagicFang | items | yes | Attaches a magic fang to a staff of the dead or an uncharged trident with 59 Crafting and a chisel. (members only) |
| `MagicShortbowScroll` | MagicShortbowScroll | items | yes | Imbue a magic shortbow by using a magic shortbow scroll on it. (members only) |
| `MasterScrollBook` | MasterScrollBook | items | yes | Adds the Master scroll book: stores 20 kinds of teleport scroll (up to 1000 each), reads them from interface 597 or as the default Teleport. (members only) |
| `MedallionOfTheDeep` | MedallionOfTheDeep | items | yes | The Medallion of the Deep: its fragments on the Sailing islands, the waterlogged journal in the Pandemonium's crate, and assembling the eight pieces. (members only) |
| `MeiyerditchBuckets` | MeiyerditchBuckets | items | yes | The stinking buckets around Meiyerditch can't be taken by hand or with Telekinetic Grab. (members only) |
| `MeiyerditchTattyNote` | MeiyerditchTattyNote | items | yes | Searching the skeleton by the true Blood Altar ruins in the Meiyerditch Laboratories gives the tatty note, which can be read. (members only) |
| `MithrilSeeds` | MithrilSeeds | items | yes | Lets players plant mithril seeds to grow random flowers that can be picked, and removes the flower after a short time. (members only) |
| `MonkeyBackpacks` | MonkeyBackpacks | items | yes | The Monkey Madness II monkey's Transform into its six Ape Atoll Agility Course forms, and its Lap-count. |
| `MoonEquipment` | MoonEquipment | items | yes | Moon armour from the Perilous Moons wears out in combat as Barrows equipment does (3,000 points): Check, the broken form at 0 and breaking when dropped or lost to a player killer. EquipmentRepair repairs it. (members only) |
| `MythicalCape` | MythicalCape | items | yes | Lets the mythical cape teleport the player to the Myths' Guild from the inventory or worn, with no charges, as does the Mythical max cape. (members only) |
| `NaturesRecurve` | NaturesRecurve | items | yes | Nature's recurve: in Leagues VI, a chance to restore Hitpoints and Prayer from the damage dealt. (members only) |
| `NaturesReprisal` | NaturesReprisal | items | yes | Adds Nature's reprisal (Raging Echoes): Melee, Ranged and Magic styles from 7 tiles, charged with nature and earth runes. (members only) |
| `NecklaceOfFaith` | NecklaceOfFaith | items | yes | Makes a worn Necklace of faith restore 25% of Prayer and crumble when a hit leaves the wearer below 20% Hitpoints. (members only) |
| `NeitiznotFaceguard` | NeitiznotFaceguard | items | yes | Handles the Basilisk jaw: Olaf the Bard's story, then attaching it to a Helm of Neitiznot to make the faceguard, and dismantling it again. (members only) |
| `NeverKeptOnDeath` | NeverKeptOnDeath | items | yes | Destroys the items that are never kept on death (the clue box, League trophies, the Chronicle, items with no ground state) on an unsafe death, instead of keeping, dropping or graving them. Ancient artefacts, Larran's keys and zombie pirate keys, and in the Wilderness revenant ether, are never kept either, but are lost as other items are. (members only) |
| `NightmareStaffOrbs` | NightmareStaffOrbs | items | yes | Adds the Harmonised, Eldritch and Volatile orbs to the Nightmare staff, and dismantles the Eldritch and Volatile staves back into the staff and orb. (members only) |
| `NoveltyUses` | NoveltyUses | items | yes | Consuming Saradomin's light, a gold ring in the Volcanic Forge, a herring on the Grand Tree and pulling a swamp toad's legs off. |
| `NoxiousHalberd` | NoxiousHalberd | items | yes | Combine the noxious point, blade, and pommel into the noxious halberd. (members only) |
| `Obligator` | Obligator | items | yes | Adds the Obligator chain mace's multi-roll Thrust with reach behind the target and single-target Smash, plus charging with shards and runes. (members only) |
| `OffHandTools` | OffHandTools | items | yes | Swap turns an Imcando hammer or Amy's saw into its off-hand version and back, in the pack or in the other hand. (members only) |
| `OilLights` | OilLights | items | yes | Handles oil lamps and lanterns: assembling them, distilling lamp oil at the Rimmington still, lighting with a tinderbox and extinguishing them. (members only) |
| `OpenableItems` | OpenableItems | items | yes | Gives the Open option on item packs, caskets, oysters, gem bags, sacks and similar items that hand over fixed or random contents. |
| `OrnamentKits` | OrnamentKits | items | yes | Lets ornament kits and colour recolours be applied to their base items and reverted, with refunds where the Wiki says the kit is returned. |
| `OrnateMaulHandle` | OrnateMaulHandle | items | yes | Lets the ornate maul handle be attached to a granite maul, with a warning, for the cheaper Quick Smash special, and removed again. (members only) |
| `PegasianBoots` | PegasianBoots | items | yes | Lets players infuse a Cerberus crystal onto boots to make Pegasian, Primordial or Eternal boots, at 60 Magic and Runecraft for 200 experience each. (members only) |
| `PendantOfAtes` | PendantOfAtes | items | yes | Charges the Pendant of Ates with frozen tears and teleports to the Ates statues the player has activated, one charge each. (members only) |
| `PharaohsSceptre` | PharaohsSceptre | items | yes | Adds the Pharaoh's sceptre: teleports to the great pyramids, charges, Desert Diary capacity and recharging at the guardian mummy. (members only) |
| `PhoenixNecklace` | PhoenixNecklace | items | yes | Makes a worn Phoenix necklace heal 30% of Hitpoints and break when a hit leaves the wearer at 20% or less, except where food is banned. (members only) |
| `Potions` | Potions | items | yes | Handles drinking potions: dose items, stat boosts and drains, antidotes, restores, stamina, anti-fire and other effects, and their timers. |
| `QuartzSceptres` | QuartzSceptres | items | yes | Desert Treasure II quartzes: combine a blood, ice, smoke or shadow quartz with the ancient sceptre, and dismantle the upgraded sceptre back. (members only) |
| `QuestRewardDeathCoins` | QuestRewardDeathCoins | items | yes | Turns the barrelchest anchor and barrows gloves, and in level 20 or higher Wilderness the infernal axe and harpoon, into coins for the killer on a PvP death. (members only) |
| `QuestRewardLamps` | QuestRewardLamps | items | yes | The antique lamps from Shield of Arrav, Ernest the Chicken, Romeo & Juliet, Black Knights' Fortress and Demon Slayer: rub for their experience. |
| `RatBoneWeapons` | RatBoneWeapons | items | yes | Adds the rat bone mace, shortbow and staff made from Scurrius' spine: making them, the staff's charges and spell, and the rats-only bonus. (members only) |
| `ReadingBooks` | ReadingBooks | items | yes | Lets players read the Construction guide, the Glassblowing book, the Archaeologist's diary, the Lithkren vault notes, the rotten diary, the Tattered journal, the mud mound's Journal page, the Mount Karuulm diary, the Hunter Guild's three papers, the Castle Drakan poem scroll and the Slepe Sisterhood books and papers. (members only) |
| `RevenantWeapons` | RevenantWeapons | items | yes | Adds Viggora's chainmace, the Ursine chainmace and Craw's bow: revenant ether charging, Wilderness damage bonus, uncharging, dismantling and combining. (members only) |
| `RingOfElements` | RingOfElements | items | yes | Charges the ring of the elements with runes and teleports beside the four elemental altars, one charge each, with a bank uncharge option. (members only) |
| `RingOfEndurance` | RingOfEndurance | items | yes | Charges the ring of endurance with stamina potions, doubles a worn ring's stamina doses and cuts run-energy drain at 500 or more charges. (members only) |
| `RingOfLife` | RingOfLife | items | yes | Teleports the wearer to their respawn point and breaks the ring when a hit leaves 10% Hitpoints or less, with the Defence cape doing the same. (members only) |
| `RingOfRecoil` | RingOfRecoil | items | yes | Adds the ring of recoil's Check and Break options. (members only) |
| `RingOfShadows` | RingOfShadows | items | yes | Charges the ring of shadows with runes and teleports to the Desert Treasure II vaults, unlocking each with its boss tablet, one charge per teleport. (members only) |
| `RingOfSuffering` | RingOfSuffering | items | yes | Handles the ring of suffering's recoil effect by reusing the shared recoil handling. (members only) |
| `RingOfVisibility` | RingOfVisibility | items | yes | Lets a worn ring of visibility or ring of shadows reveal the shadow realm's hidden NPCs and objects by setting the shadow realm varbit. (members only) |
| `RingOfWealth` | RingOfWealth | items | yes | Handles the ring of wealth: charge counts, imbuing for 50,000 coins, teleport destinations, drop-collection settings and the ring's crumbling. (members only) |
| `RiteOfVileTransference` | RiteOfVileTransference | items | yes | Reading the Rite of vile transference consumes it and permanently upgrades Death Charge to restore special attack energy from two kills per cast. (members only) |
| `RockCake` | RockCake | items | yes | Adds the Dwarven rock cake, which is never used up: Eat costs 1 Hitpoint and Guzzle costs 10% of current Hitpoints plus 1. (members only) |
| `RottenPotato` | RottenPotato | items | yes | The Rotten potato, the moderators' testing item: stats, inventory, house, teleports, random events, rares and transmogrification, for owners and developers. |
| `RunePouch` | RunePouch | items | yes | Adds the rune pouch and divine rune pouch: storing up to 16,000 of three or four rune types, the interface, bank deposits, loadouts and the Rune-picking setting. (members only) |
| `SailorsAmulet` | SailorsAmulet | items | yes | Charges the sailors' amulet with law and water runes, ten charges for one law and ten water runes, up to 10,000, Check shows its charges, and Teleport spends one to go to The Pandemonium or a dock whose Sailors' Marker the player has inspected. (members only) |
| `Salamanders` | Salamanders | items | yes | Adds the salamander weapons, whose Scorch, Flare and Blaze styles burn one tar per attack and give Blaze a magic maximum hit by creature. (members only) |
| `SalveAmulet` | SalveAmulet | items | yes | Salve amulet scroll imbuing and returning the scroll on uncharge. (members only) |
| `SanguinestiStaff` | SanguinestiStaff | items | yes | Adds the Sanguinesti staff: its built-in spell with its projectile and graphics, blood rune charging, uncharging and the chance to heal the caster. (members only) |
| `SaradominsBlessedSword` | SaradominsBlessedSword | items | yes | Saradomin's blessed sword: made from Saradomin's tear and a Saradomin sword, 10,000 charges (one per attack), Check, Revert, and the tear back when it runs out or is lost on death. (members only) |
| `ScalyBlueDragonhide` | ScalyBlueDragonhide | items | yes | Scaly blue dragonhide: a knife on it in a bank scrapes 50 noted blue dragon scales. (members only) |
| `ScrollOfImbuing` | ScrollOfImbuing | items | yes | Scroll of Imbuing on the Nightmare Zone's imbuable rings, and Uncharge on every imbued item, giving back its points, Zeal Tokens or scroll. An imbued ring lost to another player falls as the plain ring, and its imbue is paid back. (members only) |
| `ScytheOfVitur` | ScytheOfVitur | items | yes | Adds the Scythe of Vitur's multi-hit sweeps on large targets, charging at the Theatre of Blood vyre well, and reverting to uncharged. (members only) |
| `SeekingArrows` | SeekingArrows | items | yes | Makes successful bow hits with seeking arrows deal at least three damage. (members only) |
| `SerpentineHelm` | SerpentineHelm | items | yes | Charges the serpentine helm with Zulrah's scales for poison and venom immunity and a chance to envenom targets, spending scales in combat. (members only) |
| `ShadowflameQuadrant` | ShadowflameQuadrant | items | yes | The Shadowflame quadrant's second elemental spell, its spells counting as the target's weakness, and its 8-tile reach without melee. (members only) |
| `SharedBankPlaceholders` | SharedBankPlaceholders | items | yes | Bank placeholders that several forms of an item share: charged, empty, locked and part-built forms. (members only) |
| `Sigils` | Sigils | items | yes | Deadman-only sigils (DeadmanMode:enabled): Attune and Unattune with three attune slots, permanent unlocks, the speed trio that can't be combined, a cash-out for duplicates, sigils kept on death (a bank is needed to attune or unattune), and the monster drops. (members only) |
| `SkillCapes` | SkillCapes | items | yes | Handles skillcapes and the max cape: buying from the skill masters, trimming, Boost, teleports, worn options and their perks, and the metal items Ava's devices find. (members only) |
| `SlayerHelmet` | SlayerHelmet | items | yes | Adds the black mask and Slayer helmet: Slayer-task accuracy and damage boosts, assembling and disassembling, imbuing with a scroll, and uncharging a charged black mask. (members only) |
| `SlayersStaff` | SlayersStaff | items | yes | Adds Magic Dart for 55 Slayer with staves such as the Slayer's staff, plus the Slayer's staff (e)'s charges and Slayer's enchantment. (members only) |
| `SoulBearer` | SoulBearer | items | yes | Soul bearer: charged with blood and soul runes, Fill sends ensouled heads to the bank, Check, Uncharge and bank Configure-Charges. (members only) |
| `SoulreaperAxe` | SoulreaperAxe | items | yes | Soulreaper axe components: Inspect each, and assemble the four with 2,000 blood runes into the axe. (members only) |
| `Spade` | Spade | items | yes | Plays the digging animation and sound for the Dig option on spades (the Large spade only says it cannot dig), lets content refuse a dig before it starts, leaves the click open for treasure trails and quest digs, and says nothing was found when none of them claims it. |
| `SpellRuneSaving` | SpellRuneSaving | items | yes | Gives the Staff of the dead family a 1 in 7 chance, and the Kodai wand a 15% chance, to save a spell's runes. (members only) |
| `SpinningPlate` | SpinningPlate | items | yes | Spin on the spinning plate: 11 plays 2 ticks apart, then it stops and the player cheers. |
| `StaffOfLight` | StaffOfLight | items | yes | Combines Saradomin's light with a staff of the dead into a staff of light, after asking. (members only) |
| `SteelKeyRing` | SteelKeyRing | items | yes | Stores reusable keys and opens the native Check-keys interface. |
| `StorageItems` | StorageItems | items | yes | Adds the Forestry kit and what every storage item shares. |
| `StorageItemsMembers` | StorageItems (members) | items | yes | Adds the coal bag, gem bag, gem pouch, fish barrel, log basket, plank sack, tackle box, meat and fur pouches and reagent pouch, filled by gathering skills. (members only) |
| `SummerShoreKeepsakes` | SummerShoreKeepsakes | items | yes | The keepsakes in the houses of the Summer Shore can't be taken by hand or with Telekinetic Grab. (members only) |
| `SunfireRunes` | SunfireRunes | items | yes | Sunfire runes: a minimum hit of 10% on offensive fire spells cast with them, and 100 of them on a burnt page for a searing page. (members only) |
| `SurgePotion` | SurgePotion | items | yes | Surge potions restore 25% special attack energy a dose, with a five-minute wait between doses that a house pool, the free-for-all portal, the Fortis Colosseum or a death ends. In a PvP area the energy comes six ticks late. (members only) |
| `TarnishedItems` | TarnishedItems | items | yes | Lets players polish the tarnished weapons and jewellery from Vampyrium (64 Crafting) into a random item from the Wiki's table, for 200-250 Crafting XP. |
| `TeaStallDisplayCup` | TeaStallDisplayCup | items | yes | The tea stall's display cup can't be taken; the Tea Seller refuses it with her line. |
| `TelegrabPlaces` | TelegrabPlaces | items | yes | Telekinetic Grab doesn't work close to the Tower of Life. |
| `TelegrabRefusals` | TelegrabRefusals | items | yes | Quest items, Karamjan rum and achievement diary rewards can't be taken with Telekinetic Grab. |
| `TeleportAnchoringScroll` | TeleportAnchoringScroll | items | yes | Read the teleport anchoring scroll to unlock protection from Abyssal demon and Elder Chaos druid player teleports. (members only) |
| `TeleportSpheres` | TeleportSpheres | items | yes | Breaking a Dorgesh-kaan, Goblin village or Plain of Mud sphere teleports to a random spot in its area. (members only) |
| `TonalzticsOfRalos` | TonalzticsOfRalos | items | yes | Adds Tonalztics of Ralos, a thrown weapon charged with Sunfire splinters, one charge per throw, with Check, Charge and Uncharge. (members only) |
| `ToxicBlowpipe` | ToxicBlowpipe | items | yes | Adds the toxic blowpipe: loading Zulrah's scales and darts, dart-based ranged strength, checking, unloading, uncharging, dismantling and picking ammunition up into it. (members only) |
| `ToxicStaffOfTheDead` | ToxicStaffOfTheDead | items | yes | Charges the Toxic staff of the dead with Zulrah's scales, drains scales in combat and gives its hits a chance to envenom the target. (members only) |
| `TransformationRings` | TransformationRings | items | yes | Lets the Easter, Crate, Snowman and Ring of 3rd Age style rings morph the wearer into NPC forms, with an Unmorph option and choice menus. |
| `Trident` | Trident | items | yes | Adds the tridents of the seas and the swamp, with charging, uncharging, powered-staff casting and the swamp trident's chance to venom. (members only) |
| `TumekensShadow` | TumekensShadow | items | yes | Adds Tumeken's shadow as a built-in-spell powered staff that triples magic bonuses, quadruples them in the Tombs of Amascut, and is used on players only in some minigames, without that boost. (members only) |
| `TwinflameStaff` | TwinflameStaff | items | yes | Twinflame staff: casts at speed 6, autocasts the spell of the target's elemental weakness instead, and fires a second spell for 40% of each elemental spell's damage. (members only) |
| `TwistedBow` | TwistedBow | items | yes | Gives the twisted bow its accuracy and damage scaling from the target's Magic level, with a higher cap inside Chambers of Xeric. (members only) |
| `TwistedRelicHunterCane` | TwistedRelicHunterCane | items | yes | The worn Twisted cane's Twisted Relic Emote: refused with the live message unless the full Twisted relic hunter (t3) outfit is worn, and refused in combat. (members only) |
| `UgthankiDung` | UgthankiDung | items | yes | Ugthanki dung: the kebab seller's red hot sauce, the Pollnivneach trough's dung and the Camulet camels' dung. (members only) |
| `UnbankableRewards` | UnbankableRewards | items | yes | Experience lamps and books that can't be banked, the random events' lamp and Book of Knowledge among them. |
| `VenatorBow` | VenatorBow | items | yes | Adds the venator bow and its echo version: charging with ancient essence and shots that ricochet to extra targets in multicombat. (members only) |
| `VoidEquipment` | VoidEquipment | items | yes | Applies the Void Knight set bonuses for melee, ranged and magic, normal or elite, and redraws the combat tab when the set changes. (members only) |
| `VolcanicForge` | VolcanicForge | items | yes | Lets players combine the three Odium or Malediction ward shards at the Volcanic Forge in the Wilderness. (members only) |
| `VsHelm` | VsHelm | items | yes | V's helm in Leagues VI: counts as an imbued slayer helmet and can block a hit for a free special attack. (members only) |
| `WarpedSceptre` | WarpedSceptre | items | yes | Adds the warped sceptre as a chargeable powered weapon fed with chaos and earth runes, including its cast animation and Magic level check. (members only) |
| `Waterskins` | Waterskins | items | yes | Lets players fill waterskins from a Kharidian cactus or by pouring in a bucket, bowl, jug or vial of water, for desert heat. (members only) |
| `WeaponPoison` | WeaponPoison | items | yes | Lets weapon poison coat melee weapons, darts and arrows, and a cleaning cloth strip the poison off again. (members only) |
| `WebweaverBow` | WebweaverBow | items | yes | Adds the webweaver bow: activation and charging with revenant ether, Uncharge and Dismantle, and its damage bonus including an imbued Slayer helmet on task. (members only) |
| `WhackWeapons` | WhackWeapons | items | yes | Whack other players with a rubber chicken, severed leg, golden tench or stale baguette; no damage. |
| `WildernessChests` | WildernessChests | items | yes | Adds the Wilderness diary chests: the Muddy chest in the Lava Maze (muddy key) and the Rogues' chest in Rogues' Castle, with their loot. |
| `WineOfZamorak` | WineOfZamorak | items | yes | Wine of Zamorak spawns: Zamorak's punishment, the guarding monks, the hand-take rules and the Wilderness Diary's noted wine. |
| `WornWeights` | WornWeights | items | yes | Makes boots of lightness, penance gloves and spotted and spottier capes weigh their lighter worn weight in the equipment panel and for run-energy drain. |
| `ZoryasTome` | ZoryasTome | items | yes | Adds Zorya's tome from the Fractured Archive: a powered tome charged with astral and nature runes, plus its Zorya's flow special attack. (members only) |
| `ZurielsStaff` | ZurielsStaff | items | yes | Zuriel's staff (bh): standard and Ancient offensive spells cast in 4 ticks; Ice spells +10% accuracy, Blood spells heal 50% more, Smoke poison and Shadow Attack drain doubled. (members only) |
| `ArcheryCompetition` | ArcheryCompetition | minigames | yes | Runs the Ranging Guild's Archery Competition: the Competition Judge charges 200 coins for 10 bronze arrows scored on the targets. (members only) |
| `BarbarianAssault` | BarbarianAssault | minigames | yes | Runs Barbarian Assault: Commander Connad, the Outpost ladder, role assignment and the nine waves plus the final Queen wave in private arenas. (members only) |
| `Barrows` | Barrows | minigames | yes | Adds the Barrows minigame: the six brothers' crypts and puzzle door, the prayer drain, the reward chest, the Barrows minimap, the strange old lockpick on the tunnel doors and the Strange Old Man's condensed tunnel warnings. (members only) |
| `BlastFurnace` | BlastFurnace | minigames | yes | Adds the Blast Furnace: smelting ore on the conveyor and collecting bars from the dispenser. (members only) |
| `BountyHunter` | BountyHunter | minigames | yes | Adds Bounty Hunter in Daimon's Crater, with the shared crater state split into units for each part of the minigame. (members only) |
| `BrimhavenAgilityArena` | BrimhavenAgilityArena | minigames | yes | Adds the Brimhaven Agility Arena: pay Cap'n Izzy, cross the obstacles and tag the marked pillar for arena tickets and vouchers. (members only) |
| `Camdozaal` | Camdozaal | minigames | yes | Adds Camdozaal fishing, barronite crushing, shard storage and Exchange charms, Ramarno's item exchanges, pickaxe barrels, and the timed vault. |
| `CastleWars` | CastleWars | minigames | yes | Adds the Castle Wars team minigame, with its shared match state and one unit for each part of the game. |
| `ChambersOfXeric` | ChambersOfXeric | minigames | yes | Adds the Chambers of Xeric raid: the Mount Quidamortem party board, random or Challenge Mode chamber layouts and the rooms. (members only) |
| `ChampionsChallenge` | ChampionsChallenge | minigames | yes | Adds the Champions' Challenge: Larxus and the champions' scrolls, the ten champions in the Guild basement, Leon d'Cour and the Chest of Champions. (members only) |
| `ClanWars` | ClanWars | minigames | yes | Clan Wars: two chat-channels or clans agree the arena, the objective and the restrictions, then fight a battle where death is safe. |
| `Colosseum` | Colosseum | minigames | yes | Adds the Fortis Colosseum: the lobby, waves with Minimus's modifiers, Sol Heredit and the rewards chest. (members only) |
| `CreatureCreation` | CreatureCreation | minigames | yes | Adds the solo Creature Creation activity in the Tower of Life dungeon, started from the symbol of life. (members only) |
| `DuelArena` | DuelArena | minigames | yes | Adds the Emir's Arena duel challenges and load-outs, including the rules and staking interfaces for unranked and legacy duels. |
| `FishingTrawler` | FishingTrawler | minigames | yes | Adds Fishing Trawler: the boat from Port Khazard, leaks, net and Kraken at sea, the wreck and the catch in the dock's net. (members only) |
| `Forestry` | Forestry | minigames | yes | Adds Forestry's free-to-play woodcutting events, the Struggling Sapling, the Friendly Ent and Rising Roots, which pay Anima-infused bark. |
| `ForestryMembers` | Forestry (members) | minigames | yes | Adds Forestry's members-only events on members worlds: Pheasant Control, the frightened fox, the Enchantment Ritual, the Flowering Bush, the Beehive and the Woodcutting Leprechaun. (members only) |
| `FracturedArchive` | FracturedArchive | minigames | yes | Adds the Fractured Archive raid: the lobby, parties and Ascension rocks, then its rooms from the Archive Guardian to Xarth, Ocellus and the vault. (members only) |
| `GamesRoom` | GamesRoom | minigames | yes | Adds the Burthorpe Games Room board games, such as Draughts, Runelink and Runesquares, with tables, challenges, spectating and ranks. (members only) |
| `Gauntlet` | Gauntlet | minigames | yes | Adds the Gauntlet and Corrupted Gauntlet: the lobby under Prifddinas, the maze built for each run and the Crystalline Hunllef. (members only) |
| `GiantsFoundry` | GiantsFoundry | minigames | yes | Adds Giants' Foundry: Kovac's sword-smithing minigame in the cave under the Giants' Plateau. (members only) |
| `GnomeBall` | GnomeBall | minigames | yes | Adds Gnome Ball at the Tree Gnome Stronghold pitch: sessions, ball mechanics, the referee's hand-outs and the pitch gate. (members only) |
| `GnomeRestaurant` | GnomeRestaurant | minigames | yes | Adds the Gnome Restaurant delivery minigame: Gianne jnr.'s orders, the Aluft Aloft box, the time limit, tips and credits. (members only) |
| `GolemCrafting` | GolemCrafting | minigames | yes | Shape and power sunstone golems at Wyrmscraig's plinths. (members only) |
| `GuardiansOfTheRift` | GuardiansOfTheRift | minigames | yes | Adds Guardians of the Rift, the Runecraft minigame in the Temple of the Eye, with one world-wide game at a time. (members only) |
| `HallowedSepulchre` | HallowedSepulchre | minigames | yes | Adds the Hallowed Sepulchre: the lobby under Darkmeyer and five timed floors of Agility obstacles, traps, coffins and obelisks. (members only) |
| `ImpetuousImpulses` | ImpetuousImpulses | minigames | yes | Adds Puro-Puro: the Zanaris and roaming crop circle entries, the Wandering impling's Check-gates, the exit portal, Elnock's equipment, jar sales and jar exchanges, his equipment storage, the magical wheat, roaming spawns and imp defenders freeing jarred implings. (members only) |
| `Inferno` | Inferno | minigames | yes | Adds the Inferno: entry through the cave, the wave run, Zuk and the supports, saved progress, and a developer ::infernowave command. (members only) |
| `KnightWaves` | KnightWaves | minigames | yes | Adds the Knight Waves Training Ground: eight Round Table knights, melee-only, and the Chivalry/Piety unlock. (members only) |
| `LastManStanding` | LastManStanding | minigames | yes | Adds Last Man Standing in Casual, Competitive and High Stakes modes, with ranks, load-outs, stashed belongings and Lisa's supply chest. |
| `MageArena` | MageArena | minigames | yes | Adds the Mage Arena: battle mages, levers and pools, the god statues' capes, the 100-cast charging for each god spell, Kolodion, the Mage Arena II miniquest, and god staves and capes of different gods refusing to be worn together. (members only) |
| `MageTrainingArena` | MageTrainingArena | minigames | yes | Adds the Mage Training Arena: the entrance hall, Pizazz Points and the Telekinetic, Enchanting, Alchemists' and Creature Graveyard rooms. (members only) |
| `MasteringMixology` | MasteringMixology | minigames | yes | Adds Mastering Mixology, the Herblore minigame in the Alchemical Society's lab under Aldarin. (members only) |
| `NightmareZone` | Nightmare Zone | minigames | yes | Adds the Nightmare Zone: Dominic's dream menus and coffer, the dream arena and bosses, absorption and overload potions, and power-ups. (members only) |
| `PartyRoom` | PartyRoom | minigames | yes | Adds the Falador Party Room: the party chest, its offer interface, the balloon drops, the barmaids' beer and dances, Falador's shouts about a party, and the staircases to the Old School Museum. |
| `PestControl` | PestControl | minigames | yes | Adds Pest Control: novice, intermediate and veteran boats, portals, void knight defence, commendation points, the Squire's shop, the Dodgy Squire's Void kit buy-back, the outpost's score board of wins per lander and the Void seal's Rub. (members only) |
| `PeteKayersChallenges` | PeteKayersChallenges | minigames | yes | Pete Kayer's Challenges in the Ferox Enclave: his menu, the Prayer Protection, Power of Freezes, Special Attacks, Gear Switching, Combo Eating and Taste Vengeance challenges, the two fights with him, the load-out menu, and his crate. (members only) |
| `PyramidPlunder` | PyramidPlunder | minigames | yes | Adds Pyramid Plunder in Sophanem: eight timed rooms of urns and chests, the Pharaoh's sceptre and Simon Templeton buying artefacts. (members only) |
| `RatPits` | RatPits | minigames | yes | Adds the Rat Pits cat-vs-rat minigame: four quest-gated pits, player challenges, betting, cat tactics, matches, rewards and cleanup. (members only) |
| `RoguesDen` | RoguesDen | minigames | yes | Adds Rogues' Den in Burthorpe: its traps and agility obstacles, the wall and lobby safes and the equipment crate rewards. (members only) |
| `ShadesOfMortton` | Shades of Mort'ton | minigames | yes | Adds the Shades of Mort'ton minigame: shades and their remains, the catacombs, tomb doors and chests, and funeral pyres. (members only) |
| `SledRacing` | SledRacing | minigames | yes | Sled Racing in Scrubfoot's cave: the sled, the timed slope, the finish and the crevice back up. |
| `SorceresssGarden` | SorceresssGarden | minigames | yes | Adds Sorceress's Garden in Al Kharid: the four seasonal mazes with elementals and sq'irk trees, searching the house shelves for beer glasses, and brewing and handing in sq'irkjuice. (members only) |
| `SoulWars` | Soul Wars | minigames | yes | Adds Soul Wars: the lobby and queue, the instanced arena, team avatars, graveyards, souls and fragments, and the obelisk. (members only) |
| `StealingArtefacts` | StealingArtefacts | minigames | yes | Adds Stealing Artefacts at Port Piscarilius: Captain Khaled's tasks, the six houses' drawers, patrolling guards and the hand-in. (members only) |
| `TaiBwoWannaiCleanup` | TaiBwoWannaiCleanup | minigames | yes | Adds Tai Bwo Wannai Cleanup: hacking the jungle, mending the fence, trading sticks and their shop, machetes, parcels and the Hardwood Grove. (members only) |
| `TearsOfGuthix` | TearsOfGuthix | minigames | yes | Adds the weekly Tears of Guthix minigame: Juna's entry check, the timed cave with its bowl, the tear streams and the chasm's light creatures. (members only) |
| `TempleTrekking` | TempleTrekking | minigames | yes | Adds Temple Trekking and the Burgh de Rott Ramble: escorting a follower between Burgh de Rott and Paterdomus, with events on the way and a reward token. (members only) |
| `Tempoross` | Tempoross | minigames | yes | Adds Tempoross, the Spirit Anglers' fishing boss: the Ruins of Unkah ferries, a cove instance per trip, the fight and the reward pool. (members only) |
| `TheMess` | TheMess | minigames | yes | Adds The Mess in Hosidius: cooking meat pies, stews and pineapple pizzas for the Shayzien soldiers and serving them at the buffet tables. (members only) |
| `TheatreOfBlood` | TheatreOfBlood | minigames | yes | Adds the Theatre of Blood raid: parties at Ver Sinhaza, the rooms in a private copy of the theatre, the retrieval chest and the residents' Talk-to transcripts. (members only) |
| `TombsOfAmascut` | TombsOfAmascut | minigames | yes | Adds the Tombs of Amascut raid: the Jaltevas lobby and party board, the Nexus, four paths with their puzzles and bosses, the Wardens and rewards. (members only) |
| `TroubleBrewing` | TroubleBrewing | minigames | yes | Adds Trouble Brewing on Mos Le'Harmless: the lobby, team rounds of brewing in the arena, scoring and the pieces-of-eight rewards. (members only) |
| `TzHaarKetRak` | TzHaarKetRak | minigames | yes | Adds TzHaar-Ket-Rak's Challenges: fights against one to six JalTok-Jads, their rewards and a scoreboard. (members only) |
| `TzhaarFightCaves` | TzhaarFightCaves | minigames | yes | Adds the TzHaar Fight Cave: 63 waves ending with TzTok-Jad, healers, wave resume on logout and the cave's entry and exit. (members only) |
| `TzhaarFightPits` | TzhaarFightPits | minigames | yes | Adds the TzHaar Fight Pits: a waiting room, player-versus-player rounds against a champion, spawning monsters, gas and an XP toggle. (members only) |
| `ValeTotems` | ValeTotems | minigames | yes | Adds the Vale Totems Fletching minigame in the Auburn Valley: building and decorating totems, ent offerings, loot and research points. (members only) |
| `VolcanicMine` | VolcanicMine | minigames | yes | Adds the Volcanic Mine on Fossil Island: Petrified Pete, vents, gas, lava, the boulder, hazards and the reward on exit. (members only) |
| `Wintertodt` | Wintertodt | minigames | yes | Adds Wintertodt: the world-wide round behind the Doors of Dinh, the camp outside and its reward cart. (members only) |
| `DeadmanMode` | DeadmanMode | modes | yes | Unfinished permanent Deadman mode: character entry, protection, XP rates, combat brackets, risk, skulls and guarded towns. (members only) |
| `EchoBosses` | EchoBosses | modes | yes | Leagues VI Echo encounters using normal-mechanics placeholders. (members only) |
| `FreeToPlay` | FreeToPlay | modes | no | Switches this world to free-to-play. The spawn must be inside a free-to-play area. |
| `GridMaster` | GridMaster | modes | yes | Grid Master: its own character, the 7x7 task grid, tile and line rewards and the mode's rates. (members only) |
| `GroupIronman` | GroupIronman | modes | yes | Group Ironman's rules: The Node, the Group Ironman tab and group chat, storage unlocks, forming groups, Hardcore groups' shared lives, Unranked groups, what a leaver becomes, and new members' weekly wealth limits and item restrictions. |
| `HardcoreWorld` | HardcoreWorld | modes | yes | Hardcore Worlds: every login is the account's Hardcore character, which resets or transfers out when it dies. |
| `Ironman` | Ironman | modes | yes | Adds Ironman, Ultimate, Hardcore and Group Ironman accounts (Group, Hardcore Group and Unranked Group), chosen at the Ironman tutor, downgraded with Adam, or set by the ::ironman command. |
| `LeagueMode` | LeagueMode | modes | yes | Leagues characters, progression, tasks, relics, region unlocks, combat masteries, Demonic Pacts and rewards. (members only) |
| `PresetItems` | PresetItems | modes | yes | Keeps players' saved presets in their saves and preset copies out of the bank, whether or not PvP mode is on. |
| `PvpMode` | PvpMode | modes | yes | Adds the ::presets and ::kits commands, opens presets after a PvP death, and lets accounts that may use presets have their prayers without the unlock quests. |
| `AggieDyes` | AggieDyes | npcs | yes | Aggie in Draynor Village makes red, yellow and blue dyes from their ingredients and 5 coins, from Talk-to or her Dyes option. |
| `AggressionToggle` | AggressionToggle | npcs | yes | Adds the ::aggro command, an administrator cheat that keeps monsters aggressive after the ten-minute tolerance, usable by all if commands allow. |
| `AlecKincadeFreeWorld` | AlecKincadeFreeWorld | npcs | yes | On free worlds Alec Kincade recognises saved Dragon Slayer II progress and shows the membership prompt if a player tries to start the quest. |
| `AliLeafletDropper` | AliLeafletDropper | npcs | yes | Ali the Leaflet Dropper in Al Kharid hands out the Al kharid flyer (Take-flyer and his Talk-to), and the flyer can be read. |
| `Alpaca` | Alpaca | npcs | yes | Lets players shear Varlamore's alpacas for wool with shears, as captured: the sheared alpaca grows its wool back 50 ticks later. (members only) |
| `Amrod` | Amrod | npcs | yes | Amrod exchanges unnoted crystal seeds for crystal shards in Prifddinas. (members only) |
| `Apothecary` | Apothecary | npcs | yes | Gives the Varrock Apothecary's Potions interface: strength, energy and antipoison potions made from the player's own ingredients, feeding the Varrock diary. Half the time he gives a free potion to a player who asks. |
| `AraneiBuckets` | AraneiBuckets | npcs | yes | The Aranei bucket dealers on Vampyrium: free buckets with Take and Take-many after a first talk. (members only) |
| `AraneiGravestones` | AraneiGravestones | npcs | yes | The Aranei scout by Castle Drakan's portal on Vampyrium brings a player's gravestone to them, for a vial of blood, stymphike feathers or coins. (members only) |
| `AraneiRescue` | AraneiRescue | npcs | yes | The Aranei scout attacked by three Sanguidae in Sotfa Forest; saving him unlocks the scouts' trips across Vampyrium. (members only) |
| `Archpriest` | Archpriest | npcs | yes | The Archpriest of the Unicorn blesses a shown Ring of endurance. |
| `Asyff` | Asyff | npcs | yes | Adds Asyff, Pellem and Nia's Custom Fur Clothing: the Wiki's kebbit, camo, Larupia, Graahk and Kyatt sets, gloves and capes for their fur and coin fees. (members only) |
| `BanditCamp` | BanditCamp | npcs | yes | The Bandit Camp bandits: hostile before Desert Treasure I, grateful after it. (members only) |
| `BanditInsults` | BanditInsults | npcs | yes | Desert bandits attack and shout at players wearing Saradomin or Zamorak items, or attacking one of them. (members only) |
| `Baraek` | Baraek | npcs | yes | Makes Baraek in Varrock sell fur for 20 coins, or 18 as the fallback, taking the coins and giving the fur from his dialogue. |
| `BarbarianTraining` | BarbarianTraining | npcs | yes | Adds Otto's Barbarian Training lessons and progression for fishing, firemaking, Herblore and spear/hasta smithing, and his hastae service (Zamorakian spear/hasta conversion, broken dragon hasta repair). (members only) |
| `Bardur` | Bardur | npcs | yes | Trades a shark for Fremennik helms, blades and shields used on Bardur after The Fremennik Trials. (members only) |
| `Barlak` | Barlak | npcs | yes | Barlak in Dorgesh-Kaan buys long and curved bones for Construction XP, and giant snail and tortoise shells. (members only) |
| `Bartenders` | Bartenders | npcs | yes | Makes the Blue Moon Inn, Dancing Donkey, Sheared Ram and Dragon Inn bartenders take coins and hand over a beer or Greenman's ale, and the Dead Man's Chest bartender sell Grog and rum. |
| `BasiliskKnights` | BasiliskKnights | npcs | yes | Basilisk Knight combat: walks into melee range, then melee or magic beside the player; magic from where it can't step closer, at the player's attack speed (4 ticks at the fastest), with the captured cast. The Basilisk Sentinel also throws an orb that encases a player who stands still in stone. (members only) |
| `CabinBoy` | CabinBoy | npcs | yes | The cabin boy talks about the hypnotised girl once the player has an emerald lens. |
| `Caique` | Caique | npcs | yes | Lets players pet the sitting caiques of Kastori and the Tlati Rainforest, which peck back for 1 damage with the captured animations. (members only) |
| `CamdozaalGolems` | CamdozaalGolems | npcs | yes | Lets players Awaken golem rubble in the Ruins of Camdozaal into Flawed, Mind, Body or (members) Chaos golems, which disintegrate if left behind. |
| `CandleSeller` | CandleSeller | npcs | yes | The Candle seller by the Lumbridge Swamp Caves sells a lit candle for 1,000 coins through his Talk-to dialogue. (members only) |
| `CanifisCitizens` | CanifisCitizens | npcs | yes | Turns Canifis citizens into werewolves when a player attacks them without a Wolfbane, keeping their remaining health, and back into humans after five minutes. (members only) |
| `Catablepon` | Catablepon | npcs | yes | Catablepons cast their weakening glare (Weaken) on players until 8% + 3 of their Strength is drained. |
| `ChaosDruid` | ChaosDruid | npcs | yes | Chaos druids punch and cast their Bind-and-Confuse spell, holding the player for a tick and lowering their Attack, with the captured animations, projectile and sounds. (members only) |
| `CharosVillagers` | CharosVillagers | npcs | yes | Canifis villagers react to a player wearing a Ring of Charos(a). |
| `CivilianCats` | CivilianCats | npcs | yes | West Ardougne civilians buy adult, overgrown, wily, lazy and hell cats for 100 Death runes (200 after the Ardougne easy diary) when the cat is used on them; Talk-to offers the price. (members only) |
| `CustodianStalkers` | CustodianStalkers | npcs | yes | Custodian stalkers stomp spores at 20% health: a magic attack that hits for 5 and makes the player bleed. (members only) |
| `DampEggs` | DampEggs | npcs | yes | Offering a damp egg to Koanee and Lauretta at the Ruins of Unkah or to Marla at the Darkfrost camp. |
| `DarkmeyerFrank` | DarkmeyerFrank | npcs | yes | Lets players pet Frank, the bloodveld of Darkmeyer. (members only) |
| `DarkmeyerWerewolves` | DarkmeyerWerewolves | npcs | yes | Darkmeyer's werewolves: the meat-shop and Crypt talks, and Lord Myrmel's guard who sells garlic cocktails after The Blood Moon Rises. (members only) |
| `DemonicGorillas` | DemonicGorillas | npcs | yes | Adds the Crash Site Cavern's demonic and tortured gorillas: style changes after misses, protection prayers, boulders and anti-safespot rules. (members only) |
| `DialogueHandouts` | DialogueHandouts | npcs | yes | NPCs whose dialogue says they sell, give, take or heal (pubs, monks, traders, guides) actually do it. |
| `DorgeshKaanMarket` | DorgeshKaanMarket | npcs | yes | Dorgesh-Kaan market trading: councillor permission, Lurgon's price estimates, and the gourmets buying surface food. (members only) |
| `DormantNpcs` | DormantNpcs | npcs | yes | Makes disguised crabs, rock lobsters, wyrms and zygomites lie dormant as scenery, rising and sinking when a player steps near, attacks or picks them. (members only) |
| `DrJekyll` | DrJekyll | npcs | yes | Adds Dr Jekyll, the random-event NPC, with Talk-to and Dismiss options. (members only) |
| `Dragons` | Dragons | npcs | yes | Gives standard, brutal and metallic dragons their melee and dragonfire attacks, with long range for brutal and metallic ones, and adamant and rune dragons their ranged, magic and special attacks (poison bolts, sparks, Blood Forfeit, Life Leech). |
| `Drakes` | Drakes | npcs | yes | Drake combat: a ranged shot from range, a ranged shot or a 'ranged melee' swing beside the player (diagonals too), the shot blocked by Protect from Missiles and the swing by Protect from Melee, with the captured animations, projectile and sounds, and the volcanic breath after seven attacks. The Guardian Drake also has its stunning blow. (members only) |
| `Ducklings` | Ducklings | npcs | yes | Ducklings follow their mother, a female duck, around the pond. |
| `EarthenNagua` | EarthenNagua | npcs | yes | Earthen Nagua forms: reinforced once hurt, weakened by a crush special attack. (members only) |
| `ElderChaosDruid` | ElderChaosDruid | npcs | yes | Adds the Wilderness Elder Chaos druid, a magic attacker casting Wind Wave and Tele Block with captured animations and projectiles, that teleports fleeing players back beside it. (members only) |
| `EliteVoidKnight` | EliteVoidKnight | npcs | yes | Lets the Elite Void Knight upgrade a Void knight top or robe to the elite version for 200 Commendation points, after the Hard Western diary. (members only) |
| `Elsie` | Elsie | npcs | yes | Elsie takes a cup of tea and tells her story. |
| `ElunedEnchant` | ElunedEnchant | npcs | yes | Eluned's Enchant: recharges carried crystal teleport seeds into teleport crystals (3 charges, 5 after the hard Western Provinces Diary) for 750 coins falling to 150. (members only) |
| `Entrana` | Entrana | npcs | yes | Enforces Entrana's item restrictions on every way there and on arrival: the monks search for armour, weapons, jars and supplies, with the Wiki's exceptions. (members only) |
| `FactoryWorkers` | FactoryWorkers | npcs | yes | Gives each of the four Factory Workers at Keldagrim's blast furnace his own conversation. (members only) |
| `FeroxWeaponUpgraders` | FeroxWeaponUpgraders | npcs | yes | Andros Mai, Derse Venator and Phabelle Bile in the Ferox Enclave pub upgrade a revenant weapon with a Wilderness boss's drop for 500,000 coins. (members only) |
| `ForgottenFourRewards` | ForgottenFourRewards | npcs | yes | Saves each player's Forgotten Four reward state, using combat-achievement kill counts, for the ordered boss drop tables. (members only) |
| `Fortunato` | Fortunato | npcs | yes | Fortunato buys empty wine bottles back for 2 coins each. |
| `Freja` | Freja | npcs | yes | Freja reacts to being shown Imcandoria's Fall. |
| `GeDecanters` | GeDecanters | npcs | yes | Adds the Grand Exchange decanting service, which swaps potion doses between vials in a player's inventory for a fee. (members only) |
| `GelatinnothMother` | GelatinnothMother | npcs | yes | The Gelatinnoth Mother (Recipe for Disaster, Nightmare Zone): her 18-second colour cycle, damage only from the colour's weakness, and her paired ranged and magic attack. (members only) |
| `Gertrude` | Gertrude | npcs | yes | Lets players buy another kitten from Gertrude after her quest for 100 coins, of a random colour, or of their choice while wearing an activated Ring of Charos. (members only) |
| `GhostspeakTalks` | GhostspeakTalks | npcs | yes | Larran and Raulyn speak plainly to a player who understands ghosts (ghostspeak amulet or Morytania legs 2+). |
| `Goraks` | Goraks | npcs | yes | Gorak drops from the player's saved Gorak Plane kill and action hold; their melee ignores protection prayers and drains a random stat. (members only) |
| `GracesGracefulClothing` | GracesGracefulClothing | npcs | yes | Grace's Graceful Clothing on the cache's shop interface: graceful for marks of grace, and for coins once the whole outfit is in the collection log. (members only) |
| `Gryphons` | Gryphons | npcs | yes | Ordinary gryphons' knockback (and Troubled Tortugans' lair Gryphon's): every few attacks a player under 30 kg equipped is thrown up to 3 tiles and hurt; a heavier one leaves the gryphon stunned, and clicking it then shoves it back for an attack free of attack delay. The dire gryphon's needs 40 kg and throws whoever doesn't click it in time, and its melee is far worse without a tortugan shield. (members only) |
| `Hans` | Hans | npcs | yes | Lets Hans in Lumbridge tell players how long they have played, completing the Lumbridge diary task for it. |
| `HellRatBehemoths` | HellRatBehemoths | npcs | yes | The four hell-rat behemoths behind the curtains in Evil Dave's basement: a cat fights one, fed through the curtain, for four doses of its spice. (members only) |
| `Hofuthand` | Hofuthand | npcs | yes | Hofuthand at the Grand Exchange sets one amount of charges for every item the bank charges on withdrawal. |
| `HoopSnake` | HoopSnake | npcs | yes | Fossil Island's Hoop Snakes: stun one with a blunt attack, pick it up, then roll or release it. (members only) |
| `Horvik` | Horvik | npcs | yes | Horvik in Varrock takes an air rune and a pestle and mortar (Talk-to) for a corrupted platebody, from his transcript's claim. |
| `Hydras` | Hydras | npcs | yes | Karuulm Slayer Dungeon hydras: magic and ranged attacks that switch style every three attacks, and a poison spit every twelfth that leaves pools on three tiles, with the captured animations, projectiles and sounds. The superior colossal hydra throws lightning after every five attacks instead, which chases the player and paralyses them. (members only) |
| `Imps` | Imps | npcs | yes | Imps teleport away in a puff of smoke, when hit and every 30-120 seconds. |
| `IorwerthMossGiants` | IorwerthMossGiants | npcs | yes | The Iorwerth Dungeon moss giants use melee or magic in melee reach, and only walk in from further away. (members only) |
| `JonnyTheBeard` | JonnyTheBeard | npcs | yes | Jonny the Beard refuses Talk-to with a game message while Shield of Arrav varp 145 is 3. |
| `JossikPrayerbooks` | JossikPrayerbooks | npcs | yes | Jossik's prayerbook unlocks and reclaims after Horror from the Deep. (members only) |
| `Kamil` | Kamil | npcs | yes | Kamil (Desert Treasure I and Nightmare Zone) fights with a sword and an ice spell that freezes the player as he casts it and hits 5, stopping them moving, attacking, eating and teleporting; he teleports beside a player he can't hit. (members only) |
| `Karim` | Karim | npcs | yes | Karim sells a kebab for one coin through his Talk-to dialogue. |
| `Killerwatt` | Killerwatt | npcs | yes | Killerwatts grow into their armed form when clicked, chase on a melee first attack, and answer at range with magical ranged attacks; hits are re-rolled to the Wiki's boots maxima. (members only) |
| `LostProperty` | LostProperty | npcs | yes | Adds the Lost Property interface of Perdu and Chris, which sells back quest and diary rewards only to players who have unlocked them. |
| `LouieLegs` | LouieLegs | npcs | yes | Louie Legs in Al Kharid takes an acorn and bones (Talk-to) for corrupted platelegs and a corrupted plateskirt together, from his transcript's claim. |
| `LumbridgeGuide` | LumbridgeGuide | npcs | yes | Plays the Lumbridge Guide's live dialogue and answers its conditions: first or later greeting, owed experience, and the Amulet of the Eye recovery. |
| `Lutwidge` | Lutwidge | npcs | yes | Showing Lutwidge the moonfly scroll starts his talk about the poem. |
| `MagicalMelee` | MagicalMelee | npcs | yes | Banshees, icefiends, pyrefiends, pyrelords, bloodvelds and jellies, with their superiors, roll their melee against Magic defence; dust devils and choke devils against Ranged defence. |
| `MakeOverMage` | MakeOverMage | npcs | yes | Makeover Mage and the ::makeover command: change body kits and colours, pick pronouns, unlock Halloween skins and demonic red skin; new accounts see it at creation. |
| `Makeover` | Makeover | npcs | yes | Opens the clothes, hair and shoe makeover interface that providers use, with live previews and restore-on-cancel. |
| `MaligniusSummons` | MaligniusSummons | npcs | yes | Malignius Mortifer raises creatures and fungi by his wizards west of Port Sarim. |
| `MartinThwait` | MartinThwait | npcs | yes | Martin Thwait's Lost and Found needs 50 Thieving and 50 Agility, or 99 Thieving, on Talk-to and Trade. |
| `MistagOre` | MistagOre | npcs | yes | Mistag buys unnoted iron and silver ore at 80% of their value. (members only) |
| `Mogre` | Mogre | npcs | yes | Lets players throw fishing explosives at Ominous Fishing Spots at Mudskipper Point to lure out a Mogre that attacks them. (members only) |
| `MonkeySpeak` | MonkeySpeak | npcs | yes | Lets monkeys with an M'speak amulet section talk in words to a player wearing the amulet or past Monkey Madness II. |
| `MossGuardian` | MossGuardian | npcs | yes | The Moss Guardian's melee, and its second try against Magic defence when that misses, which protection prayers don't stop. (members only) |
| `NavigationTools` | NavigationTools | npcs | yes | The Observatory professor's chart and Murphy's sextant, handed over in their dialogue and replaced when lost. (members only) |
| `Nechryael` | Nechryael | npcs | yes | Lets nechryael and greater nechryael summon up to two death spawns that hit through protection prayers and leave after a minute, and the superior nechryarch three chaotic death spawns at once, one of each combat style. (members only) |
| `NoteExchange` | NoteExchange | npcs | yes | Banknote exchange merchants such as Phials: use a banknote on them to swap it for the real items for a fee per note. |
| `NothingInteresting` | NothingInteresting | npcs | yes | Some NPCs answer an item they have no use for on the game's chat channel instead of the engine's. |
| `NpcChatter` | NpcChatter | npcs | yes | NPCs say their ambient overhead lines (ducks, sheep, GE experts, town criers, Goblin Village soldiers) with live timing. |
| `NpcDialogues` | NpcDialogues | npcs | yes | Plays Talk-to dialogue transcripts for NPCs from the generated dialogue data, with hooks so quests can alter lines, choices and conditions. |
| `NpcDrops` | NpcDrops | npcs | yes | Rolls NPC drop tables from the Wiki-derived drop data, with subtables, tertiary drops and hand-edited overrides. |
| `NpcErrands` | NpcErrands | npcs | yes | Arnold's cabbage, Camarst's beer and Franklin's iron sheet sales. |
| `NpcRivalries` | NpcRivalries | npcs | yes | Makes opposing NPC factions, such as Shayzien soldiers against lizardmen and the God Wars armies, hunt and fight each other. (members only) |
| `NpcSpawns` | NpcSpawns | npcs | yes | Registers the NPC spawn list and the map editor's custom spawn patch as definition sources. |
| `OddOldMan` | OddOldMan | npcs | yes | The Odd Old Man exchanges giantsoul amulets for 30 noted big bones each. |
| `Odovacar` | Odovacar | npcs | yes | Odovacar, Tarn's Lair's travelling banker: 100 coins for the bank or the collection box. (members only) |
| `Osten` | Osten | npcs | yes | Lets Osten recolour graceful pieces to the Kourend house colours for 15 marks of grace each, after each house's quest, and revert them for free. (members only) |
| `Patchy` | Patchy | npcs | yes | Patchy's sewing interface on Mos Le'Harmless: Sew and Talk-to open it, Confirm sews the picked costume piece for 500 coins, and a sewn piece used on him is separated for 600. (members only) |
| `Pellem` | Pellem | npcs | yes | Lets Pellem make mixed-hide armour for the transcript's fur and coin costs. (members only) |
| `Pennant` | Pennant | npcs | yes | Pennant the seedsman trades crystal weapon, armour or tool seeds for crystal acorns. (members only) |
| `Peter` | Peter | npcs | yes | Peter at the Fossil Island Museum Camp turns rare or normal fossil drops off and on for the player, through his fossils talk and the Toggle Fossils option. (members only) |
| `Pets` | Pets | npcs | yes | Pet followers: summoning, dismissing, item-backed ownership, storage, Probita reclaim, Metamorphosis variants and pet-specific behaviour. |
| `PossessedChairs` | PossessedChairs | npcs | yes | Draynor Manor's possessed chairs follow a player who walks into their line of sight. |
| `QuickTalk` | QuickTalk | npcs | yes | Lets right-click options such as Leon's Ammo and Doug Deeping's Steal-from start that part of the character's own talk. (members only) |
| `Raetul` | Raetul | npcs | yes | Raetul scorns acne potions offered for his spots. |
| `RandomEvents` | RandomEvents | npcs | yes | Random events: Genie, Drill Demon, Mime, Maze, Pillory and others, plus the Lamp and Book of Knowledge; owner-only ::randevt tests them. |
| `RedberryAntelope` | RedberryAntelope | npcs | yes | Viero's redberry antelope request: Marla cooks it from raw sunlight antelope and redberries. (members only) |
| `Revenants` | Revenants | npcs | yes | Revenant combat, the shared revenant drop table, bracelet of ethereum, ancient artefact dismantling and cave-trader exchanges, amulet of avarice and Revenant maledictus. (members only) |
| `RickEscapeCrystals` | RickEscapeCrystals | npcs | yes | Rick in the Wizards' Tower sells escape crystals on members worlds through Talk-to and the unlocked Buy-crystals shortcut. The price is 10,000 coins. |
| `RisingSunInn` | RisingSunInn | npcs | yes | Lets players talk to Emily across the Rising Sun Inn bar. |
| `RogueTrader` | RogueTrader | npcs | yes | Ali Morrisane's Rogue Trader errands after The Feud (runes, blackjacks, clothes) that unlock his stock and cheaper magic carpets. (members only) |
| `RomilyWeaklax` | RomilyWeaklax | npcs | yes | Romily Weaklax's pie-baking errands in the Cooks' Guild. (members only) |
| `RuniteGolem` | RuniteGolem | npcs | yes | Runite Golems in the Resource Area: a killed golem leaves a runite rock mineable for a minute, then respawns after five minutes. (members only) |
| `Sawmill` | Sawmill | npcs | yes | Sawmill operators: Buy-plank turns logs and coins into planks, with the amount menu and the Wiki's refusal messages. |
| `ShadowSpiders` | ShadowSpiders | npcs | yes | Shadow spiders drain half the player's Prayer (rounded down, never the last point) with their first attack of a fight, halved by a spectral spirit shield. (members only) |
| `Shopkeepers` | Shopkeepers | npcs | yes | Opens shops from NPC Trade options using the shop data, with default and custom NPC-to-shop bindings. |
| `SilkMerchant` | SilkMerchant | npcs | yes | Silk merchant in Ardougne: haggling dialogue buys every un-noted silk in the inventory at the agreed price. (members only) |
| `SinisterStranger` | SinisterStranger | npcs | yes | The Sinister Stranger cannot stand the smell of garlic. |
| `SirRenitee` | SirRenitee | npcs | yes | Sir Renitee, Falador's herald: reports a player's family crest and repaints it for a fee. (members only) |
| `SirVyvin` | SirVyvin | npcs | yes | Sir Vyvin and White Knight ranks: counts kills towards the rank score and opens each rank's White Knight Armoury. (members only) |
| `Slagilith` | Slagilith | npcs | yes | The Slagilith (One Small Favour and the Nightmare Zone) takes a third of the damage of a player's hits and recoil unless the player wields a pickaxe. (members only) |
| `SpiritAngler` | SpiritAngler | npcs | yes | The Spirit Anglers politely refuse damp eggs. |
| `StrangePlant` | StrangePlant | npcs | yes | Handles the Strange plant random event, with Pick and Dismiss options. (members only) |
| `StrayDogs` | StrayDogs | npcs | yes | Petting, shooing and feeding for stray dogs and Varlamore's Molossus, Xolo, Chiribaya and Techichi, with Wiki transcripts and captured animations. |
| `SulphurNagua` | SulphurNagua | npcs | yes | Sulphur Nagua melee: each attack lands as two hitsplats on the same tick that share one damage roll; every sixth attack raises its weapon to drain 5 prayer from a player still beside it 3 ticks later. (members only) |
| `SuperiorSlayerMonsters` | SuperiorSlayerMonsters | npcs | yes | The marble gargoyle's melee, ranged and stone ball, the greater abyssal demon's four teleports and the night beast's magic and three-volley special. (members only) |
| `Suqah` | Suqah | npcs | yes | The shield-bearing Suqah of Lunar Isle casts an ice barrage in one attack of eight: 10 damage and an 8-tick freeze. (members only) |
| `Taiman` | Taiman | npcs | yes | Taiman politely refuses damp eggs. |
| `Tanning` | Tanning | npcs | yes | Opens the tanning interface from Ellis, Tanner, Sbott, Chouani, Eodan and the Leatherworker, with per-tanner price overrides. |
| `TarMonster` | TarMonster | npcs | yes | Fossil Island's Tar Monsters: come out of their Tar Bubbles when a player steps near, throw tar, and go back under. (members only) |
| `Tarik` | Tarik | npcs | yes | Tarik argues about shares when shown the Pharaoh's sceptre. |
| `Taxidermist` | Taxidermist | npcs | yes | The Canifis Taxidermist stuffs monster heads and big fish for the coins her transcript names, and stuffed trophies can be unstuffed from the inventory. (members only) |
| `TheGuns` | TheGuns | npcs | yes | 'The Guns' counts his lifts aloud by the Tower of Life. (members only) |
| `Timallus` | Timallus | npcs | yes | Timallus reacts to offered eggs and salmon. |
| `TindelMarchant` | TindelMarchant | npcs | yes | Tindel Marchant in Port Khazard identifies rusted swords and scimitars for a fee, giving a random sword or scimitar and Ardougne Diary credit. (members only) |
| `TrainingSkeleton` | TrainingSkeleton | npcs | yes | Respawns the Edgeville training skeleton at its post as soon as it dies, rather than after the normal delay. |
| `Tramp` | Tramp | npcs | yes | The Varrock Tramp shouts about the last player who turned him down, and names them to the next. |
| `Tutors` | Tutors | npcs | yes | Lumbridge combat and skill tutors: hands out training weapons, runes, tools and other starter gear, with a shared 30-minute claim for ranged and magic. |
| `Tyss` | Tyss | npcs | yes | Tyss at the Dark Altar toggles the Arceuus spellbook from his Spellbook option and two dialogue choices. (members only) |
| `Ulizius` | Ulizius | npcs | yes | Ulizius at the Mort Myre Swamp gate: refuses passage before Nature Spirit, lets a questing player through, and waves them through after it. (members only) |
| `UndeadCow` | UndeadCow | npcs | yes | Undead cows refuse to be milked, udders having fallen off. |
| `UndeadDruids` | UndeadDruids | npcs | yes | Undead Druids use melee at melee range and magic from range, matching the Wiki and RSProx 2966. (members only) |
| `VampyreJuveniles` | VampyreJuveniles | npcs | yes | Lets the Retainer special attack hold vampyre juveniles and juvinates for 50 ticks, turns the roaming ones into mist that escapes at a quarter of their hitpoints or less and lets Guthix balance kill, cure or anger a held one. (members only) |
| `Veos` | Veos | npcs | yes | Veos tells his wolf story when shown wolf bones. |
| `Vigr` | Vigr | npcs | yes | Vigr stops players using his furnace, fireplace and sink. |
| `VikingShouters` | VikingShouters | npcs | yes | The Jatizso and Neitiznot watchtower guards chant their islands' names, and Watch-shouting shows their recorded insult round with its camera. (members only) |
| `VyrewatchSentinels` | VyrewatchSentinels | npcs | yes | Darkmeyer's Vyrewatch Sentinels leave players in vyre noble clothing alone, and everyone after The Blood Moon Rises unless they carry a garlic cocktail. |
| `Wesley` | Wesley | npcs | yes | Wesley in Nardah crushes pestle-and-mortar items, noted or not, for 50 coins each: the Crush 1/X/all menu and the recorded crush box. (members only) |
| `WiseOldMan` | WiseOldMan | npcs | yes | The Wise Old Man's item tasks (members), world conditions and Recycling Centre cleanup. |
| `WizardJalarast` | WizardJalarast | npcs | yes | Wizard Jalarast at the Wizards' Tower makes splitbark armour: Trade opens the purchase menu, and each piece takes its bark, fine cloth and coins. (members only) |
| `Wyrms` | Wyrms | npcs | yes | Wyrm and wyrmling combat: melee when the target is adjacent, magic from range, with separate max hits per style. (members only) |
| `Wyson` | Wyson | npcs | yes | Wyson the gardener sells woad leaves through his dialogue (15 coins for one leaf, 20 coins for two) and trades mole claws and skins for bird nests, with nest boxes when they do not fit. |
| `Zahur` | Zahur | npcs | yes | Zahur in Nardah makes unfinished potions from clean herbs and vials of water or blood for 200 coins each, after the hard Desert Diary or with a Herblore cape. (members only) |
| `Zogres` | Zogres | npcs | yes | Zogres, skogres and Slash Bash take a quarter of most damage, half from Crumble Undead and full from brutal arrows, and their attacks can disease. (members only) |
| `ZombiePirates` | ZombiePirates | npcs | yes | Registers Chaos Temple pirate/druid hostility and selects the Medium Wilderness Diary pirate drop table. An Ironman other players helped keeps their share of a pirate's loot. (members only) |
| `Zygomites` | Zygomites | npcs | yes | Zygomite combat: a magic-based blow or a puff of spores beside the player, spores from up to five tiles away, each with its own max hit. (members only) |
| `AlKharidGate` | AlKharidGate | objects | yes | Al Kharid toll gate: Border Guard dialogue and a 10 coin toll before Prince Ali Rescue, free passage after it. |
| `AldarinCauldron` | AldarinCauldron | objects | yes | Answers Drink-from on the Aldarin cauldron with the player's recorded line. (members only) |
| `Altars` | Altars | objects | yes | Altar actions: pray to restore Prayer points, switch spellbooks at Ancient, Lunar and Dark altars, the Chaos, Nature, Guthix and Occult altars, and the Darkmeyer statue's blood sacrifice, which its copy in the Old School Museum doesn't take. |
| `BananaTree` | BananaTree | objects | yes | Wild banana trees on Musa Point and Ape Atoll: Pick takes a banana and empties the tree stage by stage, regrowing after five minutes. |
| `BankBooths` | BankBooths | objects | yes | Opens the bank from bank booths, bank chests and Banker NPCs, and handles the bank tab and settings buttons. |
| `BankDepositBooth` | BankDepositBooth | objects | yes | Opens the bank deposit box from the Deposit option of a deposit box, Zul-Andra's chest and the Trahaearn mine's cart, and handles its deposit buttons and items used on it. |
| `BeautifulScenery` | BeautifulScenery | objects | yes | Lets players admire the Auburn Valley's beautiful scenery (sitting down to it). (members only) |
| `BerryBushes` | BerryBushes | objects | yes | Wild redberry and cadava bushes near Varrock: Pick-from takes a berry, and a bush is full again two minutes after its last pick. The caerula bushes by the Twilight Temple never run out. |
| `BirdBath` | BirdBath | objects | yes | Lets players drink from Civitas illa Fortis' bird baths, with the transcript's four random outcomes. (members only) |
| `Chests` | Chests | objects | yes | Generic household chests: Open and Shut play the captured animation and sound and swap the loc a tick later; searching an open one finds nothing. |
| `DairyBuffalo` | DairyBuffalo | objects | yes | Lets players milk Varlamore's Dairy Buffalo into an empty bucket, as captured. (members only) |
| `DairyCow` | DairyCow | objects | yes | Dairy cows: Milk fills an empty bucket, and Steal-cowbell is a 15 Thieving action unlocked once Cold War is started. |
| `Doors` | Doors | objects | yes | Opens and closes doors, gates and double doors, swapping between closed and open locs, with route handling and reapplied state on region load. |
| `FarmingShed` | FarmingShed | objects | yes | Borrow a rake and spade from the Lumbridge Swamp shed. |
| `GreenFlame` | GreenFlame | objects | yes | The green campfire near the Salvager Overlook can be inspected. (members only) |
| `HatStand` | HatStand | objects | yes | Hat stands: a hat used on one falls off onto the floor; other items cannot be put on it. |
| `KeyChests` | KeyChests | objects | yes | Key-opened chests: Taverley crystal chest, Yanille Agility Dungeon's sinister chest, Mount Karuulm brimstone chest, Larran's Wilderness chests, Prifddinas' Elven chest, Forthos' Grubby Chest, the Zombie Pirate's Locker, the Ruins of Tapoyauik moon key chest, the H.A.M. storerooms' small chests and the Hunter Guild's Guildmaster's chest, plus crystal and moon key crafting and the moon key's loop half from gathering in Varlamore. (members only) |
| `Ladders` | Ladders | objects | yes | Climbing for ladders, staircases, trapdoors, ropes and similar scenery, moving the player a level up or down: ladders with the climb animation, staircases walked with none. |
| `LeafyPalmTree` | LeafyPalmTree | objects | yes | Lets players shake Kharazi Jungle's Leafy Palm Trees for a palm leaf on the ground, with a 35-second cooldown per tree. (members only) |
| `Levers` | Levers | objects | yes | The Wilderness teleport levers (Edgeville, East Ardougne, the Deserted Keep and Mage Arena bank), with the Wilderness warning and a shared lever teleport event that can also pull another plugin's lever. |
| `LockedDoors` | LockedDoors | objects | yes | Doors that never open (the Port Sarim jail cells, Neitiznot's houses, a Civitas illa Fortis door, Marim's bamboo doors and trapdoors, Sophanem's boarded-up gate, the occupied outhouses) answer Open with their locked line. |
| `MessageScrolls` | MessageScrolls | objects | yes | Reading the Falador bank notice boards (from a few tiles away), Varrock's Combat Scroll and the Stronghold of Security's Notice, which open a message scroll with their recorded lines. |
| `Pickable` | Pickable | objects | yes | Picking wheat, potatoes, onions, cabbages, sweetcorn, flax and nettles from the fields, with respawn timers, nettle stings and rare crop seeds on members worlds. |
| `PineapplePlant` | PineapplePlant | objects | yes | Lets players pick Karamja's wild pineapple plants, a stage at a time, as captured, and Ape Atoll's, which hold one pineapple. A plant is full again five minutes after its last pick. (members only) |
| `PollBooths` | PollBooths | objects | yes | Using a poll booth, or a poll button on the account tab, opens the poll window on an empty Poll History, as this server has no polls. |
| `RejuvenationPool` | RejuvenationPool | objects | yes | The player-owned house restoration, revitalisation, rejuvenation, fancy and ornate pools (and their frozen and fiery variants), which restore stats when drunk from. |
| `RottenTomatoCrate` | RottenTomatoCrate | objects | yes | Opens Pelters' Veg Stall, the rotten tomato shop, from the crates by the pillories in Varrock, Seers' Village, Yanille and Hosidius. (members only) |
| `SandPiles` | SandPiles | objects | yes | Look on a sand pile says whether it is large, medium or small; an empty bucket or sack is filled from it, which shrinks it for 30 seconds. |
| `ScenerySearch` | ScenerySearch | objects | yes | Searching haystacks and hay bales, which can hide a needle or prick you, plain crates, boxes, sacks, apple baskets, bookcases and book shelves, which hold nothing, crates that hold something (Armadyl's Eyrie, Land's End, Ape Atoll and others), Wydin's potato, cabbage and raw chicken crates in Port Sarim, which give one at a time, chicken coops, which give an egg on every search, and the Icyene Graveyard's mud mound, dug with a spade. |
| `SceneryTake` | SceneryTake | objects | yes | Taking small fishing nets and Molch Island's king worm, which stay for the next taker, the spade in Rimmington mine and its other places, which comes back 77 ticks after it is taken, and what barrels, nets, logs and a sack hold: the Lady Zay's apples and tar, Piscatoris's seaweed, Cam Torum's pickaxes, the bronze axe on logs and the knife by the Mage Arena. |
| `Signposts` | Signposts | objects | yes | Reading the guide signposts near Lumbridge, Draynor and Falador, opening the compass interface and moving the camera as the client expects. |
| `StreakInfo` | StreakInfo | objects | yes | Reading Edgeville's Streak info noticeboard opens the Target World streaks board, with no hunter or rogue streak as there are no Target Worlds. |
| `SwampBubbles` | SwampBubbles | objects | yes | Lets players Suck on swamp bubbles to fill their ogre bellows with swamp gas, as in Big Chompy Bird Hunting. (members only) |
| `Wardrobes` | Wardrobes | objects | yes | Wardrobe Open/Close swaps the cache's open leaves, with the 1/21 skeleton and its Search lines. |
| `WildernessDitch` | WildernessDitch | objects | yes | Crossing the Wilderness Ditch with the jump animation and sound, landing three tiles on, in and out of the Wilderness. |
| `Windmill` | Windmill | objects | yes | Windmill milling: fill the hopper with grain, operate the controls and empty the flour bin into a pot, as in Cook's Assistant. |
| `ZanarisMarket` | ZanarisMarket | objects | yes | Charges the Gatekeeper's diamond toll when entering the Zanaris market. (members only) |
| `Autosave` | Autosave | persistence | yes | Saves every online player every few minutes, spreading the saves over ticks so a mass login does not stall the server. |
| `IndexedDbPlayerPersistence` | IndexedDbPlayerPersistence | persistence | yes | Stores player saves and hashed passwords in the browser's IndexedDB when the server runs inside a browser host. Does nothing elsewhere. |
| `JsonPlayerPersistence` | JsonPlayerPersistence | persistence | yes | Saves each character as a JSON file under data/saves/characters. Skipped when the server runs inside a browser host. |
| `SaveEvents` | SaveEvents | persistence | yes | Requests an immediate player save after important events: quest completions, reward-shop purchases, valuable discards and valuable drops. |
| `SqlitePlayerPersistence` | SqlitePlayerPersistence | persistence | yes | Saves players to a SQLite database (data/saves/players.sqlite) and can import older JSON character saves. |
| `PlayerSdk` | PlayerSdk | player-sdk | yes | The player SDK: client-view state reads, client-message clicks and whole actions for one player, used by the agent MCP, bot scripts and AI bots. |
| `QuestHelper` | OfflineQuestHelper | quests | yes | Runs the offline Quest Helper, answering the client's quest-helper plugin messages from the player's varps and the cache. |
| `QuestCape` | QuestCape | quests | yes | Sells the Quest point cape and hood for 99,000 coins from the Wise Old Man once the player has finished every quest that counts. (members only) |
| `QuestCommand` | QuestCommand | quests | yes | Adds the admin ::quest command to show, set, complete or reset a player's quest stage, for testing quest-gated content. |
| `Quests` | Quests | quests | yes | Registers every implemented quest from the quests folder, members and free-to-play, plus their shared widgets and ground items. |
| `Agility` | Agility | skills | yes | The Agility skill: rooftop and other obstacle courses, lap counting, marks of grace and Grace's lap counts and lap-counter toggle. (members only) |
| `AgilityDispenser` | AgilityDispenser | skills | yes | The Wilderness Agility Course dispenser: lap tickets, the 150,000 coin fee and reward streak, and tag, pay and redeem for loot or XP. (members only) |
| `BarbarianPyres` | BarbarianPyres | skills | yes | Barbarian funeral pyres by Otto's Grotto: carve a pyre ship, load bones, light it, with the elite clue and ferocious barbarian spirit. (members only) |
| `BoltEnchanting` | BoltEnchanting | skills | yes | The Enchant Crossbow Bolt spell, which enchants gem bolts ten at a time from the spellbook. (members only) |
| `BoneAltars` | BoneAltars | skills | yes | Offering bones on altars, including the Chaos Temple altar's boosted Prayer XP and house altars, repeating while bones last. (members only) |
| `Brewing` | Brewing | skills | yes | Brewing ales and cider at the four breweries: vats, valves, barrels, apple presses, the tutors' ale yeast and calquat kegs. (members only) |
| `Construction` | Construction | skills | yes | Construction: player-owned houses, rooms, furniture and the house's facilities. (members only) |
| `Cooking` | Cooking | skills | yes | Cooking on fires, ranges and ovens, plus doughs, pies, pizzas, wine, nettle tea, sacred and infernal eels, leaping fish, fish offcuts, crab meat, gnome cooking and dairy churns. |
| `Crafting` | Crafting | skills | yes | Crafting: leather, the pheasant costume, gems, jewellery, glassblowing, pottery, spinning, weaving, battlestaves, snelms, crab armour and other assembled items, limestone bricks and light orbs. |
| `CraftingSpells` | CraftingSpells | skills | yes | Spells that make crafting materials: Lunar Spin Flax, Tan Leather and Superglass Make, and Charge Orb on the obelisks. (members only) |
| `Ectofuntus` | Ectofuntus | skills | yes | The Ectofuntus in Port Phasmatys: slime, bonemeal (grinding and emptying the pots), worship, ghost disciple tokens, the ectophial teleport and bonecrusher. (members only) |
| `EnchantJewellery` | EnchantJewellery | skills | yes | The Lvl-1 to Lvl-7 Enchant spells, which enchant rings, necklaces, bracelets and amulets from the inventory. |
| `Farming` | Farming | skills | yes | Farming: patches, crop growth, tools and storage, Tithe Farm, the Farming Guild and Hespori. (members only) |
| `Firemaking` | Firemaking | skills | yes | Firemaking: lighting logs in the inventory or on the ground, Forester campfire tending and resting, and dynamite, plain and poisoned. |
| `Fishing` | Fishing | skills | yes | Fishing at all spot types: nets, cages, harpoons, rods and karambwan vessels, with tool animations, rolls, catches and the fish-caught tracker. |
| `Fletching` | Fletching | skills | yes | Fletching: every Wiki recipe for bows, arrows, bolts and more, with menus and animations, plus an arrow shaft event for other content. (members only) |
| `Herblore` | Herblore | skills | yes | Herblore: cleaning grimy herbs, mixing potions, grinding secondaries with a pestle and mortar, and Guthix balance. (members only) |
| `Hunter` | Hunter | skills | yes | Hunter: traps, birdhouses, crabs, drift nets, implings, rumours, tracking, aerial fishing, herbiboar and goats. (members only) |
| `LeechfinFishing` | LeechfinFishing | skills | yes | Cutting leechfin for Cooking XP and blood sacs, and squeezing 50 blood sacs into a vial of blood. (members only) |
| `Mining` | Mining | skills | yes | Mining: rocks and ores with pickaxes, respawn timers and depleted rocks, plus events other content uses for pickaxe and ore checks. |
| `Prayer` | Prayer | skills | yes | Burying bones and scattering demonic ashes for Prayer XP, with events other plugins use to bury, offer or restore prayer. |
| `PrayerUnlocks` | PrayerUnlocks | skills | yes | Gates prayers that need more than a level: Chivalry and Piety via King's Ransom, and Rigour, Augury and Preserve via scrolls; Deadeye and Mystic Vigour scrolls upgrade Eagle Eye and Mystic Might. (members only) |
| `RalosRise` | RalosRise | skills | yes | Prayer training at Ralos' Rise: blessing bones and wine at the altar, breaking blessed bones into shards, the libation bowl and making sunfire wine. (members only) |
| `Reanimation` | Reanimation | skills | yes | Raises the creature of an Arceuus ensouled-head spell, and gives its caster Prayer XP for killing it. (members only) |
| `Runecrafting` | Runecrafting | skills | yes | Runecrafting: entering altars with talismans or tiaras, crafting runes (combination, aether and sunfire runes too), binding tiaras, the Blood, Soul and Dark Altars, dark essence fragments, swampbark and bloodbark infusion, and exit portals. |
| `Sailing` | Sailing | skills | yes | Sailing boats, travel, shipyards, crews, port tasks, sea charting, deep sea trawling and combat. (members only) |
| `ShootingStars` | ShootingStars | skills | yes | Crashed stars land around the world on a timer; players mine them layer by layer for stardust and trade it with Dusuri, with an optional landing announcement. |
| `Slayer` | Slayer | skills | yes | Slayer: tasks, masters, points and rewards, the Slayer Kill Log, co-op partners, superiors, finishers, wall beasts' grab, warped terrorbirds and the crystal chime, and the slaughter and expeditious bracelets, built on the cache's Slayer tables. (members only) |
| `Smithing` | Smithing | skills | yes | Smelting at furnaces and smithing at anvils, plus cannonballs, Sailing's anvil work and the dragon forge, godswords, dragon and visage shields, the aquanite hopper, barbarian spears, Varrock armour and Superheat Item. |
| `Thieving` | Thieving | skills | yes | Thieving: pickpocketing NPCs (with the Civitas urchins' distractions of the Wealthy citizens), opening coin pouches, stealing from stalls (with Port Roberts' market guards and its jail), blackjacking, the ham trapdoor, the H.A.M. Hideout's concussions and jail door, the Ardougne castle doors, Dorgesh-Kaan's rich and average chests and wire machine, the Isle of Souls Dungeon chest, the Aldarin villa chests, the Sailing pirate chests, the Lizardman Temple chests, Jiggig's Ogre coffins, the lock-pick doors of the magic axe hut, Pirates' Hideout, East Ardougne and the Chaos Druid Tower, the Ardougne Sewers gate, the Crumbling Tower's Dark Chest, the trapped chests (10 coins, nature rune, 50 coins and the Chaos Druid Tower dungeon's blood runes) and Civitas illa Fortis's house robbery (stealing valuables). (members only) |
| `Woodcutting` | Woodcutting | skills | yes | Woodcutting: chopping trees with the Forestry despawn timer, stump respawns, the logs-chopped tracker, bird's nest and ring drops, Varlamore's ent seeds, and Vampyrium's bloodwood trees. |
| `AdminPanel` | AdminPanel | tools | yes | Native ::admin panel for Admin, Owner and Developer accounts: players, direct teleports, pictured items and NPCs, live player editing and cheats. |
| `Authoring.CacheEditor` | CacheEditorAuthoring | tools | yes | Opens a loopback-only writable service for the cache editor that saves overlay rows and uploads, imports the Blender add-ons' exports and extracts cache models, animations and graphics, only when explicitly enabled for local development. |
| `Catalog.CacheEditor` | CacheEditorCatalog | tools | yes | Serves read-only cache data to the cache editor page and applies its saved overlay rows at startup so authored changes are live on the next boot. |
| `Replays` | Replays | tools | yes | Records what players see, to watch again in the game client: ::record and ::replays for every player, and the recorder behind the agent MCP's replay tools. |
| `WorldAdmin` | WorldAdmin | tools | yes | Local web page for editing world.json settings and plugin switches. |
| `BeginnerTreasureTrails` | BeginnerTreasureTrails | treasuretrails | yes | Beginner clue scroll trails: the clue runtime, rewards, collection log count and the minor and major scroll case capacity. |
| `CasketRewardScreen` | CasketRewardScreen | treasuretrails | yes | Shows the reward screen when opening elite and master clue caskets, then delivers the items to the inventory or ground when it closes, even across logout. |
| `ClueCapacity` | ClueCapacity | treasuretrails | yes | Limits how many clue scrolls, caskets and vessels a player may hold across all six tiers, including case and Mimic bonuses, opens nests, bottles and geodes, and keeps dropped clues on the floor for an hour while they are juggled. |
| `RewardCaskets` | RewardCaskets | treasuretrails | yes | Rolls the reward items for a treasure trail casket by tier when the trails plugin asks, applying the player's unique-roll multiplier. (members only) |
| `TreasureTrails` | TreasureTrails | treasuretrails | yes | Clue scroll treasure trails: clue steps, caskets, STASH units, puzzle boxes, skill and light clues, Falo, hot-cold devices and Watson. (members only) |
| `AldarinNest` | AldarinNest | world | yes | The nice nest on top of the Aldarin windmill: leave one item in it, and some are swapped on logout. (members only) |
| `AllTrickNoTreats` | AllTrickNoTreats | world | yes | The 2026 Halloween event, All Trick, No Treats: ridding Rimmington of trick-or-treaters for Angel and Henja, running only in its calendar window. |
| `ArceuusLibrary` | ArceuusLibrary | world | yes | Arceuus Library: customers Sam, Professor Gracklebone and Villia request books, shelves are searched for the rotating layout, and the book is handed in. (members only) |
| `AttackDummies` | AttackDummies | world | yes | Lets players Attack training dummies: plays the hit and defend animations and gives Attack XP up to level 7, or for the first six hits at the Combat Training Camp, with a message on ranged attacks. |
| `BalloonTransport` | BalloonTransport | world | yes | Balloon transport after Enlightened Journey: Auguste's balloon map, trips between Entrana, Taverley, Varrock, Castle Wars and others, and shared log storage. (members only) |
| `BarnabyFerry` | BarnabyFerry | world | yes | Captain Barnaby's ferry from the Ardougne, Brimhaven and Rimmington docks, with his dialogue and a fade between ports. (members only) |
| `Bellshroom` | Bellshroom | world | yes | Fossil Island's Tar Swamp Bellshroom: Investigate, and breadcrumbs used on it swallow the player into Charles Charlington's clearing, where searching Charles gives the Archaeologist's diary. (members only) |
| `BirthdayAnniversary` | BirthdayAnniversaryEvents | world | yes | The 25th Anniversary '25 Years, 25 Mementos' event and the 13th birthday event, running in their calendar windows or forced with ::forceevent. |
| `Canoes` | Canoes | world | yes | Canoe travel: shape a canoe at a canoe station and paddle it to the other stations, from Lumbridge up to the Wilderness. |
| `ChangeOfClaus` | ChangeOfClaus | world | yes | The 2026 Christmas event, A Change of Claus: decorating Varrock with Anti-Santa, the children's presents and the minions' invasion, running only in its calendar window. |
| `CharterShips` | CharterShips | world | yes | Charter ship crew: pay a fare to sail between ports on the map, or trade with them, with Ring of Charos discounts and Sailing ports. (members only) |
| `ChristmasDinner` | ChristmasDinner | world | yes | The Christmas 2025 Dinner event: scene, NPC dialogue, serving platters, escort and completion cutscene and rewards, running only in its calendar window. |
| `ClientContent` | ClientContent | world | yes | Sends the client what installed plugins add to it: skills, quests, orbs and more. |
| `CommemorativePlaques` | CommemorativePlaques | world | yes | Reading the Clan Cup Trophy on the Giants' Plateau or the Crack the Clue III noticeboard in Falador opens the cba_plaque winners list with live's text. |
| `ContentServices` | ContentServices | world | yes | Exposes selected gameplay operations to installed plugins. |
| `CrossFloor` | CrossFloor | world | no | See nearby players, NPCs, ground items and temporary objects on lower floors. |
| `CustomAnimations` | CustomAnimations | world | yes | Loads the cache editor's animation and graphic assets as custom animations and graphics, and sends them to players at login. |
| `CustomSprites` | CustomSprites | world | yes | Serves the world's own sprites (data/sprites) to the browser client over the content API. |
| `Darkness` | Darkness | world | yes | Makes Lumbridge Swamp Caves, the Mole Hole, Mos Le'Harmless Cave, the Dorgesh-Kaan South Dungeon, the genie's cavern near Nardah, the Sophanem Dungeon and the Lost Tribe tunnel and mine dark: the screen darkens by how bright your light sources are, and without a lit one the minimap goes, you are warned, then bitten by insects every tick, and cannot attack; your last light cannot be dropped there. |
| `DateMinutes` | DateMinutes | world | yes | Sends the client the current minute since 1970 on login and each new minute, so home and minigame teleport cooldown timers can display. |
| `DefinitionArchives` | DefinitionArchives | world | yes | Installs bundled item, NPC and object definition changes at runtime, sends them (and the additions every world has on top of the cache) to every client on login and when they change, and serves them at /api/definition-archives for the RuneLite gateway. |
| `DesertTreasureScoreboards` | DesertTreasureScoreboards | world | yes | Unlocks the Desert Treasure II post-quest scoreboards for players who completed the quest, setting the shared scoreboard varbit on login and completion. (members only) |
| `DistantWorld` | DistantWorld | world | yes | Public static spawn previews for the optional Distant World client plugin. Never widens NPC synchronization or simulation. |
| `DorgeshKaanTrain` | DorgeshKaanTrain | world | yes | The Dorgesh-Kaan - Keldagrim train: after Another Slice of H.A.M., stepping into either station's train takes the player to the other city. (members only) |
| `EagleTransport` | EagleTransport | world | yes | Eagle transport after Eagles' Peak: flights between the Eagles' Peak eyrie and the desert, jungle and polar eyries, and the routes in on foot. (members only) |
| `EasterEvents` | EasterEvents | world | yes | The 2026 Easter event 'The brave chocolate egg': hunt Archibald around Varrock using the scribbled notes and egg box, within its calendar window. |
| `EditModeApi` | EditModeApi | world | yes | Serves public loaded-map travel lookups and development-only map editor world data over the content API. |
| `EtceteriaQueensLand` | EtceteriaQueensLand | world | yes | Etceteria's farm patches and its teak and mahogany trees stay closed until Royal Trouble is complete. (members only) |
| `EventScheduler` | EventScheduler | world | yes | Opens and closes seasonal event windows from the events calendar, handles event reward claims, and adds the owner-only ::forceevent command. |
| `EventsRewardShop` | EventsRewardShop | world | yes | Nevet's Events Reward Shop at the Grand Exchange: Grid Master cosmetics for the Grid Points the account's Grid Master character earned. |
| `FairyRings` | FairyRings | world | yes | Fairy rings: the three-dial interface for all 64 codes, travel log with favourites, last-destination, quest-gated rings and the Zanaris exit rings. (members only) |
| `Ferries` | Ferries | world | yes | NPC ferries without another home: Entrana monks, Void Knight squires, Veos, Rellekka boats, Captain Bentley, Jeb, Achilka's riverboat, Andras's Slepe boat, Kathy Corkat's Piscatoris boat, Sandicrahb's Crabclaw Isle boat, the Morytania boats after Sins of the Father and others. (members only) |
| `FireOfEternalLight` | FireOfEternalLight | world | yes | Lets players build the Fires of Eternal Light, Nourishment, Dehumidification and Unseasonal Warmth in the Old fire pits. (members only) |
| `FishingCrane` | FishingCrane | world | yes | Repair broken fishing cranes in Port Piscarilius with a hammer, planks and nails (30 Crafting and Construction); one success also repairs for helpers nearby. (members only) |
| `FreeMovement` | Free movement | world | yes | Continuous free movement: moves players by client input at walk and run speed with server-checked timing, and sends fine positions to observers. |
| `GameUpdate` | GameUpdate | world | yes | Adds the owner-only ::gameUpdate command to schedule a server shutdown, pushing a live countdown to every player until it restarts. |
| `GnomeGliders` | GnomeGliders | world | yes | Gnome glider pilots: the glider map, flights between destinations with the fade and last-destination option, needing The Grand Tree. (members only) |
| `Gravestones` | Gravestones | world | yes | A PvM death leaves a gravestone only you can see for 15 minutes, then items go to Death's Office. Can be turned off for the older drop behaviour. |
| `GroundItemsEditor` | GroundItemsEditor | world | yes | Loads ground item placements saved by the map editor. |
| `HalloweenEvents` | HalloweenEvents | world | yes | The 2025 Halloween Spook-a-thon Decoration Contest, with its dialogue and spooky chair items, running only in its calendar window. |
| `HolidayRewards` | HolidayRewards | world | yes | Diango's Holiday-items interface to reclaim lost holiday items, tracking which rare holiday items and alternate styles a player has unlocked, his Redeem-code prompt and banana hat, and Gilbert's rainbow items. |
| `IntelligenceGathering` | IntelligenceGathering | world | yes | Intelligence Gathering: the information board, Captain Ginea's hand-in and the timed gang meetings with a boss and gangsters. (members only) |
| `KeldagrimMinecarts` | KeldagrimMinecarts | world | yes | Keldagrim minecarts: conductors sell tickets, with rides between Keldagrim, Ice Mountain, White Wolf Mountain and the Grand Exchange. (members only) |
| `LadyOfTheWaves` | LadyOfTheWaves | world | yes | Captain Shanks on the Lady of the Waves sells a ship ticket after Shilo Village and sails you to Port Khazard or Port Sarim. (members only) |
| `LakeMolchBoaty` | LakeMolchBoaty | world | yes | Lake Molch's Boaty: Board rows between Molch, Battlefront, Shayzien and Molch Island. (members only) |
| `LocTeleports` | LocTeleports | world | yes | Handles ladders, stairs, caves and holes with no other handler from captured data, plus opening and closing trapdoors and household drawers, with level, item and quest gates. |
| `LovakengjMinecarts` | LovakengjMinecarts | world | yes | Lovakengj minecart network: twelve stations across Great Kourend and the Kebos Lowlands, 20 coins a ride until The Forsaken Tower makes them free. (members only) |
| `MagicCarpets` | MagicCarpets | world | yes | Rug Merchants fly riders by magic carpet between Shantay Pass, Pollnivneach and other desert stations, with fares, discounts and captured flight paths. (members only) |
| `MagicMushtrees` | MagicMushtrees | world | yes | Fossil Island's Magic Mushtrees: the four-tree travel menu, with each tree unlocked per player once used. (members only) |
| `ManagingMiscellania` | ManagingMiscellania | world | yes | Managing Miscellania: pay the kingdom's coffers and Advisor Ghrim collects daily coal, logs, herbs, flax, fish, hardwood and seeds, scaled by approval. (members only) |
| `MapEditorCommands` | MapEditorCommands | world | yes | Lets the world owner load saved map packs without restarting. |
| `MoonClanSeal` | MoonClanSeal | world | yes | Lunar Isle's Moon Clan sends a player without a Seal of Passage back to Rellekka instead of talking, trading or banking. (members only) |
| `MultiCombatApi` | MultiCombatApi | world | yes | Serves the bounds of multi-combat zones to the client over the content API, without exposing the full development world data. |
| `Museum` | Museum | world | yes | Varrock Museum Kudos: the Dig Site cleaning activity, the finds storage crate, display cases and the timeline's King Lathas painting, Historian Minas's quest timeline reports, Curator Haig Halen's salvaging relics and medallion, the Camdozaal relics, the fossil displays and the wall maps. (members only) |
| `MuseumKudos` | MuseumKudos | world | yes | Varrock Museum Kudos on a free-to-play world, so a handed-in Camdozaal relic is not lost. |
| `Music` | Music | world | yes | The music tab: track unlocking, jukebox selection, now-playing, the music cape from Olaf the Bard's after-the-Trials talk and air guitar unlock. |
| `PlayerOnlineTimer` | PlayerOnlineTimer | world | yes | Tracks each player's current session and lifetime online seconds, for other plugins to read through events. |
| `PluginCache` | PluginCache | world | yes | Registers plugin cache bundles and advertises verified Hub packs. |
| `PrifddinasBells` | PrifddinasBells | world | yes | Rings the Prifddinas bells, remembering each distinct one. (members only) |
| `ProceduralRegionStream` | ProceduralRegionStream | world | yes | Developer ::procregion command that generates and streams a procedural town of buildings and streets into a map region for the staff member. |
| `PumpkinByNumbers` | PumpkinByNumbers | world | yes | The 2024 Halloween event, Pumpkin by numbers: putting right Marika's pumpkin picture south of Falador, running only in its calendar window. |
| `Quetzals` | Quetzals | world | yes | Quetzal Transport System: Renu's flights, landing sites, quetzal whistles and recharges from Pitri, and Primio's Varrock to Fortis trips. (members only) |
| `RealWeather` | Real Weather | world | yes | Share a forecast, clock or weather preset with players using Real Weather. |
| `RespawnPoints` | RespawnPoints | world | yes | Respawn points: Lumbridge, or Falador, Edgeville, Prifddinas, Ferox Enclave, Kourend Castle, Civitas illa Fortis or Camelot as their NPCs or the Knight Waves set them, for deaths and the items that send players to their respawn point. |
| `SandPits` | SandPits | world | yes | Using an empty bucket on a sandpit fills all empty buckets, one every two ticks. (members only) |
| `ShiloCart` | ShiloCart | world | yes | Shilo Village carts: board with Hajedy or Vigroy, or Pay-fare, between Brimhaven and Shilo Village, free after the elite Karamja Diary. (members only) |
| `ShiloFurnace` | ShiloFurnace | world | yes | Yohnus' furnace in Shilo Village: 20 coins a use from a coffer of up to 40,000 coins, free after the elite Karamja Diary. (members only) |
| `SmokeOverlay` | SmokeOverlay | world | yes | The smoke overlay in the Smoke Dungeon and the Smoke Devil Dungeon, and the Smoke option on the Smokey well and the Smoky cave that hides it or brings it back. (members only) |
| `SpiritTrees` | SpiritTrees | world | yes | Spirit tree network: the location menu, travel, talk-to and last-destination, with trees you cannot use greyed out. (members only) |
| `TableItems` | TableItems | world | yes | Using a tradeable item on a table places it there, visible to others after 60 seconds and despawning after 10 minutes. |
| `TarSwampMushroom` | TarSwampMushroom | world | yes | Fossil Island's Tar Swamp rubber cap mushroom: Jump on throws the player to the mud pit, softened by 9 bittercaps (Fill). (members only) |
| `Vineyard` | Vineyard | world | yes | Aldarin's vineyard: the foreman's grape barrel, picking four sparkling ripe grapevines into it, and the full barrel's payment. (members only) |
| `VolfOlafson` | VolfOlafson | world | yes | Volf Olafson's post-The Graveyard Sunken treasure -> Marks of Grace exchange and Sunken treasure Inspect. (members only) |
| `WarningScreens` | WarningScreens | world | yes | Warning screens before dangerous areas, counted per player and toggled off after enough showings, and the Lumbridge Doomsayer who turns them back on. |
| `WaterSources` | WaterSources | world | yes | Using an empty jug, vial, bucket, bowl, cup, fishbowl or waterskin on a fountain, sink, well, pump or tap fills them one per tick. |
<!-- world-config:generated:end -->

These switches control whether a plugin is loaded; they are distinct from `pluginConfig`, which
sets plugin-specific options such as `TutorialIsland:allowSkip`.

Character Summary checks the registered `teleports`, `presets`, `commands`, and `lockxp`
commands for its Teleports, Presets, Commands, and Combat XP controls. Their usual providers
are `TeleportInterface`, `PvpMode`, `Commands`, and `PlayerCommands`. Disabling a provider
through the host's plugin switches hides its button when the world loads that configuration.
The summary also refreshes command access while open and rejects clicks on unavailable controls.
Its layout and behavior live under `plugins/interface/sidejournaldefaults/`; it does not
require the optional PvP statistics plugin to display.

## PvP Arena worlds

Ranked 1v1 Duels (the Grouping tab's PvP Arena button, `duelarena/Matchmaking.DuelArena.js`) run on
every world. Players sign up to the Official 1v1 Duels group, are invited in pairs by closest rank,
meet in a staging area upstairs in the Emir's Arena hospital, and fight with the week's build. Rank
starts at 2,500 and moves by Elo (K 50: 25 between equal ranks).

`"pluginConfig": { "DuelArena:pvpArenaWorld": true }` in `world.local.json` (default off) makes a world
a PvP Arena world: Challenge there always starts an unranked duel, with no choice of a Legacy Duel.

Unranked duels are on every world. In the Emir's Arena, player option 1 is Challenge and 4 is
Load-outs. On a normal world, Challenge first asks whether the duel is an Unranked Duel or a Legacy
Duel. On a PvP Arena world, Challenge goes straight to an unranked duel. The fight uses the player's
main character: their items, stats and spellbook are set aside for the fight and come back when
they leave the arena (`duelarena/Stash.DuelArena.js`). A save taken mid-fight (a periodic save,
a crash) writes their own character standing in the Emir's Arena, never the arena's gear, so a
world sharing saves with this one is safe with `DuelArena` turned off.
