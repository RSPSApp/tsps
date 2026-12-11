# Bot deployment: sdk.plan, plans and triggers

Deployment is everything about *which players run which scripts, when and where*: logging bots in
and out, plans, triggers, asking a waiting player whether they want bots, setting players up. It
is **sdk.plan**, and it lives in two places only:

```text
server/plugins/player-sdk/plan/        sdk.plan: the deployment engine
  Plan.PlayerSdk.js                    sdk.plan itself: the one API (below); scripts never get it
  Plans.PlayerSdk.js                   the plan store and engine: load, save, deploy, arm, keep rows full
  Triggers.PlayerSdk.js                defineTrigger, the trigger registry, the per-tick run of armed plans
  Prompt.PlayerSdk.js                  the question to a waiting player (the game's chatbox options)

server/plugins/bots/plans/     what is deployed, as data
  data/plans.json                      every plan the server ships with
  triggers/                            the triggers a plan can name (Minigames.Triggers.Bots.js)
  Plans.Bots.js                 hands both to sdk.plan (sdk.plan.configure)
```

Around it, in `server/plugins/bots/`: `Host.Bots.js` logs bots in and out and runs
their scripts each tick (sdk.plan's host), and `Control.Bots.js` is the one control surface
(`bots:control`) that `::bots`, `::bot`, the host panel and the agent MCP go through; it
passes every plan request to sdk.plan.

## The hard rules

1. **Deployment lives only in plans and sdk.plan.** A plan (its data and its trigger) says who runs
   what, where and when; sdk.plan carries it out. A content plugin (a minigame, a quest, a skill)
   never logs bots in, deploys or arms a plan, prompts a player about bots, sets players up for bots
   or decides when bots should come. A minigame is the same game with or without bots. Only the
   operator surfaces (the agent MCP in `plugins/agent`, the world-admin panel in
   `plugins/tools/worldadmin`, `::bots` and `::bot`) pass a person's or an agent's request on.
2. **Scripts never get sdk.plan.** A script's `sdk` has client reads and clicks (`sdk.*`) and its
   own player's server side (`sdk.server`); `sdk.plan` throws there. Plans, their triggers and the
   admin tools get it.
3. **Trigger logic lives in the plan, never in the script.** *When* bots come is a plan's trigger;
   *what* a player does is its script. So a script runs the same on a bot a trigger logged in, on a
   plan deployed now, and on an existing player (yours), who needs no trigger at all.
4. **One script = one player's brain.** Triggers and plans are world-level: they read the world and
   ask the host to log players in or out. They never drive a player; scripts do.
5. **Every login is a plan's.** A single script run (`::bot <script>`, the Bot scripts tab, the panel,
   the MCP's `bot_script`, a startup population group, `--stressTest`) makes an automatic plan of
   one row and deploys it. So every bot shows in the plans and Stop logs it out.

`tests/bot-scripts-sdk-only.test.cjs` (rules 1-3, over every plugin and every script, and the
runtime refusal), `tests/minigame-bot-scripts.test.cjs` (the minigames know nothing of bots) and
`tests/bot-scripts-plans.test.cjs` (rule 5) enforce them.

## sdk.plan

`require("../player-sdk/plan/Plan.PlayerSdk")` in the operator code; a script cannot.

| Area | Calls |
| --- | --- |
| plans | `list()`, `get(id)`, `save(plan)`, `update(id, changes)`, `remove(id)`, `preview(id, opts)`, `parameters(id, opts)`, `players(id, names, variables)` |
| running | `deploy(id, { location, variables, players, rows, source })`, `stop(id)`, `run({ script?, params, count, at, players, setup, ... })` |
| arming | `arm(id, { variables, ask })`, `disarm(id)`, `armScript({ script, trigger, params, count, at, ask })`, `disarmScript(script)`, `scriptTriggers(script)` |
| triggers | `triggers()`, `defineTrigger(spec)`, `registerTrigger(trigger)`, `start(S)` (the keeper and the trigger tick) |
| prompt | `ask(username, question, answers)` |
| setup | `setup(username, setup)`: an online player's account, as plan rows set up their bots |

- **`parameters`** shows every row's script parameters as the plan sets them, next to the row's own
  count and place: the value, the script's default, whether the row sets it, and the plan variable
  (`"$name"`) it comes from. `::bots`, the panel and `bot_plan get` show it, so a script's
  parameters are never hidden behind a plan.
- **`run`** is a single script: an automatic plan (`run-<script>-<n>`, `auto: true`, never saved,
  gone when its bots and players are) deployed at once. New bots (`count`, `at`) or online players
  (`players`, yourself included). `setup` changes the account first; `setup` without a script only
  sets players up.
- **`armScript`** arms a single script: a saved automatic plan (`script-<id>`) of one row with the
  trigger, which takes its place, count and parameters from the plan that uses that trigger.
- **Player setup.** A plan row's `setup` sets its bots up as they log in. A row of named `players`
  with a `setup` sets those players up where they stand, then runs its script, if it has one. A plan
  run on players instead of new bots does *not* copy the bots' setup onto them.
- **A script's default setup is a plan** (`default-<script>`, one row, in the shipped `plans.json`). New
  bots log in with it, then the row's own `setup` on top; players get it only when their row says
  `setup: "default"` (or `["default", {...}]`). A script has no `setup` field (`defineBotScript` throws).
  Setups are data: parts that depend on the script's params use
  `when: [{ params: { style: "melee", kit: { not: "none" } }, setup: {...} }]` (a value, a list, `{ not }`
  or `{ matches: "regex" }`, tested on the params with their defaults), and `pvpKit` (`"random"`, a kit id
  or `"$param"`) rolls a PvP kit per bot. `sdk.plan.expandSetup` shows what a row hands out; the plan
  preview lists it.
- **What stays in scripts:** `sdk.server.setup` on a script's own player, for supplies it needs
  while it plays (bait, a tinderbox, the PvP kit and boosts). That is play, not deployment, and it
  only ever acts on the script's own player.

## The pieces

```text
 content plugin (Castle Wars)          bot-scripts/deploy (data)        player-sdk/plan (sdk.plan)
 knows nothing of bots       ───────>  triggers/: a real player waits ─> Triggers: armed plans each tick
                                       data/plans.json ────────────────> Plans: rows, counts, params, where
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
  plays its role. Its params are the choices a player makes (Castle Wars `team`, Pest Control
  `lander`, Last Man Standing `mode`).
- **A plan** is data: rows of `{ script, count | players, params?, location?, keep?, prefix?, setup? }`,
  optional `variables` (a row's count or a param may be `"$name"`), and optionally a `trigger`.
- **Deploy now** logs the rows in at once, on new bots or, with `players`, on players already online
  (one per bot, in row order). `rows` replaces the rows for one deploy (row parameters changed in
  `::bots`). **Stop** logs them out again.
- **A plan is a template; a deploy is a copy of it.** Each deploy gets a name of its own,
  `castle-wars_1`, `castle-wars_2`, ..., with the variables it was deployed with, so one plan can run
  several times side by side. `plan-stop` takes a copy's name (that copy) or the plan's (every copy).
  Arming is the template's: one trigger per plan. `list` shows a plan's `instances`.
- **At startup** the `.env` names the templates to arm and deploy (see below).

## Plans at startup (`.env`)

```bash
BOT_PLANS_ARMED=castle-wars,pest-control
BOT_PLANS_DEPLOYED=living-personas
```

Plan ids (the template names in `::bots`), comma apart; read once at startup, so restart after editing.
There is no separate plan to define: the id is enough, and the plan runs with its default variables
(`Plans.Bots.startupPlans`).

- **`BOT_PLANS_ARMED`** arms each template once (arming is per template: one trigger per plan), with
  the plan's `trigger.ask` (Castle Wars asks first). Unset: all five minigame plans (`castle-wars`,
  `soul-wars`, `pest-control`, `last-man-standing`, `bounty-hunter`). Set empty: none. An admin's arm or disarm (`::bots`, the panel,
  the MCP; saved in `data/saves/bot-plans.json`) wins over the `.env` from then on.
- **`BOT_PLANS_DEPLOYED`** deploys each id at startup as `<id>_1`. The plan's rows need a `location` of
  their own (there is no admin tile at startup); a plan without one logs a warning and is skipped. An id
  listed twice deploys two copies (`_1`, `_2`) with the same default variables; for copies set up
  differently, save a variant of the plan (`::bots` Save as) and list both. Not deployed when
  `DISABLE_PLAYER_BOTS=1` (arming still works).
- An unknown id is skipped with a warning (`[Bots] BOT_PLANS_ARMED: no plan 'x'`).
- **Arm** (with variables and `ask`) means: nothing logs in until the plan's trigger fires. The
  trigger fills the rows (a row's count is how many players it fills that place to, real players
  included) while someone waits, and its bots leave once no one is left. **Disarm** stops it and
  logs its bots out. Nothing armed, nothing happens.
- **Ask first** (`trigger.ask`, or `ask` when arming): the waiting player gets the game's own chatbox
  options, "Fill the game with bots? Yes / No" (a question is one chatbox line, 40 characters at most; a test checks it), once per wait, never over another dialogue or
  interface. Yes fills; No leaves them alone; a player who leaves is asked again next time.

## Where plans are stored

| What | Where | Who changes it |
| --- | --- | --- |
| Shipped plans: every plan the server comes with (Varrock oaks, Wilderness PvP, the five minigames, the Living World's) | `plugins/bots/plans/data/plans.json` | developers, in a PR |
| Saved and edited plans, deleted defaults, how each plan is armed, single scripts armed on their own (`script-<id>`) | `data/saves/bot-plans.json` (the world's save data) | admins and agents at runtime: `::bots`, the panel, `bot_plan`, `bot_script` |
| Automatic plans of single script runs (`run-<script>-<n>`) | memory only, while their bots play | `run`: every single script run |

No plan is built in code or registered by a plugin. Shipped and saved plans are merged by id, the
saved one winning. Editing a shipped plan at runtime saves an edited copy (`source: "edited"`) and
keeps how it was armed; deleting it hides it. The `Bots:population` world config names plans
(and single script groups) to deploy at startup.

## Changing things

**At runtime** (no code):

- `::bots`: Bot scripts tab (searchable, starred first; run on new bots, you or a player; *Trigger*, *Arm*, *Ask first* to arm the
  script on its own; *To plan*), Bot plans tab (save, save as, rename, delete; variables, every row's count and script parameters, *Trigger*
  arm/disarm, *Ask first*, deploy on new bots, you or named players; arming saves row changes).
- The host panel: Scripts (run, or *Or arm it*), Plans (settings, each row's parameters, *Arm with
  these settings*, *Edit* for rows, variables and trigger).
- `::bot <script> [count] [params]`, `::bot plan deploy|arm|disarm|stop|delete <id>`.
- The agent MCP: `bot_script` (one script: `run` now on new bots or on players, yourself included,
  with an optional `setup`, which alone is the way to set up a test; `arm`, `disarm`, `triggers`) and
  `bot_plan`:

| op | does |
| --- | --- |
| `get` | one plan: rows, variables, trigger, deployed and armed state, and every row's script `parameters` |
| `save` | add or replace a plan |
| `update` | change part of one: name, description, rows, variables (merged, null removes), trigger (null removes); arming is kept |
| `delete` | delete (a shipped plan is hidden) |
| `parameters` | every row's script parameters with `variables` and `rows` as a deploy would take them |
| `preview` | what a deploy would log in, where, and what would stop it; with `players` on named players |
| `deploy` / `stop` | deploy now (new bots, or `players`; `rows` for this deploy only), log its bots out |
| `arm` / `disarm` | arm with `variables` and `ask`, or disarm |
| `triggers` | the triggers a plan can name |

**Change a shipped plan**: edit `bots/plans/data/plans.json`. `tests/bot-scripts-plans.test.cjs`
checks every shipped plan is valid and names real scripts and triggers.

**Add a trigger**: write it with `defineTrigger` (from `player-sdk/plan/Plan.PlayerSdk`) in
`bots/plans/triggers/` (one file per area of content, like `Minigames.Triggers.Bots.js`),
list it in `bots/plans/Plans.Bots.js`, and name it in a plan (`trigger: { id, ask? }`).
A trigger gets only `t`:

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

**Change the engine** (how plans deploy, arm, keep rows full, ask): `player-sdk/plan/`. Add a call
to `Plan.PlayerSdk.js`, then to `Control.Bots.js` (an action) and the surfaces that need it.

**Saved bot accounts (persistent rows).** A row with `persistent: true` logs in *saved players*: the
accounts of the script's pool (`bots:pool`, set when an account is made) that are offline and match the
script's `traits` (`living_world`: `persona`) come back as themselves, where they left, with no setup; only
the rest are new accounts, which get the setup (`setup: { generate: { id: "living", persona: "$persona" } }`
makes a Living World account: name, levels, bank, quests, persona, per bot) and join the pool. They are
saved with the normal player saving (levels, bank, quests, position), and what only a script cares about
is one persisted player attribute (the Living World's `living-world:profile`; read with
`sdk.server.attribute`, written with `sdk.server.setup({ attributes })`). Their password is a hash nobody's
typed one matches, so no one logs in as a bot. Stopping the plan logs them out and saves them.

**No bot JSON files (hard rule).** A bot's state is a saved player and a persisted player attribute (a
player's starred scripts and plans too: `bots:favourites`), and deployment is a plan (`plans.json` shipped,
`data/saves/bot-plans.json` saved). Bots code writes no other file and ships no new JSON file (only the
read-only reference tables of the scripts, listed in `tests/bot-scripts-sdk-only.test.cjs`, which enforces it).

**Add a plan for new content**: write the script first (it must run on your own player), then a plan
row for it, then a trigger only if bots should come on their own.

**Change how bots log in** (names, accounts, where they appear): `Host.Bots.js` `deploy` and the plan row
(`persistent`, a setup `generate`), never the script. **Restrict it per world**: `Bots:allowedActivities` (a trigger's bots
count as their script's `activity`, e.g. `castle-wars`).

## Arming a single script

`script-arm` saves an automatic plan `script-<id>` with one row for each row of the trigger's own plan
that runs the script (each Pest Control lander, each Last Man Standing mode; a row of 0 is left out).
Places, counts and parameters come from those rows; your `params` apply to every row except the ones
the rows set differently (the lander, the mode), and a given `count` applies to a script with one row.
