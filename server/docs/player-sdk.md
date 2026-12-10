# Player SDK (design)

> Writing a script? Start with [docs/agents/bot-scripts.md](agents/bot-scripts.md).

Status: **built**. The SDK and the player script framework (BotScripts) are the server's one bot
system: PvP, skilling, the Living World, minigames, companions and stress tests are all player scripts.

One API for controlling a player, shared by the agent MCP and the server's bots. It
copies the shape of [rs-sdk](https://github.com/MaxBittker/rs-sdk)'s two layers (`sdk.*` and
`bot.*`), but runs inside the tsps server: no game client, gateway or WebSocket per bot.

## Names

| Name | Means |
| --- | --- |
| **Player SDK** | The package, `plugins/player-sdk`: the one API for controlling a player. Reference: `plugins/player-sdk/API.md` (generated) |
| **`sdk.*`** (the *client layer*) | What a client has: reads of the player's view, single clicks (`send*`), waits |
| **`bot.*`** (the *action layer*) | Whole actions built from the client layer (`walkTo`, `interactLoc`, `openBank`...), each returning `{ success, message }` |
| **`sdk.server.*`** | Bot-only server facts and requests on the same `sdk` object; not a numbered layer and not available to the agent MCP's `execute_code` |
| **Player script** | One file that says what a player does; built with `definePlayerScript` |
| **BotScripts** | The plugin (`plugins/bot-scripts`) that hosts player scripts: bots, plans, `::bots`, `::bot`, the MCP's bot tools |
| **Bot** | A player nobody is logged in as, running a player script |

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
5. **Bots are plugins.** Every bot is a player script in one standard format, registered by a
   plugin; the bot runtime spawns and runs it, and the MCP can run it on a test player.

## Non-goals

- Vision, map editing, cache, perf, quest helper and the other non-player MCP tools. They
  stay as they are.
- rs-sdk's architecture (gateway, browser or lite client per bot, state over the network).
- Things no player can do (spawning a loadout, placing a bot at its start tile). Those stay
  in the bot runtime as setup steps, outside the SDK.

## The two layers

### `sdk`: state and single clicks

Mirrors rs-sdk's `PlayerSDK`. Everything is synchronous except the waits.

