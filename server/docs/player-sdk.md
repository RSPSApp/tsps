# Player SDK (design)

> Writing a script? Start with [docs/agents/bot-scripts.md](agents/bot-scripts.md).

Status: **built**. The SDK, the bot script framework and the PvP bots (`pvp_fighter`, on the SDK
alone) are in; the other scripted routines move over next (see [What is still to move](#what-is-still-to-move)).

One API for controlling a player, shared by the agent MCP, scripted bots and AI bots. It
copies the shape of [rs-sdk](https://github.com/MaxBittker/rs-sdk)'s two layers (`sdk.*` and
`bot.*`), but runs inside the tsps server: no game client, gateway or WebSocket per bot.

## Why

Today there are three ways to control a player, and they don't share code:

| Interface | Driven by | How actions run |
| --- | --- | --- |
| Agent MCP player tools (`walk_to`, `interact`, ...) | Claude Code / an external agent | Client path: decoded client messages through `dispatchClientMessages` |
| PlayerBots (`plugins/bots/brain`, `behaviours`) | Behaviour trees, brain actions | Direct path: calls into core (`combat.attack`, `setFollowing`, ...) |
| AI bots (`plugins/bots/ai/Tools.PlayerBots.js`) | A language model | Direct path, through the bot brain |

The direct path skips the input handling a real player goes through, so bots need their own
copies of rules (door, ladder, ditch and shortcut handling, combat checks) and can drift from
what players can actually do. Bot code also imports core directly in 118 places, against
rule 2 in [server/AGENTS.md](../AGENTS.md).

## Goals

1. **One player-control API** used by the MCP, bots and AI bots.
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

Mirrors rs-sdk's `BotActions`, built only from `sdk` calls (never core). Each returns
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
that doesn't take it where the route says. The planner is `plugins/sdk/Travel.PlayerSdk.js`,
shared with `travel_to`. A way that needs what the player hasn't got (Agility for a shortcut, a
quest for a boat) is not taken; when it is the only way, `walkTo` fails with
`needs_requirements` and lists them. The result's `legs` say what was walked and taken. A
transport that asks a question (a boat's fare) stops the walk with `dialogue`: answer it, then
call `walkTo` again.

This is rs-sdk's whole `BotActions` set. Only its connection methods are left out, since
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
| Bot scripts, `tasks` or `run` style | `bot` and `sdk` | Async (see [Bot script framework](#bot-script-framework)) |
| Bot scripts, `tick` style (PvP) | `sdk` | A synchronous `tick` per game tick: read state, send clicks |
| AI bots | `bot` and `sdk` | The model writes code that runs on its own bot, sandboxed (see [AI bots](#ai-bots)) |

### `execute_code`

Runs agent-written JS with `bot`, `sdk` and `args` in scope for one named player, as rs-sdk's
does: one execution per player (a new call cancels the running one), a time limit, captured
`console.log`, and a result of `{ ok, result, logs, error, elapsedMs, world }`. It only exists
when `AGENT_MCP=1`, on the localhost-only MCP port, the same trust as today's `command` tool.

One code runner serves both callers, in two modes:

- **Trusted** (the agent MCP): plain `vm` for scoping. It is not a security boundary, and
  does not need to be here.
- **Sandboxed** (code an in-game LLM mind writes, or `execute_code` with `sandboxed: true`):
  a separate V8 isolate (`isolated-vm`, `plugins/sdk/Sandbox.PlayerSdk.js`) with only `sdk`,
  `bot`, `log`, `params` and `state`: no `require`, no files, no network, no timers, no access
  to the server's objects. Memory is capped (64 MB), a synchronous loop is cut off after
  250 ms, and stopping the run disposes of the isolate. `sdk` and `bot` calls cross into the
  server as copied JSON and are answered for that one bot only; a predicate
  (`waitForCondition(s => ...)`) is called back inside the isolate.

Which runner a run uses depends on who wrote the code, not on what kind of bot it drives.
Bot scripts are plugin code and the agent MCP is a localhost developer tool, so both are
trusted; a mind's code is not, because players talk to the mind and can try to steer it.
isolated-vm is a native module: install it with `yarn add isolated-vm` in `server/`.
Without it, sandboxed runs refuse to start; they never fall back to the trusted runner.

### Two bot frameworks, side by side

The server has two bot frameworks, and they share no code:

- **PlayerBots** (`plugins/bots`): the brain, its JSON activities, the old PvP and skilling bots,
  the AI minds. It is as it is on main and stays for player testing. It requires nothing of the
  SDK or ScriptBots.
- **ScriptBots** (`plugins/scriptbots`, on the player SDK in `plugins/sdk`): bots that run bot
  scripts and nothing else. Everything they do is a client click, everything they read comes
  through the SDK. They require nothing of PlayerBots.

`tests/bot-frameworks-disjoint.test.cjs` holds both sides to that. Each framework logs in and
drives its own bots; neither touches the other's.

### One system for every ScriptBots bot

Every ScriptBots bot runs one bot script with parameters, however it came into the world: the
`"ScriptBots:population"` world config at startup, `::sbot`, the agent MCP, or Living World. All
of them are listed and controlled through one place, `plugins/scriptbots/Control.ScriptBots.js`,
behind the `script-bots:control` custom event:

| Action | What it does | MCP tool | In game |
| --- | --- | --- | --- |
| `list` | every bot: script and parameters, what runs on it, mind | `list_bots` | `::sbot list` |
| `scripts` | the scripts a bot can run, with their parameters | `list_bot_scripts` | `::sbot scripts` |
| `deploy` | new bots on a script, with an account setup | `deploy_bots` | `::sbot <script> [count] [params]` |
| `setup` | change a bot's account where it stands (below) | `set_bot_setup` | `::sbot setup` |
| `assign` | a bot's script from now on, with parameters | `set_bot_routine` | `::sbot assign` |
| `params` | change a running script's parameters; it starts again with them at once | `set_bot_params` | `::sbot params` |
| `run` | a takeover run: code or a script on the bot, instead of its own | `execute_code`, `run_script` | |
| `release` | end a takeover or hold: back to its script | `release_bot` | `::sbot release` |
| `hold` | stop everything and stand still until release | `hold_bot` | `::sbot hold` |
| `remove` | log the bot out | `remove_bot` | `::sbot remove`, `removeall` |
| `mind` | give the bot an LLM mind, or take it away | `bot_mind` | `::sbot mind` |
| `removeall` | log every ScriptBots bot out | | `::sbot removeall` |
| `play`, `unplay`, `playing` | a script on any online player (you too), stop it, what runs now | | `::sbots` (Me, Scripts) |
| `plans` | the deployment plans, each with what it has deployed | `list_bot_plans` | `::sbot plans`, `::sbots` |
| `plan-save`, `plan-delete` | add, replace or delete a plan | `bot_plan` | `::sbots` |
| `plan-preview` | what a deploy would do (rows, bots, where, problems), starting nothing | `bot_plan` (op preview) | `::sbots` Plans tab |
| `plan-deploy`, `plan-stop` | deploy a plan (rows without a location where you stand), stop it | `bot_plan` | `::sbot plan deploy <id>`, `::sbots` |

The same actions drive the **ScriptBots window** (`::sbots`, or `::sbot` with nothing after it;
`interface/Sbots.ScriptBots.js` with its layout in `interface/Layout.Sbots.ScriptBots.js`). It has
four tabs, each a list on the left and the selected entry's settings on the right:

| Tab | What it shows | What you can do |
| --- | --- | --- |
| Bots | every ScriptBots bot (a director such as `living_world` with the job it plays now), and you while a script runs on you | change a bot's script or parameters live (a yes/no or choice flips on click, anything else is typed; Reset restores the default), Hold / Release, Log out, All out; Stop for your own script |
| Scripts | every bot script with a draft of its parameters | edit the parameters, choose who runs it (new bots where you stand and how many, you, or another player by name), Deploy, Defaults |
| Plans | every deployment plan and what it has deployed | Deploy (rows without a location go where you stand), Stop plan, Delete, Save bots (saves the bots in the game now as a plan) |
| Me | Auto-skill, after the Living World bots' window: skills, then their jobs nearest first with how far and which way (or the level you still need) | tick a job, pick where (its spot or here) and the pace, Start runs the skilling script on you, Stop |

Running a script on yourself or another real player goes through the `play`, `unplay` and `playing`
actions: a ScriptBots bot is assigned the script, anyone else runs it through the player SDK. The
world-admin panel's **Bots** section is the legacy panel's own component on ScriptBots
(`tools/worldadmin/ScriptBots.WorldAdmin.js` answers `/api/script-bots` in the shape that component
reads, asking ScriptBots only through `script-bots:control`; a script is an activity, and a script's
`routine` choices are its variants). The PlayerBots window (`::bots`) and the panel's
**Bots (legacy)** section stay with PlayerBots.

**Deployment plans** (`Plans.ScriptBots.js`) are named sets of deployments that start and stop
together, as PlayerBots' plans are for its routines: `{ id, name, description, rows }` with 1-12
rows, each `{ script, count, params, location?, setup?, prefix? }` (bots on a script; without a
location they log in where the plan is deployed). They come from defaults
(`living-world`, `varrock-oaks`, `wilderness-pvp`), from plugins (the `script-bots:plan` event,
`{ plan }`), and from `data/saves/script-bots-plans.json`, which plan-save and plan-delete write
(deleting a default or plugin plan hides it). A deployed plan remembers its bots; plan-stop logs
those out. `ScriptBots:population` can name plans and bot groups to start at startup:
`["living-world", {"script":"living_world","count":20,"params":{"persona":"skiller"},"at":{"x":3222,"y":3218,"z":0}}]`.

**Director scripts.** A script with `next` in place of `tasks`, `run` or `tick` plays other scripts
in turn: `next({ username, isBot, params, state, previous, nowMs })` returns `{ script, params, forMs?, label? }`
and the host runs that as the bot's action until its time is up or it ends, then asks again
(`previous` says what it played and for how long). The bot keeps the director as its script, so the
window, the MCP and plans see one bot on it, with what it plays now (`describe().playing`). A
director can also choose who logs in (`accounts({ count, params, at })`: a name, account setup and
place per bot), act each turn (`turn`) and keep what a bot has before it logs out (`leave`). Outside
a host (a script played on a player) a director's picks run one after another in the SDK's runtime.

A bot's turn, each game tick (`Host.ScriptBots.js`): its walking (a pending move, a ditch crossed
with the Cross click), its support (eating when hit, boosts, retreat: the PvP engine's), then its
script. A bot spawns on the nearest open tile to where it was asked for, with its account setup and
any script `prepare`/`enter` hooks (the PvP bots draw their profile and put their kit on there).

**Account setup.** What a bot knows, owns and has done is one plain object
(`plugins/scriptbots/AccountSetup.ScriptBots.js`), the same wherever it comes from: a
script's `setup`, a deployment (`deploy_bots`' `setup`, a startup group, a Living World account
logging in), a change to a bot in the world (`set_bot_setup`, `::sbot setup <bot> <json>`) and a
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
`execute_code` or `run_script`, a mind's code) holds the script while it runs and resumes
it when the run ends. With `then: "hold"` the bot stands still afterwards until it is
released. Interjections run beside the script and hold nothing.

**Minds.** A mind is an attachment, not a kind of bot: `bot_mind` and `::sbot mind` ask for one
through the `script-bots:mind` event, answered by a mind provider plugin. The AI minds of the
PlayerBots framework (`plugins/bots/ai/`) belong to that framework and drive its bots only; on
ScriptBots no provider is shipped yet, and the action says so. A provider's code runs sandboxed
(`sandbox: true` on `run`), with the trade calls blocked.

## Bot script framework

Every bot, scripted or agent-tested, is written the same way: a **bot script**. One format,
registered as a plugin, runnable by the bot runtime and by the MCP.

### A script is a plugin

Each script is its own plugin file, so it is enabled, disabled, reloaded and marked
`members: true` (rule 6) like any other content:

```
server/plugins/scriptbots/scripts/
  OakChopper.plugin.js
  VarrockGuardTrainer.plugin.js
  EdgevillePker.plugin.js
```

```js
const { defineBotScript } = require("../../sdk/Script.PlayerSdk");

const oakChopper = defineBotScript({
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

### `defineBotScript` fields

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
- **Status:** current task, last result and errors, kept on the bot (`list_bots`, `::sbot list`).

### Running scripts from the MCP

The MCP gets `run_script { player, script, args? }`, which runs a registered script on a
player who logged in. An agent can write or change a script, run it on a test account and
watch it live in a browser before it is ever deployed to bots. `execute_code` stays for
one-off code.

The existing JSON routines (`data/definitions/bot-activities.json`) and the
`bots:collect-definitions` brain actions belong to the PlayerBots framework and are untouched;
ScriptBots plays its own copies of the skilling routines (below).

## PvP bots

The PvP bots are a bot script, `pvp_fighter`
(`plugins/scriptbots/scripts/PvpFighterScript.plugin.js`), deployed and controlled like any other:
`::sbot pvp_fighter`, `deploy_bots`, `set_bot_routine`, `set_bot_params`, a startup group.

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
free items) are read from it (`PvpKits.ScriptBots.js`). A hotspot's bots draw by weight from the
kits in its `combat` band, free-to-play ones at an `f2p` hotspot and members ones elsewhere
(the hotspots are `scripts/pvp/data/hotspots.json`: a place, a radius, the band, Smite only,
free-to-play, profiles, fights per hour; how many bots stand in one is a plan row's count);
roamers draw from every members kit, minigames by their tier's band. A kit may limit itself to
some profiles (`minimumProfileIds`).

**How it plays.** The decision code is the PvP engine (`plugins/scriptbots/scripts/pvp/`): target
selection, timing, specs, freeze and kite, prayer review, food, loadouts, the reactions to a kill
(avenge a killed bot, jump the next target, restock) and the fight chatter. One turn of it is
`pvpTurn` (`scripts/pvp/PvpFight.ScriptBots.js`), which the script's `tick` calls.
`scripts/pvp/PvpRuntime.ScriptBots.js` builds the engine: the ScriptBots host hands it the bots'
states and entries, and nothing else. The engine reads the game only through `sdk.server` and
`sdk.data`, and acts on it only through clicks.

**SDK only.** A bot script requires nothing but other bot scripts, the SDK (`plugins/sdk/`) and
Node built-ins: no game classes, no `api.core`, no PlayerBots code. Players and NPCs reach it
as handles, opaque values only `sdk.server` reads (`sdk.server.hitpoints(handle)`,
`sdk.server.target(handle)`). `tests/bot-scripts-sdk-only.test.cjs` holds every script to that.
Code outside the scripts that writes the engine's state (a minigame naming a bot's target) stores
a handle (`BotServer.handleOf(player)`).

**Clicks.** Every effect the engine has on the game is a client click through the bot's SDK
(`scripts/pvp/PvpEffects.ScriptBots.js`): prayer buttons, Eat and Drink, Wield, Attack on a player
or NPC, a spell on a player, the spec bar, the autocast selector, the run and auto-retaliate
settings. A bot running `pvp_fighter` clicks through its script's SDK; the host's support turn
(eating when hit, on any script) clicks through the bot's own client SDK
(`sdk.server.client(handle)`).

**Same tick.** A tick script runs inside the bot's turn: the ScriptBots host calls `tick` itself,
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
`PVP_GOLDEN_RECORD=1` records them again). The traces were recorded again on the ScriptBots
host: the random draws are keyed by file path, so moving the engine changed the bots' kits, and
the edge scenarios' tiles moved off a walled-in spot the old deploy had quietly stepped away from. `tests/pvp-sdk-parity.test.cjs` plays every click
twice from the same start with the same random numbers, once as the old direct call
(`tests/helpers/pvp-direct-effects.cjs`) and once as the click, and compares the results.

## Skilling bots

The `skilling` script plays a skilling routine (`scripts/skilling/data/skilling-routines.json`, a
copy of the PlayerBots routines: chop and bank, mine and smelt, fish and cook, sell at a general
store), `::sbot skilling routine oak_trees pace human`. Its steps are in
`plugins/scriptbots/scripts/skilling/`, held to the same rule as the PvP engine: SDK only, and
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
- **Drop**: Drop clicks, paced for AI bots.
- **Tools**: the axe or pickaxe (`sdk.server.bestTool`, `wieldTool`) and a tinderbox
  (`provide`) are bot-only setup, as at spawn. Resources never are: ores and logs come from
  gathering or the bank.

`Routine.ScriptBots.js` schedules the steps (choices, fallbacks, a stall check, human pacing).
Movement to far spots stays `sdk.server`'s bot-only movement (`queueRoute`, `requestMove`), as for
the PvP bots.

## Living World

The Living World is **not a system of its own**: it is deployment plans over plain bot scripts. Every
kind of bot the world needs is a script you can run on any player by itself, and a plan is only a list
of rows (script, how many, where, parameters, the account each starts with) with variables for the
counts. Nothing in it spawns a bot except `::sbots`, `::sbot`, the panel and the agent MCP; it has no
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
| `pvp_fighter`, `pest_control`, `castle_wars`, `soul_wars`, `last_man_standing`, `bounty_hunter` | PvP and minigames | see their params |
| `living_world` | the persona director: an account with a roster name and daily life that picks its own job and plays the scripts above | `persona`, `account`, `focus`, `where` |

The plans (`living/Plans.LivingWorld.js`, registered with ScriptBots; variables set in `::sbots` Plans,
`::sbot plan deploy <id> <variable> <value>`, the MCP's `bot_plan` or `plan-deploy`):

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
[API.md](../plugins/sdk/API.md#sdkserver-server-facts-and-actions-bot-only).

## Layout

```
server/plugins/sdk/
  PlayerSdk.plugin.js          wires the runtime to the game's events; no gameplay
  Sdk.PlayerSdk.js          the sdk layer: reads, single clicks, waits
  BotActions.PlayerSdk.js      the bot layer: whole actions
  Messages.PlayerSdk.js        builds the client messages a click sends
  Scene.PlayerSdk.js           what the player can see: NPCs, objects, ground items, players
  ClientView.PlayerSdk.js      what the client was told: messages, widgets, varps, hint arrows
  Travel.PlayerSdk.js          travel planning over the live game's transports (walkTo, travel_to)
  Server.PlayerSdk.js          sdk.server: server facts and bot-only actions, handles
  Data.PlayerSdk.js            sdk.data: static game data a client also has
  Runner.PlayerSdk.js          runs code and scripts on a player: status, pause, stop, takeovers
  Sandbox.PlayerSdk.js         isolated-vm runner for code an LLM or a user wrote
  Script.PlayerSdk.js          defineBotScript, parameters, the script list
  ScriptRuntime.PlayerSdk.js   scripts as a bot's routine (turn scripts included)
  API.md                       generated method reference (node scripts/player-sdk-api.cjs)
server/plugins/scriptbots/
  ScriptBots.plugin.js         the plugin: startup population, config
  Host.ScriptBots.js           the bots it logged in and their turn each tick
  Control.ScriptBots.js        script-bots:control and ::sbot
  Spawn.ScriptBots.js          logs a bot in (api.core)
  AccountSetup.ScriptBots.js   account setups
  scripts/                     the bot scripts (pvp_fighter, skilling, roam, gather, bank_items, walk_to); SDK only
    pvp/                       the PvP engine pvp_fighter runs
    skilling/                  the skilling routines and their steps (gather, fish, cook, bank, ...)
    movement/                  a bot's walking turn
  living/                      the Living World (above)
server/plugins/bots/           the PlayerBots framework, as on main
```

Other plugins `require` these modules, as the MCP does with the bots' route planner. Core
access goes through `api.core` (rule 2). `tests/player-sdk-api.test.cjs` keeps `API.md`
current and holds the SDK to rs-sdk's method names (the few that have no meaning inside the
server, its connection and browser calls, are named there with the reason).

## What is still to move

ScriptBots has no mind provider yet (the PlayerBots minds stay with PlayerBots), and the Living
World's parts listed above as not carried over.

## Minigame scripts

`last_man_standing`, `bounty_hunter`, `soul_wars`, `pest_control` and `castle_wars`
(`plugins/scriptbots/scripts/MinigameScripts.plugin.js`) are ScriptBots scripts: visible in
`::sbots`, the panel and the MCP, deployable and stoppable like any other. The minigame decides
and the script acts: each turn the script asks the minigame (`<game>:bot-turn`) and carries out
the order it answers with (walk, attack, click an object, use an item, gear, wait, leave) through
client clicks. Minigames deploy and remove their bots through `script-bots:control`; none of them
requires `plugins/bots` (a test enforces it). Their bots wear no cape, and Castle Wars bots no
head item, so the team hood and cloak fit.

## One system for runs and plans

A deployment plan is a saved list of rows; a row is a script with parameters on either N new bots
(`count`, `location`) or players already online (`players`). The agent MCP's
`run_script_on_players` is the same thing unsaved: both go through the control's `play`, which
assigns the script to a ScriptBots bot and runs it through the player SDK on anyone else.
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
