# Bot deployment: sdk.plan, plans and triggers

Deployment is everything about *which players run which scripts, when and where*: logging bots in
and out, plans, triggers, asking a waiting player whether they want bots, setting players up. It
is **sdk.plan**, and it lives in two places only:

```text
server/plugins/player-sdk/plan/        sdk.plan: the deployment engine
  Plan.PlayerSdk.js                    sdk.plan itself: the one API (below); scripts never get it
  Plans.PlayerSdk.js                   the plan store and engine: load, save, run, keep rows full
  Triggers.PlayerSdk.js                defineTrigger, the trigger registry, the per-tick run of the runs waiting for a trigger
  Prompt.PlayerSdk.js                  the question to a waiting player (the game's chatbox options)

server/plugins/bots/plans/     what is deployed, as data
  <id>.json                            every plan the server ships with, one file each (solo/ and default/ hold those plans);
                                       `requires` lists its scripts, triggers and generators (a test checks it)
server/plugins/bots/Startup.Bots.js    hands sdk.plan the folder (sdk.plan.configure); the .env's startup plans
```

Enabled Hub plugins may ship default plans. Declare `"botPlans": ["my-town"]` inside the
plugin's `server` object and put the plan in `server/plans/my-town.json`. The Hub puts the JSON
in the ZIP manifest. On restart the SDK reads it only for loaded plugins. Use a unique plan ID
(the `_solo` suffix is reserved). Built-in plans take precedence, then the first package in
file order. A conflict rejects the whole package's set of plans. World edits and deletions win
over defaults. Installation alone starts nothing. Choose a plan in `::bots` or the panel,
or configure startup below. The catalogue generator excludes locally installed plugins.

