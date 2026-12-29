# Player SDK (design)

> **Where reads come from:** live state from the packets the server sends the client (`ClientView`), static knowledge from the cache and map; `READ_SOURCES` (`Reads.PlayerSdk.js`) classifies every read and the `server` category is empty and stays empty (a read is extended only from packets or the cache/map; a `rule`'s inputs are only packet-built or static reads).
>
> **The `sdk` is only what a client can see and control.** Every read is something a player could see on screen, on the world map
> or learn by asking another player; every action is a client click. Anything a player could not know or do (who the plan's bots
> are, items from nowhere, resetting combat) is not on `sdk`: it belongs to the plan (`sdk.plan`), which hands scripts what they
> need as parameters. A test classifies every read (`CLIENT_READS`); see [bot-scripts.md](agents/bot-scripts.md#bots-act-as-players-do-no-server-hacks).

> Writing a script? Start with the [script guide](agents/bot-scripts.md). For exact calls use the
> [generated API](../plugins/player-sdk/API.md). See the [handoff](player-sdk-handoff.md) for
> current verification work and known gaps.

Status: **built**. The SDK and the bot script framework (the `bots` plugin) are the server's one bot
system: PvP, minigames, a few utility scripts and stress tests are all bot scripts.

One API for controlling a player, shared by the agent MCP and the server's bots. It
copies the shape of [rs-sdk](https://github.com/MaxBittker/rs-sdk)'s two layers (`sdk.*` and
`bot.*`), but is organised as the four groups of `sdk.client` (below), and runs inside the tsps server: no game client, gateway or WebSocket per bot.

## Names

| Name | Means |
| --- | --- |
| **Player SDK** | The package, `plugins/player-sdk`: the one API for controlling a player. Reference: `plugins/player-sdk/API.md` (generated) |
| **`sdk.client.read.*`** | Raw reads: what a client has (packets, cache and map, the script's own notes) |
| **`sdk.client.write.*`** | Raw writes: every click, one client message each (`sdk.client.write.useItem(slot, option)`) |
| **`sdk.client.queries.*`** | Derived reads: `canAttack`, `maxHit`, `findPath`, `planTravel`, `bestTool`... computed from reads only |
| **`sdk.client.actions.*`** | Derived writes: whole actions (`walkTo`, `interactLoc`, `openBank`...) returning `{ success, message }`, and the waits (`waitForTicks`, `waitForCondition`, `checkpoint`...) |
| **`sdk.client.read.*` and `sdk.client.queries.*`** | **What a client sees** (`sdk.client.read.location(handle)`, `sdk.client.read.inventory(handle)`, `sdk.client.read.hitpoints(handle)`, `sdk.client.queries.canAttack(handle)`). There is **no `sdk.server`**. Scripts use these and nothing more; they throw nothing for being someone else's, and a script's actions act only on its own player (**one script = one player's brain**, see [agents/bot-scripts.md](agents/bot-scripts.md#the-principle-one-script--one-players-brain)). Facts no client could know are not here: they are plan data (a parameter or a game message), through the briefing a plan writes ([bot-scripts.md](agents/bot-scripts.md#no-hidden-reads-what-a-scripts-client-shows)); no hidden reads remain. Which names are client reads: `CLIENT_READS` in `plugins/player-sdk/runtime/Reads.PlayerSdk.js` |
| **`sdk.admin.*`** | Account administration and server-only reads available to trusted agent code. Scripts never receive this group. |
| **`sdk.plan.*`** | Plan deployment, triggers, setup and model grants for trusted agent code |
| **`sdk.llm.*`** | A saved script can ask the model its plan granted. See [model policy](agents/bot-deployment.md#giving-a-bot-an-llm-brain-sdkllm-and-sdkplanbrain). |
| **Bot script** | One file that says what a player does; built with `defineBotScript` |
| **Bots** | The plugin (`plugins/bots`) that hosts bot scripts: bots, plans, `::bots`, `::bot`, the MCP's bot tools |
| **Bot** | A player nobody is logged in as, running a bot script |

## Why

Before the SDK there were three ways to control a player that shared no code: the agent MCP's
player tools (client messages), the PlayerBots framework (behaviour trees calling into core) and
its AI bots (a language model, through that brain). The direct path skipped the input handling a
real player goes through, so bots needed their own copies of rules (door, ladder, ditch and
shortcut handling, combat checks) and drifted from what players can actually do. PlayerBots and
its AI bots are gone; the agent MCP drives a bot through the same SDK.

## Goals

1. **One player-control API** used by the MCP and the bots.
2. **The client path for every player action.** An action is the decoded message a real
   client would send, run through that player's own input handling on their turn. Game
   rules, stalls and plugin hooks apply exactly as for a human.
3. **The rs-sdk API shape**, with method names and result objects kept as close as possible,
   so rs-sdk scripts and know-how carry over.
4. **Watching live keeps working.** Logging into an agent-driven player in a browser shows it
   acting, as with the MCP today: the SDK injects into that player's own connection, and the
   connection keeps sending the client everything.
5. **Bots are plugins.** Every bot is a bot script in one standard format, registered by a
   plugin; the bot runtime spawns and runs it, and the MCP can run it on a test player.

## Non-goals

- Vision, map editing, cache, perf, quest helper and the other non-player MCP tools. They
  stay as they are.
- rs-sdk's architecture (gateway, browser or lite client per bot, state over the network).
- Things no player can do (spawning a loadout, placing a bot at its start tile). Those stay
  in the bot runtime as setup steps, outside the SDK.

## The two layers

### State and single clicks

Names in the lists below describe operations. Use the grouped signatures in the
[API reference](../plugins/player-sdk/API.md) in executable code.

- **State reads** use the player's client mirror and static data. Use `sdk.client.read` for
  observations and `sdk.client.queries` for derived answers. Examples include
  `getState()`, `getSkill(name)`, `getSkillXp(name)`, `getSkills()`, `getInventory()`,
  `getInventoryItem(slot)`, `findInventoryItem(pattern)`, `countInventoryItems(pattern)`,
  `getEquipment()`, `getEquipmentItem(slot)`, `findEquipmentItem(pattern)`, `getBankItems()`,
  `getBankItem(slot)`, `findBankItem(pattern)`, `isBankOpen()`, `getNearbyNpcs()`,
  `getNearbyNpc(index)`, `findNearbyNpc(pattern, opts?)`, `getNearbyPlayers()`,
  `findNearbyPlayer(pattern)`, `getNearbyLocs()`, `getNearbyLoc(x, y, id)`,
  `findNearbyLoc(pattern, opts?)`, `getGroundItems()`, `findGroundItem(pattern)`,
  `getDialog()`, `getTradeState()`, `getPrayerState()`, `isPrayerActive(name)`,
  `getActivePrayers()`, `getChat(opts?)`, `getNewChat(opts?)`, `getChatFrom(name)`,
  `getStateAge()`, `getGEState()`.
- **Wider scans and paths:** `scanNearbyLocs(radius)`, `scanGroundItems(radius)`,
  `scanFindNearbyLoc(pattern, radius)`, `scanFindGroundItem(pattern, radius)` look past the
  default radius; `findPath(x, y, z?)` returns the planned route on this floor without walking
  it. `planTravel(x, y, z, { exact?, avoid?, reach?, teleports?, maxExpansions? })` plans anywhere on the main map, the way the MCP's
  `travel_to` does (`reach`: end within that many tiles, for an NPC behind a booth or a counter, a teleport's route too; `teleports`: below): walking joined by the live game's doors, stairs, ladders, shortcuts, boats
  and other transports this player meets the requirements of (legs of `walk` tiles and
  `transport`s; `needs-requirements` lists what the only ways need). `clickTransport(transport)`
  clicks a planned transport's loc or NPC. `isDoorTemporarilyBlocked` and `blockDoorTemporarily`
  let `walkTo` route around a door that would not open, as in rs-sdk. A crossing (a shortcut, a boat) that did nothing on two walks
  is planned round for the next 15 minutes while there is another way.
- **Raw actions**, one client message each: `sendWalk`, `sendInteractLoc`,
  `sendInteractNpc`, `sendInteractPlayer`, `sendTalkToNpc`, `sendPickup`, `sendUseItem`,
  `sendUseEquipmentItem`, `sendDropItem`, `sendUseItemOnItem`, `sendUseItemOnLoc`,
  `sendUseItemOnNpc`, `sendClickDialog`, `clickDialogByText`, `sendClickComponent`,
  `sendClickComponentWithOption`, `sendShopBuy`, `sendShopSell`, `sendCloseShop`,
  `sendCloseModal`, `sendCountDialog`, `sendTradeRequest`, `sendOfferItem`,
  `sendAcceptTrade`, `sendDeclineTrade`, `sendSetCombatStyle`, `sendSpecialAttack`,
  `sendTogglePrayer`, `sendSpellOnNpc`, `sendSpellOnPlayer`, `sendSpellOnItem`,
  `sendSpellOnGroundItem`, `sendSpellOnLoc`, `sendSpellOnTarget`, `sendRetractItem`,
  `sendClickInterfaceOption`, `clickInterfaceOption`, `sendSetTab`, `sendGESearch`,
  `sendAcceptCharacterDesign`, `sendRandomizeCharacterDesign`, `sendBankDeposit`,
  `sendBankWithdraw`, `say`, `dm`, `sendPrivateMessage`.
- **Waits:** `waitForCondition(pred, timeout)`, `waitForTicks(n)`, `waitForStateChange()`,
  `waitForChat(opts)`, `waitForTradeRequest()`. They resolve on game ticks, not timers.
- **Anything else:** `sdk.client.write.send(message)` sends any player-input client message (see
  [Completeness](#completeness)); `getInterfaces()`, `getWidgetText(id)`,
  `getWidgetItems(id)`, `getVarp(id)`, `getVarbit(id)`, `getWorldEntities()`,
  `getProjectiles()`, `getGraphics()`, `getHintArrow()` read what the client was told.
- **Op feedback:** `state.opFeedback` counts ops the server rejected (as rs-sdk's does), so
  a script can tell "sent" from "applied".

As in rs-sdk, a successful `send*` means the message was queued for the player's turn, not
that it had its effect.

### `sdk.client.actions`: complete tasks that check their result

Mirrors rs-sdk's `PlayerActions`, built only from `sdk` calls (never core). Each returns
`{ success, message, ... }` from what it observed: logs gained, the tile reached, the bank
open.

Movement and interaction: `walkTo`, `openDoor`, `talkTo`, `interactNpc`, `interactLoc`,
`pickpocketNpc`, `pickupItem`, `dropItem`, `useItemOnLoc`, `useItemOnNpc`.
UI: `dismissBlockingUI`, `navigateDialog`, `waitForDialogClose`, `closeInterface`, `answerWarning`.
Bank and shop: `openBank` (the nearest loc or NPC in view offering *Bank*, whatever its name, or a bank chest's *Use*; the next
one when the first cannot be reached; `depositBox: true` takes a deposit box last), `closeBank`, `depositItem`, `withdrawItem`, `openShop`,
`closeShop`, `buyFromShop`, `sellToShop`. `openDepositBox` opens a bank deposit box; with it open `depositItem` and `depositAll` deposit
into it. These report what the client was shown, never that a click was sent: `withdrawItem` gives `withdrawn` of `requested`, `depositItem`
`deposited`, and both fail when the item did not move. Wherever one of these picks an item to
move (bank, deposit box, shop, group storage), a string is the item's whole name ("Logs" never takes Oak logs; a RegExp or an entry
for anything wider). `sellToShop` sells and counts that one item id, and both shop actions refuse an amount that is not a whole number
(`bad_amount`) or needs over 50 clicks (`too_many_clicks`) before the first. A Group Ironman opens the group storage from the open bank (`openGroupStorage`), then `depositToGroupStorage`,
`withdrawFromGroupStorage` and `saveGroupStorage` (moves are kept only by Save, as in game); `sdk.client.queries.getGroupStorage()` lists it.
A click the game answers with "I can't reach that!" fails with `reason: "cant_reach"` that tick (`waitForSettle` returns
`result: "cant_reach"`), rather than waiting out the server's walk-to-interact. With the bank open, `equipItem` wears from the bank's side panel
(`sdk.client.write.bankWear`) and the bank stays open, so a trip's gear goes on in one visit.
Combat and equipment: `attack`, `attackPlayer`, `castSpell`, `castSpellOnPlayer`,
`equipItem`, `unequipItem`, `getEquipment`, `findEquippedItem`, `eatFood`,
`activatePrayer`, `deactivatePrayer`, `deactivateAllPrayers`.
Skills: `chopTree`, `mineRock`, `burnLogs`, `fletchLogs`, `craftLeather`, `smithAtAnvil` (the anvil's smithing grid: the product's
component from the cache's layout, All of them), `craftJewelry`, `enchantItem`, `stringAmulet`.
An action that uses, drops, casts on or offers an inventory item (`dropItem`, `useItemOnLoc`, `useItemOnNpc`, `useItemOnItem`, `enchantItem`,
`offerTradeItems`, the skills above) also takes a string as the item's whole name: `dropItem("Logs")` leaves Oak logs alone, and a RegExp
is for anything wider. `equipItem` and `eatFood` try the whole name first, then a name that contains it ("Prayer potion" for any dose).
Groups: `sdk.client.read.getChatChannel()` (the chat-channel's tab: its name, owner and members), `sdk.client.read.getClan(clanType)` (the clan packets: 0 your clan, 1 your Group Ironman group, 2 a guest clan),
`sdk.client.queries.getGroup()` (the group as its tab draws it: leader, who is online, prestige, Hardcore lives) and
`sdk.client.queries.accountMode()` (the ironman varbit). Group chat arrives in `getChat` as type `clan` with the group's `channel`.
Steering your own way: `sdk.client.queries.walkMap(box)` (each tile's next steps inside a box: a maze, a floor of hazards) and
`sdk.client.queries.seaMap(box)` (the open water in one). What is on other ships' decks comes with `ships: true` in `getNearbyNpcs` and
`getNearbyLocs`, each with `sea`, the tile it is over. `interactPlayer` clicks any option the player menu shows here (`"Challenge"`).
Trade: `tradeWith`, `offerTradeItems`, `acceptTrade`, `declineTrade`, `trade` (a whole
trade in one call: request, offer, check what the other side offers, accept both screens),
`serveTrades` (keep accepting trades that match a rule, for a bot that buys or sells).
Grand Exchange, against tsps's own exchange (`plugins/interface/GrandExchange.plugin.js`):
`openGE`, `searchGE`, `placeGEOffer`, `cancelGEOffer`, `collectGEOffer`, `collectGE`.
`placeGEOffer` confirms only what it was asked for: a string is the whole name, a name two held items share is `ambiguous_item` (give the id),
a noted stack sells as its item, and the setup screen must show the item, quantity and price before Confirm is clicked. After it,
`not_placed` means the setup is still there, while `unconfirmed` and `unexpected_offer` (`reconcile: true`) mean read `getGEState().offers` before
trying again. `collectGEOffer` and `collectGE` succeed when every part was seen leaving its slot, else `partial` or `not_collected` with the
`collected` and `remaining` parts. `cancelGEOffer` says `outcome: "refunded"` or `"filled"` (it traded first).
`getGEState()` is built from the packets: the offers come with the exchange or the collection box, so until one was opened since login
`offersKnown` is false and the empty `offers` says nothing; closed, they stay as last sent (a completion is sent to a closed screen too).
Onboarding: `skipTutorial`, which in tsps answers a new account's first-login screens (the
Set display name screen, the character designer, Ironman setup, an unstarted league tutorial) as the MCP's `login` does.
Waits: `waitForSkillLevel`, `waitForInventoryItem`, `waitForIdle`.

`walkTo(x, y, tolerance?, { z?, run?, timeoutTicks? })` goes anywhere a player can walk to. On
its own floor it uses the long-route planner (`LongRoutePlanner.PlayerSdk.js`, also the MCP's
`plan_route`) and opens doors by clicking them. On another floor, or where no walk gets there
(the goal behind a wall, across water), it travels: `planTravel`'s route, its walking done tile by
tile and each transport clicked (stairs, ladders, trapdoors, shortcuts, boats), routing around one
that doesn't take it where the route says. The planner is `plugins/player-sdk/client/navigation/Travel.PlayerSdk.js`,
shared with `travel_to`. `actions.planRoute` plans on two worker threads (`runtime/TravelWorkerPool.PlayerSdk.js`; `TRAVEL_WORKER_COUNT` sets how many,
`TRAVEL_WORKER_DISABLED=1` turns them off); a route the player's client would find blocked, or one a worker cannot answer, is
planned on the game thread. A long `walkTo` plans its way a hop at a time on the game thread, while it walks, and asks a worker only
when that finds none. What the game thread does, planning or making the workers' map squares, takes at most `PLAN_MS_PER_TICK` (80)
ms a tick for all players together.
A way that needs what the player hasn't got (Agility for a shortcut, a
quest for a boat) is not taken; when it is the only way, `walkTo` fails with
`needs_requirements` and lists them. The result's `legs` say what was walked and taken. A
transport that asks a question (a boat's fare) stops the walk with `dialogue`: answer it, then
call `walkTo` again. The first trips to Great Kourend and Varlamore are asked for in a talk, with Veos and Regulus Cento: `walkTo`
gives the answers that ask for the trip, and stops with `dialogue` at any other question. A charter ship costs hundreds of coins, so it is taken only with `walkTo(..., { charters: true })`: that picks
the port on the crew's map, pays the fare the route counted and crosses the gangplank. Without it, a goal only a ship reaches fails
with `needs_requirements`, naming the ship and its fare. A door or gate whose click asks one (Femi at the Tree Gnome Stronghold's gate) does the same
only with `walkTo(..., { stopOnQuestion: true })`, which also clicks through what is said before a question; without it
the walk closes the question and goes another way, as it always has. A warning screen (Shantay Pass, a dark cellar) is
answered Yes on the way, except one that leads from outside the Wilderness into it, and the one into the dark Lumbridge
Swamp Caves without a light source (an abyssal lantern counts only worn): those are closed, and a script that means to go reads it with `queries.getWarning()` and answers it with `answerWarning()`.
A ride or a portal that asks where to go (the Soul Wars exit, a rug merchant) is answered with the place its transport row names; talks and ladders that warn are left to the script.

This is rs-sdk's whole `PlayerActions` set. Only its connection methods are left out, since
there is no connection to manage. `bot` is open-ended: methods and modules are added
whenever a script needs one (see [Completeness](#completeness)), and nothing in a later PR
has to change what is already there.

### Where tsps differs from rs-sdk

| | rs-sdk | tsps |
| --- | --- | --- |
| Coordinates | `x`, `z` (north), `level` | `x`, `y`, `z` (plane), as everywhere else in tsps and the MCP |
| Objects | "locs" | Kept as `Loc` in the API for parity; they are tsps map objects |
| State | A snapshot the client publishes | `sdk.client.read.getState()` assembles a snapshot on demand from the client view |
| Waiting | Wall-clock timeouts | Game ticks |
| Language | TypeScript, Bun | Plain JS plugin modules with JSDoc types, like the rest of `plugins/` |

## Completeness

The rule: **anything a real player can do, a script can do.** The two layers get there
differently.

### What the coverage tests establish

For each client input type, [click coverage](../tests/player-sdk-click-coverage.test.cjs)
checks for a builder or a documented exclusion. Use a typed `sdk.client.write` method first.
Session traffic and administrative messages fall outside normal gameplay.

For outputs, [mirror coverage](../tests/player-sdk-mirror-coverage.test.cjs) checks sender
classification and decoder coverage. [Packet round trips](../tests/player-sdk-packet-roundtrip.test.cjs)
exercise sample calls on the real sender. Some samples permit no emitted frame or no visible
change. A changed snapshot alone cannot establish that a field has the right value.
For a new read, assert the value decoded from the packet, including its replacement or removal.
See [known gaps](#what-is-left-no-open-debt-the-remaining-server-reads-and-their-reasons).

### `sdk.client.actions` grows with content

Start with the [existing actions](../plugins/player-sdk/API.md). Compose them in a script
when the sequence belongs to that activity. For a reusable interaction, extend the closest
existing action first and test the result a player can observe.

### Where it can still be hard

- **Interfaces.** A widget click can depend on the displayed item, child index and option.
  Check the visible widget state before sending the click and verify the resulting state.
- **Transports the table doesn't have.** `walkTo` knows the transports in
  `plugins/agent/data/transports.json` (imported from the live game) and closed doors on the
  map; a way only through something else needs the script to click it itself.
- **Timing.** A tick-perfect action is possible only with the `tick` style, not with async
  `bot` calls that wait between steps.

### Next: what a player knows that the SDK cannot read yet

The clicks cover most skills; a bot still lacks what a player learns from the map and the wiki. Planned, in order, each from
TSPS's own definitions (static) or the packets the client is sent:

1. **Done:** `sdk.data.server.skillMethods({ skill, level })`, every method of all 24 skills from the skill plugins' own tables (combat rows also carry `needs`, the Slayer gear a monster asks for, from slayer-gear.json and slayer-finishers.json, and the witchwood icon and insulated boots CaveHorror.Slayer and Killerwatt.plugin enforce; Slayer task rows `replacesTasks`; a row that makes more than one item an action says how many in `makes`, the least where the number is random, with the most in `makesMax`)
   (rows built by `scripts/player-sdk-skill-methods.cjs` and written to `plugins/player-sdk/data/skill-methods.json` by `scripts/player-sdk-data.cjs`; Fishing lists the spots fished from a boat too, with `at.boat` "raft" or "any", and the spots that land one item off a table, an item a row with its `at.share` of the catches; Prayer lists burying, the Chaos altar's offerings as `kind: "offer"` rows from `bone-altars.json`,
   and the Ectofuntus chain: grinding bonemeal at the loader, filling slime at the pool, worship; bull and giant bones, which TSPS buries only where they lie, carry `at: { ground: true }`; a pottery row's `at.menu` is the label its make menu shows, the wheel's "Set of cups" for an Unfired cup; Magic lists each combat spell's runes
   as `inputs` and the normal and Ancient teleports from `SpellTeleports`, with `at: { spell, spellbook, teleport: { x, y, z } }`, the centre of the 5x5 square it lands in, null for Teleport to House, and `members` and `quests` as the game gates each cast (`members` on every row but the combat ones: a free world refuses it, for its skill, an item it takes or makes, or its place); Crafting lists soft clay, clay used
   with any container of water as `Pottery.Crafting.js` makes it, `xp: 0`; a gated row names its `quests`: Herblore's Druidic Ritual and its recipes', and the fletching recipes TSPS refuses without a quest, ogre arrows on Big Chompy Bird Hunting and brutal arrows on Zogre Flesh Eaters, and the smithing recipes: Blurite bar on The Knight's Sword, Lunar bar on Lunar Diplomacy, dart tips, claws and keel parts on their quests); `npcClusters("options", ["bank"])` finds NPCs by what they offer, and `npcClusters("nameOptions", ["guard:pickpocket"])` only the NPCs of a name that offer an option; a pickpocket row names its quest (the Digsite student, the elves) and, where the target claims only some NPCs of its name, their ids (`at.npcIds`: the H.A.M. storeroom guards); a rune behind Mysterious ruins says how its altar is entered (`at.entry`: the ruins, the tile beside them, a talisman or a tiara), and the Death rune names Mourning's End Part II; rune and pure essence are mining rows reached by a wizard's Teleport (`at.via`) after Rune Mysteries; a row names the non-quest gates the game checks in `unlocks` (Barbarian Training mixes, super antifire, Relicym's balm, broad arrows); `sdk.client.queries.unmetRequirements`
   checks skills, items, quests and varbits as `planTravel` checks a transport.
2. **Teleports in `planTravel`: spells and home teleports done.** `planTravel(..., { teleports: true })` and `walkTo(..., { teleports:
   true })` start a route with a spell or home teleport the player can cast (runes, levels, spellbook, Wilderness level), imported from
   Shortest Path by `scripts/import-shortest-path.cjs`; off by default. Still to come: jewellery, tablets, fairy rings, spirit trees.
3. **Done:** `sdk.client.queries.questStates()` (each quest's state from its var as sent, its requirements and start point from the
   cache's quest row, without Defence levels on the permanent Deadman world), `questPoints()`, `diaryStates()` (per tier: how many tasks are done, complete, claimed, and the task texts; the
   client is not sent which task is done) and `sdk.data.db.shops({ item })` (shops.json) with `npcClusters("shops")` for the keepers.

## How actions reach the game

Every `send*` builds a `ClientMessages` entry and hands it to the player's input queue. The
queue is processed at the start of the player's turn (`processTurnPackets` in
`net/NetworkBuilder.ts`), with the same animation-stall and coalescing rules as a real
client.

- **Players with a connection** (a browser, or an MCP `login` headless client): unchanged.
  This is `dispatchClientMessages` today, so the browser keeps rendering everything.
- **Bots** use the connection's turn queue through `bindBotPlayer`. A click submitted before
  the player's turn can be processed that tick. Read the result on a later update or use a
  composed action that waits for evidence. A watched bot receives frames for its SDK mirror.

## Who uses which layer

| Caller | Access |
| --- | --- |
| Trusted agent code | The client groups plus `sdk.admin` and `sdk.plan` |
| Saved script | The client groups and a model facade whose calls require a grant |
| Draft script | The four client groups |
| Sandboxed code | The isolate's restricted API |

### `execute_code`

Run an async function body with `sdk`, `log`, `params` and `state` in scope.
Use `await sdk.client.actions.walkTo(x, y)` for a composed action and `log(value)` for captured
output. Starting a new main execution for the player supersedes the previous one.
See [testing](agents/testing.md) for the worktree MCP and execution status.

One code runner serves both callers, in two modes:

- **Trusted** (the agent MCP): plain `vm` for scoping. It is not a security boundary, and
  does not need to be here.
- **Sandboxed** (`execute_code` with `sandboxed: true`: code that is not trusted):
  a separate V8 isolate (`isolated-vm`, `plugins/player-sdk/llm/Sandbox.PlayerSdk.js`) with only `sdk`,
  `log`, `params` and `state`: no `require`, no files, no network, no timers, no access
  to the server's objects. Memory is capped (64 MB), a synchronous loop is cut off after
  250 ms, and stopping the run disposes of the isolate. SDK calls cross into the
  server as copied JSON and are answered for that one bot only; a predicate
  (`waitForCondition(s => ...)`) is called back inside the isolate.

Which runner a run uses depends on who wrote the code, not on what kind of bot it drives.
Bot scripts are plugin code and the agent MCP is a localhost developer tool, so both are
trusted; code from anywhere else (untrusted) runs sandboxed.
isolated-vm is a native module: install it with `yarn add isolated-vm` in `server/`.
Without it, sandboxed runs refuse to start; they never fall back to the trusted runner.

### One bot framework

**Bots** (`plugins/bots`, on the player SDK in `plugins/player-sdk`) is the server's only bot
framework: bots that run bot scripts and nothing else. Everything they do is a client click,
everything they read comes through the SDK. A bot is held to every rule a player is, with no
exception either way: its run energy, hitpoint boosts, ammunition, NPC aggression, Wilderness
level and teleport limit, trade accept delay, and its death (items kept, untradeables, the drop and
loot key for its killer, kill streaks and blood money) are a player's (`tests/bot-player-parity`,
`tests/bot-death-player-rules`). Only bookkeeping tells bots apart: PvP statistics count bot kills
apart, and admin views list them.

### One system for every Bots bot

Every BotScripts bot runs one bot script with parameters, however it came into the world: the
`"Bots:population"` world config at startup, `::bot`, the agent MCP, or a plan. All
of them are listed and controlled through one place, `plugins/bots/Control.Bots.js`,
behind the `bots:control` custom event:

| Action | What it does | MCP tool | In game |
| --- | --- | --- | --- |
| `list` | every bot: script and parameters, what runs on it | `list_bots` | `::bot list` |
| `scripts` | the scripts a bot can run, with their parameters | `list_scripts` | `::sbot scripts` |
| `deploy` | new bots on a script, with an account setup: an automatic plan (`sdk.plan.run`) | `bot_plan op run` | `::bot <script> [count] [params]` |
| `script-run` | a script and/or an account setup on new bots or on online players, through an automatic plan; with a `trigger` the plan waits for it | `bot_plan op run` | (`::bots` solo plans) |
| `script-triggers` | the triggers a script can wait for | `bot_plan` (`op: "triggers"`, `script`) | (`::bots` solo plans) |
| `plan-stop-all` | stop every run | `bot_plan` (`op: "stop_all"`) | `::bot plan stopall`, `::bots` Running tab |
| `setup` | change an online player's account where they stand (below; `sdk.plan.setup`) | `bot_plan op run` (`players`, `setup`) | `::bot setup` |
| `params` | change a running script's parameters; it starts again with them at once | `bot_plan` (`op: "params"`) | `::bot params` |
| `run` | a takeover run: code or a script on the bot, instead of its own | `execute_code`, `bot_plan op run` | |
| `release` | end a takeover or hold: back to its script | `release_bot` | `::bot release` |
| `hold` | stop everything and stand still until release | `hold_bot` | `::bot hold` |
| `remove` | log the bot out | `remove_bot` | `::bot remove`, `removeall` |
| `removeall` | log every Bots bot out | | `::bot removeall` |
| `play`, `unplay`, `playing` | a script on any online player (you too), stop it, what runs now | | `::bots` (Me, Scripts) |
| `plans` | the bot plans, each with what it has deployed | `list_bot_plans` | `::bot plans`, `::bots` |
| `plan-save`, `plan-delete` | add, replace or delete a plan | `bot_plan` | `::bots` |
| `plan-preview` | what a deploy would do (rows, bots, where, problems), starting nothing | `bot_plan` (op preview) | `::bots` Bot plans tab |
| `plan-deploy`, `plan-stop` | deploy a plan (rows without a location where you stand), stop it | `bot_plan` | `::bot plan deploy <id>`, `::bots` |

The same actions drive the **Bots window** (`::bots`, or `::bot` with nothing after it;
`interface/BotsWindow.Bots.js` with its layout in `interface/Layout.BotsWindow.Bots.js`, built to the
custom-interface rules). It has two tabs, each a searchable list in sections on the left and the
selected entry's settings on the right; favourites (the star) sit on top of the plan list and are saved
per player as a persisted player attribute (`Favourites.Bots.js`, no file):

| Tab | List sections | What you can do |
| --- | --- | --- |
| Bot plans | FAVOURITES, then the plans' categories (SKILLING, COMBAT, QUESTS, MINIGAMES, WORLD LIFE, TOOLS), MY PLANS, OTHER (plus "+ New plan", which starts a plan from a script or from the bots in the game). Each script has a solo plan, `<script>_solo` | set the variables, each row's count and script parameters, the Category, and (solo plans only) *Run on*: new bots where you stand, you, or one player by name; yes/no and choices flip on click, numbers are typed, a tile is where you stand, Reset restores the default. *Trigger* and *Ask first*, then Run (a copy `<plan>_1`, `_2`: waiting for its trigger or running), Stop (every copy), Star, Save (your changes into the plan), Save as (a copy), Rename, Delete (press twice); "+ Add a script row" adds a row |
| Running | WAITING FOR A TRIGGER, RUNNING (every run, waiting ones too) | Stop the selected run, or Stop all (press twice) |

Search narrows the list (name, id, description); click the search box to type, right-click to clear.

The host panel (world-admin, **Bots** section) is the same plan machinery as a page, in four tabs (a plan's rows may be nested groups with their own settings; Run asks for each).
**World**: the overhead map (the tiles the legacy panel drew) beside a sidebar listing every player online (bots and real players, with or
without a plan: name, plan, script; sortable). One filter above both (search, and a chip per running plan with its colour); the map shows dots and
recent paths (on or off) in each plan's colour, with plane, zoom, follow and fit. Clicking a row or a dot turns the sidebar into that player
(**← All players** goes back): levels, inventory, worn items, bank, quests, Grand Exchange offers and, for a bot, its **Controls** (script,
settings while it runs, watch, hold still, log out). **Log out all bots** is in the toolbar. **Plans**: every plan by category, the one-script
plans (one bot each) folded under their own heading; a plan opens on **Run** (numbered steps: its settings, when (now or a trigger, and whether
to ask the waiting player), where or on whom; a one-line preview; Run) or **Edit** (name, description, category, settings, trigger and rows as
**nested boxes**: a row opens with **Edit** to its script, count, place and the script's own typed settings; a setting is a one-line summary
until opened; any value that is itself an object or a list is one more box, to any depth, and a field the editor has never heard of is shown
as a box or a value of its own, so the editor keeps working when `sdk.plan` grows a field), with **Save changes** / **Discard** at the
bottom. **Duplicate** and **Delete** sit by the title; **+ New plan** starts one from scratch. **Running**: each run with its players as chips
(one opens them in World), **Stop** (and **Stop all**), and, folded, the plan editor on the plan it came from: with "Apply to the running
copies" ticked, saving calls `bot_plan update` with `applyToRuns` and bots join, leave or restart as you save (a single script's run changes
its settings live and can be kept as a plan). **Startup**: the plans the server starts with, written to `BOT_PLANS_RUN` in the `.env` (next
start). Success messages show as the host's toast; an error stays above the tabs until dismissed.

Running a script on yourself or another real player goes through the `play`, `unplay` and `playing`
actions: a bots-plugin bot is assigned the script, anyone else runs it through the player SDK. The
world-admin panel's **Bots** section is the bots panel component on the bots plugin
(`tools/worldadmin/BotScripts.WorldAdmin.js` answers `/api/bot-scripts` in the shape that component
reads, asking the bots plugin only through `bots:control`; a script is an activity, and a script's
`routine` choices are its variants).

**Bot plans** (`sdk.plan`, `player-sdk/plan/`; see [bot-deployment](agents/bot-deployment.md)) are named sets of deployments that start and stop
together: `{ id, name, description, rows }` with 1-12
rows, each `{ script, count, params, location?, setup?, prefix? }` (bots on a script; without a
location they log in where the plan is deployed) or `{ script?, players, params?, setup? }` (online
players set up and/or running the script). Every login is a plan's: a single script run makes an
automatic plan (`sdk.plan.run`), and a script itself never gets `sdk.plan`. Every plan is data in one of two
places: the shipped plans in `plugins/bots/plans/` (
`wilderness-pvp`, the minigames' and the rest), and `data/saves/bot-plans.json`, which
plan-save and plan-delete write (deleting a shipped plan hides it). Runs are copies of a plan that remember their bots and are not saved; plan-stop logs
those out. `Bots:population` can name plans and bot groups to start at startup:
`["wilderness-pvp", {"script":"roam","count":5,"at":{"x":3164,"y":3416,"z":0}}]`.

**Director scripts.** A script with `next` in place of `tasks`, `run` or `tick` plays other scripts
in turn: `next({ username, isBot, params, state, previous, nowMs })` returns `{ script, params, forMs?, label? }`
and the host runs that as the bot's action until its time is up or it ends, then asks again
(`previous` says what it played and for how long). The bot keeps the director as its script, so the
window, the MCP and plans see one bot on it, with what it plays now (`describe().playing`). A
director can act each turn (`turn`) and note what a bot has as it logs out (`leave`); who logs in is never
its own but the plan row's (`persistent`, below). Outside
a host (a script played on a player) a director's picks run one after another in the SDK's runtime.

A bot's turn, each game tick (`Host.Bots.js`): its walking (a pending move, a ditch crossed
with the Cross click), its support (eating when hit, boosts, retreat: the PvP engine's), then its
script. A bot spawns on the nearest open tile to where it was asked for, with its account setup and
any script `prepare`/`enter` hooks (the PvP bots draw their profile and put their kit on there).

**Account setup.** What a bot knows, owns and has done is one plain object
(`plugins/accounts/setup/Setup.AccountSetup.js`), the same wherever it comes from: a
script's `setup`, a deployment (a plan row's `setup`, `bot_plan op run`'s `setup`, a startup group), a change to any online player where they stand (`bot_plan { op: "run", players, setup }` and `login`'s
`setup` over the agent MCP, for a bot, a test account or your own player in a client;
`::bot setup <bot> <json>`) and a scenario test's player.

```js
{
  skills:    { woodcutting: 30, attack: { xp: 1_000_000 } },     // level, or exact experience
  boosts:    { strength: 118 },                                   // current level above or below the real one
  inventory: ["Bronze axe", ["Logs", 5], { item: 995, amount: 1000, slot: 27 }, { item: "Lobster", amount: 50, noted: true }],
  equipment: ["Rune scimitar", "Amulet of glory(4)"],            // the slot comes from the item
  bank:      [["Coins", 100000], "Lobster"],
  quests:    { "Cook's Assistant": "complete", "Dragon Slayer I": 3, all: "complete" },
  spellbook: "ancient", hitpoints: 50, prayer: 43, runEnergy: 100, specialEnergy: 100,
  running: true, autoRetaliate: false, skull: "white",            // skull: "white", "red" or false
  heal: true, cure: true,                                         // restore everything / end poison, venom, disease, freeze, stun
  poison: 6, venom: false, disease: false, poisonImmunity: 360,   // start at a first hit, or false; antipoison seconds
  godmode:   { health: true, prayer: true, run: true, runes: true, special: true, noclip: false, invisible: false },  // session testing modes
  varps:     { 281: 1000 }, varbits: { 4596: 1, soul_wars_finished_tutorial: 1 },   // ids or cache names
  attributes: { "warriors-guild:basement-unlocked": true },       // plugin state; null clears a key
  location:  [3222, 3218, 0],                                    // spawn here; moves a bot in the world
  replace:   ["inventory", "equipment", "bank"],                 // or "all"; empty these first (default: add)
}
```

Items are names or ids; a name means the tradeable item of that name when there is one (one
"Coins" is a quest item that does not stack). Quests take `complete`, `started`, `reset` or a
stage, and quest points follow. The whole setup is checked before anything changes: an unknown
item, a level over 99 or an item that cannot be worn refuses it all. A deployment applies the
script's setup first, then its own; a bot running a script starts it again after a change, so
it reads its new account.

**Takeovers.** Any run started on a bot from outside its own script (the MCP's
`execute_code` or `bot_plan op run`) holds the script while it runs and resumes
it when the run ends. With `then: "hold"` the bot stands still afterwards until it is
released. Interjections run beside the script and hold nothing.

## Bot script framework

Every bot, scripted or agent-tested, is written the same way: a **bot script**. One format,
a plain script file, runnable by the bot runtime and by the MCP.

### A script is a file

Use the [quick start](agents/bot-scripts.md#quick-start-one-script-end-to-end) for a complete
script and solo plan. For a real example, compare [Gather.script.js](../plugins/bots/bot-scripts/Gather.script.js)
with [gather_solo](../plugins/bots/plans/solo/gather_solo.json). The file is
`plugins/bots/bot-scripts/<Name>.script.js` and exports `{ script }`; the bots plugin loads the folder (`ScriptFiles.Bots.js`) and loads it
again without a restart on `reload_scripts`, `::bot reload` or *Reload* in `::bots` ([how](agents/bot-scripts.md)). A plugin elsewhere can still
offer a script: a handler for `sdk:collect-scripts` calls `event.register(definition)`; that one changes only with a restart.

### `defineBotScript` fields

A definition needs an `id`, a display `name` and exactly one of the four styles below.
Declare inputs in `params`. Keep category, count, starting location, account setup and
persistence in the plan. The [script validator](../plugins/player-sdk/runtime/Script.PlayerSdk.js)
rejects script-level `setup`. Members-only content declares `members: true`.

### Four styles, one runtime

| Style | When to use it |
| --- | --- |
| `tasks` | Recheck an ordered list and run the first matching task. Use this for loops like gathering and banking. |
| `run` | Perform an async sequence. Check the result of each action before continuing. |
| `tick` | React to each update. Clicks queue for the player's turn. A pending promise delays the next tick callback. |
| `next` | A director chooses the next child script and its parameters, or ends the sequence. |

The normal script context includes `sdk`, `log`, `state`, `params`, `script` and `runScript`.
A director's `next` receives the player name, parameters, state, previous selection and time.
Use `onStart` and `onStop` for lifecycle hooks. See the
[guide to live parameters](agents/bot-scripts.md#how-a-plan-talks-to-a-running-script)
for `onParams` and `liveParams`. Check the reported `applied` value when testing a change.
A restart can also pick up the new value.

### What the runtime standardizes

The bot host starts the script and tracks its progress, failures and retries.
Use `list_bots` to inspect a deployed bot and `execution_status` for a player run.
Test a script's cancellation and restart as well as its successful path.

### Running scripts from the MCP

The MCP gets `bot_plan { op: "run", player | players | count+location, script, params?, setup?, trigger? }`, which runs a
registered script on a player who logged in, on new bots, or when a trigger fires (always an automatic plan). An agent can write or change a script, run it on a test account and
watch it live in a browser before it is ever deployed to bots. `execute_code` stays for
one-off code.

## PvP bots

The PvP bots are a bot script, `pvp_fighter`
(`plugins/bots/bot-scripts/PvpFighter.script.js`), deployed and controlled like any other:
`::bot pvp_fighter`, `bot_plan op run`, `bot_plan` (`params`), a startup group.

| Parameter | Choices | |
| --- | --- | --- |
| `profile` | `any`, `novice`, `standard`, `veteran`, `elite` | how well it plays: timing, switches, specs, freezes |
| `kit` | `any` or a kit id (`zerker_whip`, `elite_nh_ags`, …) | its stats and gear; a pinned kit is worn at once |
| `style` | `any`, `melee`, `range`, `hybrid` | draws a kit of that style |
| `hotspot` | `any`, `roaming` or a hotspot id | where it looks for fights |
| `until` | `forever`, `fight over` | `fight over` ends once the fight does (the overlay) |
| `fightsPerHour` | empty or a number | how often it starts a fight; empty for its hotspot's |
| `retreatChance` | empty or 0–100 | chance (percent) it tries to teleport when it retreats out of food; empty for the world's `Bots:retreatTeleportChance` (25), which the host hands the script and keeps current when the setting changes |
| `smarterPrayer` | `default`, `on`, `off` | `on`: it uses protection prayers only against a player it has seen use one in the fight, and Smite against anyone else; `default` takes the world's `Bots:smarterPrayer` (off), filled in the same way |

`any` keeps what the bot was given when it spawned, or draws one.

**Kits.** `plugins/player-sdk/plan/pvp/data/pvp-kits.json` (the plan's, drawn by `Plan.rollKit`) is one flat list of kits: an id, a weight, the stat
line and the gear and supplies (fixed items, choices, pools, a magic package). Nothing else is
said about a kit: its combat level, style (`hybrid` when it casts, `range` when its weapon fires
or is thrown, else `melee`) and whether it is free-to-play (normal spellbook, free spells, only
free items) are read from it (`plan/pvp/Kits.PlanPvp.js`). A hotspot's bots draw by weight from the
kits in its `combat` band, free-to-play ones at an `f2p` hotspot and members ones elsewhere
(the hotspots are `plugins/player-sdk/plan/pvp/data/hotspots.json`: a place, a radius, the band, Smite only,
free-to-play, profiles, fights per hour; how many bots stand in one is a plan row's count);
roamers draw from every members kit, minigames by their tier's band. A kit may limit itself to
some profiles (`minimumProfileIds`).

**How it plays.** `pvp_fighter` (`plugins/bots/bot-scripts/pvp-fighter/`) is one script, one player's brain: target selection, timing, specs, freeze and kite, prayer review, food, loadouts and the fight chatter, all from `sdk.client.*` and `sdk.data.*`, acting only through clicks (`sdk.client.write.*`). It requires nothing from the SDK's files and keeps no module state. What a player could not do is the plan's: the kit and hotspot draw (`sdk.plan.rollKit`, a `pvpKit` draw pins the `fighter` param), re-gear after a death (`onDeath`: `restore` + `return`), restock after a kill (`onKill`). The host has no PvP code (`tests/bot-host-allowlist.test.cjs`). Minigame bots (bounty hunter, castle wars) use plain helpers that take `sdk`, and draw their kit by the plan's `game` draw.

**Where the code lives.** `plugins/player-sdk/` is laid out by what a file is. The folder is the group, the file is the topic:

| Folder | Holds |
| --- | --- |
| `client/read/`, `client/queries/`, `client/write/`, `client/actions/` | the four groups of `sdk.client`, one file per topic (`read/Skills`, `queries/Combat`, `write/Exchange`, `actions/GettingAbout` ...) |
| `client/mirror/` | what the client was sent and decodes: `ClientView`, `ClientScene`, `ClientWidgets`, `Frames`, `Sync` ... (`write/` also holds `Messages`, the click builders) |
| `client/navigation/` | what a client works out about getting somewhere: routes, doors, transports, reach |
| `admin/`, `data/` | `sdk.admin` and `sdk.data`, in topic files too (`data/` also holds the data buckets and the static lookups) |
| `llm/` | `sdk.llm`: the script's model, its tools, the sandbox |
| `runtime/` | the three cores (`Sdk`, `Queries`, `PlayerActions`: the class, its state and shared helpers), `Install` (joins the topics on), `Groups`, `Reads`, `Reasons`, `Script`, `Runner`, and `ScriptRuntime` (keeps a deployed script running, built on `Runner` and `Script`) |
| `core/` | `Core`: the one door to the game's core (binds the plugin's `api.core`). It stays free of dependencies so every client file can require it |
| `plan/` | `sdk.plan`, and `Handles` (the plan side's views of the world) |

A topic file holds one class per core it is installed on (raw reads of `PlayerSDK` and handle reads of `ClientQueries` about skills are both `read/Skills`) and exports `{ Sdk, Queries, Actions }`; `runtime/Install.PlayerSdk.js` joins them onto the cores once all three are loaded. Rules, each a test (`tests/player-sdk-layout.test.cjs`): a file's folder is the group of every method in it; one topic is one file (no catch-all file, no topic in two files); a method has one home (a second one of the same name throws at load); requires point one way (read, then queries, then actions; write, then actions; no client file requires `admin/`, `plan/` or `llm/`, and the only door from a client folder to the game's core is `core/Core`); only the plugin file and the generated reference sit beside the folders. `API.md` is generated from these files (`node scripts/player-sdk-api.cjs`), and `scripts/player-sdk-sources.cjs` is the one place that knows the layout (the generators and the ratchet tests share it).

To add a method: put it in the topic file of its group and topic (a new topic is a new file in that folder with a `// Topic:` line and an entry in `Install.PlayerSdk.js`), record its reason, and regenerate `API.md`.

**Clicks wait for the turn, as a client's do.** A tick script runs in the bot's tick slot (the BotScripts host calls `tick`
itself, before the players' turns); its clicks queue and are acted on at the bot's turn in the same tick, and it sees their result in
the next update, as a client does. There is no same-tick click (`sendNow` is gone): a client cannot act and read the result in one
tick (`tests/player-sdk-click-timing.test.cjs`).

**Movement is clicks too.** A step, a flee, a kite is a walk click, standing still a click on the bot's own tile, following
the Follow option. A walk click drops the fight as it does for a player (it does in OSRS and in `NetworkBuilder.walk`), so the
brain attacks again on its next decision. The old bot-only movement (`queueRoute`, `holdMovement`, `resetMovement`, ...) throws for a script. Gear after a death is the plan's: its `onDeath` restores the loadout the bot logged in with (the kit itself is the account's, given at login by the plan), and the script plays on with what it then carries.

**Behaviour.** `tests/pvp-behaviour.test.cjs` plays whole fights on the server (scenarios in `tests/helpers/pvp-behaviour.cjs`) and checks what anyone in the game could see: it engages, fights back, prays, eats, specials, freezes, retreats, talks, is restored by the plan after a kill. The engine, its parity traces (`pvp-golden`) and the direct-call parity test were deleted with the old engine; `tests/pvp-fighter-turn.test.cjs` checks single turns against a stand-in `sdk`.

## The scripts

Every kind of bot the world needs is a script you can run on any player by itself, and a plan is only a list
of rows (script, how many, where, parameters, the account each starts with) with variables for the
counts.

| Script | What it plays | Params |
| --- | --- | --- |
| `gather` | chops, mines or fishes what is named, banks or drops when full | `target`, `whenFull`, `keep` |
| `walk_to` | walks to a tile (transports, doors, the long-route planner) | `tile`, `tolerance` |
| `roam` | hangs around a place: short walks and pauses | `area`, `radius`, `pause` |
| `combo` | runs a sequence of scripts | `steps`, `loop` |
| `llm_chat` | replies to nearby public chat when granted a model | `persona`, `pause` |
| `stress_test` | steps about, chats and emotes (load for the player updates; the `--stressTest` flag) | `radius` |

`pvp_fighter`, `pest_control`, `castle_wars`, `soul_wars`, `last_man_standing` and `bounty_hunter`
(`pvp_fighter` in `PvpFighter.script.js`; the minigames in `plugins/bots/bot-scripts/minigames/`, each with its own `*.script.js`) are
bot scripts like any other: visible in `::bots`, the panel and the MCP, deployable and stoppable.
Each one plays its minigame the way a player does: it walks to the lobby, clicks the game's own
NPCs, objects and portals to enter, reads what the client shows (varbits, widgets, chat, nearby
NPCs/objects/ground items, worn items) and clicks. The minigames know nothing about bots: no
bot checks, no `<game>:bot-turn` hook, no bot-only countdowns or exemptions. Keeping a game
populated is a plan's business, never the script's: each game has a default plan whose trigger
(defined in the plan's own JSON, run by `sdk.plan`) logs bots in while a real player waits in a run of the plan,
asking that player first if the plan says so ([bot-scripts guide](agents/bot-scripts.md#plans-and-triggers-when-bots-come)).
The join choice is a param (Castle Wars `team`, Pest Control `lander`, LMS `mode`). Their bots wear no cape, and Castle Wars
bots no head item, so the team hood and cloak fit.

## One system for runs and plans

A bot plan is a saved list of rows; a row is a script with parameters on either N new bots
(`count`, `location`) or players already online (`players`). The agent MCP's
`bot_plan op run` is the same thing as an automatic plan: both go through `sdk.plan`, whose
host assigns the script to a bots-plugin bot and runs it through the player SDK on anyone else.
Stopping a plan logs its new bots out and ends the script on its players. What the MCP adds is
intervention on top: `execute_code` takes a bot over, `bot_plan` `params` changes the running
script, `stop_execution` ends it.

## Decisions

1. `getNearby*` default to 15 tiles, with a `radius` option, as the MCP's `observe` does.
2. `execute_code` and `bot_plan op run` drive any player or bot; a bot's run is a takeover of its
   routine, through bot control (above), until it ends or is released.
3. Movement in a PvP fight is walk clicks (see PvP bots); the bot-only movement requests throw for scripts.
4. Bots read what a client sees and act only through clicks; account setup is the plan's.


## The four groups of method

Every `sdk` method lives in exactly one of these four namespaces (`API.md` lists them under these headings; `tests/player-sdk-api.test.cjs` fails on a method that fits none, and `tests/player-sdk-groups.test.cjs` checks what each may call):

| | Reads (what is) | Writes (what is done) |
|---|---|---|
| **Raw** | **`sdk.client.read.*`**: what the server sent the client (`packets`), the cache and map (`static`), the script's own notes (`own`) | **`sdk.client.write.*`**: one client message each |
| **Derived** | **`sdk.client.queries.*`**: reads plus the game's rules (`canAttack`, `bestTool`, a route) | **`sdk.client.actions.*`**: writes and waits composed |

**Dependencies point one way:** actions use queries, reads and writes; queries use only reads (and other queries); a read calls no write; a write sends one client message (the named exceptions are the Withdraw-X / Deposit-X typed amount and the autocast selector, in `tests/player-sdk-groups.test.cjs`). The old flat names (`sdk.getInventory`, `sdk.sendUseItem`, `actions.walkTo`, `sdk.waitForTicks`) are gone for scripts: a script that names one gets an error pointing at the new name. Dropping the `send` prefix is the rule for writes (`sendUseItem` is `sdk.client.write.useItem`); the generic sender is `sdk.client.write.send`; the waits are `sdk.client.actions.waitForTicks` and `sdk.client.actions.wait(n)`.

A read's source is in `READ_SOURCES` (`Reads.PlayerSdk.js`). Reads of other players and NPCs come from the client scene
(`ClientScene.PlayerSdk.js`): only what is in view, only what a client draws. The `server` category is empty and stays empty.

## How to add a read (the only two sources: packets or the cache)

The read side of `sdk` grows from **the packets the server sends the client** and **the cache and the map**, nothing else. A rule is derived
from those and from constants only. Steps:

1. **Find the packet.** What does a client show for this? Find the `PacketSender` method that tells it (every method is classified in
   `SENDER_METHODS`, `ClientView.PlayerSdk.js`: `state`, `event`, `query`, `presentation`). Static facts (placements, names, collision, recipes) come from
   the cache and map instead (`static`).
2. **Record it.** For a `state` method add its entry to `records` in `ClientView.PlayerSdk.js`, so the mirror keeps what the client was last sent.
   For an entity in view (a player or NPC) add the field the client draws to `ClientScene.PlayerSdk.js` (the whitelist), never the server object.
3. **Write the read** in `Queries.PlayerSdk.js` from the mirror or scene (`#clientState`, `#ownScene`, `#shown`), and name it in `CLIENT_READS` and in
   exactly one `READ_SOURCES` category (`packets`, `static`, `rule`, `own`). `tests/player-sdk-read-sources.test.cjs` fails otherwise and allows no `server`.
4. **Decide what a script may ask of others**: `OWN_ONLY` (throws for another player), `NOT_SHOWN` (answers "no"), or on screen only.
5. **Document and regenerate**: a doc comment on the method, `node scripts/player-sdk-api.cjs` (API.md), `SURFACE_RECORD=1 node --test tests/player-sdk-surface.test.cjs`
   (the admin list), then a test and the pvp/bot-scripts suites.

If nothing a client is sent says it, it is not a read: it is a plan parameter or a game channel (see "Order of choice" in bot-scripts.md).

## Coverage: can a script read everything a client shows?

The tsps client runs no CS2: what it draws comes from the server's packets (including custom ones) and its cache, so a mirror of the packets plus the
cache answers any read. How that is built:

- **Wire tap (`ClientWidgets.PlayerSdk.js`).** Every interface change reaches the client as a widget packet through the player's session
  (`sendClientPacket`), so the mirror taps the session and decodes those packets into **current state**, not an event log: open groups and the root,
  mounts (uid, group, type), text, actions, hidden, items, flags, colour, model, position, angle, rotate speed, animation, NPC and player heads, the
  varps and varbits an interface opens with, the client scripts run, and the hide-ops switches. Whichever `PacketSender` method or plugin writes the
  packet, the model sees it. `tests/player-sdk-mirror-coverage.test.cjs` checks the decoder against the real encoders and the opcodes against `ServerPacketId`.
- **Every `state` method is covered.** A method has a record in `ClientView` or is listed in `WIRE_TAPPED` (its effect is those packets); the test fails
  on a `state` method with neither. Two legacy builders that bypass `sendClientPacket` (`clearInterfaceText`, `sendInteractionOption`) have records.
- **Reads (all `packets`):** `getInterfaces`, `isInterfaceOpen`, `getWidgetText`, `getWidgetActions`, `getWidgetState`, `getWidgetItems`,
  `isWidgetHidden`, `getWidgetScripts`, `getVarp`, `getVarbit`. Varps and varbits are kept for good in `widgets.vars`; the agent MCP's per-call log
  (`client`) is emptied on each call and is not a source.
- **Static layout (`static`, from the cache's gamevals):** `interfaceName(group)`, `interfaceComponents(group)`, `componentName(uid)`,
  `componentId("bank:items")`. `interfaceComponents` gives a component's own `text` too (a button's label the server never sends). Widget geometry is
  not there: only `getQuestHelperSnapshot` carries an open interface's places, models, hidden flags and window title, because Quest Helper solves puzzles from them.
- **Clicks on any widget:** `sendClickComponent`, `sendClickComponentWithOption`, `sendClickInterfaceOption`, `sendWidgetDrag`, `sendLocalTrigger` and
  the other click builders; `sdk.client.write.send(message)` is the generic fallback.

Limit: the model starts when a player is first tracked, so an interface opened before that is unknown. Bots are tracked from login.

## `sdk.data`: static game data a client also has

`sdk.data` is what the client's cache and the wiki say about things, read from TSPS's own definitions: items, combat spells,
prayers, equipment slots, specials, food. `sdk.data.item(id)` gives an item's name, bonuses, slot, weapon tab, value, options
and members flag; for a ranged weapon, `ranged` lists the ammunition it fires and its attack range (`{ ammo, selfAmmo, distance,
longRange }`): the ammunition from `RangedData`, the table ranged combat fires from, and the range as combat works it out for the
wielder (`WeaponProfiles.itemAttackDistance`: the cache's attack range; `longRange` is 2 more, at most 10, except for a weapon with no Longrange
fight type, the salamanders, whose `longRange` equals `distance`): a script chooses arrows for a bow before it wields it, as a
player reads the bow's wiki page. An id with no weapon slot, a noted item or a placeholder, has no `ranged` record (`null`). `tests/player-sdk-item-ranged.test.cjs` pins it.

## `sdk.data.cache.objectSites`: where things are on the world map

A player looks up where things are on the wiki's map, so `sdk.data.cache.objectSites({ name, near, radius, limit })` returns
`{ name, id, x, y, z }` for every placement of an object of that name anywhere in the world (nearest first with `near`):
banks, anvils, ranges, altars. It is static placement read from the server's own map, so it is always current.
A site the game refuses until a quest is done carries `quests` (Doric's anvil and whetstone: `["Doric's Quest"]`), from
`LOC_QUESTS` in `WorldLocations.PlayerSdk.js`, or from TSPS's own data where a gate is kept by name (`skills/data/furnaces.json` `quests`:
Cam Torum's Forge, `["Perilous Moons"]`); `tests/player-sdk-object-sites.test.cjs` keeps both in step with the plugin's gate.
An exact `name` that no clickable loc has also finds locs with no option that a player uses items on (the Cauldron of Thunder in
Taverley Dungeon). The index build records which names such locs have, so a name no loc has answers `[]` at once; the first query
for a real one walks the map once for its ids and the answer is kept. A RegExp reads only clickable locs.
A multiloc whose base type has no name (its look follows a varbit or varp, as the Restless Ghost's altar, 2146) is listed under
each of its variants' names and options, which the client's cache holds as the wiki does; which variant a player sees now is the
scene's to say, not the map's. A site listed under a look other than the multiloc's default (its first variant, the varbit or varp at
0) carries `variant: true`, so a caller can tell the look a player sees until something changes it from one they may never see: loc
10586 in Lumbridge Castle's courtyard (3220,3217) is a Bush by default and a Bank chest only by its varbit. A multiloc booth whose
default is "Bank booth" (27291, beside 18491 upstairs) carries none, nor does a loc with a name of its own.



## Coverage of the write side (clicks)

Every message a client can send in play has a click in the SDK, or a named reason it has none: `tests/player-sdk-click-coverage.test.cjs` fails on a new `ClientMessage` type (`ClientProtocol.ts`) that is neither built in `plugins/player-sdk` nor listed there with its reason (session messages, admin-only teleports, messages that share a server handler with a click we have). The generic fallback is `sdk.client.write.send(message)`.

## File layout: one place per kind

Every file in `plugins/player-sdk/` has one job. There is no "server" layer any more: the old `Server.PlayerSdk.js` / `BotServer`
(the `sdk.server` of the first design) is now `Queries.PlayerSdk.js` / `ClientQueries`, and its methods are the client reads and rules of `sdk`.

| Kind (see `API.md`) | File | What it holds |
| --- | --- | --- |
| **State a client holds** | `ClientView.PlayerSdk.js`, `ClientWidgets.PlayerSdk.js`, `ClientScene.PlayerSdk.js`, `ClientWorld.PlayerSdk.js` | The packet mirror (inventory, skills, varps, chat, prompts, shop and trade packets, widgets), the client scene (players and NPCs in view), and the world around the player built from them |
| **Reads** (raw, `sdk.client.read.*`) | `Sdk.PlayerSdk.js` (`getX` / `isX`) | One read per thing a client shows, answered from the mirror, the scene, or the cache and map |
| **Queries** (derived reads, `sdk.client.queries.*`) | `Queries.PlayerSdk.js` (`ClientQueries`, hidden as `sdk.queryEngine`) | `canAttack`, `maxHit`, `inMulti`, `canWear`... computed from client inputs only (pure rules take plain inputs, the client side feeds them) |
| **Writes** (raw, `sdk.client.write.*`) | `Messages.PlayerSdk.js` builders + the `send*` methods of `Sdk.PlayerSdk.js` (their grouped names drop the `send`) | Exactly the message a client sends; builders read the mirror, never the live player |
| **Actions** (derived writes, `sdk.client.actions.*`) | `PlayerActions.PlayerSdk.js`, `Movement.PlayerSdk.js`, `Travel.PlayerSdk.js` | Writes and waits composed |
| The grouping itself | `Groups.PlayerSdk.js` | Which flat method of the implementation classes is which `sdk.<group>.<name>` (one table, built from `CLIENT_READS`, `READ_SOURCES` and the method names) |
| The decoded frames | `Scene.PlayerSdk.js`, `Sync.PlayerSdk.js`, `Frames.PlayerSdk.js` | The scene a client builds from its frames (players, NPCs, locs, boats, the region and its instance palette), with the client's own decoders ported to JS |
| Admin views (never a script) | `plugins/agent/mcp/WorldLists.AgentMcp.js` | The server's own lists around a player, for the agent MCP's context only (moved out of the SDK) |

### Where each live fact comes from

* **Own inventory, equipment, skills, run energy, special attack, prayers, quick prayers, shop, trade, creation menu, dialogue, prompts**: the packets the server
  sent the client (`ClientView` records, `ClientWidgets` wire tap). The shop is the `SHOP_OPEN` packet (stock, prices, currency), the trade is `TRADE_OPEN` /
  `TRADE_UPDATE` (both offers, accept flags), a dialogue is the mounted chatbox group with its texts, heads and option list (client script 58).
* **Own tile and plane, other players, NPCs**: the client scene (`ClientScene`), reduced to what a client draws.
* **Map objects, ground stacks**: the map and the loc and ground-item frames the client was sent (`Scene`, `Frames`); names and options from the cache.
* **Queries** (`sdk.client.queries.*`: `canAttack`, `inLevelRange`, `inMulti`, `maxHit`, `attackReach`, `canWear`, `canPray`, `canCast`): pure functions over those inputs. `canAttack` is
  the strict client rule (the target is a live player in view, not oneself, nobody else fighting either outside multi, and PvP ground by Wilderness level,
  the PvP world tag or an "Attack" player option); teams and arenas are the script's (the minigame scripts use capes, `otherTeam`). `maxHit` is the wiki
  formula without gear set effects.

### What still reads a live server object, and why

`tests/player-sdk-no-server-reads.test.cjs` holds a ceiling for each, and a new use fails it:

* the instance map layer (`mapLayer`): the template map the client's region rebuild loaded, for its collision and locs; `getInstanceTile` and `getTemplateTile` read the rebuild's palette;
* finding the SDK's own player object, and the agent MCP / bot host fallbacks (they act on any player; a script never takes them);
* own-player actions that are not client clicks (`HACKS`): they throw for a script.
* the route planner's map questions (`canReachObject`, `canReachEntity`, `routeExists`, `projectileClear`, the transport finder behind `planTravel`): they take the
  tile the client shows and the map layer it loaded (a stand-in with only a tile, a size and that layer, never the server player), and ask the map's collision.
  Doors and multi-locs (the Al Kharid toll gate) resolve from the varbits and varps the client was sent, and a walk through a door clicks the option `Doors.passName` picks (a toll before Open: the toll gate lists Open first, which only starts the guard's dialogue); a quest is complete when its varp or varbit has
  reached the cache row's end state, a diary tier by its complete varbit. An unlock only the server keeps (the axe stored at a canoe station) is not known to
  a client, so those transports count as locked;
* the client transport (`#dispatch`): a click is handed to the server's message queue, as a network read would.

What a script is handed is a **view** of `sdk` (`scriptView`, `Script.PlayerSdk.js`): `sdk.player()`, `sdk.core`, `sdk.owner` and `sdk.queryEngine` throw, so the server's
own player object is out of reach. Reads that were rebuilt from the mirror and the cache: `bestTool` (worn and carried items, skill levels, the tool tables,
members items from the cache; `{ among: ids }` answers for tools it could get, a shop's stock, held or not), `canTeleport` (busy, held in place, Wilderness level, teleblock; the destination's own rules answer when the player tries),
`fishingOption` (the spot's cache definition), `inWilderness` and `wildernessTile` (the attack rule's own ground: not the Ferox Enclave or another safe spot; a Tele Block still counts there, which `canTeleport` knows), `questComplete`, the transport requirements (levels, items, variables, quests and the Karamja diary from the packets). `agilityLap` is gone (a script counts what it crossed itself).

Shared script modules (the PvP engine) ask `server()` for the turn's reads: for a script that is its own `sdk` view, so only client reads,
with the same guards, reach them (`server()` resolves to `{ read, queries }` of the turn's sdk); the agent MCP's code gets the full queries.

## The namespace charter

Who gets what, and what never goes where. This is the target layout; it is built, and there are no aliases: the old top-level `sdk.read`, `sdk.queries`, `sdk.write` and `sdk.actions`, and the
old `sdk.client.read.<name>` paths of methods that moved to `sdk.data`, are gone (a script that names one gets an error that says the new path).

| Namespace | Belongs here | Never here | Who gets it |
|---|---|---|---|
| `sdk.client.read` | What a client sees: state from packets, what is on screen, the script's own notes | Static catalogues, rules, anything a client could not see | scripts, drafts, MCP, `sdk.llm` |
| `sdk.client.queries` | Rules derived only from `sdk.client.read` and constants (`canAttack`, `inLevelRange`, `questComplete`); a map or cache fact is reached through `sdk.data` | Lookup tables, live server reads, new direct reads of the cache or the collision map (ratchet: `tests/player-sdk-client-purity.test.cjs`) | same |
| `sdk.client.write` | Raw client messages and clicks | Anything that skips a click's own checks (`write.send` is off the model's tool list) | same |
| `sdk.client.actions` | Composed things a player does (walk, fish, bank), built from reads and writes | Server actions | same |
| `sdk.data.cache` | What the client cache defines: definitions, gameval names, map icons, object index, widget layout | Anything the cache lacks | scripts, plans, MCP |
| `sdk.data.db` | Generated wiki knowledge (osrsreboxed-db): items, monsters, drops, shops, slayer, prayers, weapon stats | Hand-edited files, anything the fork lacks | scripts, plans, MCP |
| `sdk.data.server` | Last resort: static facts only server content knows, exported to committed JSON by a script, with a written reason per entry | Live state, runtime content requires | scripts, plans, MCP; a ceiling that only goes down (goal: zero) |
| `sdk.llm` | A saved script's model; its tools are its own bot's `sdk.client` groups | Admin, plan, server, network, filesystem | saved scripts with a plan grant |
| `sdk.plan` | Orchestration: plans, triggers, deployment, `sdk.plan.brain` policy | Acting as a bot, calling the model | agent MCP only |
| `sdk.admin` | Setup, spawning, own-player hacks | Anything a script may use | agent MCP only |

Rules that make it enforceable:

- A script gets `sdk.client` and `sdk.data` (plus `sdk.llm` where granted) and nothing else. A plan gets `sdk.plan` and `sdk.data`, never `sdk.client`.
- `sdk.client.read` is client reads only: the `static` list in `READ_SOURCES` is empty and stays empty.
- Nothing under `sdk.data` requires a content plugin at runtime. Only the exporter (`scripts/player-sdk-data.cjs`) loads content, and its output is committed
  and checked for staleness by `tests/player-sdk-data.test.cjs`. The content requires still behind `sdk.data` are counted per file in `tests/player-sdk-data.test.cjs`; the count only goes down.
- Live state never goes in `sdk.data`; it stays a plan-side briefing parameter.
- A new fact goes in this order: a client read, script memory, a briefing or plan parameter, then `sdk.data`: cache, then db, then server (with a reason).
- Moving an entry between `cache`, `db` and `server` changes its call path; there is no alias, the old path is gone.

Open questions, answered: `sdk.llm` gets `sdk.data` as read-only tools only when a plan lists them (they are not on by default);
the script's own read called `client` keeps that name and is not `sdk.client` (its namespace is `sdk.client.read.client` after the rename);
model tool names stay `<group>_<method>` with the group one of `read`, `queries`, `write`, `actions` (and `data_<bucket>_<name>` for the data tools), so the `NEVER` list in `LlmTools.PlayerSdk.js` stays valid.

### Three layers: script, plan, host

| Layer | Does | Never | Guard |
|---|---|---|---|
| **Script** (`plugins/bots/bot-scripts`) | Client actions only: reads, queries, clicks and waits on `sdk.client`, static facts from `sdk.data` | Touch a server or core module, give itself items, set itself up, call `sdk.plan` or `sdk.admin` | `bot-scripts-sdk-only`, `bot-scripts-no-server-hacks`, `bot-scripts-no-admin`, `bot-host-allowlist` (no server or core require) |
| **Plan** (`sdk.plan`, `plans/*.json`) | Decides when anything happens: rows, `setup`, triggers, `onDeath`, `onKill`, `noBotDrops` (no currency from a bot-vs-bot kill), `kitDrops` (whether a player's kill of a bot pays the kit its plan gave it), `publicBotLoot`, `randomEvents`, `fullSpeed` (where the server treats bots apart), `retry` (what a failing script does next), parameters, briefings | Act as a bot, run inside a script | `plan-on-death`, `plan-on-kill`, `plan-no-bot-drops`, the plan tests |
| **Host** (`Host.Bots.js`, `Bots.plugin.js`, `Control.Bots.js`) | Carries out what the plan asks through the allowlisted primitives: log in, log out, apply a setup, restore a loadout | Listen to game events of its own, refill or restock, decide when, write to a player's state beyond its ceiling | `bot-host-allowlist` |

Guard tests for this split: `tests/bot-host-allowlist.test.cjs` (the host's events and primitives, the mutation ceiling that only goes down, no kill refill in the host, no server or core module in a script), `tests/plan-on-kill.test.cjs` and `tests/plan-on-death.test.cjs` (the plan runs it), `tests/player-sdk-client-purity.test.cjs` (`sdk.client` stays client-based). The tests make drift visible and make the plan the cheapest route; they cannot see logic put where they do not look. Details: [bot-deployment.md, "The host allowlist"](agents/bot-deployment.md#the-host-allowlist-what-the-bots-host-may-do).

### The rule for `sdk.client`, as enforced

`sdk.client` is what a client sees and does, built on the packets the server sent, the client scene and the script's own notes:

- **`read`**: server-sent state (the `ClientView` mirror, the client scene) and the script's own notes. No server object, no sending, no waiting (`player-sdk-read-sources`, `player-sdk-debt`, `player-sdk-groups`).
- **`queries`**: derived only from `client.read` and constants. A map or cache fact is not a client query: it is `sdk.data.cache|db`. The few queries that still read a definition or the map directly are counted per method in `tests/player-sdk-client-purity.test.cjs`, each with its reason; a method not listed has a ceiling of zero, and a ceiling only goes down.
- **`write`**: one client message each, built by a `Messages` builder, with no server lookups beyond the cache a client has too (counted in the same test).
- **`actions`**: composed from `read`, `queries` and `write`, plus waits (`player-sdk-groups`).

**Classification of what the audit found** (direct uses of `CacheDefinitions`, `ItemDefinition`, `NpcDefinition`, `ObjectDefinition`, `RegionManager` or the collision map in the implementation of a `read`, `queries` or `write` method; count today: read 5, queries 11, write 4, the `Messages` builders 9):

| Kind | Methods | Verdict |
|---|---|---|
| A fact of the map alone | `water` | **Moved** to `sdk.data.cache.water` (no player, no layer). |
| A map fact in the player's own map layer (an instance) | `tileBlocked`, `projectileClear`, `fireTileClear` | Stay queries: the answer depends on the layer the client loaded, so it is per player. Pinned. |
| An item's stat or requirement combined with the player's own worn gear | `weaponInterface`, `staffEquipped`, `onCooldown`, `getCombatStyle`, `maxHit`, `strengthBonus`, `attackReach`, `canWear` | Stay: the player's own state is the input. To go to `sdk.data.db` item stats when the db carries the field. Pinned. |
| A definition the client's cache also has | `canReachEntity`, `fishingOption`, `bestTool`, `getWorldEntities` | Stay, pinned; candidates for `sdk.data.cache`. |
| The cache to pick the option index a click names | `sendInteractLoc`, `sendInteractNpc`, `sendBankWear`, the `Messages` builders | Stay: a client has the same cache when it builds the click. Pinned. |

### Status of the charter, and how to move an entry between buckets

- **Built:** `sdk.data.cache|db|server` are real paths (`DataBuckets.PlayerSdk.js`); `sdk.data.server` answers from JSON that `scripts/player-sdk-data.cjs` exports (`plugins/player-sdk/data/`, `DataServer.PlayerSdk.js`), so nothing under `sdk.data` loads a content plugin at runtime for those entries; `tests/player-sdk-data.test.cjs` holds the freshness, the content-require ceilings and the server ceiling (31 entries, only down). `sdk.client` holds `read`, `queries`, `write` and `actions`; a script's `sdk` shows `client`, `data` and `llm` (when granted) and never `plan` or `admin`; a plan gets `sdk.plan` and `sdk.data`.
- **No aliases:** there is no top-level `sdk.read`, `sdk.queries`, `sdk.write` or `sdk.actions`, and no deprecated path for a method that moved to `sdk.data` or `sdk.client.queries`; every call site in the repo (bot scripts, plans, tests, docs, skills) uses `sdk.client.<group>.<name>` and `sdk.data.<bucket>.<name>`. External scripts must migrate; the error a script gets names the new path.
- **Moving an entry:** (1) to the cache or the db: implement it from the cache definitions or the osrsreboxed-db data, change its bucket in `DATA_METHODS` (`Reads.PlayerSdk.js`), rename its reason key `data.<bucket>.<name>`, regenerate (`node scripts/player-sdk-api.cjs`). (2) A new `server` entry needs an exporter case in `scripts/player-sdk-data.cjs`, a reason that says why neither cache nor db has it, and the ceiling in the test may not go up.
- **Moving a client query to `sdk.data` (what `water` did):** add its name to `DATA_METHODS` (`Reads.PlayerSdk.js`), remove it from `CLIENT_READS` and `MOVED_TO_QUERIES`, move its reason key from `queries.<name>` to `data.<bucket>.<name>` in `Reasons.PlayerSdk.js`, change the call sites from `sdk.client.queries.<name>(...)` to `sdk.data.<bucket>.<name>(...)`, regenerate `API.md`, and lower the method's ceiling in `tests/player-sdk-client-purity.test.cjs`. There is no alias: the old path is gone.
- **Why `server` stays small:** it is the one bucket that depends on our content; every entry there is a fact a fork's content could change, so each is exported, reviewed and counted, and the goal is none.

## The namespaces: what is and is not allowed

`sdk` is purely what a client can see and do. The four `sdk.client` groups are the client; `sdk.plan` and `sdk.admin` are not. `sdk.llm` is the one group of `sdk` that is not a client's: a granted server capability (`sdk.plan.brain`), for saved scripts only, absent elsewhere (a script feature-detects it), whose model reaches only the bot's own four groups. Each rule below has a test.

| Group | May | Must never | Guard | Reason recorded in |
|---|---|---|---|---|
| `sdk.client.read` | The packet mirror (`ClientView`), the client scene, the cache and map, the script's own notes. A new read needs a source in `READ_SOURCES`. | Touch a server object, send a message, wait. | `player-sdk-read-sources`, `player-sdk-no-server-reads`, `player-sdk-debt`, `player-sdk-groups` | `Reasons.PlayerSdk.js` (`<group>.<name>`), shown as "Why here" in API.md |
| `sdk.client.queries` | Call reads and other queries, or constants. | Send, wait, read the server, use a fact a client could not see. | `player-sdk-groups` | `Reasons.PlayerSdk.js` (`<group>.<name>`), shown as "Why here" in API.md |
| `sdk.client.write` | Send exactly one client message, built by a `Messages` builder that reads only the mirror. | Send more than one message, wait, compose steps, decide anything. | `player-sdk-groups` (the multi-message list is empty), `player-sdk-click-coverage` | `Reasons.PlayerSdk.js` (`<group>.<name>`), shown as "Why here" in API.md |
| `sdk.client.actions` | Compose writes, queries and reads, and wait. Return `{ success, message }`. | Reach the server, `sdk.plan` or `sdk.admin`, or call a flat method. | `player-sdk-groups` | `Reasons.PlayerSdk.js` (`<group>.<name>`), shown as "Why here" in API.md |
| `sdk.llm` | Ask the model the plan granted this bot; give it tools of the bot's own `sdk.client` groups, within the plan's set. | Exist in a draft or `execute_code`; reach admin, plan, the server, the environment or the network; send a `::` command. | `player-sdk-llm-tools`, `player-sdk-llm-script`, `player-sdk-audit` (`llm`) | `Reasons.PlayerSdk.js` (`llm.<name>`) |

For all four `sdk.client` groups: a new method goes into the one group it belongs to (if it fits two, split it: a click is a write, the steps around it an action); it needs a test and a regenerated `API.md`; and a fact no client could see goes to the plan as a parameter, never into `sdk`.

Examples. `sdk.client.read.getInventory()` (packets), `sdk.data.cache.objectSites(query)` (the map), `sdk.client.queries.canAttack(h)` (reads and rules), `sdk.client.queries.findPath(a, b)` (the map), `sdk.client.write.useItem(slot, option)` (one `inventory_use` message), `sdk.client.actions.walkTo(x, y)` (click, wait for arrival, check), `sdk.client.actions.withdrawItem("Logs", 5)` (open-bank check, the click, the typed amount, the wait).

### `sdk.plan`: the orchestrator

`sdk.plan` is not a client group: it decides who plays what, where and when. Rules (most are in AGENTS.md):

* **Who may use it:** the agent MCP's code (`execute_code`, and the code a `bot_plan` run executes) to prototype orchestration, such as a new trigger, and the bots host. `get plan()` has the same gate as `get admin()` (`allowAnyPlayer === "any"`) and returns the plan machinery (`plugins/player-sdk/plan/Plan.PlayerSdk.js`, bound to the host once by `Plan.useHost`, so `sdk.plan` and the `bot_plan` tool share one engine). A saved script, a saved plan, a `define_script` draft, a sandboxed run and a client get a throw (`tests/player-sdk-plan-access.test.cjs`, `tests/player-sdk-script-view.test.cjs`). **Drafts get neither `sdk.admin` nor `sdk.plan`.**
* **What belongs in it:** rows, variables and triggers; setup at login and mid-run; live parameters and chat sent to running scripts; facts only the server knows, handed to a script as a parameter or through a game channel (chat, clan chat, a trade).
* **What never does:** what a single player does (that is a script), a client read or click, plan logic inside a script or a trigger.
* **Extending it:** a general optional capability other plans could use, backward compatible, with a test and docs; never a one-off, never code beside a plan. Prototype it in `execute_code` with `sdk.plan.defineTrigger(...)`, ship it as a registered trigger or a plan ([how](agents/bot-deployment.md#extending-sdkplan-adding-a-trigger-or-an-orchestration-function)). Plans stay JSON in `plugins/bots/plans` (`tests/bot-scripts-plans.test.cjs`).
* **Naming:** a thing that runs is a plan. A plan of one bot is `<script>_solo`; only a solo plan has `Run on`; a plan of several bots has none (`tests/bot-scripts-plans.test.cjs`).

### `sdk.admin`: the agent MCP's own

Who may call what, per namespace and per method: [the access table in API.md](../plugins/player-sdk/API.md#who-may-call-what). **Decision: `define_script` drafts do not get `sdk.admin`.** A draft runs through the script runtime, which hides admin, so it follows the saved-file rules; `execute_code` is the route for prototyping with admin.

Setup, spawning, acting on any player, the server's own lists. Only the agent MCP's code (`execute_code`, `bot_plan op run`) has it; a script, a client, the MCP's player tools and sandboxed runs get a throw.

**Admin is for prototyping, and the move from draft to script file is where it must go.** `execute_code`, `bot_plan op run` and `define_script` drafts may use `sdk.admin` freely (a draft runs on a bot through the script runtime, which hides admin, so a draft that needs admin is tried in `execute_code` first). A saved script file in `plugins/bots/bot-scripts` and a saved plan in `plugins/bots/plans` never reference `sdk.admin` or `sdk.plan` (`tests/bot-scripts-no-admin.test.cjs`); `bot_plan op save` refuses drafts. A fact only the server knows reaches a shipped script as a plan parameter or through a game channel, never through `sdk`. `sdk.client.read.*` and `sdk.client.queries.*` never fall back to a server object for another player: `sdk.admin.hitpoints(other)` reads the server, `sdk.client.read.hitpoints(other)` reads what the client shows (the health bar).

### How to extend each namespace

**A method without a recorded reason fails the build** (`tests/player-sdk-reasons.test.cjs`), so no namespace can be extended arbitrarily. The reasons live in one place, `plugins/player-sdk/runtime/Reasons.PlayerSdk.js` (`<namespace>.<name>`), and print as the **Why here** column of [API.md](../plugins/player-sdk/API.md#who-may-call-what). The test also fails on a missing, placeholder or stale reason (a read whose source differs from `READ_SOURCES`, a write naming a message that is gone, a query derived from a read that no longer exists). Every addition regenerates `API.md` (`node scripts/player-sdk-api.cjs`).

| | Does it belong here? | The reason must say | It needs | It must never |
|---|---|---|---|---|
| `sdk.client.read` | Could a client see it? | its source (`packets`, `static`, `rule` or `own`) and the packet state, cache file or map that feeds it | a classification in `Groups.PlayerSdk.js`, a source in `READ_SOURCES`, a test, the guards `player-sdk-read-sources`, `player-sdk-no-server-reads`, `player-sdk-debt` | touch a server object, send a message, wait |
| `sdk.client.queries` | Could a client work it out from what it sees and the game's rules? | which reads and rules it is derived from | a classification, a test, `player-sdk-groups` | send, wait, read the server |
| `sdk.client.write` | Could a client do it, as one click? | the one client message it sends | a `Messages` builder, a click-coverage entry (`player-sdk-click-coverage`), a classification, a test | send more than one message, wait, decide anything |
| `sdk.client.actions` | Is it writes, queries and waits composed? | the writes, queries and waits it composes | a classification, a test, `player-sdk-groups` | reach the server, `sdk.plan` or `sdk.admin` |
| `sdk.data.cache` | Does the client's cache define it? | the cache file or definition that answers it | an entry in `DATA_METHODS.cache`, a test, no live state | read a player, a live object or a content plugin |
| `sdk.data.db` | Does osrsreboxed-db carry it? | the db table and field | an entry in `DATA_METHODS.db`, a test | be hand-edited |
| `sdk.data.server` | Only if neither cache nor db has it | why neither has it | an exporter case in `scripts/player-sdk-data.cjs`; **the ceiling in `tests/player-sdk-data.test.cjs` may not go up** | require a content plugin at runtime |
| `sdk.llm` | Is it the model a plan grants a saved script? | which plan grant it follows | `player-sdk-llm-tools`, `player-sdk-llm-script` | reach admin, plan, the server or a `::` command |
| `sdk.admin` | Is it server-only, and for prototyping? | why only the server knows it, and what a script does instead | an entry in the generator's "use instead" map, a test, `bot-scripts-no-admin` | appear in a saved script or plan; a script gets a throw |
| `sdk.plan` | Is it about who plays what, where and when? | why it is orchestration, and that it is optional and backward compatible | the rules and the "record the reason" step in [bot-deployment.md](agents/bot-deployment.md#extending-sdkplan-adding-a-trigger-or-an-orchestration-function), a test | be called from a saved script, plan, draft or sandbox |

Steps: (1) decide the namespace with the first column (a click is a write; the steps around it are an action; a fact no client could see goes to the plan as a parameter, never into `sdk`); (2) implement it; (3) add its classification and what the third column lists; (4) add its reason to `Reasons.PlayerSdk.js`; (5) run `node scripts/player-sdk-api.cjs` and the `player-sdk-*` tests.

### Script, plan, `sdk.admin` or a client group?

| I need to... | It is | Why |
|---|---|---|
| I need a bot to think with a model | the plan grants it (`sdk.plan.brain`, a row's `brain`); the bot's saved script asks (`sdk.llm`) | `sdk.llm` is the one group of `sdk` that is not a client's: a server capability the plan grants, for saved scripts only, absent elsewhere (a script feature-detects it). The model acts only through that bot's four client groups, within the plan's tools and limits, and fails closed; [how](agents/bot-deployment.md#giving-a-bot-an-llm-brain-sdkllm-and-sdkplanbrain) |
| Know my inventory, who is nearby, what a dialogue says | `sdk.client.read` | A client shows it |
| Know whether I can attack that player, the best axe, a route | `sdk.client.queries` | Derived from reads |
| Click one thing (use an item, a dialogue option) | `sdk.client.write` | One client message |
| Walk to the bank, open it, deposit | `sdk.client.actions` | Clicks and waits composed |
| Decide what one player does next, reacting to the game | a script | One player's brain |
| Give a bot items, levels or a kit | the plan (`setup`) | A player cannot give himself items |
| Tell bots where the other bot is, who leads | the plan (a parameter, or chat) | A player could not know it |
| Start ten bots at a place at a time | the plan (rows, `trigger`) | Who plays, where and when |
| Teleport a test player, read any player's state | `sdk.admin` | The agent MCP only |
| Try a new trigger or orchestration step before it ships | `sdk.plan` in `execute_code` | Prototype there; ship it as a plan (JSON) or a registered trigger. A saved script, a saved plan and a draft never call `sdk.plan` |

### What is left: no open debt, the remaining server reads and their reasons

**The debt is closed.** A bot the SDK watches is sent the frames a client is: its session has a frame tap (`PlayerSession.addFrameTap`), a
watched session counts as observed (`isObserved`: `World.shouldRunNetworkUpdates` runs for it and its player wakes regions), and
`BotPlayerSession` passes every frame to the tap. The mirror decodes them with the real client's decoders, ported to JS:
`Sync.PlayerSdk.js` (the bit stream, player and NPC update, appearance) and `Scene.PlayerSdk.js` (tick, `REBUILD_NORMAL` / `REBUILD_REGION` with
the instance palette, `LOC_ADD_CHANGE` / `LOC_DEL`, `REBUILD_WORLDENTITY` / `WORLDENTITY_INFO`, `PLAYER_SYNC`, `NPC_INFO`), `Frames.PlayerSdk.js`
(ground items). So players, NPCs, objects, ground stacks, the own tile, instance tiles and boats are what the client was sent.

* **A tap that joins mid-stream** (a connected client already streaming, or a bot whose updates started before its tap) is sent a stream of
  its own from the next flush, as a second client watching the player would be: its own encoder state, starting as a login does. The
  main stream's sync frames are not passed to it (`tapMainFrame`), and the connection's frames are unchanged (`tests/player-sdk-sync.test.cjs`).
* **A tap that loses its place** (a frame it cannot decode) starts its scene again and asks for a fresh stream (`restartTapStream`), at most
  once in 10 ticks; the failure is logged once per session, with the frame's opcode, size and the syncs decoded before it.
* **Cost, measured** (100 roaming bots in one spot, all in each other's view, steady state, 60 ticks, `server_perf`, same machine as the
  earlier numbers): 81 ms a tick average (max 140) against 43.6 ms with no frames for bots: about 38 ms, 6% of a 600 ms tick. Most of it is
  the server encoding each bot's player sync (14 ms) and building player views (13 ms), the cost of one more client; decoding in JS
  (`network.frame_taps`) is 9.5 ms. Only bots running an SDK script are watched; the rest are sent nothing, as before.

`tests/player-sdk-debt.test.cjs` still counts every place the SDK touches a live server object, per file and per kind, each with its reason;
a ceiling only goes down, and the files a script's reads go through hold none of the entity, instance, boat or own-tile kinds. What stays:

* **Handles**: the SDK's own player and the objects behind an index or name the client knows, for identity only.
* **The map layer of an instance** (`mapLayer` in `ObjectReach.PlayerSdk.js`): the template map the client's region rebuild loaded, taken for
  its collision and locs, and only when the client was told it is in one.
* **The NPC map** (`NpcClusters`): where NPCs spawn, read once as static world knowledge. A multi-NPC (a nameless parent the client draws as
  one of its cache `transforms`, chosen by a varbit) is indexed by every form a player could see, never by its "null" name (#8289).
* **The agent MCP's, the plan's and the bot host's branches** in `Queries`: reads of a player who is not the script's own (`sdk.admin`, the plan's rosters,
  and which instance a player is in: Pest Control's area is on the real map, so its client is not told of one).
* **The transport** (`#dispatch`) hands a click to the server's message queue, as a network read would; that is the connection, not a read.

**Known gaps, named (not hidden reads, but a client does more than this):**

* **Collision for routes** is what the client builds (`ClientCollision.PlayerSdk.js`): inside its scene the map, or an instance's palette
  templates, with every loc frame it was sent laid over it; beyond the scene the cache map alone (`RegionManager.getMapClipping`). The
  server walks each player on the same collision (`RegionManager.playerObjectLayer`). Not on it yet: `tileBlocked`, `fireTileClear` and
  `projectileClear`, which differ only on a tile with an object hidden from or shown to one player.
* **Frames not decoded yet**: `REGION_REPLACEMENT` / `REGION_REPLACEMENT_COMPRESSED`, `LOC_ANIM`, `LOC_MERGE`, `MOVEMENT_POSITION`, `SOUND`.
* **Hints, graphics and projectiles are recorded at the `PacketSender` method**, not decoded from bytes: content that sends one as a raw frame
  past the sender is not seen. Chat is complete: a line a recorded method sends is kept from the call, and every other chat frame (the
  friends chat, clans, Group Ironman, private messages, trade and duel requests, which content sends raw) is decoded from the frame
  (`Frames.decodeChat`), as types `channel`, `clan`, `public`, `private`, `private_out`, `request`, `game` or `typed` (a game line on
  another chat type). `from` is `null` for a line without a sender, such as a game message. Otherwise it is the name as the
  chatbox shows it, with an `<img=N>` tag before the name for each chat icon. Use `from?.replace(/<img=\d+>/g, "") ?? null`
  to strip the tags and keep senderless lines as `null`. Only compare or reply to a name when one is present.
  The clan frames (`CLAN_SETTINGS_FULL` / `_DELTA`,
  `CLAN_CHANNEL_FULL` / `_DELTA`) are decoded into the mirror's clans (`Frames.applyClan`).
* **A watched bot is flushed only once it has a world slot.** A plan's script starts as the bot is spawned, before the world adds it; a
  sync encoded then was for index 0, and the bot never decoded another (it never saw its foe). `PlayerSession.flushClient` now waits for
  the slot (`tests/player-sdk-sync.test.cjs`). A tap that still loses its place resyncs, at most once in 10 ticks, and logs it once.
* **Watching a bot keeps it playing.** The panel's Watch gives the bot a new session (read-only for the viewer). The bot's own clicks
  still run, and its frame taps move to the new session with a fresh encoder state, so what it opens while watched (the bank) reaches
  its mirror (`PlayerSession.takeFrameTapsFrom`, `tests/player-sdk-watched-bot.test.cjs`).
* **A script cannot starve the tick.** After 30 checkpoints in one tick, `checkpoint()` waits a tick, so a task loop whose actions all
  return at once lets the world run (`tests/player-sdk-scripts.test.cjs`).
* **Clicks** are checked against what the client shows: an object option must be one the client draws (multi-locs resolved by its
  variables), an NPC is clicked in the form its varbit gives, and no NPC or ground-item click goes while the client hides those options
  (`HIDE_NPC_OPS` / `HIDE_OBJ_OPS`) (`tests/player-sdk-client-options.test.cjs`).

## The final audit

`node scripts/player-sdk-audit.cjs [<file>]` (exits 1 on any misfit) checks every method of the six namespaces against the rules and writes the verdict table (method, namespace, `fits` / `open` / `misfit`, fix or blocker); `tests/player-sdk-audit.test.cjs` fails on any misfit. It checks, per method body: a read sends nothing and is not derived from a query, an action or a write; a query does not click, wait or call an action; a write calls no query or action and sends a message (or says it sends nothing); only `sdk.admin` and `sdk.plan` reach the orchestrator; a read's reason names the source `READ_SOURCES` records (so a reason whose source or namespace no longer matches the code fails, proved by delete-one drills in the test); an admin reason says why only the server knows it. No method is open: the audit's server kinds are the debt test's, and a body that answers the own player from the mirror before any server branch (the agent MCP's and the plan's) fits; `OPEN` in the test is empty, so a new server read in a script's path fails it. Run the audit for current counts. `read.setAttribute` is the one client write kept under `read` on purpose (a script's own notes under `script:` keys only, `Reads.PlayerSdk.js`).

## Coverage drift report

From `server/` after a build, `node scripts/player-sdk-coverage.cjs` reports the state methods sampled on the real sender,
the few whose fields are decoded back from the bytes and compared (the rest are checked only for a frame and a mirror change),
the exclusions, click builders and cache readers. It runs its own set of tests, four files at a time, and exits nonzero when a
guard fails or a state method has neither a sample nor a reason. `yarn test:player-sdk` runs it with the API check, the audit and the focused tests. Run it separately from a full suite. For the exact
file list see [the coverage script](../scripts/player-sdk-coverage.cjs). Check the
[handoff](player-sdk-handoff.md) for the broader runtime and plan checks.

## Known test failures, and whose they are

Checked against the merge-base `06102e437c` (a worktree built there):

* `bank.test.cjs` "price checking quantities" and the Cook's Assistant milk test pass at the merge-base and fail only with upstream's later files (`PriceChecker.plugin.js` from `87df6e9720`, `CooksAssistant.Quest.js` from `754d792d68`). They come from commits merged from main, not from the SDK.
* `world-admin-rank-ui.test.cjs` needs `jsdom`, which is a client dependency that is not installed in the cloud container (environmental).