- **State reads**, answered straight from server memory and limited to what this player's
  client could see (the same radius and visibility the client gets; nothing about other
  players that the client doesn't show):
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
  it. `planTravel(x, y, z, { exact?, avoid? })` plans anywhere on the main map, the way the MCP's
  `travel_to` does: walking joined by the live game's doors, stairs, ladders, shortcuts, boats
  and other transports this player meets the requirements of (legs of `walk` tiles and
  `transport`s; `needs-requirements` lists what the only ways need). `clickTransport(transport)`
  clicks a planned transport's loc or NPC. `isDoorTemporarilyBlocked` and `blockDoorTemporarily`
  let `walkTo` route around a door that would not open, as in rs-sdk.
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
- **Anything else:** `sdk.send(message)` sends any player-input client message (see
  [Completeness](#completeness)); `getInterfaces()`, `getWidgetText(id)`,
  `getWidgetItems(id)`, `getVarp(id)`, `getVarbit(id)`, `getWorldEntities()`,
  `getProjectiles()`, `getGraphics()`, `getHintArrow()` read what the client was told.
- **Op feedback:** `state.opFeedback` counts ops the server rejected (as rs-sdk's does), so
  a script can tell "sent" from "applied".

As in rs-sdk, a successful `send*` means the message was queued for the player's turn, not
that it had its effect.

### `bot`: complete tasks that check their result

Mirrors rs-sdk's `PlayerActions`, built only from `sdk` calls (never core). Each returns
`{ success, message, ... }` from what it observed: logs gained, the tile reached, the bank
open.

Movement and interaction: `walkTo`, `openDoor`, `talkTo`, `interactNpc`, `interactLoc`,
`pickpocketNpc`, `pickupItem`, `dropItem`, `useItemOnLoc`, `useItemOnNpc`.
UI: `dismissBlockingUI`, `navigateDialog`, `waitForDialogClose`, `closeInterface`.
Bank and shop: `openBank`, `closeBank`, `depositItem`, `withdrawItem`, `openShop`,
`closeShop`, `buyFromShop`, `sellToShop`.
Combat and equipment: `attack`, `attackPlayer`, `castSpell`, `castSpellOnPlayer`,
`equipItem`, `unequipItem`, `getEquipment`, `findEquippedItem`, `eatFood`,
`activatePrayer`, `deactivatePrayer`, `deactivateAllPrayers`.
Skills: `chopTree`, `mineRock`, `burnLogs`, `fletchLogs`, `craftLeather`, `smithAtAnvil`,
`craftJewelry`, `enchantItem`, `stringAmulet`.
Trade: `tradeWith`, `offerTradeItems`, `acceptTrade`, `declineTrade`, `trade` (a whole
trade in one call: request, offer, check what the other side offers, accept both screens),
`serveTrades` (keep accepting trades that match a rule, for a bot that buys or sells).
Grand Exchange, against tsps's own exchange (`plugins/interface/GrandExchange.plugin.js`):
`openGE`, `searchGE`, `placeGEOffer`, `cancelGEOffer`, `collectGEOffer`, `collectGE`.
Onboarding: `skipTutorial`, which in tsps answers a new account's first-login screens (the
character designer, Ironman setup, an unstarted league tutorial) as the MCP's `login` does.
Waits: `waitForSkillLevel`, `waitForInventoryItem`, `waitForIdle`.

`walkTo(x, y, tolerance?, { z?, run?, timeoutTicks? })` goes anywhere a player can walk to. On
its own floor it uses the long-route planner (`LongRoutePlanner.PlayerSdk.js`, also the MCP's
`plan_route`) and opens doors by clicking them. On another floor, or where no walk gets there
(the goal behind a wall, across water), it travels: `planTravel`'s route, its walking done tile by
tile and each transport clicked (stairs, ladders, trapdoors, shortcuts, boats), routing around one
that doesn't take it where the route says. The planner is `plugins/player-sdk/Travel.PlayerSdk.js`,
shared with `travel_to`. A way that needs what the player hasn't got (Agility for a shortcut, a
quest for a boat) is not taken; when it is the only way, `walkTo` fails with
`needs_requirements` and lists them. The result's `legs` say what was walked and taken. A
transport that asks a question (a boat's fare) stops the walk with `dialogue`: answer it, then
call `walkTo` again.

This is rs-sdk's whole `PlayerActions` set. Only its connection methods are left out, since
there is no connection to manage. `bot` is open-ended: methods and modules are added
whenever a script needs one (see [Completeness](#completeness)), and nothing in a later PR
has to change what is already there.

### Where tsps differs from rs-sdk

| | rs-sdk | tsps |
| --- | --- | --- |
| Coordinates | `x`, `z` (north), `level` | `x`, `y`, `z` (plane), as everywhere else in tsps and the MCP |
| Objects | "locs" | Kept as `Loc` in the API for parity; they are tsps map objects |
| State | A snapshot the client publishes | Read on demand from the server; `getState()` builds a full snapshot only when asked |
| Waiting | Wall-clock timeouts | Game ticks |
| Language | TypeScript, Bun | Plain JS plugin modules with JSDoc types, like the rest of `plugins/` |

## Completeness

The rule: **anything a real player can do, a script can do.** The two layers get there
differently.

### `sdk` is complete by construction

A player can only act through client messages and only knows what the server sends their
client. So `sdk` covers both of those whole, not a hand-picked list:

- **Every client message.** `sdk.send(message)` accepts any player-input type
  `decodeClientPackets` produces (`widget_action`, `widget_target`, `widget_drag`,
  `world_entity_option`, `set_heading`, `dialogue_input`, `clan_channel_action`,
  `friends_chat_action`, `emote`, `int_setting`, `plugin_message`, ...). The typed `send*`
  methods are shorthands over it. Session plumbing (`login`, `handshake`, `hello`, `ping`,
  `raw`, `character_*`, `logout` is `sdk.logout()`) is not exposed.
- **Everything the client is told.** State is a mirror of what `PacketSender` sends this
  player, recorded per player as the MCP's `track` already does for varbits, varps and
  interfaces, extended to all of it:
  - interfaces: what is open where, widget text, hidden/shown, item containers shown in
    widgets (a raid party list, a reward chest, a shop);
  - varps and varbits, so any state the UI shows is readable;
  - chatbox: dialogue pages and options, number/text/name input prompts, game messages, chat;
  - world: NPCs and players with their animations, overhead prayers, hitsplats and health
    bars, spot graphics, projectiles, map objects, ground items, world entities (boats),
    hint arrows;
  - plugin messages the server sends to the client's own UI.
- **A coverage test.** It fails when `decodeClientPackets` gains a player-input type that
  `sdk.send` does not accept or document, or `PacketSender` gains an output that state
  does not mirror. New content therefore can't silently fall outside the SDK.

Boss mechanics (dodging a projectile, stepping off a graphic, switching prayer on an
animation) need the combat visuals above, which is why they are part of state and not left
to a later PR.

### `bot` grows with content

`bot` is convenience and is never "done". It starts with the rs-sdk set and gains domain
modules as scripts need them, each built only on `sdk`:

| Module | Examples |
| --- | --- |
| `bot.sailing` | board, take the helm, set heading, sail to, dock |
| `bot.party` | open a raid or minigame party board, create, join by leader, leave, ready up |
| `bot.teleports` | spells, jewellery with sub-options, tablets |
| `bot.interfaces` | click a widget by text, Make-X menus, number/text prompts |
| `bot.social` | clan chat, friends chat, join a channel |
| `bot.minigames.*`, `bot.quests.*` | per activity, added when a script needs it |

A script can always drop to `sdk` for something no module covers yet.

### Where it can still be hard

- **Interfaces driven by the real client's own scripts (CS2).** Some UIs work out in the
  client what to send. A script has to send the same result itself, which needs that
  knowledge in a `bot` module; nothing on the server is missing.
- **Transports the table doesn't have.** `walkTo` knows the transports in
  `plugins/agent/data/transports.json` (imported from the live game) and closed doors on the
  map; a way only through something else needs the script to click it itself.
- **Timing.** A tick-perfect action is possible only with the `tick` style, not with async
  `bot` calls that wait between steps.

## How actions reach the game

Every `send*` builds a `ClientMessages` entry and hands it to the player's input queue. The
queue is processed at the start of the player's turn (`processTurnPackets` in
`net/NetworkBuilder.ts`), with the same animation-stall and coalescing rules as a real
client.

- **Players with a connection** (a browser, or an MCP `login` headless client): unchanged.
  This is `dispatchClientMessages` today, so the browser keeps rendering everything.
- **Bots:** `BotPlayerSession` has no input handling. The one core change is to move the
  turn queue and `dispatch` out of `ClientConnection` into a small input pipeline that both a
  real connection and a bot session use, and to register bots with it, so
  `dispatchClientMessages` works for bots too. Bots still send nothing to a client.
  Following rule 1, this is the generic core hook; nothing bot-specific goes into core.

A message sent during a tick is handled on the player's next turn, as a click would be.
Tick-driven bot code has to expect that one-tick delay.

## Who uses which layer

| Caller | Layer | Style |
| --- | --- | --- |
| Agent MCP: new `execute_code` tool | `bot` and `sdk` | An async script, as in rs-sdk |
| Agent MCP: existing player tools | `bot` / `sdk` | Same tool names, inputs and outputs, rebuilt on the SDK |
| Player scripts, `tasks` or `run` style | `bot` and `sdk` | Async (see [Player script framework](#bot-script-framework)) |
| Player scripts, `tick` style (PvP) | `sdk` | A synchronous `tick` per game tick: read state, send clicks |

### `execute_code`

Runs agent-written JS with `bot`, `sdk` and `args` in scope for one named player, as rs-sdk's
does: one execution per player (a new call cancels the running one), a time limit, captured
`console.log`, and a result of `{ ok, result, logs, error, elapsedMs, world }`. It only exists
when `AGENT_MCP=1`, on the localhost-only MCP port, the same trust as today's `command` tool.

One code runner serves both callers, in two modes:

- **Trusted** (the agent MCP): plain `vm` for scoping. It is not a security boundary, and
  does not need to be here.
- **Sandboxed** (`execute_code` with `sandboxed: true`: code that is not trusted):
  a separate V8 isolate (`isolated-vm`, `plugins/player-sdk/Sandbox.PlayerSdk.js`) with only `sdk`,
  `bot`, `log`, `params` and `state`: no `require`, no files, no network, no timers, no access
  to the server's objects. Memory is capped (64 MB), a synchronous loop is cut off after
  250 ms, and stopping the run disposes of the isolate. `sdk` and `bot` calls cross into the
  server as copied JSON and are answered for that one bot only; a predicate
  (`waitForCondition(s => ...)`) is called back inside the isolate.

Which runner a run uses depends on who wrote the code, not on what kind of bot it drives.
Player scripts are plugin code and the agent MCP is a localhost developer tool, so both are
trusted; code from anywhere else (untrusted) runs sandboxed.
isolated-vm is a native module: install it with `yarn add isolated-vm` in `server/`.
Without it, sandboxed runs refuse to start; they never fall back to the trusted runner.

### One bot framework

**BotScripts** (`plugins/bot-scripts`, on the player SDK in `plugins/player-sdk`) is the server's only bot
framework: bots that run player scripts and nothing else. Everything they do is a client click,
everything they read comes through the SDK. Beside the scripts it keeps the few rules a bot is
held to that a player is not: a bot killed in the Wilderness drops its kit only to the real player
who killed it, with blood money on a PvP world, and nothing otherwise (`DeathLoot.BotScripts.js`),
and a bot's fired ammunition never lands for players to pick up.

### One system for every BotScripts bot

Every BotScripts bot runs one player script with parameters, however it came into the world: the
`"BotScripts:population"` world config at startup, `::bot`, the agent MCP, or Living World. All
of them are listed and controlled through one place, `plugins/bot-scripts/Control.BotScripts.js`,
behind the `bot-scripts:control` custom event:

| Action | What it does | MCP tool | In game |
| --- | --- | --- | --- |
| `list` | every bot: script and parameters, what runs on it | `list_bots` | `::bot list` |
| `scripts` | the scripts a bot can run, with their parameters | `list_bot_scripts` | `::splayer scripts` |
| `deploy` | new bots on a script, with an account setup | `deploy_bots` | `::bot <script> [count] [params]` |
| `setup` | change a bot's account where it stands (below) | `set_bot_setup` | `::bot setup` |
| `assign` | a bot's script from now on, with parameters | `set_bot_routine` | `::bot assign` |
| `params` | change a running script's parameters; it starts again with them at once | `set_bot_params` | `::bot params` |
| `run` | a takeover run: code or a script on the bot, instead of its own | `execute_code`, `run_script` | |
| `release` | end a takeover or hold: back to its script | `release_bot` | `::bot release` |
| `hold` | stop everything and stand still until release | `hold_bot` | `::bot hold` |
| `remove` | log the bot out | `remove_bot` | `::bot remove`, `removeall` |
| `removeall` | log every BotScripts bot out | | `::bot removeall` |
| `play`, `unplay`, `playing` | a script on any online player (you too), stop it, what runs now | | `::bots` (Me, Scripts) |
| `plans` | the bot plans, each with what it has deployed | `list_bot_plans` | `::bot plans`, `::bots` |
| `plan-save`, `plan-delete` | add, replace or delete a plan | `bot_plan` | `::bots` |
| `plan-preview` | what a deploy would do (rows, bots, where, problems), starting nothing | `bot_plan` (op preview) | `::bots` Plans tab |
| `plan-deploy`, `plan-stop` | deploy a plan (rows without a location where you stand), stop it | `bot_plan` | `::bot plan deploy <id>`, `::bots` |

The same actions drive the **BotScripts window** (`::bots`, or `::bot` with nothing after it;
`interface/BotsWindow.BotScripts.js` with its layout in `interface/Layout.BotsWindow.BotScripts.js`). It has
four tabs, each a list on the left and the selected entry's settings on the right:

| Tab | What it shows | What you can do |
| --- | --- | --- |
| Bots | every BotScripts bot (a director such as `living_world` with the job it plays now), and you while a script runs on you | change a bot's script or parameters live (a yes/no or choice flips on click, anything else is typed; Reset restores the default), Hold / Release, Log out, All out; Stop for your own script |
| Scripts | every player script with a draft of its parameters | edit the parameters, choose who runs it (new bots where you stand and how many, you, or another player by name), Deploy, Defaults |
| Plans | every bot plan and what it has deployed | Deploy (rows without a location go where you stand), Stop plan, Delete, Save bots (saves the bots in the game now as a plan) |
| Me | Auto-skill, after the Living World bots' window: skills, then their jobs nearest first with how far and which way (or the level you still need) | tick a job, pick where (its spot or here) and the pace, Start runs the skilling script on you, Stop |

Running a script on yourself or another real player goes through the `play`, `unplay` and `playing`
actions: a BotScripts bot is assigned the script, anyone else runs it through the player SDK. The
world-admin panel's **Bots** section is the bots panel component on BotScripts
(`tools/worldadmin/BotScripts.WorldAdmin.js` answers `/api/bot-scripts` in the shape that component
reads, asking BotScripts only through `bot-scripts:control`; a script is an activity, and a script's
`routine` choices are its variants).

**Bot plans** (`Plans.BotScripts.js`) are named sets of deployments that start and stop
together: `{ id, name, description, rows }` with 1-12
rows, each `{ script, count, params, location?, setup?, prefix? }` (bots on a script; without a
location they log in where the plan is deployed). They come from defaults
(`living-world`, `varrock-oaks`, `wilderness-pvp`), from plugins (the `bot-scripts:plan` event,
`{ plan }`), and from `data/saves/bot-plans.json`, which plan-save and plan-delete write
(deleting a default or plugin plan hides it). A deployed plan remembers its bots; plan-stop logs
those out. `BotScripts:population` can name plans and bot groups to start at startup:
`["living-world", {"script":"living_world","count":20,"params":{"persona":"skiller"},"at":{"x":3222,"y":3218,"z":0}}]`.

**Director scripts.** A script with `next` in place of `tasks`, `run` or `tick` plays other scripts
in turn: `next({ username, isBot, params, state, previous, nowMs })` returns `{ script, params, forMs?, label? }`
and the host runs that as the bot's action until its time is up or it ends, then asks again
(`previous` says what it played and for how long). The bot keeps the director as its script, so the
window, the MCP and plans see one bot on it, with what it plays now (`describe().playing`). A
director can also choose who logs in (`accounts({ count, params, at })`: a name, account setup and
place per bot), act each turn (`turn`) and keep what a bot has before it logs out (`leave`). Outside
a host (a script played on a player) a director's picks run one after another in the SDK's runtime.

A bot's turn, each game tick (`Host.BotScripts.js`): its walking (a pending move, a ditch crossed
with the Cross click), its support (eating when hit, boosts, retreat: the PvP engine's), then its
script. A bot spawns on the nearest open tile to where it was asked for, with its account setup and
any script `prepare`/`enter` hooks (the PvP bots draw their profile and put their kit on there).

**Account setup.** What a bot knows, owns and has done is one plain object
(`plugins/bot-scripts/AccountSetup.BotScripts.js`), the same wherever it comes from: a
script's `setup`, a deployment (`deploy_bots`' `setup`, a startup group, a Living World account
logging in), a change to a bot in the world (`set_bot_setup`, `::bot setup <bot> <json>`) and a
scenario test's player.

```js
{
  skills:    { woodcutting: 30, attack: { xp: 1_000_000 } },     // level, or exact experience
  inventory: ["Bronze axe", ["Logs", 5], { item: 995, amount: 1000, slot: 27 }],
  equipment: ["Rune scimitar", "Amulet of glory(4)"],            // the slot comes from the item
  bank:      [["Coins", 100000], "Lobster"],
  quests:    { "Cook's Assistant": "complete", "Dragon Slayer I": 3, all: "complete" },
  spellbook: "ancient", hitpoints: 50, prayer: 43, runEnergy: 100,
  varps:     { 281: 1000 }, varbits: { 4596: 1 },
  location:  [3222, 3218, 0],                                    // spawn here; moves a bot in the world
  replace:   ["inventory", "equipment", "bank"],                 // empty these first (default: add)
}
```

Items are names or ids; a name means the tradeable item of that name when there is one (one
"Coins" is a quest item that does not stack). Quests take `complete`, `started`, `reset` or a
stage, and quest points follow. The whole setup is checked before anything changes: an unknown
item, a level over 99 or an item that cannot be worn refuses it all. A deployment applies the
script's setup first, then its own; a bot running a script starts it again after a change, so
it reads its new account.

**Takeovers.** Any run started on a bot from outside its own script (the MCP's
`execute_code` or `run_script`) holds the script while it runs and resumes
it when the run ends. With `then: "hold"` the bot stands still afterwards until it is
released. Interjections run beside the script and hold nothing.

## Player script framework

Every bot, scripted or agent-tested, is written the same way: a **player script**. One format,
registered as a plugin, runnable by the bot runtime and by the MCP.

### A script is a plugin

Each script is its own plugin file, so it is enabled, disabled, reloaded and marked
`members: true` (rule 6) like any other content:

```
server/plugins/bot-scripts/scripts/
  OakChopper.plugin.js
  VarrockGuardTrainer.plugin.js
  EdgevillePker.plugin.js
```

```js
const { definePlayerScript } = require("../../player-sdk/Script.PlayerSdk");

const oakChopper = definePlayerScript({
  id: "oak_chopper",
  name: "Oak chopper",
  capacity: 20,
  setup: { location: { x: 3166, y: 3416, z: 0 }, equipment: ["Rune axe"] },
  tasks: [
    { name: "bank logs", when: ({ sdk }) => sdk.getInventory().length >= 28, run: bankLogs },
    { name: "chop", when: () => true, run: chopOak },
  ],
});

async function bankLogs({ bot }) {
  await bot.openBank();
  await bot.depositItem(/logs/i, -1);
}

async function chopOak({ bot }) {
  await bot.chopTree(/^oak$/i);
}

module.exports = {
  name: "OakChopper",
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", ({ registerScript }) => registerScript(oakChopper));
  },
};
```

`register` stays attach-only (rule 3); the script is a module-level constant. Registration
goes through a custom event (rule 5): `sdk:collect-scripts`.

### `definePlayerScript` fields

| Field | Required | What it is |
| --- | --- | --- |
| `id`, `name` | yes | Unique id (lowercase, `_`) and the name shown in the bots panel |
| `members` | no | Members-only script; skipped on free-to-play worlds |
| `capacity` | no | How many bots may run it at once (default 20) |
| `setup` | no | The account a deployed bot starts with: an account setup (above), or a function of the resolved params that returns one, applied before the script starts and before a deployment's own setup; not an SDK action, since no player can do it |
| One of `tasks`, `run`, `tick` | yes | The behaviour, in one of the three styles below |
| `onStart`, `onStop` | no | Lifecycle hooks, given the script's context |
| `pvpEngine` | no | Its bots spawn as PvP bots (a profile, kit and hotspot drawn, the kit worn) |
| `progress(server)` | no | For a script deployed as a routine: given the bot's `sdk.server`, true when the bot is getting somewhere without moving, gaining or losing anything (a fight, for `pvp_fighter`), so the routine's stall check leaves it running |
| `on` | no | Event handlers: `death`, `chat`, `privateMessage`, `tradeRequest`, `attacked`, `levelUp` |

### Three styles, one runtime

1. **`tasks`** (the default for most scripts): an ordered list of `{ name, when, run }`. Each
   loop the runtime runs the first task whose `when` is true, then checks again. This is the
   standard RSPS/botting "task script" pattern. It keeps scripts small, and the bots panel
   and logs can show which task a bot is on.
2. **`run`**: one async function for scripts that are easier as a straight sequence, like a
   quest or a one-off errand. It is exactly what `execute_code` runs.
3. **`tick`**: a function called once per game tick, for reaction-critical bots (PvP). Deployed
   as a routine it runs inside the bot's turn, with an immediate SDK: clicks act at once and
   their result can be read in the same tick (see PvP bots). It should not await; a tick that
   returns a promise holds the next turn until it settles. Return `"stop"` to end.

All three get the same context: `{ bot, sdk, state, signal, log, args }`. `state` is a plain
object the script keeps between calls; `signal` is aborted when the bot is stopped, killed
or logged out; `log` writes to the server log and the run's status.

### What the runtime standardizes

So scripts don't each reinvent it:

- **Start and stop:** spawning, applying `setup`, starting the script, stopping it on
  `signal`, cleaning up on logout.
- **Errors:** a task or `run` that throws is logged with the task name; the bot backs off and
  retries (the existing `failureCooldownMs` behaviour) instead of the error escaping.
- **Stuck detection:** a bot that hasn't moved, gained XP or changed inventory for a set time
  is reported and restarted at its current task.
- **Blocking UI:** level-up dialogs are dismissed before every `bot` call, as in rs-sdk.
- **Status:** current task, last result and errors, kept on the bot (`list_bots`, `::bot list`).

### Running scripts from the MCP

The MCP gets `run_script { player, script, args? }`, which runs a registered script on a
player who logged in. An agent can write or change a script, run it on a test account and
watch it live in a browser before it is ever deployed to bots. `execute_code` stays for
one-off code.

The skilling routines are the `skilling` script's own data (below).

## PvP bots

The PvP bots are a player script, `pvp_fighter`
(`plugins/bot-scripts/scripts/PvpFighterScript.plugin.js`), deployed and controlled like any other:
`::bot pvp_fighter`, `deploy_bots`, `set_bot_routine`, `set_bot_params`, a startup group.

| Parameter | Choices | |
| --- | --- | --- |
| `profile` | `any`, `novice`, `standard`, `veteran`, `elite` | how well it plays: timing, switches, specs, freezes |
| `kit` | `any` or a kit id (`zerker_whip`, `elite_nh_ags`, …) | its stats and gear; a pinned kit is worn at once |
| `style` | `any`, `melee`, `range`, `hybrid` | draws a kit of that style |
| `hotspot` | `any`, `roaming` or a hotspot id | where it looks for fights |
| `until` | `forever`, `fight over` | `fight over` ends once the fight does (the overlay) |
| `fightsPerHour` | empty or a number | how often it starts a fight; empty for its hotspot's |

`any` keeps what the bot was given when it spawned, or draws one.

**Kits.** `scripts/pvp/data/pvp-kits.json` is one flat list of kits: an id, a weight, the stat
line and the gear and supplies (fixed items, choices, pools, a magic package). Nothing else is
said about a kit: its combat level, style (`hybrid` when it casts, `range` when its weapon fires
or is thrown, else `melee`) and whether it is free-to-play (normal spellbook, free spells, only
free items) are read from it (`PvpKits.BotScripts.js`). A hotspot's bots draw by weight from the
kits in its `combat` band, free-to-play ones at an `f2p` hotspot and members ones elsewhere
(the hotspots are `scripts/pvp/data/hotspots.json`: a place, a radius, the band, Smite only,
free-to-play, profiles, fights per hour; how many bots stand in one is a plan row's count);
roamers draw from every members kit, minigames by their tier's band. A kit may limit itself to
some profiles (`minimumProfileIds`).

**How it plays.** The decision code is the PvP engine (`plugins/bot-scripts/scripts/pvp/`): target
selection, timing, specs, freeze and kite, prayer review, food, loadouts, the reactions to a kill
(avenge a killed bot, jump the next target, restock) and the fight chatter. One turn of it is
`pvpTurn` (`scripts/pvp/PvpFight.BotScripts.js`), which the script's `tick` calls.
`scripts/pvp/PvpRuntime.BotScripts.js` builds the engine: the BotScripts host hands it the bots'
states and entries, and nothing else. The engine reads the game only through `sdk.server` and
`sdk.data`, and acts on it only through clicks.

**SDK only.** A player script requires nothing but other player scripts, the SDK (`plugins/player-sdk/`) and
Node built-ins: no game classes, no `api.core`. Players and NPCs reach it
as handles, opaque values only `sdk.server` reads (`sdk.server.hitpoints(handle)`,
`sdk.server.target(handle)`). `tests/bot-scripts-sdk-only.test.cjs` holds every script to that.
Code outside the scripts that writes the engine's state (a minigame naming a bot's target) stores
a handle (`BotServer.handleOf(player)`).

**Clicks.** Every effect the engine has on the game is a client click through the bot's SDK
(`scripts/pvp/PvpEffects.BotScripts.js`): prayer buttons, Eat and Drink, Wield, Attack on a player
or NPC, a spell on a player, the spec bar, the autocast selector, the run and auto-retaliate
settings. A bot running `pvp_fighter` clicks through its script's SDK; the host's support turn
(eating when hit, on any script) clicks through the bot's own client SDK
(`sdk.server.client(handle)`).

**Same tick.** A tick script runs inside the bot's turn: the BotScripts host calls `tick` itself,
in the bot's tick slot, and its SDK is immediate (each
click acts at once through the same handlers a player's turn uses, `sdk.sendNow`). The PvP code
reads the result of a click in the same tick (a prayer switched on, a brew drunk), as it always
has.

**What is not a click.** Movement in a fight (combat steps, kiting, backsteps, roaming) goes
through `sdk.server`'s bot-only movement (`queueRoute`, `holdMovement`, `resetMovement`): a walk
click resets a player's combat (it does in OSRS, and in `NetworkBuilder.walk`), and the bots step
in a fight without dropping their target. Gear after a death is a kit (`sdk.server.applyKit`),
account setup as at spawn.

**Parity.** `tests/pvp-golden.test.cjs` plays fixed fight scenarios on real players and compares
each bot's state, tick by tick, with recorded traces (`tests/fixtures/pvp-golden.json`;
`PVP_GOLDEN_RECORD=1` records them again). The traces were recorded again on the BotScripts
host: the random draws are keyed by file path, so moving the engine changed the bots' kits, and
the edge scenarios' tiles moved off a walled-in spot the old deploy had quietly stepped away from. `tests/pvp-sdk-parity.test.cjs` plays every click
twice from the same start with the same random numbers, once as the old direct call
(`tests/helpers/pvp-direct-effects.cjs`) and once as the click, and compares the results.

## Skilling bots

The `skilling` script plays a skilling routine (`scripts/skilling/data/skilling-routines.json`: chop and bank, mine and smelt, fish and cook, sell at a general
store), `::bot skilling routine oak_trees pace human`. Its steps are in
`plugins/bot-scripts/scripts/skilling/`, held to the same rule as the PvP engine: SDK only, and
actions are clicks.

- **Gather** (`InteractObject`): the tree's or rock's option (`sendInteractLoc`, "Chop down",
  "Mine"). Targets come from `sdk.server.findObjects` and, out of live range,
  `nearestIndexedObject` with `routeExists`; claims, skips and the far-spot walk are the step's own.
- **Fish**: the spot's fishing option (`sendInteractNpc`) on a spot from
  `sdk.server.npcClusters("fishingSpots")`; bait is bot-only setup (`provide`, `takeBack`).
- **Cook**: raw food used on a range or fire (`sendUseItemOnLoc`), the cook menu answered with
  `sendMakeItem`; with neither about, a log is chopped and lit (the tinderbox used on it).
- **Light fire**: the tinderbox used on each log (`sendUseItemOnItem`) on a tile
  `sdk.server.fireTileClear` allows.
- **Smelt**: the furnace's Smelt click, then the bar in its menu.
- **Bank**: the booth's Bank click, then the bank's deposit or withdraw clicks and Close.
- **Sell**: Trade on a general store keeper, then the shop's Sell clicks.
- **Drop**: Drop clicks, paced as a player's.
- **Tools**: the axe or pickaxe (`sdk.server.bestTool`, `wieldTool`) and a tinderbox
  (`provide`) are bot-only setup, as at spawn. Resources never are: ores and logs come from
  gathering or the bank.

`Routine.BotScripts.js` schedules the steps (choices, fallbacks, a stall check, human pacing).
Movement to far spots stays `sdk.server`'s bot-only movement (`queueRoute`, `requestMove`), as for
the PvP bots.

## Living World

The Living World is **not a system of its own**: it is bot plans over plain player scripts. Every
kind of bot the world needs is a script you can run on any player by itself, and a plan is only a list
of rows (script, how many, where, parameters, the account each starts with) with variables for the
counts. Nothing in it spawns a bot except `::bots`, `::bot`, the panel and the agent MCP; it has no
commands.

| Script | What it plays | Params |
| --- | --- | --- |
| `skilling` | the gather-and-bank routines (woodcutting, mining, fishing, ...) | `routine`, `area`, `pace` |
| `make` | 214 methods: cook, burn, smelt, smith, fletch, craft, spin, mix, clean, bury, runecraft | `method`, `rounds` |
| `train_combat` | fights monsters that suit its level (or a named one), eats, rests, loots, moves on | `style`, `trains`, `target`, `area`, `food`, `until`, ... |
| `slayer` | a master's task, its monster's spawns, `train_combat` until done | `master`, `style`, `tasks` |
| `boss` | banks for food, walks to a boss's spawn, prays, fights | `boss`, `protect`, `food`, `kills` |
| `quest` | free-to-play quests: buys at the Grand Exchange, talks, kills, until the game says done | `quest` |
| `ge_life` | bankstander, high alchemist, crafter, bonfire tender, chatter at the exchange | `role`, ... |
| `pyramid_plunder` | Pyramid Plunder: the Guardian mummy, urns, chest, sarcophagus, doors; sells artefacts to Simon | `runs`, `sellAt` |
| `agility` | laps of a course, the next obstacle after the last crossed, back to the start after a fall, marks of grace | `course`, `laps` |
| `thieving` | pickpockets the best person its level allows (or one named), eats, opens coin pouches | `target`, `xp` |
| `hunter` | bird snares or box traps where the creature lives, reset as they catch or fail | `creature`, `xp` |
| `farming` | rakes, plants, harvests and clears the allotments or herb patch at a farming spot; notes the crop | `seed`, `area`, `harvests` |
| `mahogany_homes` | Amy's contracts: a starter house if it has none, planks from the bank or GE, the client's furniture, the reward | `tier`, `contracts` |
| `sailing` | boards its raft at The Pandemonium, sails to a raised shipwreck its level allows, salvages it with its hook | `range`, `xp` |
| `nex_teammate` | waits in the Ancient Prison for `owner`, follows them in and fights Nex (phase prayers, the called mage first); `::bot nex [count]` logs up to four in | `owner`, `role` |
| `pvp_fighter`, `pest_control`, `castle_wars`, `soul_wars`, `last_man_standing`, `bounty_hunter` | PvP and minigames | see their params |
| `follow_player` | a companion: follows `owner`, joins its fights in multi-combat, eats, logs out when it dies or its owner has gone a minute; `::bot recruit` logs one in beside you in a PvP kit | `owner`, `assist`, `eatAt`, `kit` |
| `stress_test` | load for player updates: steps about, chats, emotes; `--stressTest[=count]` logs that many in at the Grand Exchange | `radius` |
| `living_world` | the persona director: an account with a roster name and daily life that picks its own job and plays the scripts above | `persona`, `account`, `focus`, `where` |

The plans (`living/Plans.LivingWorld.js`, registered with BotScripts; variables set in `::bots` Plans,
`::bot plan deploy <id> <variable> <value>`, the MCP's `bot_plan` or `plan-deploy`):

`living-world` (everything, a count per kind), `living-skilling`, `living-combat`, `living-quests`,
`living-minigames`, `living-pking`, `living-ge` and `living-personas` (the director, with `focus`).

The director (`living_world`) keeps the roster (`Roster.LivingWorld.js`, saved in
`data/saves/living-world.json`): accounts with a personality, a build, levels, a bank, quests and a
record. It picks jobs as the persona would (`World.LivingWorld.js`, `data/world-methods.json`: 448
methods) and `Places.LivingWorld.js` maps each to the script above that plays it live: a fight to
`train_combat`, a bank skill to `make`, a quest to `quest` (the six it can play), Slayer to `slayer`,
a boss trip to `boss`, a minigame to its script, a PK trip to `pvp_fighter`. A job with no live script
is waited on where it happens (a lobby, a bank) and played on paper. Its account goes with it: it logs in
with its levels, bank and quests, and when it leaves its levels and bank are read back through
`sdk.server`. Chat (`Chat.LivingWorld.js`) adds a line about its job, level-ups and a "gz".

What is and is not carried over from the Living World bots package, and why:
[docs/living-world-port.md](living-world-port.md).

## `sdk.server`: server facts (bot-only)

A server bot is not a client: the server also knows what its client would not show (another
player's prayers, a timer's ticks left, who may attack whom here) and does what no click does for
it (wear a kit, plan a route). That is `sdk.server` (`Server.PlayerSdk.js`); static data a client
also has (items, spells, prayers) is `sdk.data` (`Data.PlayerSdk.js`). The rule: a bot reads
anything through `sdk.server`, and acts on the game only through clicks, apart from account setup
and its own movement requests.

Only the bot-script runtime grants `sdk.server`. The MCP player tools, `execute_code` and
sandboxed code get a client's SDK, where reading it throws; a player's own SDK never has it.
`sdk.server.on(event, fn)` and `sdk.server.every(ticks, fn)` let world-level bot code (the PvP
kill reactions, the chatter) react to the game without plugin hooks. The methods are listed in
[API.md](../plugins/player-sdk/API.md#sdkserver-server-facts-and-actions-bot-only).

## Layout

```
server/plugins/player-sdk/
  PlayerSdk.plugin.js          wires the runtime to the game's events; no gameplay
  Sdk.PlayerSdk.js          the client layer (sdk.*): reads, single clicks, waits
  PlayerActions.PlayerSdk.js      the action layer (bot.*): whole actions
  Messages.PlayerSdk.js        builds the client messages a click sends
  Scene.PlayerSdk.js           what the player can see: NPCs, objects, ground items, players
  ClientView.PlayerSdk.js      what the client was told: messages, widgets, varps, hint arrows
  Travel.PlayerSdk.js          travel planning over the live game's transports (walkTo, travel_to)
  Server.PlayerSdk.js          sdk.server: server facts and bot-only actions, handles
  Data.PlayerSdk.js            sdk.data: static game data a client also has
  Runner.PlayerSdk.js          runs code and scripts on a player: status, pause, stop, takeovers
  Sandbox.PlayerSdk.js         isolated-vm runner for code an LLM or a user wrote
  Script.PlayerSdk.js          definePlayerScript, parameters, the script list
  ScriptRuntime.PlayerSdk.js   scripts as a bot's routine (turn scripts included)
  API.md                       generated method reference (node scripts/player-sdk-api.cjs)
server/plugins/bot-scripts/
  BotScripts.plugin.js         the plugin: startup population, config
  Host.BotScripts.js           the bots it logged in and their turn each tick
  Control.BotScripts.js        bot-scripts:control and ::bot
  Spawn.BotScripts.js          logs a bot in (api.core)
  AccountSetup.BotScripts.js   account setups
  DeathLoot.BotScripts.js      what a bot leaves when it dies in the Wilderness
  scripts/                     the player scripts (pvp_fighter, skilling, train_combat, follow_player, stress_test, minigames, ...); SDK only
    pvp/                       the PvP engine pvp_fighter runs
    skilling/                  the skilling routines and their steps (gather, fish, cook, bank, ...)
    movement/                  a bot's walking turn
  living/                      the Living World (above)
```

Other plugins `require` these modules, as the MCP does with the bots' route planner. Core
access goes through `api.core` (rule 2). `tests/player-sdk-api.test.cjs` keeps `API.md`
current and holds the SDK to rs-sdk's method names (the few that have no meaning inside the
server, its connection and browser calls, are named there with the reason).

## What is still to move

The Living World's parts listed above are not carried
over.

## Minigame scripts

`last_man_standing`, `bounty_hunter`, `soul_wars`, `pest_control` and `castle_wars`
(`plugins/bot-scripts/scripts/MinigameScripts.plugin.js`) are BotScripts scripts: visible in
`::bots`, the panel and the MCP, deployable and stoppable like any other. The minigame decides
and the script acts: each turn the script asks the minigame (`<game>:bot-turn`) and carries out
the order it answers with (walk, attack, click an object, use an item, gear, wait, leave) through
client clicks. Minigames deploy and remove their bots through `bot-scripts:control`. Their bots wear no cape, and Castle Wars bots no
head item, so the team hood and cloak fit.

## One system for runs and plans

A bot plan is a saved list of rows; a row is a script with parameters on either N new bots
(`count`, `location`) or players already online (`players`). The agent MCP's
`run_script_on_players` is the same thing unsaved: both go through the control's `play`, which
assigns the script to a BotScripts bot and runs it through the player SDK on anyone else.
Stopping a plan logs its new bots out and ends the script on its players. What the MCP adds is
intervention on top: `execute_code` takes a bot over, `set_bot_params` changes the running
script, `stop_execution` ends it.

## Decisions

1. `getNearby*` default to 15 tiles, with a `radius` option, as the MCP's `observe` does.
2. `execute_code` and `run_script` drive any player or bot; a bot's run is a takeover of its
   routine, through bot control (above), until it ends or is released.
3. Movement in a PvP fight is `sdk.server`'s bot-only movement, not walk clicks: a walk click
   resets the player's combat, so clicking would change how the bots fight (see PvP bots).
4. Bots read the server, and act only through clicks: `sdk.server` is richer than a client's view,
   but the only things it does are account setup and a bot's own movement requests.
