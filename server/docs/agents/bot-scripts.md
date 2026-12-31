# Writing and running bot scripts

A **bot script** makes a player do something on its own: a bot, or a real account that asks for it.
Everything that starts, changes or stops one goes through the same system, so they all behave alike:
the `::bots` window, `::bot`, bot plans, the world-admin page and the agent MCP.
Design background and the full reference: [docs/player-sdk.md](../player-sdk.md).

## The words

> How to extend each namespace, and why every method must record its reason (a method without one fails the build): [player-sdk.md](../player-sdk.md#how-to-extend-each-namespace). Who may call which namespace (script, plan, draft, agent MCP): [the access table](../../plugins/player-sdk/API.md#who-may-call-what); a `define_script` draft gets neither `sdk.admin` nor `sdk.plan`, `execute_code` gets both (prototyping only; a saved script or plan never names them). What each SDK namespace may and must never do, and the decision table (script, plan, `sdk.admin` or a client group?): [player-sdk.md](../player-sdk.md#the-namespaces-what-is-and-is-not-allowed). Building a bot step by step: [the flow](#building-a-bot-with-the-agent-mcp-the-flow).

| Word | What it is | Where |
| --- | --- | --- |
| **Bot script** | One file that says what a player does (`defineBotScript` fields: `run`, `tasks` or `tick`, `params`; no `group` and no `setup`: see below) | `plugins/bots/bot-scripts/<Name>.script.js` |
| **Bots** | The plugin that hosts them: logs bots in, runs their scripts, plans, `::bots`, the MCP's bot tools | `plugins/bots` |
| **Player SDK** | The only API a script may use. Three groups, below | `plugins/player-sdk`, reference in `plugins/player-sdk/API.md` |
| `sdk.client.read.*`, `sdk.client.write.*` | Raw: what a client has (`sdk.client.read.getInventory`, `sdk.client.read.getNearbyNpcs`...) and every single click (`sdk.client.write.useItem`) | `Sdk.PlayerSdk.js` |
| `sdk.client.actions.*` | Whole actions built on the other groups: `walkTo`, `interactLoc`, `openBank`, `attack`... each returns `{ success, message }`; and the waits (`waitForTicks`, `waitForCondition`) | `PlayerActions.PlayerSdk.js` |
| `sdk.client.read.*` and `sdk.client.queries.*` | What the client shows and a player can work out: `sdk.client.read.location(h)`, `sdk.client.read.inventory(h)`, `sdk.client.read.hitpoints(h)`, `sdk.client.queries.canAttack(h)`, `sdk.client.queries.findObjects(...)`, game rules a player knows, and where things are on the map (`sdk.data.cache.objectSites({ name, near, radius })`) and the wiki's static shipwreck spots (`sdk.data.server.salvageSites()`). **There is no `sdk.server`**: these are methods of `sdk` itself (`CLIENT_READS` in `Reads.PlayerSdk.js`). A script never changes its account (`sdk.admin.setup` throws; a script's starting kit is the plan's setup or `plans/default/default-<script>.json`, with the `tools` field for the best axe/pickaxe). `setAttribute(handle, "script:name", value)` saves a persisted note of the script's own player (a script may keep notes only under `script:` keys; the game's attributes are not a client read). Facts no client could know are *not* here (see [hidden reads](#no-hidden-reads-what-a-scripts-client-shows)) | `Reads.PlayerSdk.js`, `Queries.PlayerSdk.js` |
| `sdk.admin` | Setup, spawning, reading or acting on any player through the server: the agent MCP's code (`execute_code`, `bot_plan op run`) only, for prototyping. Throws for a script and for a client; a saved script or plan never names it (`tests/bot-scripts-no-admin.test.cjs`). When a prototype that needs admin becomes a script file, the admin part moves to the plan (setup, a parameter) or a game channel | `Queries.PlayerSdk.js` |
| **Plan** | A named set of deployments that start and stop together; every deployment is one (`sdk.plan`). The only thing with a `category` (skilling, combat, quests, minigames, world, tools) | `player-sdk/plan/`, data in `bots/plans/` |
| **Solo plan** | A plan of exactly one bot, named `<script>_solo` (`woodcutting_solo`, "Woodcutting solo"); every script has one. It alone has the `Run on` argument (a new bot, you, or one player). Never call it "a script" | `plans.json`, or made from the script when a plan is missing |
| **Bot** | A player nobody is logged in as, running a bot script | |

## Where does it go? The boundary (read this before you write anything)

Four things, each with one home. Almost every mistake is code in the wrong one.

| Thing | Is | Written as | Lives in |
| --- | --- | --- | --- |
| **Script** | What *one player* does, reactively: read the screen, do the next thing a player would | JavaScript, `defineBotScript` | `plugins/bots/bot-scripts/` |
| **Plan** | Who plays what, how many, where, when: rows, variables, a trigger, a category | **JSON only, one file per plan** | `plugins/bots/plans/` |
| **`sdk.plan`** | The machinery that runs plans: runs, triggers, logging bots in and out, asking a waiting player | JavaScript, in the SDK | `plugins/player-sdk/plan/` |
| **`sdk.*` / `sdk.client.actions.*`** | All a script may call: what a client sees and clicks, and whole actions built from that. Nothing else: not `sdk.plan`, not `sdk.admin` | JavaScript, in the SDK | `plugins/player-sdk/` |

**Decide with these questions, in order:**

1. *Does it say what one player does?* A script. If it needs to know about other bots (a team, a queue, a count, starting a second script) it is not script logic: it is a plan row, a plan variable or a trigger.
2. *Does it say how many bots, which script, where, with what setup, or when they come?* A **plan, as JSON**. Never code, never in a script, never in a content plugin.
3. *Is it "when do bots log in" (a real player waits in a room, stands in an area)?* The plan's `trigger`, built from `fill-areas` with arguments in the plan's own JSON (below). No new JS.
4. *Does a script need something no existing call gives?* First try composing existing calls. Only then extend the SDK (rules below).

**A plan is JSON only.** No `.js` file sits next to a plan; if you think it needs one, you are putting a
script's or the SDK's job in the plan. A plan file (`plans/<id>.json`, solo plans in `solo/`, a script's
starting account in `default/`):

```json
{
  "id": "woodcutting_solo", "name": "Woodcutting solo", "category": "skilling",
  "requires": { "scripts": ["gather"] },
  "rows": [ { "script": "gather", "count": 1, "params": { "target": "Oak", "option": "Chop down" } } ]
}
```

A multi-bot plan that waits for a player adds `variables` (`"$name"` in a count or a param) and a `trigger`:

```json
"trigger": { "id": "soul-wars-waiting", "name": "A player waits for Soul Wars", "uses": "fill-areas", "ask": false,
  "question": "Fill Soul Wars with bots?",
  "args": { "areas": [ { "box": [2190, 2838, 2199, 2846], "plane": 0,
                         "minimum": { "config": "SoulWars:minPlayers", "game": 20, "floor": 2 } } ] } }
```

`fill-areas` (`player-sdk/plan/FillAreas.PlayerSdk.js`) is the one trigger that fills a place: while a real
player stands in an area, bots log in until it holds the rows' count; with nobody there, the bots not in a
game leave. Its arguments are `areas` (`box`, `plane`, `match` of row params, `at`, `perTick`, `playing`,
`minimum`) and `scope`. A new minigame plan is therefore a JSON file plus the script that plays it. What a
bot plays (its role, band or style) is the **script's** choice when it starts: a trigger never hands out
how to play. `requires` lists the plan's scripts, triggers and generators, and a test keeps it true, so a
plan is one self-describing file.

**What a plan must never contain, and a script must never contain:**

| Never in a script | Never in a plan (JSON) |
| --- | --- |
| logging bots in or out, `sdk.plan`, counts of other bots, "when to come", a trigger | JavaScript, a loop, a condition, how a bot plays |
| reading or writing a JSON file of its own state (state is the saved player) | bot state (levels, position): a setup says what a *new* account starts with |
| a `group` or a category (a plan has the category) | anything the script should decide itself |

**"Please make me a skilling bot", step by step** (no architecture knowledge needed):

1. `list_scripts` and read the `gather` script. Most skilling is **parameters of an existing script, not a new script** (the shipped skilling, quest and Slayer scripts were removed; `gather` is the one that stays). Extend it before writing a new one.
2. Only if nothing fits, write a new script (the checklist below), SDK calls only.
3. Add its plan `plans/solo/<script>_solo.json` with a `category` (skilling) and `requires`. A starting account (levels, items) is `plans/default/default-<script>.json`.
4. Try it over the agent MCP (`execute_code`, then `bot_plan op run`; several bots when the real use has several), then call `reload_scripts` (or `::bot reload`): no restart.
5. Never touch a content plugin, `Sdk.*`, or `plugins/player-sdk/plan/` for this.

**Extending the SDK is the exception, never the way.** Add or change an SDK call only when *all* of these hold:
(1) you searched `plugins/player-sdk/API.md` and `rg` and nothing does it; (2) you tried composing existing
`sdk.*`/`sdk.client.actions.*` calls and cannot; (3) it belongs to exactly one part (table in *When to extend the SDK*);
(4) you extend an existing call with an option before you add a second one that does nearly the same; (5) it is **backward compatible**: every existing script, plan file and saved plan keeps working unchanged (a new option has a default that means
the old behaviour; you never rename, remove or change the meaning of a call, a plan field or a trigger argument; a real break needs the user's say-so and a
migration of every shipped plan and script in the same change); (6)
you add a unit test, regenerate `API.md` (`node scripts/player-sdk-api.cjs`), run the bot, plan and minigame tests (they load every shipped plan and script, so a break shows) and say in the PR why composing
failed. A new trigger *machine* (code in `player-sdk/plan/`) is the same kind of exception: first see whether
`fill-areas` can take one more argument that other plans would use too, and only then write a code trigger.
Never add a call "for this one script", and never copy a call with a different name.

**When the plan engine cannot say what you need** (a trigger that follows one named player, a second wave that starts once
half of the first is gone, anything about *other* bots), you extend `sdk.plan`, never a script. Do it the general way:

1. **A general optional argument or primitive other plans could use**, named for what it does, not for your use: "follow a named
   player" or "start a stage when a fraction of an earlier stage is gone", not "my swarm". If you cannot name a second plan that
   would use it, it is too specific.
2. **The old plan JSON behaves exactly as before** when the new argument is absent: the new option has a default that means the old
   behaviour, validation (`check`) rejects only the new misuse, and every shipped plan and saved plan still loads.
3. **The extension is data in the plan afterwards**: the plan states it as arguments in its JSON; no `.js` beside the plan.
4. **A test over a fake world** next to `tests/fill-areas-trigger.test.cjs` (the new argument on, the old behaviour with it off), a
   line in the trigger's or plan's header comment, and the plan's own JSON as the worked example in this guide when it is a new way of
   saying something. What a bot does (helping a bot that is low on food, say, through the trade calls, with no chat) stays a
   script that reads what a player could see and acts only on itself; the plan only decides who is there and when.

**The plan format grows by addition only.** The plan JSON (`id, name, description, category, variables, trigger, rows`; a row:
`script, count, params, location, setup, prefix, names, activity, persistent, near, keep, players`) never needs a version switch or a
rewrite for a new `sdk.plan` feature; it needs a new *optional* field, and the old files stay valid because of these rules:

- **Add, never change.** A new feature is a new optional field on the plan, a row or a trigger's `args` (a row's own `trigger`, a
  row that starts after another, a new trigger id). An existing field never changes meaning, is never renamed and never becomes
  required; its absence means exactly what it meant before.
- **Nested objects are the room to grow.** A trigger already carries its own `args`, and a row's `setup` and `params` are objects:
  extend those before adding a top-level field. A new top-level field is for something every plan could say.
- **Validate the new field in `normalize`** (`plugins/player-sdk/plan/Plans.PlayerSdk.js`), which rebuilds a plan from the fields it knows:
  **a field it does not know is dropped when the plan is saved**, so a plan written for a newer engine loses that field on an older
  one without an error. Teach `normalize` the field in the same change that teaches the engine to use it.
- **Shipped plans list what they use** in `requires`; a plan that needs a new trigger or script says so there, and the tests check it.
- **Tests:** an old plan (a shipped one) loads and behaves as before, and the new field is covered on and off.

What the format cannot say yet (one trigger per plan; every row of a plan shares it; no row starts after another) is added this way
when a plan needs it, as a general optional argument, never worked around with a script or code beside the plan.

**The same rule in one worked example: a PvP bot needs supplies mid-run.** It is not the script's to give them to itself (`sdk.admin.setup` throws for a script, and no client could do it), and it is not the bots host's (the host has no event hooks of its own and no refill code; `tests/bot-host-allowlist.test.cjs` fails if one appears). It goes in the plan: the row's `setup` for the first kit, a trigger or `sdk.plan.setup` for a top-up while the run goes on, `onDeath` (`"regear"`, `"restore"`, `{ "restock": { ... } }`, `"return"`) after a death, `onKill` (`"restore"`, `{ "restock": { ... } }`) after a kill, `onOutOfFood` (`"restore"`, `"return"`, `{ "restock": { ... } }`) once its food is gone and it is out of combat. The shipped PvP fighters are put back after a kill by `plans/default/default-pvp_fighter.json`'s `"onKill": ["restore"]`; the host only keeps what the bot logged in with and restores it when asked. If the plan engine cannot say what you need, extend `sdk.plan` with a general option; never write the logic in the script or the host.

## Changing a running plan

`bot_plan { op: "update", id, changes, applyToRuns: true }` (`sdk.plan.update(id, changes, { applyToRuns: true })`) saves the plan and
brings every running copy in line, no stop and re-run. Rows are matched **by index**: a row that is gone loses its bots (its players
stop), a new row logs its bots in, a row with a different count gains or loses its last bots, a row whose script, setup, place or names changed logs its
bots in again, and a row whose parameters changed only has its bots' scripts started again with them (like `op: "params"`, but saved).
A copy waiting for its trigger takes the new rows and the new trigger. The result's `runs` lists what each copy did (`added`, `removed`,
`restarted`, `params`, `problems`). Without `applyToRuns` running copies are not changed. Remove a row from the end, not the middle.