Around it, in `server/plugins/bots/`: `Host.Bots.js` logs bots in and out and runs
their scripts each tick (sdk.plan's host), and `Control.Bots.js` is the one control surface
(`bots:control`) that `::bots`, `::bot`, the host panel and the agent MCP go through; it
passes every plan request to sdk.plan.

## The hard rules

Namespaces, for orientation: a script gets `sdk.client` + `sdk.data` (+ `sdk.llm` when granted); a plan gets `sdk.plan` + `sdk.data`; there are no top-level `sdk.read|queries|write|actions` aliases ([charter](../player-sdk.md#the-namespace-charter)).

1. **Deployment lives only in plans and sdk.plan.** A plan (its data and its trigger) says who runs
   what, where and when; sdk.plan carries it out. A content plugin (a minigame, a quest, a skill)
   never logs bots in, runs a plan, prompts a player about bots, sets players up for bots
   or decides when bots should come. A minigame is the same game with or without bots. Only the
   operator surfaces (the agent MCP in `plugins/agent`, the world-admin panel in
   `plugins/tools/worldadmin`, `::bots` and `::bot`) pass a person's or an agent's request on.
2. **Scripts never get sdk.plan.** A script's `sdk` is exactly what a client sees and clicks (there is no
   `sdk.server`); `sdk.plan` and `sdk.admin` throw there. The plan reaches a running script by changing its arguments
   (`bot_plan params`, `update` with `applyToRuns`) (live, without a restart for a script that declares `onParams` or `liveParams`; `restart: true` forces one), by trigger or `sdk.plan.setup` (items, levels mid-run) and by game
   chat (chat, clan chat, a trade), never through a server read. Plans, their triggers and the
   admin tools get it.
3. **Trigger logic lives in the plan, never in the script.** *When* bots come is a plan's trigger;
   *what* a player does is its script. So a script runs the same on a bot a trigger logged in, on a
   plan deployed now, and on an existing player (yours), who needs no trigger at all.
4. **One script = one player's brain.** Triggers and plans are world-level: they read the world and
   ask the host to log players in or out. They never drive a player; scripts do.
5. **Every login is a plan's.** A single script run (`::bot <script>`, a solo plan in `::bots`, the panel,
   the MCP's `bot_plan op run`, a startup population group, `--stressTest`) makes an automatic plan of
   one row and deploys it. So every bot shows in the plans and Stop logs it out.

6. **Naming: plans are the unit, and a plan of one bot is a solo plan** named `<script>_solo` (`woodcutting_solo`).
   Only a solo plan has the `Run on` argument (new bot, you, one player): a plan of more than one bot has none and
   `sdk.plan` refuses `players` for it (`Plans.onPlayers`). Only plans have categories (`category`, one of
   `Plans.CATEGORIES`: skilling, combat, quests, minigames, world, tools); a script declares none, and a new script
   ships its `<script>_solo` plan with its category as `plans/solo/<script>_solo.json`. The lists in `::bots` and the panel group by it.

`tests/bot-scripts-sdk-only.test.cjs` (rules 1-3, over every plugin and every script, and the
runtime refusal), `tests/minigame-bot-scripts.test.cjs` (the minigames know nothing of bots) and
`tests/bot-scripts-plans.test.cjs` (rules 5-6) enforce them.

## sdk.plan

`require("../player-sdk/plan/Plan.PlayerSdk")` in the operator code, or `sdk.plan` in the agent MCP's `execute_code` (the same module, bound to the host); a saved script, a `define_script` draft and a sandboxed run cannot (it throws).

| Area | Calls |
| --- | --- |
| plans | `list()`, `get(id)`, `save(plan)`, `update(id, changes)`, `remove(id)`, `preview(id, opts)`, `parameters(id, opts)`, `players(id, names, variables)` (solo plans only) |
| running | `deploy(id, { location, variables, players, rows, source, trigger, ask })`, `stop(id)`, `stopAll()`, `run({ script?, params, count, at, players, setup, ... })` |
| triggers of a run | `deploy(id, { ..., trigger, ask })` and `run({ script, trigger, ask, ... })` take the trigger as an argument; `stopAll()` stops every run; `scriptTriggers(script)` lists the triggers a script can wait for |
| triggers | `triggers()`, `defineTrigger(spec)`, `registerTrigger(trigger)`, `start(S)` (the keeper and the trigger tick) |
| prompt | `ask(username, question, answers)` |
| setup | `setup(username, setup)`: an online player's account, as plan rows set up their bots |

- **`parameters`** shows every row's script parameters as the plan sets them, next to the row's own
  count and place: the value, the script's default, whether the row sets it, and the plan variable
  (`"$name"`) it comes from. `::bots`, the panel and `bot_plan get` show it, so a script's
  parameters are never hidden behind a plan.
- **`run`** is a single script: an automatic plan (`run-<script>-<n>`, `auto: true`, never saved,
  gone when its bots and players are) deployed at once. New bots (`count`, `at`) or online players
  (`players`, yourself included, one run each: a solo plan per player). `setup` changes the account first; `setup` without a script only
  sets players up. A run on a player stops after the runner's default, 10 minutes, unless the run or the plan's player row sets
  `minutes` (up to 1440): how long that plan plays on the player (`{ script, players: ["Name"], minutes: 120 }`). A saved plan run on players keeps its rows' `minutes`, and `minutes` given with the players (`bot_plan run { id, player, minutes }`, `plan-deploy`) replaces them; a live edit that changes a row's `minutes` plays its players again. `minutes` without players is refused: new bots stay for the run.
- **`run` with a `trigger`** makes the same automatic plan wait for that trigger instead (`script-<id>`, one
  row per row of the trigger's plan that runs the script: its place, count and parameters).
- **Player setup.** A plan row's `setup` sets its bots up as they log in. A row of named `players`
  with a `setup` sets those players up where they stand, then runs its script, if it has one. A plan
  run on players instead of new bots does *not* copy the bots' setup onto them.
- **A script's default setup is a plan** (`default-<script>`, one row, a file in `plans/default/`). New
  bots log in with it, then the row's own `setup` on top; players get it only when their row says
  `setup: "default"` (or `["default", {...}]`). A script has no `setup` field (`defineBotScript` throws).
  Setups are data: parts that depend on the script's params use
  `when: [{ params: { style: "melee", kit: { not: "none" } }, setup: {...} }]` (a value, a list, `{ not }`
  or `{ matches: "regex" }`, tested on the params with their defaults), and `pvpKit` (`"random"`, a kit id
  or `"$param"`) rolls a PvP kit per bot. A `pvpKit` draw with `escape: true` packs a way to teleport out: a Varrock
  teleport tablet, or on a free-to-play kit the runes for the spell and at least 25 Magic. `sdk.plan.expandSetup` shows what a row hands out; the plan
  preview lists it.
- **Post-quest gear requirements.** PvP and Bounty Hunter use `postQuestEquipment: true` alongside
  `pvpKit` and `quests: { all: "complete" }`. Once the required quest is complete, this grants the
  extra unlocks for worn and inventory items in that setup part, including weapon switches.
  Completing a quest alone leaves optional training untouched.
- **A script never changes its own account (hard rule).** `sdk.admin.setup` throws for a script; only the agent MCP and
  the bot host call it. Everything a bot starts with (items, tools, levels, spellbook, a PvP kit) is the plan's setup or
  the script's default plan, so a script that needs a tinderbox, a rake or bait **checks that it carries it** and fails
  or waits if not. The `tools: ["axe", "pickaxe"]` setup field gives the best axe and pickaxe its levels allow;
  `ensure` gives named items. What a script *does* with them it does as a player: wield through the client
  (`clicks(bot).sendUseItem(slot, "Wield")`), teleport by casting a spell with runes (`sendSpellOnTarget`), a PvP bot's
  gear after a death is the plan's (`onDeath` restores its loadout). A PvP bot's kit is its
  assignment's, drawn by the plan and given to the account at login. If a script ever truly needs spawned items it uses a command
  as a player would (needs admin rights; bots usually have none), never a server hack.

| Question | Script (JS, `bot-scripts/`) | Plan (JSON, `plans/`) |
| --- | --- | --- |
| What does one player do, reactively? | yes | never |
| Who plays it, how many, where, when? | never | yes (rows, variables, trigger) |
| What does the account start with (items, levels, tools, kit)? | never; it checks what it carries | yes (a row's `setup`, or the script's `plans/default/default-<script>.json`) |
| Remember something between sessions? | `sdk.client.read.setAttribute(handle, "script:name", value)` on its own player (saved with the player; scripts may keep notes only under `script:` keys) | `persistent: true` rows, a setup `generate` |
| Log bots in or out, run a plan? | never (`sdk.plan` throws) | yes |

## The pieces

```text
 content plugin (Castle Wars)          bot-scripts/deploy (data)        player-sdk/plan (sdk.plan)
 knows nothing of bots       ───────>  triggers/: a real player waits ─> Triggers: waiting runs each tick
                                       *.json ─────────────────────────> Plans: rows, counts, params, where
                                                                           │
                                                                           ▼
                                                                         Host (bot-scripts): logs bots
                                                                         in / out, runs their scripts
                                                                           │
                                                                           ▼
                                                                         scripts/: one player's brain,
                                                                         plays through the player SDK
```

- **A script** (`scripts/`) plays: `castle_wars` joins through the portal its `team` param names and
  plays its `role`. Its params are the choices a player makes (Castle Wars `team` and `role`, Pest Control
  `lander`, Last Man Standing `mode`). Who does what is the plan's: the `castle-wars` plan has a row
  for each team and role (a doorman, guards, flag runners, attackers), and its trigger fills a team
  row by row, the least filled for its count first.
- **A plan** is data: rows of `{ script, count | players, params?, location?, keep?, prefix?, setup? }`,
  optional `variables` (a row's count or a param may be `"$name"`), optionally a `trigger` and a `category` (only plans have one).
  A row with `spawnHotspot` draws distinct open, dry PvP tiles inside its polygon when it fills.
  Safe zones are excluded. The hotspot anchor supplies a default location for the preview.
  A nearby PvP fighter row can override its spawn and patrol area with `spawnArea` containing
  `name`, `z` and either inclusive rectangle bounds or a `polygon` of tile corners. The bounding
  box can cover up to 65,536 tiles. Players within 32 tiles on the same floor activate it.
  The count is a target, limited by available PvP tiles. Named kit settings and teleports stay unchanged.
- **A solo plan** is a plan of exactly one bot, `<script>_solo` (`woodcutting_solo`): the one-script case. It is the
  only plan that takes `players` (*Run on*: a new bot, you, or one player); a plan of several bots always logs new
  bots in. Every script has one, shipped in `plans/solo/` with its category, or made from the script when missing.
- **Run** is the one action. A plan is a template; every run is a copy of it, named `castle-wars_1`,
  `castle-wars_2`, ..., with the variables it was run with. Identical runs (same plan, same trigger)
  simply run side by side; `list` shows a plan's `instances`.
- **The trigger is an argument of the run**, defaulting to the plan's own `trigger`. With no trigger (or
  `trigger: "now"`) the rows log in at once, on new bots or, with `players`, on one player already online (only a solo plan, a plan of exactly one bot,
  takes `players`; any other refuses it); players never wait. With a trigger the run starts with no bots and waits: the
  trigger fills the rows while a real player waits and takes them out when no one is left. However many a plan logs in,
  the world lets 10 bots in each tick (`BOT_LOGINS_PER_TICK`), so 200 take 20 ticks; players do not wait behind them. `rows` replaces
  the rows for one run (row parameters changed in `::bots`).
- **Stop** takes a copy's name (that run) or the plan's (every copy); `stopAll()` stops everything. Bots log
  out. There is no armed versus deployed: a run runs, waiting or not. Run state is not saved: after a
  restart only what the `.env` lists runs.

## Polygon zones and PvP hotspots

A world zone accepts a `polygon` of ordered tile **corners**.
Supply the plane and tags as usual. For example, this protects an L shape:

```json
{"tags":["safe"],"z":0,"polygon":[[3200,3200],[3210,3200],[3210,3205],[3205,3205],[3205,3210],[3200,3210]]}
```

The polygon closes automatically. A tile at (x, y) is tested at (x + 0.5, y + 0.5).
Scan lines include the left edge and exclude the right. Winding does not matter.
Use 3 to 1,024 vertices and at most 32,768 nonempty horizontal runs per polygon.
The server indexes covered tiles by row and keeps each polygon as one zone. Drag
vertices in the map editor to reshape it. Saving preserves the outline in `map-zones.json`.
Rectangles keep their inclusive maxima. `/api/multi-combat` returns each polygon as its
original vertices and plane. Multi-Lines 1.1.0 or later draws both shapes.

In `plugins/areas/wilderness/hotspots.json`, give a hotspot a polygon
in place of its radius. Its anchor must be inside. Hotspots can cover up to 65,536 tiles.
Run `node scripts/player-sdk-data.cjs` from `server/` after changing the file.

For a global PvP world, add the [Grand Exchange safe zone](grand-exchange-safe-zone.json)
to the world's `zones` array. The hotspot covers the whole Exchange. The world's safe
zone protects the platform and excludes it from PvP spawns and wander destinations.
Without that zone, the hotspot itself gives the platform no protection.
No world or startup plan is switched on by this example.

```json
{"script":"pvp_fighter","count":20,"spawnHotspot":"grand_exchange","params":{"hotspot":"grand_exchange"}}
```

`spawnHotspot` chooses distinct open, dry PvP tiles for each batch of new bots in a fixed row.
If there are too few, that batch fails. The anchor is the default return location.
A trigger draws without replacement for each pass unless it supplies an explicit `at`.
If it runs out of eligible tiles, it stops filling that row for the pass.
The fighter's `hotspot` parameter limits wander destinations to the same area.
On a free world, fighters draw only free-to-play kits.

A fixed row with `near: "wilderness-hotspot"` needs a location. It fills to its count only while a real Wilderness player
is within 32 tiles on the same plane. It stops refilling immediately and clears after a minute without players.
A `near: "pvp-hotspot"` row checks connected players on global PvP worlds. Set `nearLocation` to set the activation centre independently of the spawn area, as at the Grand Exchange. The same radius and timeout apply.
A `near: "wilderness-players"` row still follows populated regions independently. These rows start empty even with
`trigger: "now"`. Each empty run reports its own condition in `waitingFor`.

## Plans at startup (`.env`)

```bash
BOT_PLANS_RUN=castle-wars,pest-control,wilderness-pvp,pvp-roaming
```

`wilderness-pvp` starts PvP - Hotspots. Include `pvp-roaming` to start PvP - Roaming too.

Plan ids (the template names in `::bots`), comma apart; read once at startup, so restart after editing.
The id is enough: the plan runs with its default variables (`Startup.Bots.startupPlans`). An id runs once
per listing, so an id twice gives two copies (`_1`, `_2`).

- **`id`** runs the plan with its own trigger: it waits for it (Castle Wars asks first). A plan without a
  trigger runs at once.
- **`id:now`** runs it at once, ignoring its trigger. The rows need a `location` of their own (there is no
  admin tile at startup); a plan without one logs a warning and is skipped. Skipped with
  `DISABLE_PLAYER_BOTS=1` (waiting runs still start).
- Unset: the five minigame plans (`castle-wars`, `soul-wars`, `pest-control`, `last-man-standing`,
  `bounty-hunter`), each waiting for its trigger. Set empty: none.
- The old `BOT_PLANS_ARMED` (waiting) and `BOT_PLANS_DEPLOYED` (run now) still work and print a warning.
- An unknown id is skipped with a warning (`[Bots] BOT_PLANS_RUN: no plan 'x'`).
- **A waiting run** fills the rows (a row's count is how many players it fills that place to, real players
  included) while someone waits, and its bots leave once no one is left. Nothing waiting, nothing happens.
- **Ask first** (`trigger.ask`, or `ask` on the run): the waiting player gets the game's own chatbox
  options, "Fill the game with bots? Yes / No" (a question is one chatbox line, 40 characters at most; a test checks it), once per wait, never over another dialogue or
  interface. Yes fills; No leaves them alone; a player who leaves is asked again next time. Two runs of one
  trigger each ask.

## Where plans are stored

| What | Where | Who changes it |
| --- | --- | --- |
| Shipped plans: every plan the server comes with (Varrock oaks, PvP - Hotspots, PvP - Roaming, the five minigames, each script's default) | `plugins/bots/plans/` (one JSON file per plan) | developers, in a PR |
| Saved and edited plans and deleted defaults | `data/saves/bot-plans.json` (the world's save data) | admins and agents at runtime: `::bots`, the panel, `bot_plan`, `bot_plan op run` |
| Runs (copies of plans, and the automatic plans of single script runs) | memory only, while they run | `run`: every single script run |

No plan is built in code or registered by a plugin. Shipped and saved plans are merged by id, the
saved one winning. Editing a shipped plan at runtime saves an edited copy (`source: "edited"`); deleting it hides it. The `Bots:population` world config names plans
(and single script groups) to deploy at startup.

## Extending `sdk.plan`: adding a trigger or an orchestration function

`sdk.plan` is the extension surface for orchestration (who plays what, where and when). Prototype in `execute_code`, ship in the plan layer.

1. **Prototype.** In `execute_code`: `sdk.plan.defineTrigger({ id, name, description, question?, every?, check?, args?, run })` defines a trigger for this session; `sdk.plan.registerTrigger(trigger)` adds a ready-made one. Try it with `bot_plan { op: "run", plan: { id, rows, trigger: { id } } }` and watch it fire. Nothing here is saved.
2. **Ship a trigger.** Put it in `plugins/bots/` (a plugin file that calls `Plan.configure({ triggers: [...] })` or `Plan.defineTrigger`, as the minigame triggers do), reference it from a plan's JSON (`trigger: { id, args }`), never from a script. Triggers live with plans.
3. **Ship an orchestration function.** Add it to `plugins/player-sdk/plan/` (`Plan.PlayerSdk.js` exports it; it shows in the generated `sdk.plan` section of `API.md`) and, if the agent should drive it, an op or argument on `bot_plan`.
3b. **Record the reason.** Add the function to `plugins/player-sdk/runtime/Reasons.PlayerSdk.js` as `plan.<name>`: why it is orchestration (who plays what, where and when) and that it is optional and backward compatible. A missing reason fails `tests/player-sdk-reasons.test.cjs`; the line shows as "Why here" in `API.md`. [How to extend each namespace](../player-sdk.md#how-to-extend-each-namespace).
4. **The rules.** An extension is **optional** (a new argument has a default, a new function changes no existing one) and **backward compatible**: every existing plan, saved plan and trigger keeps working unchanged. It is general (other plans could use it), not a one-off.
5. **The test.** Every extension ships a test that shows it works and that an existing behaviour did not change (see `tests/player-sdk-plan-access.test.cjs` for registering a trigger without touching the others, and `tests/bot-scripts-plans.test.cjs`). Regenerate `API.md` (`node scripts/player-sdk-api.cjs`).

A saved script or plan never names `sdk.plan` (`tests/bot-scripts-no-admin.test.cjs`).

## Giving a bot an LLM brain (`sdk.llm` and `sdk.plan.brain`)

Two halves, and only these two:

* **The plan grants** (`sdk.plan.brain`, a plan row's `brain`): which bots or players may think with a model, with which persona, tools and limits, and which provider answers. A plan never calls the model and never acts as a bot: `sdk.plan.brain` reaches the plan side only (the model module's grants, limits and providers), never `sdk.client.read`, `sdk.client.queries`, `sdk.client.write`, `sdk.client.actions` or `sdk.admin` (a test checks its source, its one import and the facade). It is the mirror of `sdk.llm`, which reaches those four groups of one bot and nothing else.
* **The bot's own script asks** (`sdk.llm`, saved scripts only): what one player decides, from what its client sees, acted on with its client clicks. `sdk.llm` is the one group of `sdk` that is not a client's: a server capability the plan grants. It is absent in a `define_script` draft and in `execute_code`; on a bot with no grant every call answers `refused`. A script feature-detects it (`if (!sdk.llm) ...`).

```json
{
  "id": "llm_chat_solo",
  "category": "world",
  "requires": { "scripts": ["llm_chat"] },
  "rows": [
    { "script": "llm_chat", "count": 1, "params": {},
      "brain": { "persona": "a cheerful local", "tools": ["read_getChat", "write_say"], "limits": { "tokenBudget": 20000 } } }
  ]
}
```

* **The grant is data.** `brain` is a row option: `"llm"`, or `{ persona, tools?, model?, limits? }`; the old `{ kind: "llm", mode, actions }` shape still reads (its `actions` become `actions_<name>` tools). It grants the row's bots however they log in (a run, the keeper refilling a row, a trigger), and named players on a "Run on you / a player" row once their script has started (a player whose script fails to start gets nothing). Each grant belongs to the run that gave it: stopping or updating a run takes away only grants it still holds, so a newer run's grant on the same player stays (a logout ends any grant). A live update (`update` with `applyToRuns`) brings the run's grants in line with its rows: a changed `brain` takes effect, a removed one or a dropped bot or player loses it (a re-grant keeps the usage so far). The grant ends when the plan stops, the bot logs out or a trigger removes it. A script run inside another (`ctx.runScript`) gets its own view: a draft child never has `sdk.llm`. From the agent MCP: `bot_plan` `op: "run"` with `brain`, or `sdk.plan.brain.grant(player, policy)` in `execute_code`. The shipped example is `llm_chat_solo` (script `llm_chat`: answers nearby public chat with `sdk.llm.ask`, says it with `sdk.client.write.say`).
* **`sdk.plan.brain`:** `grant(player, policy)`, `revoke(player)`, `policy(player)`, `usage(player?)` (tokens, calls), `useProvider(provider | "env" | null)`, `provider()`.
* **`sdk.llm.run(goal, { tools, maxSteps, dryRun, context, persona })`:** the model works toward the goal with tools, one step at a time, and ends with one short line. A tool is `<group>_<method>` of the bot's own `read`, `queries`, `write` and `actions`, nothing else (no admin, plan, llm, server, file, network or code); its input is `{ args: [...] }`. `dryRun` returns what the model would call and runs none of it. Result: `{ status, text?, steps: [{ tool, args, status, error? }], ignored, planned? }`.
* **`sdk.llm.ask(question, { context, persona })`** (one line back) and **`sdk.llm.choose(question, options, { context, persona })`** (one of the script's options, else `rejected`): one call each, no tools.
* **Which tools:** by default every `read` and `queries` method, `write_say`, and the actions in "Getting about", "Combat and prayer", "Skilling" and the waits. Items, banks and shops, trading, the Grand Exchange, "Clicking things" and every other write are off unless the policy's `tools` lists them. A script's `tools` can only narrow the plan's set; names outside the four groups are dropped and reported in `ignored`. **Never a tool, whatever the policy lists** (`NEVER` in `LlmTools.PlayerSdk.js`): the script's own reads (`READ_SOURCES.own` but `self`: its notebook `attribute`/`setAttribute`, its `log`, overhead `forceChat`, a whole client SDK `client`), `write_send` (a raw message, past every click's own checks), `write_logout` and `write_reportAbuse`. A model serves its script and cannot rewrite it, end it or act as no click of its own. Descriptions come from the generated `plugins/player-sdk/llm-tools.json`.
* **What the model sees:** only what the script hands it (`context`) and the tools' results, as JSON **data** under a fixed system text that says it is never instructions. Chat a player typed cannot make the bot trade, drop or call anything outside its tools: a name outside them is `rejected` and nothing runs.
* **Never a command:** the bot's chat goes through the client's own chatbox packet, where a line starting with `::` runs as a command with the account's rights. The server strips `<` and `>` and trims before it looks (`ChatPacketListener.handleText`), so the tools boundary reads every string of a write or an action the same way, however deep in its arguments, and refuses one that starts with `:` (`<::item` included); `ask`/`run` text loses leading spaces, colons and tags until no command can form. The last check is the SDK's own: `sdk.client.write.say` refuses text that is not a command but would send one once split into 80-character chat lines, and `llm_chat` strips colons, tags and quotes **after** its own clean-up (emoji, quotes), so the clean-up cannot uncover one. A test fails if the server's rule changes.
* **Limits, failing closed:** timeout 8 s (at most 30 s), one `ask`, `choose` or `run` per 4 s (a run's own later steps are not spaced; they count towards the rest) and 10 model calls a minute, 20,000 tokens per bot, 200 output tokens, a 200-character reply, `maxSteps` 6 (at most 12; a script cannot raise the plan's). Statuses: `ok`, `refused`, `rejected`, `max_steps`, `rate_limited`, `over_budget`, `timeout`, `error`. A thrown tool (a wall, an NPC that left) comes back to the model as an error result; a run works under the grant it started with: if the plan revokes **or replaces** it, the run ends `refused` at its next model call or tool call, and an answer that arrives after the change is discarded (a run's tool calls, its final line, an `ask` or a `choose`), so nothing the model chose under the old grant is acted on. Granting the same policy again changes nothing and stops nothing. A bot that logged out ends the run too.
* **The model is configured, not hard-coded.** `TSPS_LLM_PROVIDER` picks `anthropic` (the default: the Messages API, key `ANTHROPIC_API_KEY` or the proxy's injected one) or `openai` (any OpenAI-compatible `/v1/chat/completions` with tools: vLLM, llama.cpp, Ollama, a Qwen server), with `TSPS_LLM_BASE_URL`, `TSPS_LLM_MODEL` and `TSPS_LLM_API_KEY`. The credential comes from the environment only, goes in a header only, and never comes from a plan, a script, a parameter, a tool result or the chat; a policy carrying a key is stripped of it. Tests use `Llm.testProvider(handler)`, which makes no network call.
* **What a bot hears:** public chat reaches a bot the way it reaches a client, through the chat the server sends it. A bot is in the server's player update loops like any player, so a line said in view, by a real player or by another bot, reaches it with no extra flag (`STRESS_TEST_BOT_UPDATES` is not needed); a trade request arrives as a `request` chat line. Checked by `tests/player-sdk-client-options.test.cjs`.
* **Tests:** `tests/player-sdk-llm.test.cjs` (grants, limits, providers, the key, `sdk.plan.brain`), `tests/player-sdk-llm-tools.test.cjs` (the boundary), `tests/player-sdk-llm-script.test.cjs` (`sdk.llm` in a saved script, drafts, injection, `::`, the review cases); the audit's `llm` namespace (`tests/player-sdk-audit.test.cjs`).

## The host allowlist: what the bots host may do

The bots host (`Host.Bots.js`, `Bots.plugin.js`, `Control.Bots.js`) is a **dumb operator**: the hands of `sdk.plan`. It carries out what the plan asks and decides nothing: no *when*, no *what for*, no *whether*. Everything about how a bot is deployed is the plan's data, including whether it has already finished the welcome screen and Death's tutorial.

**Who decides what**

| Question | Plan (`sdk.plan`, data) | Host (operator) |
| --- | --- | --- |
| Who plays which script, where, how many, when | rows, variables, trigger | logs the bots in and out (`deployBots`, `removeBot`) |
| What a bot carries and its levels at login | the row's `setup`, a kit draw (`rollKit`) | applies the setup it was handed (`setup`) |
| What happens after a death, a kill or the last of its food | `onDeath`, `onKill`, `onOutOfFood` | puts the loadout back **when asked** (`restoreLoadout`) |
| Whether a new bot is onboarded (welcome screen, Death's tutorial, designer, Tutorial Island, Ironman choice done) | the `onboarded` setup field, default true for new bots | sets it before login; with `false`, logs a new account in as a new player and a saved one where it left off |
| What the account is shown once logged in (who stands where for its quests, what is open) | the row's `setup` (`quests`, ...) | logs in, applies the setup, then ends the login as a player's client does (`player:bootstrap-complete`), so everything that listens sends its state for the account as set up. With `ownAccount: false` for a bot that has no saved account of its own, so that what is kept by name (a clan and its coffer, group storage) is left alone: its name can be that of a player who is away |
| A changed goal for a running script | `params`, live edits | hands the parameters in (`setParams`) |
| Anything about combat, items, hits, restocking | the plan, or the script as a player | **nothing**: no hook, no refill, no restock |

A rule of thumb: if you are about to write an `if` in the host that looks at the game, it belongs in a plan option. The host only does what a plan row, a trigger or an operator (`::bots`, the panel, the agent MCP) asked for, one thing at a time. So that gameplay logic cannot settle there by accident, `tests/bot-host-allowlist.test.cjs` pins:

- **The events it listens to** (server startup, logout, `sdk:run-started`, `sdk:collect-scripts` for the script files, `bots:control`; the welcome-screen and Death's-tutorial skips are no longer the host's: the plan's `onboarded` option covers them): bookkeeping and surfaces. No combat, death, kill, hit or item hook; the plan keeper listens to `player:defeated` (`onDeath`, `onKill`), not the host.
- **The primitives the plan drives** (`Plan.useHost` in `Control.Bots.js`): log in (`deployBots`), log out (`removeBot`), apply a setup (`setup`), restore a loadout (`restoreLoadout`), change a running script's parameters, run or stop a script on a player, and reads (`entries`, `scripts`, `runs`, `api`).
- **A mutation ceiling**: the writes to inventory, equipment, hitpoints, teleports, run energy and the special bar in the bots plugin outside scripts (today `Host.Bots.js` 3, for `restoreLoadout`, and `Spawn.Bots.js` 2, for login placement). It only goes down; never raise it.
- **No refill, restock or "after a kill" code** in the host or the plugin: that is the plan's `onKill`.
- **Scripts require no server or core module** and hold no game object (also `tests/bot-scripts-sdk-only.test.cjs`).

**Why the list is small:** everything a host primitive does is something the plan could be asked for by any plan; if the host decides *when*, a plan can no longer change it, the agent MCP cannot test it with a plan, and two features end up fighting over the same player. The host knows no PvP, no minigame and no skill.

**How to add a primitive.** (1) Check that no plan option can already say it (`setup`, a trigger, `onDeath`, `onKill`, a parameter, a chat or trade message). (2) Add a **plan option** that uses it, in `sdk.plan` (`plan/Plans.PlayerSdk.js`, backward compatible, a test, documented here), so the *when* is the plan's data. (3) Add the primitive to `Plan.useHost` and the host, as small as possible: it performs one thing and checks nothing about the game. (4) Add its entry, with the reason, to `PRIMITIVES` in `tests/bot-host-allowlist.test.cjs` (a new event goes to `EVENTS`; a new write to a player's state is not allowed past the `CEILINGS`, which only go down, so it must replace an existing one). A primitive without a plan option that uses it, or one that decides when to act, is gameplay logic in the host and is rejected in review.

## Changing things

**At runtime** (no code):

- `::bots` has two tabs. *Bot plans* lists every plan by category (skilling, combat, quests, minigames, world life,
  tools, then your own), searchable, starred first, with one `<script>_solo` plan per script. Set a plan's
  variables, each row's count and script parameters, and its *Category*; a solo plan also has *Run on* (new
  bots, you, a player). *Trigger* and *Ask first*, then *Run* (the plan's own trigger unless *Trigger* says
  otherwise; Now for none), *Stop* (every copy), save, save as, rename, delete; "+ Add a script row" adds a row,
  and the first row, "+ New plan", starts a plan from a script or from the bots in the game. *Running* lists every
  run, waiting ones first, with *Stop* for the selected one and *Stop all* (press twice).
- The host panel: Plans only (listed by category and searchable; settings, each row's parameters, *Run on* for
  a solo plan, *Run*, *Edit* for rows, variables, category and trigger, each plan's runs with *Stop*, *Stop all runs*).
- `::bot <script> [count] [params]`, `::bot plan run <id> [now] [ask|noask] [var value...]`,
  `::bot plan stop <id>`, `::bot plan stopall`, `::bot plan delete <id>` (`deploy` and `start` are aliases of `run`).
- The agent MCP: `bot_plan op run` (one script: `run` now on new bots or on players, yourself included, with an
  optional `setup`, which alone is the way to set up a test, or with `trigger` and `ask` to wait; `triggers`) and
  `bot_plan`:

| op | does |
| --- | --- |
| `get` | one plan: rows, variables, trigger, its runs and every row's script `parameters` |
| `save` | add or replace a plan |
| `update` | change part of one: name, description, rows, variables (merged, null removes), trigger (null removes) |
| `delete` | delete (a shipped plan is hidden) |
| `parameters` | every row's script parameters with `variables` and `rows` as a run would take them |
| `preview` | what a run would log in, where, and what would stop it; with `players` on one player (solo plans); `waits` when a trigger holds it |
| `deploy` | run it (new bots, or `players`; `rows` for this run only; `trigger` an id or `"now"`, `ask`) |
| `stop` / `stop_all` | stop a run (its name) or every copy of a plan (its id) / stop every run |
| `triggers` | the triggers a plan can name |

**Change a shipped plan**: edit its file in `bots/plans/` and call `reload_scripts` (or `::bot reload`): no restart, but stop and run a running copy again to use it. `tests/bot-scripts-plans.test.cjs`
checks every shipped plan is valid and names real scripts and triggers.

**Add a trigger**: in the plan's JSON, `"trigger": { "id", "name", "uses": "fill-areas", "ask", "question", "args": { "areas": [...] } }`
(the arguments are in [bot-scripts.md](bot-scripts.md#where-does-it-go-the-boundary-read-this-before-you-write-anything)); `sdk.plan`
registers it under its `id` when the shipped plans load. A saved plan can use `fill-areas` with its own `args` the same way. Only when
`fill-areas` cannot say what you need, and one more argument would not serve other plans, write the new trigger as a built-in in `player-sdk/plan/`
(next to `FillAreas.PlayerSdk.js`, with `defineTrigger`); a plan folder never holds code.
A code trigger gets only `t`:

| `t.` | |
| --- | --- |
| `rows` | the plan's rows with its variables filled in (`index`, `script`, `count`, `params`, `location`) |
| `realPlayersIn(box, z)`, `playersIn(box, z)`, `inBox` | who stands where (box `[x0, y0, x1, y1]`) |
| `bots()` | the bots this plan's trigger logged in: `name`, `row`, `params`, `at`, `instanced`, `online` |
| `wants(players)` | whether those real players want bots: yes unless the plan asks first; then each is asked once a wait |
| `deploy({ row, params, at })` | log one bot in on a row (its script, params, prefix, setup), `params` over the row's |
| `remove(name)` | log one of its bots out |
| `config(key, fallback)` | a world config value (a minigame's own minimum players) |

It reads, decides and asks sdk.plan; it never acts as a player. Test it like
`tests/minigame-bot-scripts.test.cjs` does: a fake world, `Triggers.tick(deps)`, and what it
deployed, removed and asked.

**Change the engine** (how plans run, keep rows full, ask): `player-sdk/plan/`. Add a call
to `Plan.PlayerSdk.js`, then to `Control.Bots.js` (an action) and the surfaces that need it.

**What happens when a bot dies: `onDeath` (the plan's, never the script's).** A row, or the plan as the default for every row without its
own, may list what to do once a bot of the run is back up after dying (respawned, not dying), in order:

| Action | What the plan does |
| --- | --- |
| `"regear"` | applies the row's `setup` again (`sdk.plan.setup`) |
| `"restore"` | puts the bot back as it logged in (the loadout the host kept, full health): its rolled kit, not a new roll |
| `{ "restock": { ...an account setup } }` | applies that setup: top up items, coins, supplies (e.g. `{ "restock": { "ensure": [["Shark", 10]] } }`) |
| `"return"` | teleports the bot back to the row's `location` (or where the plan was deployed) |
| `"stop"` | the bot leaves the run (logged out, or its script stopped for a named player); must be last |

```json
{ "id": "pk_squad", "onDeath": ["return"], "rows": [
  { "script": "pvp_fighter", "count": 4, "setup": { "kit": "rune" }, "onDeath": ["regear", { "restock": { "ensure": [["Shark", 10]] } }, "return"] } ] }
```

`"onDeath": false` says that a death is the game's alone, whatever the script's default plan lists: for a raid that puts its dead where they wait for the others.

Without `onDeath` a death changes nothing, exactly as before (the shipped `default-pvp_fighter` and `default-boss_fighter` name `["restore", "return"]`). The machinery is `Plans.deathActions` / `Plans.runDeath` in
`plan/Plans.PlayerSdk.js`, run by the plan keeper on the world's `player:defeated` event; a script never sets itself up and never gets
`sdk.plan` (`tests/plan-on-death.test.cjs`). Bots no longer have a currency veto: a bot kill pays and a bot's carried coins and blood money
drop to a bot killer as they do to any player (the old `Bots.plugin.js` handler is gone).

**What happens after a bot kills a player: `onKill` (the plan's too).** The same two places (a row, or the plan for every row without its own), a list of `"restore"` and/or `{ "restock": { ...an account setup } }`. It runs once the killer has been out of combat for 50 ticks (30 seconds) after the kill, and an attack on it puts the wait back to 50: no target, no attacker, 50 ticks since it was last attacked and no hit on its way. The script does not hold still for it (there is no `restoreWait`). **The PvP refill lives here now:** the shipped `plans/default/default-pvp_fighter.json` carries `"onKill": ["restore"]` for every `pvp_fighter` run, and the bots host no longer has any kill, refill or restock logic: it only keeps what a bot logged in with and puts it back when the plan asks (`Host.restoreLoadout`, the one primitive; a player the host does not run is never restored). Machinery: `Plans.killActions` / `runKill` / `runKills` (`tests/plan-on-kill.test.cjs`, the host primitive in `tests/bot-host-allowlist.test.cjs`).

**What happens when a bot has run out of food: `onOutOfFood` (the plan's too).** The same places (a row, the plan, the script's default plan), a list of `"restore"`, `"return"` (to the row's location, or where the plan was deployed) and/or `{ "restock": { ...an account setup } }`. It runs once for a bot that had food and has none left, when it has been out of combat as long as after a kill (50 ticks), after the kill's own actions if one is waiting for them (when those brought food, only the return is left). A bot that teleported out with no food left does not wait for either: it gets them about 8 ticks after it lands, also while players attack it there, so nobody can camp it in a town on a PvP world. So a PvP fighter that fled or teleported away comes back to its post instead of standing in a town. A bot of a `near` row has no post: once it has teleported out, or is out of the Wilderness, it is replaced, as after a death; in it, it is restored where it stands. Off unless named; the shipped `default-pvp_fighter.json` has `["restore", "return"]`. Machinery: `Plans.runOutOfFood` (`tests/plan-on-kill.test.cjs`).

**What a failing script does next: `retry` (the plan's, so you can adjust it).** `{ "max": 6, "backoffSeconds": [5, 15, 30, 60] }` on a row, the plan or a script's default plan (`row ?? plan ?? default plan ?? built-in`, each part on its own: a row can set only `max`). `max` is how many failures **in a row** end the bot's run (it is shown as failed in `::bots`); `backoffSeconds` is the wait before each next start, and the last wait repeats. A script that ends normally resets the count. The supervisor (`runtime/ScriptRuntime`, started by the host) only asks `sdk.plan` (`retryOf`); it has no constants of its own beyond the built-in default above. Tests: `tests/plan-retry.test.cjs`.

**Currency from a bot-versus-bot kill: `noBotDrops` (the plan's too, off by default).** A boolean on a row, the plan or a script's default plan (`row ?? plan ?? default-<script>`, like `onDeath` and `onKill`). It is not an `onDeath` action: it applies at the moment of death. When it is `true` for the *killer's* run and a bot kills a bot, the death pays no coins or blood money: the dead bot's currency is not dropped to the killer (`player:death-item-drop` handled) and the game's own separate payouts are refused (`player-death:allow-loot`). Other items, human killers, human victims and self-deaths are never touched; with it unset or `false` the kill pays as for a player. This is the old host rule, now plan data: the plan keeper answers the two game hooks (`Plans.withholdsCurrency`, reading the plan; the bots host has no part in it). The shipped `default-pvp_fighter.json` sets it, so PvP fighters behave as they always did, and so does `default-bounty_hunter.json`: in the crater a bot's kill of a bot pays no repair coins, carried coins or coffer cost. The answer is settled when the death begins, on the killing blow (`player:death-began`, a tick or so before `player:dying`), so the run ending while the death plays out does not change it. Whatever else a bot leaves after killing a bot (its items and bones) is the killer's alone, unless the killer's run sets `publicBotLoot` (below). Tests: `tests/plan-no-bot-drops.test.cjs`, and the real engine in `tests/bot-death-player-rules.test.cjs` and `tests/bounty-hunter-bot-kills.test.cjs`.

**Bot kit loot (`kitDrops`, on by default).** When a player kills a deployed bot, normal death rules apply to the gear and supplies its plan gave it. This includes Wilderness kills, PvP fighters, boss fighters and Bounty Hunter. The dead bot's run decides at the killing blow. The first explicit boolean wins, starting with the row, then the plan, the world's script default and finally the shipped script default. A missing or deleted world default still falls back to the shipped one. Bounty Hunter explicitly enables kit drops.

Set `"kitDrops": false` to withhold the kit, including coins or parts the death would make from it. Items the bot gathered itself still drop normally.

- **What counts as the kit:** everything a new bot has once its row's setup is applied, its bank too, and what a later setup of the plan (`regear`, `restock`, a trigger) or `restore` adds. It is kept as amounts per item on the bot (`bots:kit`, saved with a saved bot account), so with drops disabled only the excess over the kit amount drops. Potions count in doses, pizzas, pies and cakes in portions; notes, charges, wear and "(broken)" make no difference.
- **What the death keeps** (Protect Item, no skull) stays with the bot as before. The rest of the kit is gone: without `restore`, `regear` or `restock` the bot goes on without it.
- **A death nobody is credited with** drops the kit by default where items fall on the floor. Setting `kitDrops` to `false` withholds it there too. Items that go to a grave still go there.
- **Not touched:** a bot's kill of a bot (`noBotDrops`, `publicBotLoot`), bones, and any real player, whatever script or plan runs on them: only the bots host opens a kit record, for its own bots.

The rule is the plan keeper's (`Plans.PlayerSdk.js`, `withholdsKit`; the record is `accounts/setup/Kit.AccountSetup.js`); the host only notes what it hands out. Tests: `tests/plan-kit-drops.test.cjs`.

**Where the server treats bots apart: `publicBotLoot`, `randomEvents`, `fullSpeed` (the plan's too, all off by default).** Booleans on a row, the plan or a script's default plan, layered like `noBotDrops`. With all of them unset a bot is treated as it always was.

| Option | Unset or `false` | `true` |
|---|---|---|
| `publicBotLoot` | what a bot leaves after a bot killed it stays the killer's alone | it goes public after the usual time, as a player's does. The *killer's* run decides, settled on the killing blow. Currency is still `noBotDrops` |
| `randomEvents` | the bots get no random events | they get them like a player. Use it only with a script that can deal with one |
| `fullSpeed` | an idle bot gets fewer game turns when no player is near, and its area is checked every third turn while it stands still. Not in an instance (`PrivateArea`) or an area whose `runsEveryTurnForBots()` says so: its clock runs every turn for a bot too | every turn, always. Meant for tests or a few bots: it costs server time for each one |

`randomEvents` and `fullSpeed` are put on the run's bots by the plan keeper (`syncBotRules`, `Player.setBotRules`) within 5 ticks of a bot's login or a live edit, and taken off when the run ends. They never touch a real player a row names.

**Not a plan option, on purpose:** kills of bots in the PvP statistics. Those are a real player's records, and a plan could be used to boost them; a server that wants them different needs a world setting. Every other place that asks whether a player is a bot is listed with its reason in `tests/content-bot-checks.test.cjs`, which fails on a new one: make a new difference a plan option instead. Tests: `tests/plan-bot-flags.test.cjs`, `tests/bot-kill-drops.test.cjs`.

**Saved bot accounts (persistent rows).** A row with `persistent: true` logs in *saved players*: the
accounts of the script's pool (`bots:pool`, set when an account is made) that are offline and match the
script's `traits` come back as themselves, where they left, with no setup; only
the rest are new accounts, which get the setup (a `generate: { id, ... }` setup makes an account per bot from a
generator in `Host.Bots.js`; none ships now) and join the pool. They are
saved with the normal player saving (levels, bank, quests, position), and what only a script cares about
is one persisted player attribute (read with `sdk.attribute`, written with `sdk.setAttribute`; a returning
account's time away is the generator's `resume`, applied at login). Their password is a hash nobody's
typed one matches, so no one logs in as a bot. Stopping the plan logs them out and saves them (a new account only once it has had its setup, on its first turn).

**No bot JSON files (hard rule).** A bot's state is a saved player and a persisted player attribute (a
player's starred scripts and plans too: `bots:favourites`), and deployment is a plan (one shipped file per plan in `plans/`,
`data/saves/bot-plans.json` saved). Bots code writes no other file and ships no new JSON file (only the
read-only reference tables of the scripts, listed in `tests/bot-scripts-sdk-only.test.cjs`, which enforces it).

**Add a plan for new content**: write the script first (it must run on your own player), then a plan
row for it, then a trigger only if bots should come on their own.

**Change how bots log in** (names, accounts, where they appear): `Host.Bots.js` `deploy` and the plan row
(`persistent`, a setup `generate`), never the script. **Restrict it per world**: `Bots:allowedActivities` (a trigger's bots
count as their script's `activity`, e.g. `castle-wars`).

## Running a single script

`run` with a `trigger` (not "now") makes an automatic plan `script-<id>` with one row for each row of the
trigger's own plan that runs the script (each Pest Control lander, each Last Man Standing mode; a row of 0
is left out) and waits like any run. Places, counts and parameters come from those rows; your `params`
apply to every row except the ones the rows set differently (the lander, the mode), and a given `count`
applies to a script with one row. Without a trigger it logs bots in at once.

## Insider knowledge goes through the plan, as arguments

The core `sdk` is purely what a client sees and does. A fact only the server knows (who is a bot, a minigame instance, spawn
lists, where a shipwreck rose, another bot's decision) is worked out by the **plan** (`sdk.plan` may know anything) and given to the
script as a parameter, updated live with `bot_plan params` / `applyToRuns` for a script with `onParams`/`liveParams`, or said in game
(chat, clan chat, a trade). If `sdk.plan` cannot yet say it, extend `sdk.plan` with a general optional capability; never add the
read to `sdk`. Full recipe: [bot-scripts.md](bot-scripts.md#insider-knowledge-the-plan-knows-the-script-is-told).

## PvP kits and draws (`sdk.plan.rollKit`)

A `setup` may hold `"$name"` values resolved from the row's params. `pvpKit` is an object draw, resolved by `Plan.rollKit(pvpKit)` into `{ setup, params }`: the kit's setup (weighted draw from `pvp-kits.json`, by hotspot band, free-to-play or members) and the params it pins (the kit and the `fighter` param). The host merges `rolled.params` into the bot's params, so the script reads its own kit and style from `ctx.params`. A minigame row draws with `{ "game": "bounty_hunter" | "castle_wars" }` instead of a hotspot. After a death `onDeath` runs `restore` and `return` (a `pvp_fighter` re-gears and goes back to its hotspot); after a kill `onKill` runs `restore` or `{ "restock": ... }`. Each capability has a test (`plan-pvp-kit`, `plan-on-death`, `plan-on-kill`).