## Sailing

`sdk.client.actions.sailTo(x, y, tolerance = 3, { timeoutTicks, stop })` sails the boat you are aboard to a tile, the way `walkTo` walks:
board it and take the helm first (`interactLoc(/^Helm$/, "Navigate")`). It plans a route over open water with `sdk.client.queries.planSail(x, y)`
(a read: waypoints that keep the hull clear of land, or `no-route`), sets the headings, raises the sails if they are down, replans
when the boat stalls and, with `stop` (default), lowers the sails on arrival. It fails with `not_aboard`, `cant_reach`, `aground`,
`timeout` or `bad_args`. The planner is `plugins/player-sdk/client/navigation/SeaRoutes.PlayerSdk.js` (tests: `tests/sea-routes.test.cjs`).

## Building a new script: the shape, and what not to copy

**Read this before you open any existing script as a model.** Most scripts are small and clean (copy `Gather.script.js`,
`WalkTo.script.js` or `Roam.script.js`). `pvp_fighter` (`bot-scripts/pvp-fighter/`) is the worked example of a large script in the same shape: one player's brain, `sdk` passed explicitly, no module state, kits, hotspots and re-gear drawn by the plan. No script has a side door (`tests/bot-scripts-legacy-side-doors.test.cjs`, all lists empty).

### The shape of a new script

1. **One file, one `definePlayerScript`-style object**: `id`, `name`, `description`, `params`, then `tasks` or `run`. It needs
   **no `require` of the SDK at all**. Everything it needs arrives as the context argument: `{ sdk, params, log, ... }`.
2. **`sdk` is the only door**: `sdk.client.read / queries / write / actions` for what a client sees and clicks, `sdk.data.*` for
   static facts (cache, db, the small server bucket), `sdk.llm` only if the plan granted it. Nothing else exists on it for a
   script; a flat or moved name (`sdk.getPrompt`, `sdk.read.x`) throws, even behind `?.`.
3. **State is the script's own**: closure variables, `sdk.client.read` notes, or a memory built from what it saw (hitsplats, chat).
   Never a global, never a file, never a module-level map keyed by player that another script reads.
4. **Anything a player could not do or know goes to the plan**: items, levels, a boat, a refill, when bots come, a fact only the
   server has. Use `setup`, a trigger, `onDeath` / `onKill`, `noBotDrops` or a parameter ([the boundary](#where-does-it-go-the-boundary-read-this-before-you-write-anything)).
5. **Every action is checked by its effect and has a fallback** (see the checklist below).

### Worked example: `pvp_fighter`

Split by concern (`bot-scripts/pvp-fighter/`): `Fighter` (the tick), `Seek` (targets), `Gear`, `Eat`, `Prayers`, `Magic`, `Special`, `Movement`, `Profiles`, `Chatter`. Each helper takes `sdk` as its first argument. The kit, hotspot, re-gear after a death (`onDeath`) and restock after a kill (`onKill`) come from the plan (`sdk.plan.rollKit`, `pvpKit` draws), never from the script.

If you think you need a side door, the capability is missing from `sdk` or from `sdk.plan`: extend it once, generally, in the right
part ([when to extend the SDK](#when-to-extend-the-sdk-and-which-part)), with a test, instead of reaching around it.

### Self-check before you push

- [ ] No `require` of anything under `plugins/player-sdk/` in the script file.
- [ ] No `sdk.<name>` outside `client`, `data`, `llm`, `allowAnyPlayer` (`tests/bot-scripts-no-flat-sdk.test.cjs`).
- [ ] No `read.client(`, no `turnView`, `handleOf`, `currentTurnServer`, `setMovementRules` (`tests/bot-scripts-legacy-side-doors.test.cjs`).
- [ ] No server hack, no `sdk.plan`, no `sdk.admin`, no `isPlayerBot` ([the rules above](#bots-act-as-players-do-no-server-hacks)).
- [ ] The script runs on your own non-bot player.
- [ ] Its `<script>_solo` plan exists with a `category`, and `requires` lists what it uses.
- [ ] You ran it over the agent MCP, and a failing click leaves the bot doing something sensible.

## Creating a new bot: the checklist

1. **Try it** as `execute_code` over the agent MCP (below), no file, no restart. On a bot already running a script it takes the bot
   over and holds the script until it ends; to look at a running bot without stopping it use `interject`.
2. **Make it a script**: one `<Name>.script.js` in `plugins/bots/bot-scripts/` (a helper
   folder under it for big ones; never deeper than `plugins/<a>/<b>/`, the loader will not find it).
   It uses `sdk.*` / `sdk.client.actions.*` only (never `sdk.plan`) and acts only as its own player.
   **Every action can fail, so every action has a fallback (hard rule).** A click can be ignored, interrupted or refused: check its
   *effect* (the dose gone, the tile reached, the bank open), not that it was made; try again a few times; then do something else
   (leave the drop, leave the fight, bank) or stop with a message that says what is missing. Nothing below a failing task runs, so a
   task that can fail for ever stops the bot. Plan for dying too: a bot leaves a grave as a player does, and nothing fetches it for it.
   **Do it the way a player does** (the patterns that bit the first money-making bot, `BrutalBlackDragonsScript`):
   - *Banking*: open the bank once, deposit what is not needed, withdraw everything for the trip in one pass, put gear on from the
     bank's side panel (`actions.equipItem` does that while the bank is open, `write.bankWear` is the one click), close once. Never
     open and close the bank per item. `actions.openBank` uses a booth's *Bank*, a bank chest's *Use* or a banker, whichever is near.
   - *Starting anywhere*: check the requirements first and say what is missing (`read.getSkill`, `queries.questComplete`,
     `queries.canWear`); get out of the Wilderness by a teleport only at level 20 or below (`queries.wildernessLevel`), else on foot;
     take gear from the bank, not from the plan's setup, so a player who died or started fresh goes on.
   - *Travel*: `actions.walkTo` knows doors, stairs, ladders and entrances such as King Rada's statue (`queries.planTravel` shows the
     route); teleports are clicks (`write.useItemSubOption` for *Rub*), checked by where the player lands.
   - *Waiting*: an action that waits for the player to stand idle (`actions.interactLoc`) never returns in a fight; click
     (`write.interactLoc`) and wait for the effect instead. Walk in short legs (`timeoutTicks`) so eating and leaving come first.
   - *Safe spots*: check the tile and the line (`queries.projectileClear`) before attacking; attacking something out of reach walks
     the player out of the spot.
3. **Its solo plan**: add `<script_id>_solo` as `plugins/bots/plans/solo/<script_id>_solo.json` (one plan per file, with `requires`; one row, count 1, a
   `category`: skilling, combat, quests, minigames, world or tools). That is how it runs on a new bot, on you or on
   one player; a script declares no category itself.
   **Starting account** (skills, items, place)? A `default-<script_id>` plan in
   a plan file in `plugins/bots/plans/`, never a field in the script.
4. **When or how many bots come** (a minigame filling up, a population)? A plan or trigger in
   `plugins/bots/plans/`, never in the script and never in a content plugin.
5. **Missing SDK call?** Pick the part by the [table](#when-to-extend-the-sdk-and-which-part);
   modify or merge an existing call before adding a near copy; no plan logic in `sdk`.
6. **Test** (`tests/bot-scripts-*.test.cjs`, on your own player too), run it over the MCP, then
   [Before you push](#before-you-push). Deploy only through `::bots`, `::bot`, a plan or the MCP.

## Quick start: one script, end to end

For ordinary gathering, use the shipped `gather` script with `target`, `option` and `whenFull`.
This example demonstrates a bounded number of clicks on a test account. Choose a tile
within sight of the target and substitute it in both location examples. Verify the object
and its option in the current world before running the loop.

The behaviour is an async function. Try it first as an `execute_code` body, with no file and no
server restart (the server must be running with the agent MCP, see [testing.md](testing.md)):

```bash
scripts/agents/mcp login '{"username":"t1","password":"pw123456","setup":{"location":[3222,3218,0]}}'
scripts/agents/mcp execute_code '{"player":"t1","params":{"object":"Cabbage","option":"Pick","times":5},"code":"for (let i = 0; i < params.times; i++) { const result = await sdk.client.actions.interactLoc(params.object, params.option); log(result.message); if (!result.success) throw new Error(result.message); } return sdk.client.read.getInventory().length;"}'
scripts/agents/mcp execution_status '{"player":"t1"}'
```

In `execute_code`, use `sdk`, `log`, `params` and `state`. Check the action result and
the inventory change. Try the same body as a draft with `define_script` before making it a file at
`plugins/bots/bot-scripts/UseObject.script.js`:

```js
"use strict";

// Bot script: use a map object over and over (pick a crop, say), then end.
const useObject = {
  id: "use_object",
  name: "Use an object",
  description: "Clicks an option on the nearest object of that name, repeatedly, and ends when it fails.",
  params: {
    object: { type: "string", label: "Object name", default: "Cabbage" },
    option: { type: "string", label: "Option", default: "Pick" },
    times: { type: "number", label: "How many times", default: 5, min: 1, max: 500 },
  },
  async run({ sdk, params, log }) {
    for (let i = 0; i < params.times; i++) {
      const result = await sdk.client.actions.interactLoc(params.object, params.option);
      log(result.message);
      if (!result.success) throw new Error(result.message); // a thrown error is reported and the script restarts after a back-off
    }
    return { items: sdk.client.read.getInventory().length };
  },
};

module.exports = { script: useObject };
```

Call `reload_scripts` so the running server loads the file, then check `list_scripts`. Try one of the two
runs below. Keep the returned run ID so you can stop that run with `bot_plan`.

```bash
scripts/agents/mcp reload_scripts                        # loads the new file, no restart
scripts/agents/mcp list_scripts                          # use_object is there, with its params
scripts/agents/mcp bot_plan '{"op":"run","player":"t1","script":"use_object","params":{"times":3}}'
scripts/agents/mcp bot_plan '{"op":"run","script":"use_object","count":1,"location":{"x":3222,"y":3218,"z":0}}'
```

Ship `plugins/bots/plans/solo/use_object_solo.json` alongside the script. The plan owns the category.

```json
{
  "id": "use_object_solo",
  "name": "Use object solo",
  "category": "tools",
  "requires": { "scripts": ["use_object"] },
  "rows": [{ "script": "use_object", "count": 1, "params": {} }]
}
```

Or open `::bots`, find `Use object solo` in Bot plans (search, or its category), set the parameters, choose *Run on* (a new bot, you, or a player) and Run. Copy a small
existing script (`Gather.script.js`, `WalkTo.script.js`, `Roam.script.js`) rather than starting empty.

Other fields: `members: true` for members-only content, and `progress` (see the reference). **There is no `setup` field** (`defineBotScript` throws): the
account a new bot starts with (skills, items, bank, quests, place, PvP kit) is a plan, a
`default-<your_script_id>` plan file in `plugins/bots/plans/default/`, applied automatically to
every new bot that runs the script, with `when: [{ params: {...}, setup }]` for variants
([bot-deployment](bot-deployment.md)). A script with no default plan starts bots
with nothing; an existing player is never set up unless the row says `setup: "default"`. If you
need a one-off setup, put it on the plan row, not in the script. `tasks` is a list of `{ name, when, run }` where
the first task whose `when` holds runs each turn; `tick` is a synchronous function per game tick
(PvP); a director (`next`) plays other scripts in turn.

## The principle: one script = one player's brain

> **A script controls exactly one player: the one it runs on.** It reads what a client could see (other
> players, NPCs, the map) and *acts* only as its own player: click, walk, attack, eat, talk,
> change its own account. It never makes another player do anything.

- **Enforced at runtime.** `sdk` is bound to the script's own player. Every action
  (`PLAYER_ACTIONS` in `plugins/player-sdk/runtime/Queries.PlayerSdk.js`: `client`, `setup`, `forceChat`,
  `queueRoute`, `stopWalking`, `setFollowing`...) throws *"one script = one player's brain"* when
  given another player. World-level code (`worldServer()`: a plugin's event handlers, the Living
  World's director, the plans keeper) may only read. Only the bot host and the agent MCP's server
  (`hostServer()`, actor "any") act on any player, and no script ever gets that one.
- **Every script works on your own player.** `sdk` is there on any player a script runs on, a
  real account's too (`::bots`, the host panel, the MCP). A script must never assume its player is a
  server bot, never `if (isBot)`; a kit that would replace a real player's gear is skipped
  (`ownGear`).
- **Bots that work together share information, not control.** Who to fight, a team's plan, a
  minigame's state are *data* (plain state a script reads); each bot then acts on its own turn. A
  script reads what it saw (chat, shouts, hitsplats) or a plan parameter, and acts on its own turn; the plan hands in what no client could know. A script passes its own `sdk` to its helpers as an argument ([worked example](#worked-example-pvp_fighter)).
- **Plans are data, not brains.** A plan says which scripts run on how many players with which
  parameters; each player still runs its own copy of the script. A script never spawns or controls
  other players; deploy them with a plan.
- **Trigger logic lives in the plan, never in the script.** *When* bots should come (a real player
  waiting for Castle Wars, standing on a Pest Control lander) is a plan's trigger
  ([Plans and triggers](#plans-and-triggers-when-bots-come)). A script only knows how to play, so the
  same `castle_wars` runs on a bot a trigger logged in, on a plan deployed now, and on your own
  player, who needs no trigger at all. A script never has a `fill` or `trigger` field, never
  requires the plan modules, `Host` or `Deploy`, and never uses `sdk.plan` (it throws in a script).
- **Deployment lives only in plans and `sdk.plan`** ([bot-deployment](bot-deployment.md)). Content
  plugins never log bots in, run a plan, prompt a player about bots, or decide when bots
  should come. Only the operator surfaces (`::bots`, the agent MCP, the world-admin panel) pass a
  person's request on to `bots:control`, which hands it to `sdk.plan`.
- **A script never builds an SDK or a server.** It gets `sdk` (and no `sdk.server`, no `sdk.plan`, no `sdk.admin`) from the runtime. Of
  the SDK a **new** script imports nothing: `sdk` arrives in its context. The test still allows six modules (`Data`, `Handles`,
  `Reads`, `Movement`, `Script` `.PlayerSdk`); that list is empty (`tests/bot-scripts-legacy-side-doors.test.cjs`), not permission. No `PlayerSDK`/`ClientQueries` constructor, no
  `hostServer`/`playerServer`, so a script cannot act as another player. The same test holds every script to it.
- **Test it on your own player.** A new script must run on a non-bot player
  (`player.setPlayerBot(false)` in a headless test). `tests/bot-scripts-sdk-only.test.cjs` holds
  the guards.

## Bots act as players do (no server hacks)

**The design principle: `sdk` is what a client could see and do. Nothing else.** A bot is a player, so a bot test tells you
whether *a player* can do the thing; anything a player could not do makes the test lie. What a player could not do is the
**plan's** job, through `sdk.plan` (which a script never gets):

| Need | Script (`sdk.*`, client only) | Plan (`sdk.plan`, JSON in `plans/`) |
| --- | --- | --- |
| What does one player do, reactively? | yes: walk, click, cast, fight, bank, chat | never |
| Items, levels, tools, a boat, a kit at login | check what it carries; fail or wait | a row's `setup`, or `plans/default/default-<script>.json` |
| Items or levels *during* a run | never | a plan **trigger** or `sdk.plan.setup` fires mid-run |
| Several bots cooperating, who goes where and when | never | rows, variables, triggers |
| Information a player could not know | never reads it from the server | the plan hands it in as a **parameter**, or sends it through **chat, clan chat or a trade**, which the bots read as players do |
| Teleport / equip / re-gear / move / fight | cast the spell, click Wield, presets interface, walk click, attack click | never |

A script may: read what the client shows (inventory, skills, nearby NPCs and objects, chat, interfaces); click and wait;
carry what its account has. A script may **not**: read hidden server state, reset its own combat state, push a route, set
its own follow/interaction target, hand itself a boat or items, change its account (`sdk.admin.setup` throws), keep bot
state in files, or use a hidden channel to another bot.

**Current state.** No script calls a server hack, and none can: every own-player action that is not a client click
(`resetCombat`, `clearUnderAttack`, `clearDamageMap`, `setCombatFollowing`, `setInteraction`, `faceNobody`,
`clearInteraction`, `setFollowing`, `queueRoute`, `requestMove`, `dispatchMove`, `clearMove`, `stopWalking`,
`resetMovement`, `holdMovement`, `approachObject`, `approachBlockedObject`, `clearSpells`, `cancelSpecial`) **throws for a
script** (`HACKS` in `Queries.PlayerSdk.js`); `tests/bot-scripts-no-server-hacks.test.cjs` and its fixture
`tests/fixtures/script-server-hacks.json` (`{}`) fail on any call in a script file. What a script did with them it now does
with clicks: a step or a flee is a walk click (`sdk.client.write.walk`), standing still is a click on
its own tile, following is the Follow option, attacking redirects the fight, autocast off and the special bar
are their clicks, a boat is the setup field `boat`, tools are `tools`/`ensure`. A walk click drops the fight as it does for a player, so the
brain attacks again on its next decision. What a script reads is `sdk` itself: game state and rules a client shows or a player works out, plus `client`,
`forceChat` (speech) and `setAttribute` (a script's own bookkeeping). **`sdk.server` no longer exists.** A fact no player could
know is not on `sdk`: it arrives as plan data (a parameter, a chat message, a clan-chat line) or the feature goes.
`tests/player-sdk-surface.test.cjs` classifies every method (client read, plan read, or admin) and fails on a script that names
`sdk.plan`, `sdk.admin` or `sdk.server`.

### What a client sees of *others*: the own-only rule (enforced)

A client sees its own bag, stats, bank, special bar, prayer points and run bar, but of another player or an NPC only the worn
gear, the health bar, the overhead prayer icon, the animation and what is on screen. So `OWN_ONLY` in `Reads.PlayerSdk.js`
(`inventory`, `level`, `maxLevel`, `hitpoints`, `special`, `specialEnergy`, `prayersOn`, `autocastSpell`, `moving`, `maxHit`,
`canWear`, ...) **throws for a script when given any handle but its own**, and `prayerActive` of another player answers only for
the overhead prayers. For others use `sdk.client.read.healthRatio(h)` (the health bar), `sdk.client.read.overheadPrayers(h)`, `sdk.client.read.equipment(h)`,
`sdk.client.read.casting(h)`, `sdk.client.read.target(h)`. The PvP engine plays from those, as a player does. The Living World director and the agent
MCP are not scripts and are not held to it.

`inCombat` of the script's own player (`sdk.client.read.getPlayer()`) is what a client sees: its health bar is up, it faces
another character, or something is attacking it. The agent MCP's tools that wait until the player is idle mean something narrower by
"combat": the player has a target of its own. So after a hit from an attacker the player does not fight back, `inCombat` can
still be true when such a tool has already returned.

### No hidden reads: what a script's client shows

**There are no hidden reads and no debt.** A script has `sdk` and nothing else: no `withHidden`, no server access, no event bus
(`on`/`every`). The facts a client could not know (`PLAN_READS` in `Reads.PlayerSdk.js`: is that player a bot, which instance, the
server's events) can be read only by the plan's side (the bots host,
`plugins/bots/Briefing.Bots.js`), which writes the script's **briefing** (below). `tests/player-sdk-surface.test.cjs`
fails on any script that names a plan read, imports the reads module or touches the event bus.

**The briefing is the last resort, not a convenience.** A new script declares no `briefing` unless it needs a fact no client could ever see (today only the plan's bot roster). Before adding a field ask *"could the script read this from `sdk`, or remember it from what it saw (chat, shouts, hitsplats, nearby locs)?"*; if yes, do that instead. Scripts that once had briefing fields now read the game as a player does. A field is added only with a registered reason (`FIELDS`), and a reviewer should reject one that is a convenience.

**Where a read comes from: what the server sent the client, or what a client has locally (hard rule).** Live state must be built on **the
  packets the server sends the client** (the `ClientView` mirror: inventory, chat, varbits, interfaces; a client can never see more than
  it was sent), and static world knowledge on **the cache and the map** (coordinates of things, names, collision, wiki-style lookups:
  `sdk.objectSites`, `sdk.npcClusters`, `sdk.salvageSites`, read from the server's own map so they are always current).
  `READ_SOURCES` in `Reads.PlayerSdk.js` classifies every client read as `packets`, `static`, `rule` or `own` (the old `server` category is gone and no read may use a server object): a new read must be `packets`, `static` or `rule` (`tests/player-sdk-read-sources.test.cjs`). Today the own inventory, worn equipment, skills, run energy, special bar, prayers and retaliate setting are packet-built, and other players and NPCs are read from the **client scene** (`ClientScene.PlayerSdk.js`: only the entities in view, only the fields a client draws: tile, name, health bar, who it faces, head icons, death/teleport/freeze). A `rule` read takes its inputs only from packet-built or static reads, never from a server object.

**Clicks are covered the same way:** every message a client can send in play has a click in the SDK or a named reason it has none (`tests/player-sdk-click-coverage.test.cjs`); a new click sends exactly the client's message.

**Order of choice when a script needs a fact (prefer the earliest):**

1. **A client read from `sdk`**: what a client shows (hitsplats' targets, who targets or attacks whom, health bars, overhead prayers, worn gear, chat).
2. **A script-side memory built from client reads**: "I saw X attacking V a moment ago", "they thawed 3 ticks ago, so they are freeze-immune": kept in the script's own `state` (the `pvp_fighter` keeps what it saw in `pvp-fighter/`). A script knows only the fights it was around for, as a player does. **Do not put in the briefing what the script can see.**
3. **The plan's briefing / a plan parameter**: only facts no client could ever see (which players are the plan's bots, where a wreck rose, where the owner is, a contract's work list).
4. **A game channel**: chat, clan chat or a trade from the plan.

Never add a server read to `sdk`.

**What a script's client shows of another player** (enforced in `Reads.PlayerSdk.js`, `guarded`): its private state throws (`OWN_ONLY`: inventory, stats,
bank, special bar, run energy, hitpoints...; use `healthRatio`, `overheadPrayers`, `equipment`, `weaponInterface`); what the client does
not show answers "no" (`specialActive`, `specialStyle` of another player); and **a player is there only when on screen**
(within 15 tiles on the same plane): `playerNamed`, `online` and `connected` do not look anyone up across the world. A bot that knows slightly
less is still a fair test of what a player can do; one that knows slightly more can hide a problem a player would hit. **When a read is
borderline, restrict it.**

**The test, and the decisions behind the grey reads** (also written next to `CLIENT_READS`): *could a player get this by looking at the screen, or by
asking another player?*

| Read | Decision | Why |
| --- | --- | --- |
| own inventory, stats, bank | client read | the player's own |
| `canAttack`, `inLevelRange`, `routeExists`, `canReachObject` | kept | rule-based; a player works out the same from the rules and the map. If one returns what a player could not work out, it moves out |
| `frozen`, `dying` of another | kept | the ice and the death animation show |
| `specialActive`, `specialStyle` of another | not shown (answers no) | only the attack animation is seen, never the bar or the clan list |
| `playerNamed`, `online`, `connected` | on screen only | a client sees players near it; a far player's location or presence is the plan's |
| `npcClusters`, `agilityCourses`, `slayerTaskMonsters` | client read (static data) | wiki knowledge, not live state; a judgement call that can be overruled |
| `sailing` | own only | the player's own boats |
| timers (`potion`, `food`, `stun`) | own only | a player knows its own cooldowns |
| an opponent's freeze | script memory | seen frozen, remembered |
| who hit whom | script memory | seen (script state), not the server's damage map |

### Insider knowledge: the plan knows, the script is told

**This is the way of working, and it is what keeps the core `sdk` honest: `sdk` is purely what a client can see and do.** Anything
only the server knows is *insider knowledge*. It never goes into `sdk`, `CLIENT_READS` or a script's reach. Instead:

1. **The plan (`sdk.plan`) may know anything**: the whole world, every bot, the server's spawn lists, who is a bot, who damaged
   whom, where a wreck rose, a minigame's instance. It works the fact out itself.
2. **It passes the fact to the script as an argument**: a declared parameter the script reads from `ctx.params`. For the shipped
   scripts that is the hidden **`briefing`** parameter (`type: "json"`, `Briefing.PARAM`, with `liveParams: true` and `Briefing.keep(ctx)` in
   `onStart`): the bots host (`plugins/bots/Briefing.Bots.js`) refreshes it every two ticks while the script runs. **It is deliberately
   narrow, and per script**: every script gets `bots` (the plan's bots) and `team` (the other bots on its row of the same run: who `boss_fighter` goes in with); PvP and minigame scripts add
   their own `instance`. Nothing a client shows is
   in it: who attacks whom, overhead prayers, health bars (food), deaths and the world's type (`sdk.worldTag`) are noticed by the script itself
   (what `pvp_fighter` keeps in its own state); and tuning values are plain parameters (`retreatChance` of `pvp_fighter`).
   A script reads it from its `briefing` parameter (`ctx.params.briefing`). **Review check for any new briefing field:** *why can't the script see this?* A field is registered in `FIELDS` of `Briefing.Bots.js` with a
   one-line reason, and `tests/briefing.test.cjs` fails on a field without one. If a client shows it, read it from `sdk` or remember it in the
   script; if it is a tuning value, make it a plain parameter. Never add a field for convenience. To add a fact, extend `briefingFor` (plan side), never `sdk`. While the script runs, the plan can
   **update it**: `bot_plan params` / `update` with `applyToRuns` / `sdk.plan.setParams`, and a script with `onParams` (or `liveParams`)
   takes the new value without restarting. So a plan can keep a script informed ("the opponent is now at X", "these two are
   allies", "the next wreck is here").
3. **Or it says it in game**: chat, clan chat or a trade, which the script reads like any player reads them (`sdk.getChat`).
4. **If `sdk.plan` cannot yet compute or deliver what you need, extend `sdk.plan`** with a general optional capability other
   plans could use (a new variable source, a trigger that feeds a parameter, a periodic update), backward compatible, with a test and
   docs. **Do not** add a read to `sdk`, and do not make the script reach into the server.

The test for any read you are about to add to `sdk`: *could a player see it on screen, the minimap, the world map or in an
interface, or work it out from what is shown?* If not, it is insider knowledge: it belongs to the plan and arrives as an argument.

### Parameters that do not go together

A parameter's own limits are in its spec. When two of them are too much together, the script declares `fits(params, data)`: a sentence that says why, or
`null`. `data` is `sdk.data`, so the limit comes from the game's own facts (`boss_fighter`: how many a raid's party holds). The plan asks it for every row
before anyone logs in, in the preview, and before a running copy takes new rows or parameters; it refuses them with that sentence.

### How a plan talks to a running script

A script cannot ask the server and cannot hear another bot except as a player does. The plan talks to it, through `sdk.plan`:
**change its arguments while it runs** (`bot_plan params`, or `plan update` with `applyToRuns` on a live plan; the agent MCP does the same). A script that declares `onParams(ctx, changed, previous)` (or `liveParams: true`, re-reading `ctx.params` each turn) keeps running: `ctx.params` is updated in place and `onParams` is told what changed. Any other script starts again with the new parameters (so it re-reads them in `onStart`), and `restart: true` forces that for a parameter that means "start over". A script that caches a parameter (a route, a target, a loadout) must recompute it in `onParams`, return `"restart"` from it for a change it can't take under way (`boss_fighter` takes only its briefing live), or not opt in, **give it items or levels** (a trigger or `sdk.plan.setup`), and **say it
something in game** (chat, clan chat, a trade), which the script reads like any player. A leader's decision, a new target, a
changed goal reach a script this way, never through a server read.

**Where a new action lives.** In `sdk`, as a bundle of client input, reads and waits and nothing else (`sdk.client.actions.*`). If it
needs `sdk` to *change* something, it is a hack, not an action: do not write it. Need to hand a bot something
mid-run? That is a plan trigger, not a script call.

## The one rule: a script uses the player SDK and nothing else

> **A script acts and reads only through `sdk.client.actions.*` and `sdk.*` (the way a
> player can.** No core classes, no other plugin, no `api.core`, no server process, no commands, no
> direct edits to the world. A script file may `require` only other scripts
> (`plugins/bots/bot-scripts/...`), the SDK (`plugins/player-sdk/...`) and node builtins.
> `tests/bot-scripts-sdk-only.test.cjs` fails the build otherwise.

| Need | Do this | Never this |
| --- | --- | --- |
| Walk, click, bank, fight, skill, trade | `sdk.client.actions.*` (check its result) or `sdk.client.write.*` | write to `player` objects, call core handlers |
| Read the world, inventory, skills, nearby NPCs | `sdk.*` reads | `require` core classes, read `api.core` |
| Facts a player cannot see | the plan hands them in (parameter, chat) | read server state, act on another player; first try `sdk` reads and a script-side memory, then the briefing |
| Items, levels, tools, a start location a player could not make | the script's **default plan** (or the row's `setup`) (`default-<script>` in `plans/default/`: its setup, resolved against the params) | a `setup` field on the script, or spawning/teleporting/giving inside it (`sdk.admin.setup` throws). Equip with a client Wield click, teleport by casting a spell, re-gear via the presets interface |
| A capability that is missing | **extend the SDK** (next section) | work around it with core access in the script |
| Start bots | `::bots`, `::bot`, a plan, or the MCP | a new command, hook or spawn of your own |

**Being asked by a player:** nobody can challenge or invite a bot, unless its script declares `answersPlayers: true` and answers what comes
(a board game's challenge, say).

### Nothing outside the script knows about bots

The rule cuts both ways. **The content a bot plays is never changed for bots.** A bot is a player:

- No server-side brain that decides for it (no `Bots.<Game>.js` next to a minigame, no
  `<game>:bot-turn` or other hook a script asks for orders). The script decides, from what its
  client shows.
- No bot checks in content (`isPlayerBot`, a bot attribute, bot-only countdowns, bot exemptions from
  fees, idle kicks, scoreboards or requirements). If a bot cannot do something a player can, fix
  the script or the SDK, not the game.
- No spawning, seeding or teleporting of bots by content. A bot enters a game the way a player
  does: walks there and clicks its NPC, object or portal. Keeping a game populated is the script's
  own `fill` rule (below), switched by a config of the bots plugin, never of the game.
- An account a player would need to have prepared (a finished tutorial, a quest, an unlock) comes
  from the script's default plan (`varbits`/`varps` by cache name, `quests`, items), not from a bot
  bypass in the content.

Knowledge a bot really needs that a client could not have comes from the plan (a parameter or a game message), never from the minigame
or a server read.

What that means in practice, since every content plugin was cleared of its bot checks:

- Bots get what players get: quest login and death hooks, login tips, buff timers, sounds,
  Wilderness overlays, charges draining (serpentine helm, toxic staff), respawn points, graves.
- Bots meet what players meet: quest and boss gates on gear and shops, prayer unlocks, a tinderbox
  to light logs, the Wilderness teleport limit, preset rules. A script's default plan gives the account
  what it needs (`quests: { all: "complete" }`, items, varbits).
- A kit the server hands out is the call's choice, not the player's kind: an account setup's `kit`
  (the plan's setup, applied at login; never a script's call) loads a PvP kit with `applyPreset(player, preset, { server: true })`, which skips the checks a
  player's own preset load faces.
- Onboarding is a deployment option, the plan's: a new bot is deployed `onboarded` (the account setup field `onboarded`,
  default true for new bots). The host logs onboarded bots in as set-up accounts (`isNewAccount: false`, past the
  character designer, Tutorial Island and the Ironman choice) and sets the option before login; the welcome screen and
  Death's tutorial read it. `onboarded: false` logs a new account in as a new player (`isNewAccount: true`, nothing
  skipped), its script answering every first-login screen with client clicks, and a saved one where it left off, even
  on a row that names it (`tests/plan-row-onboarding.test.cjs`). The bots host answers neither event.
- What is left is listed, with reasons, in `tests/content-bot-checks.test.cjs`: admin tooling,
  storage, and the PvP fairness rules (bot kill counts, loot keys)
  and random events. Anything new fails that test.

### Minigame scripts

`plugins/bots/bot-scripts/minigames/` holds one file per minigame (`LastManStanding`,
`BountyHunter`, `SoulWars`, `PestControl`, `CastleWars`), written with `defineMinigameScript`
(`Minigame.BotScripts.js`): `enter` gets the bot into the game through its own NPCs and objects,
`play(ctx)` returns the next order (walk, travel, attack, click an object or NPC, take, use, wear,
gear, wait, leave) and the framework performs it with `sdk.client.actions.*`/`sdk.*`. Data the script needs
(routes, ids) lives beside it in `minigames/data/`. The choice a player makes when joining is a
param: Castle Wars `team` (the portal: guthix, saradomin or zamorak), Pest Control `lander`, Last Man
Standing `mode`. Soul Wars has none, because the game balances its teams for everyone. When bots
log in for a game is not the script's business: each game has a default plan and a trigger
([Plans and triggers](#plans-and-triggers-when-bots-come)).

Also: members content sets `members: true` (AGENTS.md rule 6), variants are `params` with defaults
rather than copies, and a script that needs more than an account has says so (its default plan hands it out) instead of looping silently without it.

### Boss scripts

`boss_fighter` (`BossFighter.script.js`, helpers in `boss-fighter/`) is one script for bosses. A trip is: walk to the lair, go in,
fight, loot, leave when supplies run low, restock at a bank, go back. It packs again what the player carried when it started (started again before the restock that follows a trip, with the same food and no more of it: that trip's list), so it
runs on your own player with your own gear; a new bot's kit and bank come from `plans/default/default-boss_fighter.json`.

- **What the boss does comes from `sdk.data`, never from the script's files**, so a change to the content reaches the bot.
  `sdk.data.db.monsters` gives its size and whether it breathes fire (an antifire is then kept up; `sdk.data.db.item(id).potion` says how long
  a dose lasts and what cures poison). `sdk.data.server.bossFight(npc)`
  gives what each projectile means (`style` for one thrown at the player, with `hits`, its hardest hit, where two can land on one tick: the harder is prayed against; `area` for one thrown at a tile, how far it bursts;
  `landsAfter` ticks where that is not its flight time), the tile graphics about to land (`fallingGraphics`), its `minions` and
  `healers` (fought first), the style it attacks with between its other attacks (`restingStyle`, null when no prayer stops it), the `lair`
  or the ground it is fought on, the objects in and out (`entrance.inside`: where to walk for one in the open), and the `bank` players set out from. `minionWeapon` is the kind of weapon
  only which kills the minions (it is taken from the bag for them), `arena` the part of the lair the fight is in and the object into
  it, `horde` (waves of mixed monsters, the Fight Cave: the order to kill them in, what each uses, the animations of its blows, so that a player can pray by their turns), `colosseum` (the Fortis Colosseum: its enemies' turns, volleys and hits, the modifiers and their varbits, what drifts and burns, Sol Heredit's patterns; the script looks some ticks ahead tile by tile, `Stand` and `SolHeredit`), `coven` (a boss who says what comes and calls her mages, Nex: where each player stands, whom it shoots and when it holds fire, `Coven`), `dream` (a boss whose shield, totems and sleepwalkers come round three times, The Nightmare: her blows, what opens, grows and bursts on the floor, her lanes; `Dream`), `pact` (a boss of two elements whose specials are soaked on glyphs, Yama: the lights and words of his attacks, the glyphs, what sweeps the floor, his flares and the Judge between his phases; `Pact`), `theatre`, `archive` and `tombs` (raids of rooms one after another, played by a team that forms at their boards: the Theatre of Blood, the Fractured Archive and the Tombs of Amascut; a file per room beside `Theatre`, `Archive` and `Tombs`, on the shared `raid/Stage`, `raid/Party` and `raid/Shop`), `chambers` (a raid whose floors are made of other rooms each time and may lie turned, the Chambers of Xeric: each room as it lies on the map, what shuts it, what its fight or puzzle shows, and the Great Olm; `Chambers`, with a file per room in `chambers/`; `raid/Frame` shows a script a turned room as if it were not), `theatre` (a raid of rooms one after another, the Theatre of Blood: its notice board and party screens, the barrier each room starts behind, the supply chests, each room's box, floor and what its boss shows before it hits, and the vault; `Theatre`, with a file per room in `theatre/`), `delve` (a boss met level after level, the Doom of Mokhaiotl: its forms, charge, burrowed runs, shocks and what pays out; `Delve`), `reward` (what pays for an activity's rounds: the object, its option, the varbit of what is owed and its tool), `cove` (Tempoross, a skilling boss in an instance: its islands, tethers, crates, HUD numbers, wave time and calm), `crypts` and `tunnels` (the Barrows: whose grave each mound is, how the tunnel rooms join and what solves the lock), `cold` (the Wintertodt, a minigame with no monster to fight: its corners, HUD, varbits, supplies and snow), `tephra` (a boss no weapon hurts: what is mined, refined, imbued and thrown at it, and where), `rousedBy` (what is killed until the boss comes up, what the game says then and how long it stays), `builtBank` (a bank chest near the lair once the player has built it, with its varbit), `fromAfar` the style it uses on a player out of its melee reach, `oneKill` for one that comes up once each time the player goes in, `pools` the objects that hurt whoever stands on them, `animations` the boss's wind-ups (a style, the shape of the tiles they hit, or how long to keep moving), `minionSpell` the spell that kills its minions, `prize` the item to open for the reward once out again, `remains` what a boss that is never killed leaves to work (the Gemstone Crab's shell), `lairs` and `follow` the places a boss moves between and the object that leads after it, `rooms` a boss's several alike lairs, each with its own way in and out (it goes to the next when someone else is fighting in one) or, where each stays `beaten` until the prize is taken, one after another (the Moons of Peril, whose turn is `Moons.BotScripts.js` beside `Fight.BotScripts.js`: `glyphs` to stand on, `moon` for each one's specials), `forms` what can be hurt in each phase of a fight of several bodies (`names`) and by which style (the script takes the weapon it carries for it in hand), `pursuers` the objects that step after the player, `cover` a blast to stand behind an object for, a form's `kite` (it is made to walk; a number is how many tiles the script runs ahead of one that strikes what it reaches, out of reach on the ticks its `swings` say it strikes, and `frozenBy` the spells that hold it still, of which the script autocasts the best it can), `spread` (how far players stand from each other where what hits one hits its neighbours), `leeches` (its minions drain whoever is beside them: those are killed first, whoever they came for), `wilderness` (the way there crosses the Wilderness, whose warnings are answered), `roomStyle` and `minionStyles` (what whoever the boss is not after prays against: its blow to the whole room, else the minion on them), `waves` (graphics that roll over the floor, each tile's delay the moment it gets there: stepped over as they come), `fallen` (what a boss that is beaten without dying lies there as: that is the kill), `bySpell` (trips start with a teleport spell while there are runes), `entrance.key` (the item each visit takes) and `entrance.wears` (what the way there asks to be worn; the fighting gear goes back on at the door) and `smite` (its shield is drained between its attacks), `lure` (it is led over that tile to lose its shield) and `alternates`, `atOnce` for a boss whose attacks are prayed against before they begin, `stalkers` the graphics that step after the player, a form's `rests` (asleep until it is hit), `guards` (what only that form leaves open, killed first), `within` (fought from that near) and `helpers` (killed as they come), `refuses` what the game says to a player without its task, `phases` the set orders it comes up in (`Phases.BotScripts.js` works out which one it is on, and stands where that phase and the next leave room: Zulrah), `teleport` the player's own way to the lair and out of it, `poolsMild` pools worth stepping into to be out of something worse, `squad` for several bosses in one lair, each a kill of its own, taken on in the order of `names` (the Dagannoth Kings), `finish` the item that ends it, `orbs` graphics to walk into, `cage` a cell with one opening, `tramples` a body not to stand under, `walls` NPCs not to stand on, `shelter` the one tile a blast spares, `burster` a helper that runs up to the player and bursts (it is left to come, and its blast stepped out of), `row` helpers that attack once each from west to east (each is prayed against in turn), `retrieval` the object that keeps what a death in the lair lost (the script empties it: it throws the things away when its plan has geared it again, else pays the fee and wears them), `centre` where to wait for a boss that is out of sight, `wokenBy` the NPCs to use an option on until it comes up (the Kraken's pools), `calledBy` the object that brings the boss back after a kill, `haunts` the tiles
  a boss that moves about its lair turns up at. An `entrance` with an `item` is gone in by using that item on its tile.
  The boss's plugin declares it as `bossFight`, built from the constants the fight runs on; add the plugin to `BOSS_FIGHTS` in
  `scripts/player-sdk-data.cjs` and run that script. A test fails when the export is stale.
- **How the script takes it on is a table**, `boss-fighter/data/<boss>.json`, listed in `BOSSES`: only the player's own choices: when to
  eat (`safeHitpoints`), what it always picks up (`alwaysLoot`), which minions it does not go for (`leaves`) and how much food it keeps for a costly way home (`keepFood`). A test fails on any other field.
  A new boss is these two first. Add code, as a general rule they switch on, only for a mechanic they cannot say.
- **With a melee weapon** a player above `learner` picks the attack style the boss defends worst against, by the bonuses it wears and the boss's stat block.
- **Skill** (`learner`, `average`, `expert`) is how late it notices a cue, how often it misses one and when it eats
  (`Skill.BotScripts.js`). `reactionTicks` and `mistakePercent` replace the level's own.
- **Files**: `Cues` (what it saw coming, prayer and dodging, pure functions), `Phases` (a boss that follows a set order), `Fight` (one tick), `Supplies` (food, potions, the bank).
- **After a death** it waits for its worn gear to come back (a new bot's plan restores it) and stops if it does not: it does not
  fetch a grave.
- **Held in single-way combat** by something else, it kills that first, when the game says it is already under attack.
- **A team** (`party`) waits at the way in until that many are there, and never goes in short of them: a bot counts the players its plan
  names as its `team` (the briefing), on this side of the way in or gone in ahead of it; your own player counts who stands beside it. After three waits of
  about five minutes it says how many came and stops.
- **Real players in a raid** (`guests`): so many more join the party on their own, over the `party` its plan logs in. Nobody waits for
  them at the way in: whoever leads makes the party on the board (in the Chambers: calls everyone into their chat-channel) and waits up to half an hour
  until bots and guests are all in it and the guests are nearby: after a raid they stay in its party, and may be off to the bank. Inside, the bots
  give stragglers three minutes at each door, then go on. A guest can make the party as well: the bots nearby apply to it, and
  make their own when it does not let them in (somebody else's party, then). The four raid plans have it as `players`:
  `::bot plan run theatre-of-blood-team bots 4 players 1`. Bots and players are counted apart, by the briefing: another plan's bot gets no place, and
  whoever leads checks once more at the door. More than the raid holds is refused before anyone logs in (`fits`), also in the preview.
- **Everywhere**, also walking, it eats and cures poison, and it puts back on gear knocked off it.
- **`kills`** ends the script after that many. A plan starts a finished script again on its bots, so there it ends a visit, not the run.
- **What is covered**, for bosses, minigames and raids: [docs/bot-coverage.json](../../../docs/bot-coverage.json), checked by
  `node scripts/check-bot-coverage.mjs`. A boss counts once its expert kit wins at least 8 of 10 seeded headless fights
  (`tests/helpers/seeded-fights.cjs`, which loads the NPC definitions and everything the spawn table places around the boss; a
  plain scenario does neither, and its bosses are far too easy) and it was seen to work on a running server.

## When to extend the SDK (and which part)

The SDK is the only thing scripts and plans share, so every gap is closed *in the SDK*, once, in the
right part: a feature written inside one script, one plan or one tool is a floating island nobody else
finds. Search first: `plugins/player-sdk/API.md` lists every call (regenerated, never hand-edited), and
`rg "<word>" plugins/player-sdk` finds the rest. Extend only when nothing there does it, and **modify or
merge an existing call before adding a near copy** (two calls that differ by one option are one call).

**Which part? Ask what the call is *about*:**

| It is about... | It goes in | Who may call it | Never |
| --- | --- | --- | --- |
| What the client was sent or has locally: the own inventory, a varbit, an NPC in view, the map | `sdk.client.read.*` (`Sdk.PlayerSdk.js`/`Queries.PlayerSdk.js`, classified in `READ_SOURCES`, `Reads.PlayerSdk.js`: `packets` or `static`) | every script, for its own player | a live server read; a fact no client could know (that is plan data) |
| A rule a player works out from reads (can I attack, best tool, a route) | `sdk.client.queries.*` | every script | sending, waiting, the server |
| One click: one client message | `sdk.client.write.*` (a `send<Name>` on `PlayerSDK`, built by a `Messages.PlayerSdk.js` builder) | every script | two messages, a wait, a decision |
| Several clicks and waits that more than one script needs (go to the bank and deposit) | `sdk.client.actions.*` (`PlayerActions.PlayerSdk.js`), built from the other groups, returns `{ success, message }` | every script; the agent MCP reaches them by running a script (`execute_code` / `bot_plan op run`) | a shortcut that skips what a click does |
| A model the bot thinks with | `sdk.llm.*` (`ScriptLlm.PlayerSdk.js`), granted by the plan (`sdk.plan.brain`) | saved scripts on a granted bot | anything beyond the bot's own `sdk.client` groups |
| Who plays what, where and when: logging bots in or out, running a script on players, setting players up, triggers, asking a waiting player, **any orchestration of several bots** | `sdk.plan` (`plugins/player-sdk/plan/`) | plans, triggers and admin tools (`::bots`, the panel, the MCP); a script's `sdk.plan` throws | a script, a content plugin or `sdk` |

The scripts themselves are **reactive**: each reads what its player sees and does the next thing a
player would. Anything that needs to know about *other* bots (a team, a queue, a count to reach, a
second script to start) is not script logic: it is a plan row, a plan variable or a trigger, and when
the plan engine cannot say it yet, the missing piece is added to `sdk.plan`, not worked around in a
script. Scripts that cooperate share data through `sdk` reads and each acts on its own turn.

Then: write the call with a unit test next to the others (`tests/player-sdk-*.test.cjs`), run
`node scripts/player-sdk-api.cjs` from `server/` to regenerate `plugins/player-sdk/API.md`, use it in the
script, and run `tests/player-sdk-api.test.cjs`. If the same few lines appear in two scripts,
that is an `sdk.client.actions.*` action waiting to be written; if two tools (the panel, `::bots`, the MCP) each
build the same plan call, that is an `sdk.plan` function waiting to be written.

## Building a bot with the agent MCP: the flow

Six steps, each with the exact call and what to check. The worked example is a woodcutter that chops a tree and drops the logs. The four `sdk.client` groups are `sdk.client.read` / `sdk.client.queries` / `sdk.client.write` / `sdk.client.actions` ([what each may do](../player-sdk.md#the-namespaces-what-is-and-is-not-allowed)); a script gets `sdk.client` and `sdk.data` (and `sdk.llm` when its plan grants one), no `sdk.plan` and no `sdk.admin`; a plan gets `sdk.plan` and `sdk.data`. There are no top-level `sdk.read`, `sdk.queries`, `sdk.write` or `sdk.actions`. A static fact (a tile that is water, an item's drops) is `sdk.data.cache|db`, never a new `sdk.client` method.

1. **Try one script with `execute_code` on a test player.** Put a player in place first (`bot_plan { op: "run", script: "walk_to", count: 1, location: {x,y,z}, params: {...} }` makes a bot; `execute_code` then runs beside it, or on your own player). Call:
   `execute_code { player: "Bot 3160", code: "<body>", params: {...} }`. Check `status: "finished"`, the `result` and `logs` (use `log(...)`), and `error: null`. Check each `sdk.client.actions.*` result's `success`, not only that nothing threw.
2. **Watch it in the client.** Log in as the player (or open the world view) and watch the bot act as a player would: it walks, clicks the tree, drops. If it does something a player could not, it is using something it must not: stop and fix.
3. **Turn it into a `define_script` draft.** `define_script { id: "chop_and_drop", name: "Chop and drop", params: { tree: { type: "string", default: "Tree" } }, code: "<body>" }`. The code is only the body of `run` (`sdk`, `log`, `params`, `state`). Check `list_scripts` shows it with `draft: true`.
4. **Put it in a plan and try a few bots.** `bot_plan { op: "run", plan: { id: "chop_test", rows: [{ script: "chop_and_drop", count: 3, location: {x,y,z}, setup: { tools: ["axe"] } }] } }`. The plan, not the script, gives the axe and the place. Check `observe { player }` for each bot (xp rising, inventory emptying) and stop with `bot_plan { op: "stop_all" }`. Tune live with `bot_plan { op: "params" }`; redefine the draft to change the code while it runs.
5. **Save it.** The script becomes a file in `plugins/bots/bot-scripts/` (`<Name>.script.js`, `module.exports = { script }`, as `Roam.script.js` does; same body as `run`; `reload_scripts` loads it), its `<script>_solo` plan in `plugins/bots/plans/solo/` (with a `category`), and the multi-bot plan with `bot_plan { op: "save", run: "run-chop_test-1", id: "chop_test" }`. `bot_plan op save` refuses a draft: make the file first.
6. **Run the tests.** `yarn test:player-sdk` from `server/` (it builds, then runs `player-sdk-api.cjs --check`, the audit, the coverage report and the player SDK, bot, plan and PvP tests, four files at a time; every step exits nonzero on a failure). Stop this worktree's server first.

A worked script, in the groups:

```js
// plugins/bots/bot-scripts/ChopAndDrop.script.js (the body of `run`)
async run({ sdk, params, log }) {
  const inventory = sdk.client.read.getInventory();                               // read: what the inventory packets say
  if (inventory.length >= 28) {                                            // full: drop the logs, one click each
    for (const item of inventory.filter((i) => /logs/i.test(i.name))) {
      sdk.client.write.dropItem(item.slot);                                       // write: exactly one message
      await sdk.client.actions.waitForTicks(1);                                   // action: wait
    }
    return;
  }
  const tree = sdk.client.read.findNearbyLoc(params.tree);                        // read: a tree in view
  if (!tree) throw new Error(`No ${params.tree} near`);
  const result = await sdk.client.actions.interactLoc(params.tree, "Chop down");  // action: walk, click, wait for the chop
  if (!result.success) log(result.message);
}
```

Never put an axe, a level or a place in the script: those are the plan's `setup` and `location`.

## Try it with the agent MCP first, then make it a plugin

You do not need to restart the server to develop a script.

**Script and plan files reload.** Scripts are plain `plugins/bots/bot-scripts/*.script.js` files (`module.exports = { script }`), not plugins. After you add, change or
delete one, or a helper file it requires, run `reload_scripts` (agent MCP), `::bot reload`, or *Reload* on the Running tab of `::bots`:

- The whole folder is loaded afresh. A script counts as changed when any file it requires from the folder changed (a change in `pvp-fighter/` also changes the
  minigames that fight). Only bots on a changed script start again: they stay logged in and keep their items, place and parameters, but the script's own `state` is new.
- All or nothing: a file that does not load, an invalid script or an id used twice refuses the reload, and every bot plays on with the old scripts.
- Every running copy of a plan uses the same file, so all copies restart. To compare two versions side by side, give one its own id (a draft).
- A script whose file is gone is refused while bots run it. A file takes over a draft with the same id. A run on a real player keeps the version it started on.
- **Plan files too.** The same call reads `plugins/bots/plans/` again, so a new script and its plan load together. An invalid plan, or one that names a script there is
  not, refuses the whole reload; so does deleting the file of a plan that runs. A running plan keeps what it started with (the result's `plans.running`): stop it
  and run it again. A plan edited on this server (`source: "edited"`) keeps the edit over its file (`plans.edited`).
- Still a restart: the SDK and plugins. `BOT_PLANS_RUN` is read at startup only, so a new plan does not start by itself.
- Nothing reloads by itself: saving a file changes nothing until one of the three is called.

A reload never stops a running plan:

| Changed | The running plan | Its bots |
|---|---|---|
| only the plan file | goes on with the old plan | nothing happens |
| only the script | goes on | start the script again with the new code and their own parameters |
| both | goes on with the old plan | start the script again with the new code and the old plan's parameters |

In the last case a parameter only the new plan sets has the script's default until you stop the plan and run it again. When a bot's
parameters no longer fit the new script, it runs on the defaults and `problems` names it.

**Changing parameters is not a reload.** `bot_plan op params` changes one run at once and leaves the saved plan alone; `bot_plan op update` saves the plan on the server
(with `applyToRuns: true` its running copies change too). Updating a shipped plan makes an edited copy that wins over its file from then on, so tune a live server with
`bot_plan`, and edit the file for a change that belongs in the repository.

Everything before the file is over the MCP:

1. `execute_code` the behaviour on a test account (`interject` runs a step beside the running script).
2. Fix it from `execution_status`, `observe` and screenshots until it does what a player would.
3. Move the body into `plugins/bots/bot-scripts/<Name>.script.js` as above, declare `params`
   (and, if it needs an account, a `default-<id>` plan), `reload_scripts`, `list_scripts`, then `bot_plan op run` on a test account.
4. `bot_plan op run` with `count` 1 (an automatic plan), then a plan of your own once it should run many.

SDK changes also need a restart (the MCP loads them at startup). `yarn start` runs the server under nodemon, which restarts
it when an SDK or other server file is saved (bots and players drop; script and plan files are left to `reload_scripts`); a server run from `dist` needs `yarn build` and a restart.

## Building a script from an RSProx log

Because the SDK is client-based, a packet log of a real client doing the task is nearly a
specification: each logged client message maps to an `sdk.client.write.*` click or an `sdk.client.actions.*` action, and the
order and the waits between them are the script's loop. Give the agent the RSProx log and ask for a
bot script; the skill [`.agents/skills/tsps-bot-script-from-rsprox`](../../../.agents/skills/tsps-bot-script-from-rsprox/SKILL.md)
walks it through that. The agent MCP skill [`tsps-bot-scripts-mcp`](../../../.agents/skills/tsps-bot-scripts-mcp/SKILL.md)
covers creating, testing and deploying scripts and plans, and [`tsps-bot-scripts`](../../../.agents/skills/tsps-bot-scripts/SKILL.md)
is the entry point: which path to take (a wiki guide, a log, plans, a model) and where every resource is.

## Using the agent MCP

**The agent MCP is not limited to one bot or a solo plan.** `bot_plan op run` runs any plan: several bots, a saved plan, an inline one you give it (nothing saved), a minigame plan. Often several bots test better than one (a team minigame, bots that meet, a trigger with a crowd), so test with the plan that matches the real use, not only a single bot.

Use your own worktree's agent MCP ([testing.md](testing.md)); never another worktree's.

| I want to | Tool | Notes |
| --- | --- | --- |
| See which scripts exist | `list_scripts` | id, parameters, types, defaults |
| Try code without a file | `execute_code { player, code, params }` | `interject` runs a step beside the running script |
| Run a script on a player (yours too), on new bots, or set players up | `bot_plan { op: "run", script?, params, player \| players \| count+location, setup? }` | an automatic plan of one row (in `list_bot_plans` while it runs; `bot_plan { op: "stop" }` ends it); bots get it as their script, others run it through the SDK; `setup` without a script only sets the players up |
| Run one script when a trigger fires | `bot_plan { op: "run", script, trigger, params?, count?, ask? }`, `bot_plan { op: "triggers", script }` | waits as an automatic plan `script-<id>` (listed by `list_bot_plans`), its place and count from the plan that uses the trigger |
| Check a deploy first | `bot_plan { op: "preview", id, location?, variables? }` | the rows with variables filled in, bots per row and where, and what would stop it; starts nothing |
| Test a whole setup you have not saved | `bot_plan { op: "run", plan: { id, rows, variables?, trigger? } }` | nothing is saved; it runs as `run-<id>-<n>`. Tune it live (`bot_plan { op: "params" }`, `interject`), stop it, run again; when it is right: `bot_plan { op: "save", run: "run-<id>-<n>", id: "<name>" }` keeps it with its live-changed rows |
| Try a script that is not a file yet | `define_script { id, name?, params?, code }`, then `bot_plan op run` with it as a row's `script` | a draft: in memory, a `run` script (async body: `sdk, log, params, state`), changed live by defining the same id again (its bots restart with the new code), gone after a restart, refused by `bot_plan op save` (make it a script file first). `remove_script { id }` drops it |
| Run a whole set | `bot_plan { op: "run", id, location?, variables?, players?, trigger?, ask? }` (or `plan`, an inline plan, unsaved) | each run is a copy (`<id>_1`, `_2`, side by side); the plan's own trigger unless `trigger` says an id or `"now"`; `list_bot_plans` shows plans, rows, variables, trigger and runs; with `players` the named online players (yours too) take the bots' places |
| Triggers | `bot_plan { op: "triggers" }` | the triggers a run can wait for; `ask` asks the waiting player first |
| Stop | `stop_execution { player }` (a run), `remove_bot { player }` (log a bot out), `bot_plan { op: "stop", id }` (a run by its name, or every copy of a plan; its bots, and scripts it ran on players), `{ op: "stop_all" }` | |
| Watch | `execution_status { player }`, `list_bots { filter? }`, vision tools | status, last result, errors, log lines |
| Alter a running bot | `bot_plan { op: "params", id: <run>, params, rowIndexes?, bots? }` (a run's script parameters, live: merges, restarts its scripts at once, and a trigger's later bots get them too; the saved plan is unchanged), `bot_plan { op: "run", players, setup }` (levels, items, place) | a setup works on any online player, not only bots: the default way to set up a test account |
| Pause / resume | `hold_bot`, `release_bot` | release also ends a takeover |
| Read one plan | `bot_plan { op: "get", id }` | its rows, variables, trigger, runs and every row's script `parameters` |
| Change part of a plan | `bot_plan { op: "update", id, changes }` | `changes`: name, description, rows, variables (merged, null removes), trigger (null removes) Add `applyToRuns: true` to change its running copies too, live (see below) |
| Create or replace a plan | `bot_plan { op: "save", plan }` (or `bot_plan { op: "save", run, id }`: a run, with its live-changed rows, kept as a plan) | rows `{ script, count, params?, location?, keep? }`, `{ script, count, near: "wilderness-players", perRegion }` or `{ script, players: [...] }`, 1-12 rows |
| Delete a plan | `bot_plan { op: "delete", id }` | |

A typical loop for a new script: `execute_code` until it works, add the file, `reload_scripts`,
`list_scripts`, `bot_plan op run` on a test account, `execution_status` plus a screenshot to
check it, then `bot_plan op run` with `count` 1, and a plan once it should run many.

## Plans and variables

A plan is a saved list of rows. `variables` expose numbers, text, switches or choices that a
row's `count` or a param value can use as `"$name"`:

```json
{ "id": "my-woodcutters", "name": "Woodcutters", "rows": [
    { "script": "gather", "count": "$cutters",
      "params": { "target": "$tree", "option": "Chop down", "whenFull": "drop" } } ],
  "variables": {
    "cutters": { "type": "number", "label": "Cutters", "default": 5, "min": 0, "max": 50 },
    "tree": { "type": "choice", "label": "Tree", "default": "Oak", "choices": ["Tree", "Oak", "Willow"] } } }
```

Set them in `::bots` (Bot plans tab, which also lists what a deployment would log in, and where, as you change them) or pass `variables` to `bot_plan` deploy; a count of 0 skips
the row.

### Groups of rows, variables on a row, variables in the trigger

A row is either a script row or a **group**: `{ "name"?, "id"?, "variables"?, "rows": [...] }`, whose rows are script rows
or further groups, up to 6 deep (12 script rows in all). A group or a script row may carry its own `variables`; they exist
inside that row and what it holds, and **the innermost declaration wins** (a group's `n` replaces the plan's `n` for its rows;
a row's own replaces the group's). A plan without groups or row variables is unchanged.

```json
{ "id": "crews", "variables": { "n": { "type": "number", "default": 1 } },
  "rows": [
    { "script": "gather", "count": "$n" },
    { "id": "squad", "name": "Squad", "variables": { "n": { "type": "number", "default": 5 } },
      "rows": [ { "script": "gather", "count": "$n" },
                { "variables": { "n": { "type": "number", "default": 9 } }, "rows": [ { "script": "roam", "count": "$n" } ] } ] } ] }
```

A run sets a scoped variable with the key `"<scope>.<name>"` (`variables: { "squad.n": 6 }`): the scope is the row's `id` or its
path of positions (`"2"`, `"2.1"`; below a row with an `id`, `"squad.2"`). The plan's own variables are plain names. At run time the plan is flattened into
the list of script rows it has always been (variables filled in by scope), so running, stopping, the keeper, `players`,
`applyToRuns` (rows match by index) and `parameters` work the same.

The trigger takes variables too: `trigger.args` values (any depth) and `trigger.id` may be `"$name"`; a `choice` variable as
the id picks the trigger when the plan runs (every choice must be a trigger). `trigger.ask` and `trigger.question` may be
`"$name"` of a boolean / string variable.

The **whole trigger can be one setting**: `"trigger": "$trigger"`, where `trigger` is an `object` variable with the fields
`id` (a `choice` of trigger ids), `ask` (boolean), `question` (string) and `args` (an object of whatever that trigger takes).
On save, `args` is checked for every trigger the `id` allows (with the variable's default); a run sets the whole value
(`variables: { trigger: { id, ask, question, args } }`). The panel's trigger box has "Make a setting" (and "Unlink") for it, and
the run dialog shows the picked trigger and its question.

### Variables inside variables

Besides `number`, `string`, `boolean` and `choice`, a variable can be a `tile` (`{x, y, z}`), a `box` (`[x0, y0, x1, y1]`),
an `object` (`fields`: variables of its own) or a `list` (`item`: a variable, `min`/`max` items). They nest to any depth and
sit in the same `variables` map as the others, in the plan or in any group or row:

```json
"variables": {
  "areas": { "type": "list", "min": 1, "max": 4, "item": { "type": "object", "fields": {
      "box":     { "type": "box",    "default": [3417, 4057, 3430, 4070] },
      "players": { "type": "number", "default": 5, "min": 1, "max": 50 } } } } },
"trigger": { "id": "fill-areas", "args": { "areas": "$areas", "first": "$areas.1.players" } }
```

`"$name"` is the whole value (an object or list is put in as it is), `"$name.field"` and `"$name.1.field"` a part of it (a
list item by its 1-based position). A part is checked when the plan is saved. They work in a row's `count`, `location` and
`params` (any depth) and in the trigger's `id` and `args`. A default is built from the fields' defaults (a list: `min` items);
a run sets the whole value (`variables: { areas: [...] }`, an object may name only some fields) and it is checked as deeply as
the spec. Scoping is the same as for any variable: a group's or row's own `crew` replaces the plan's `crew` inside it.

A row with `keep: true` holds its count while the plan is deployed: a bot that dies or logs out is
replaced at the row's location (a new bot logs in; it is not walked back from where it respawned).
One taken out by hand (`::bot remove`, `::bot removeall`) is not: its place stays empty until the row
is deployed again or its count goes up.
A `near: "wilderness-players"` row rolls one target per occupied 64×64 Wilderness square. Players
share that target until the square empties. Set `density` to `empty` (0), `quiet` (1–5), `moderate`
(6–12), `busy` (13–25, default), `packed` (61–120) or `mayhem` (121–200). On /host the last two
require Premium and run as Busy on free worlds. Up to eight roamers log in per tick across all
regions. Roamers leave ten player slots free and log out
after a minute without a player within one square. Hotspot rows are independent. Older custom
rows retain their explicit `count` and `perRegion` limits, except that free browser hosts cap
`perRegion` at 25. The former 845/16 default becomes Busy.

## Plans and triggers: when bots come

The full reference (where deployment lives, why it is not in the SDK, where plans are stored, how
to add a trigger or change a plan) is [bot-deployment.md](bot-deployment.md). In short:

**Run** is the one action. A plan is a template and each run a copy of it (side by side if you like). The
trigger is an argument of the run, by default the plan's own: with none (or `now`) the rows log in at once;
with one, the run waits until the trigger sees what it waits for, and its bots leave again when no one is
left. Nothing running, nothing happens: the game is exactly the game. `::bots` lists every run, waiting
ones too, on its Running tab, with Stop and Stop all.

```text
 content plugin (Castle Wars)        plugins/bots
 knows nothing of bots      ──────>  trigger (the plan's JSON, run by sdk.plan) reads the world: a real player waits
                                       │                   (and, if the plan asks first, said yes)
                                       ▼
                                     plan (Plans)           which scripts, how many, params, where
                                       │
                                       ▼
                                     host                   logs bots in / out
                                       │
                                       ▼
                                     script (scripts/)      one player's brain: plays the game
                                                            through the player SDK, like a client
```

- **The trigger** is part of a plan and is mostly JSON: a plan's `trigger` says `"uses": "fill-areas"` with its
  `args` (the areas to fill), and `sdk.plan` does the reading and the logging in (`player-sdk/plan/FillAreas.PlayerSdk.js`).
  A trigger written as code (`sdk.plan.defineTrigger`, `player-sdk/plan/Triggers.PlayerSdk.js`; `fill-areas` is the only one) reads who stands where (`t.realPlayersIn`, `t.playersIn`, `t.bots()`) and fills
  the plan's rows with `t.deploy({ row, params, at })` and `t.remove(name)`. It may only read the world and ask the host; it never
  drives a player.
- **The plan** names it: `trigger: { id, ask?, question? }`. `ask: true` means the waiting player is
  asked first, with the game's own chatbox options ("Fill Castle Wars with bots? Yes / No": one short line, 40 characters at most), once per
  wait and never over another dialogue or interface (`t.wants(players)`, `sdk.plan.ask`).
  Yes logs the plan's bots in; No leaves that player alone; a player who leaves is asked again next
  time.
- **A run** is an admin's choice: `::bots` (Bot plans tab *Run* with *Trigger* and *Ask first*; the
  Running tab to stop), the host panel (Plans, *Run*), `::bot plan run <id> [now] [ask|noask] [variable value ...]` /
  `stop <id>` / `stopall`, the agent MCP's `bot_plan op run`, `bot_plan` (`op: "stop" | "stop_all" | "triggers" | "params"`), or
  `bots:control` (`plan-deploy`, `plan-stop`, `plan-stop-all`, `triggers`). Runs are not saved: the server
  starts the ones in the `.env` (`BOT_PLANS_RUN=castle-wars,pest-control,wilderness-pvp:now`; plan ids, each with its
  default variables; `:now` logs in at once; unset: all five minigame plans, waiting; the old
  `BOT_PLANS_ARMED` and `BOT_PLANS_DEPLOYED` still work). Nothing else needs defining first: the id of the plan is enough.
- **The defaults**: `castle-wars` (a row for each team and role, 30 a team, so the plan covers the
  whole game), `soul-wars`, `pest-control` (a row for each lander), `last-man-standing` (a row for
  each mode) and `bounty-hunter`; the `.env` runs all five (each waiting for its trigger) unless it says otherwise. Each also runs now (`trigger: now`) with its counts, from the same window.
- **A new trigger**: write it in the plan's JSON (`"uses": "fill-areas"` and `args`). Only when `fill-areas` cannot say it, and
  one more argument would not serve other plans, a new built-in trigger in `player-sdk/plan/`.
  The shipped plans are the files in `plans/`; runtime edits are saved in `data/saves/bot-plans.json`. Never in a script,
  never in a content plugin.

## Before you push

`yarn test:player-sdk` from `server/`, with this worktree's server stopped (it builds, checks API.md, runs the audit, the
coverage report and the player SDK, bot, plan and PvP tests, four files at a time). Say in the PR how you ran the script in game
(the MCP calls and what you saw).

## When a bot script goes wrong

Look before you change anything: `execution_status { player }` (the run's status, error and recent `log(...)` lines),
`list_bots` (each bot's script, parameters, run and state), `bot_plan { op: "get" }` (runs, their bots and players) and the
server log (`[player-sdk]` and `[Bots]` lines). In game, `::bots` shows plans and runs and `::bot list` the bots.

| What you see | Usually | Check, then fix |
| --- | --- | --- |
| `sdk.getInventory is sdk.client.read.getInventory now` | an old flat call | use the grouped name; API.md lists every one |
| `sdk.player is not part of what a client sees` (or `core`, `owner`) | reaching the server from a script | a client read from `sdk`; what no client could see is a plan parameter |
| `sdk.plan is for the agent MCP's code…` / `sdk.admin is for…` | a script calling the orchestrator | move it to the plan (setup, trigger, parameter) |
| `sdk.admin.resetCombat: a script plays as a player does…` | a server hack (`HACKS`) | the client click instead (walk, attack, stand, the prayer, Wield) |
| `X has no parameter 'y'; it takes …` | a parameter name the script does not declare | the script's `params`; `bot_plan { op: "parameters" }` shows what a plan passes |
| A name that "does not exist" only when the bot runs | a typo or a method that moved | API.md; `yarn test:player-sdk` checks the guides' examples |
| The click "worked" but the next read shows nothing | a click is acted on at the player's turn | read the `sdk.client.actions` result, or wait (`waitForTicks(1)`, `waitForCondition`) and read then |
| `The object shows no "Chop down" option; options: …` | wrong object, wrong option, or a different stage of it | the listed options; `sdk.data.cache.objectSites({ name, near })` for the nearest |
| `objectSites` picks one across the map | map order without `near` | pass `near: { x, y, z }` and a `radius` |
| Walks into a wall, or `walkTo` fails at a door | the route uses the client's map: the scene it was sent, the cache beyond | a door a player opens, the bot opens; a transport not in `plugins/agent/data/transports.json` the script clicks itself |
| The bot stands still in a fight, or at a ladder or hole among monsters | `actions.interactLoc` (and other actions that wait for the player to settle) waits for idle, which never comes while something attacks | click with `write.interactLoc` and wait for the effect (`waitForCondition` on the position, the varbit, the inventory) with a timeout |
| The server stalls while one bot runs | a task loop that never waits a tick (an action that returns at once, every time) | the SDK now yields a tick after 30 checkpoints in one tick, but wait a tick after every click anyway (`waitForTicks(1)`) |
| An action "succeeded" but nothing changed (a potion, a withdraw, a teleport) | the click was refused, interrupted or out of reach | check the effect (dose gone, item in the inventory, landed where expected), retry a few times, then recover or stop with a message |
| An action fails with `cant_reach` | the game answered "I can't reach that!" (a wall, a fence, the far side of a river) | walk to the target's side first (`walkTo`, a door it opens), or pick another target (`objectSites` with `near`) |
| The bot banks one item at a time, opening and closing the bank | `equipItem` with the bank closed | withdraw everything first, then `actions.equipItem` while the bank is open (it uses `write.bankWear`) |
| `row 1 has no location` on a solo plan run | the row needs a place | `location: { x, y, z }` (an object) |
| The server restarted in the middle of a run | something wrote under `server/` (a `yarn build`, `yarn test:player-sdk`, a saved file); nodemon restarts on it | do not build while a bot you are watching runs; start the run again |
| The script restarts again and again | it throws; the runtime restarts it after 5, 15, 30, 60 s and fails it after 6 | the error in `execution_status`/`list_bots` (`lastError`) |
| A plan update restarted the script | it does not take parameters live | `onParams` or `liveParams: true`; `setParams` answers `applied: "live"` or `"restart"` |
| `execute_code` on a new bot: not online | a bot logs in a few ticks after `bot_plan run` returns | wait, or poll `list_bots` |
| A draft vanished, its bots stopped | a server restart (nodemon restarts on any saved `.js`, `.ts`, `.json` but the script and plan files) | `define_script` again; drafts live in memory and cannot be saved in a plan |
| A named player stopped when another run ended | (fixed) only the run that last played a player stops it | `bot_plan get`: which run has the player |
| `sdk.llm` is undefined | a draft or `execute_code` (by design), or no grant | a saved script on a bot whose plan row has a `brain` |
| `sdk.llm` answers `refused` / `rate_limited` / `over_budget` / `timeout` / `error` | no grant or the grant changed; under 4 s since the last ask or 10 calls a minute; 20,000 tokens used; no answer in time; no provider | the row's `brain` and its `limits`; the provider env in the shell that started the server |
| `say: split into chat lines, this text would send one the server runs as a command` | text that becomes `::…` after the 80-character split | say something else; a bot never types a command |
| A bot dies, loses items, cannot run | bots live by the player rules (death, risk, run energy, aggression) | give what a player would need in the plan's setup |
| A briefing field is refused in the log | a field without a reason in `FIELDS` | read it from `sdk` or remember it; a field is the last resort |
| `… is a draft script (in memory only)` on save | a plan names a draft | make it a file in `plugins/bots/bot-scripts` first |
| `scripts/agents/mcp` exits 2 | bad arguments (one JSON object; `op` inside it) or a shell `AGENT_MCP_PORT` that is not this worktree's | the message; unset `AGENT_MCP_PORT` |
| `scripts/agents/mcp` exits 1 | no server, a timeout, an HTTP or JSON-RPC error, or the tool failed | start this worktree's server with `AGENT_MCP=1`; `MCP_TIMEOUT_MS` for long calls |

Still stuck: shorten the run (a parameter for fewer ticks), log the decision you doubt every few ticks, and patch it with another
`execute_code` from where the game state is (the MCP skill's "Iterate fast"). Do not reach for a server hack to make it pass.


## What PvP bots know and do (as a player does)

A PvP bot (`pvp_fighter` and the minigame scripts) plays from what its client shows. It seeks only real players **on screen**
(`S.nearbyPlayers`), not across the world; it knows only the fights it saw (its own state: target changes, overhead
prayers, health-bar jumps for food, death animations), so avenge and jump-on-kill react to fights it was around for, a few ticks after
they happen; an opponent's freeze is remembered from the frozen flag. Whether another player is a bot comes
from the briefing (`bots`); that it is in a minigame's game, its client is sent (a team or in-game varbit). `retreatChance` is a `pvp_fighter` parameter; when a bot's is
empty the host (`Host.withWorldDefaults`) fills the world setting `Bots:retreatTeleportChance` into the parameters it hands the
script (never into the bot's stored `bots:params`), and a change to the setting reaches running bots on the next tick
(`Host.refreshWorldDefaults`); `smarterPrayer` left at `default` takes `Bots:smarterPrayer` the same way. So the script never reads world config. Food detection is a health-bar jump heuristic, not the server's event.
