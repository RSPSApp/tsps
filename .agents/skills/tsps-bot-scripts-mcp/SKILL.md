---
name: tsps-bot-scripts-mcp
description: Create, test, deploy and stop TSPS bot scripts and bot plans with the agent MCP, without restarting the server for each change. Use when asked to write, try, run, tune or deploy a bot script or plan.
---

# Bot scripts over the agent MCP

Read [server/docs/agents/bot-scripts.md](../../../server/docs/agents/bot-scripts.md) first for the
rules (SDK only, when to extend it, the guide's worked example). This skill is the working loop.

**The principle: one script = one player's brain.** A script reads anything but acts only on the
player it runs on; its own-player actions on another player throw. `sdk` is exactly what a client sees and does (there is no `sdk.server`); `sdk.plan` and `sdk.admin` throw for a script. Extending the SDK: every method needs a recorded reason ([how to extend each namespace](../../../server/docs/player-sdk.md#how-to-extend-each-namespace)). Who may call what: [the access table](../../../server/plugins/player-sdk/API.md#who-may-call-what); a `define_script` draft gets neither admin nor `sdk.plan`; `execute_code` may call `sdk.plan` (try a trigger with `sdk.plan.defineTrigger`) for prototyping, and saved files never do. `sdk.admin` (any player's server state) is for prototyping in `execute_code` only: a saved script or plan never names `sdk.admin` or `sdk.plan` (a test fails), so move that part to a plan setup/parameter. A bot that thinks with a model: the plan grants it (a row's `brain`, or `bot_plan` run `brain`) and the bot's saved script asks with `sdk.llm` (`run`, `ask`, `choose`; absent in a draft and in `execute_code`, so try it as a saved script, e.g. `llm_chat_solo`), see [bot-deployment.md](../../../server/docs/agents/bot-deployment.md#giving-a-bot-an-llm-brain-sdkllm-and-sdkplanbrain). Coordinate bots through shared
data and let each act on its own turn. Every script must also work on your own (non-bot) player.
Read the principle in the guide before writing one. A plan talks to a running script by changing its arguments (`bot_plan params`, `update` with `applyToRuns`): a script with `onParams`/`liveParams` takes them mid-run, any other restarts (`restart: true` forces it). **Insider knowledge** (a fact only the server knows) is never an `sdk` read: the plan works it out and passes it to the script as a parameter (updated live with `bot_plan params`; `onParams`/`liveParams`) or says it in chat; extend `sdk.plan` if it cannot yet. A script has no `setup` field: a new bot's
starting account is a `default-<script_id>` plan (see the guide's checklist), and deployment is only
ever a plan or `sdk.plan`.

**The agent MCP can run any plan, not just a solo one** (`bot_plan op run`: several bots, saved or minigame plans). Several bots often test better than one, so test with the plan that matches the real use.

**The boundary** (guide: "Where does it go?"): a script (JS) is one player's reactive behaviour; a plan is JSON only (rows, variables, a trigger
that `uses` `fill-areas` with `args`, a category), one file in `plugins/bots/plans`; `sdk.plan` runs plans; `sdk.client.read/write/queries/actions.*` are all scripts call. Never plan logic in a script, never JS beside a plan. Reuse or parameterise an existing script before writing
one; extend the SDK only when composing existing calls cannot do it, and only backward compatibly. When a plan cannot say what you need (about other bots), extend `sdk.plan` with a general optional argument other plans could use (old plan JSON unchanged without it, a test over a fake world), never a script.

**Test the whole plan, not one bot at a time.** `bot_plan { op: "run", plan: { id, rows: [...], trigger? } }` runs a plan you write inline, saves
nothing and runs as `run-<id>-<n>`; change its script parameters live with `bot_plan { op: "params", id: "run-<id>-<n>", params }`,
`interject` on any of its bots, stop it with `bot_plan { op: "stop" }`; when it is right, `bot_plan { op: "save", run: "run-<id>-<n>", id }` keeps it.

**Try a script without a file or a restart: draft scripts.** `define_script { id, name?, params?, code }` registers an in-memory `run`
script (an async function body like `execute_code`'s: `sdk, log, params, state`), which a plan row, inline or `rows`, can name like any
script. Define the same id again to change it live: the bots running it start again with the new code, and `bot_plan { op: "params" }` changes the
plan live as before. It shows in `list_scripts` with `draft: true`, is gone after a restart, and `bot_plan op save` refuses a plan that uses one. When it
works, write it as `plugins/bots/bot-scripts/<Name>.script.js` and call `reload_scripts` (no restart; a draft is a test vehicle, not a way to ship); `remove_script { id }` drops it.
`execute_code` stays the direct probe on one player.

The rule, short: a bot script uses only `sdk.client.read/write/queries/actions.*` (never `sdk.plan`, `sdk.admin`; `sdk.llm` when its plan grants a model), and it is the only
place the bot's behaviour lives.

**What the SDK is now (read before writing):**
- **Four groups, no flat methods.** `sdk.client.read` (what the client was sent: packets, the cache and map), `sdk.client.queries` (rules over reads, routes), `sdk.client.write` (one client message), `sdk.client.actions` (clicks and waits composed). A flat call from a script (the old `getInventory` straight on `sdk`) throws "sdk.getInventory is sdk.client.read.getInventory now"; use the grouped name (`plugins/player-sdk/API.md`). Your own player: `sdk.client.read.self()`.
- **A click is acted on at the player's turn, as a client's is.** Do not read the inventory or position back on the next line after a `sdk.client.write.*` click: use the `sdk.client.actions.*` result (`{ success, message }`), or wait (`sdk.client.actions.waitForTicks(1)`, `waitForCondition`) and then read.
- **Routes use the client's map**: the scene the client was sent, the cache map beyond it. A door or gate a player must open, the bot must open too (`sdk.client.actions.walkTo` does it).
- **Bots live by the player rules**, no exceptions: run energy drains, NPCs aggress, overheal decays, ammunition is spent, the Wilderness teleport limit holds, a death follows the player rules (risk, skull, Protect Item). A setup must give what a player would need (food, stamina, ammo, levels); a script that relied on an old bot exemption fails now.
- **A model is the plan's grant, asked by the script**: `sdk.llm.run/ask/choose` in a saved script on a bot its plan granted (`brain`); absent in a draft and in `execute_code`, so test a model-using script as a file (`llm_chat_solo` is the example). Do not add a brain, hook, bot check, bot spawn or bot exemption to
the content the bot plays (minigame, quest, skill); the bot enters and plays it like a player. If
the SDK cannot see or do what a player can, extend the SDK.
Use your own worktree's server and ports (`scripts/wt ls`); never another worktree's.

## Start

```bash
AGENT_MCP=1 yarn start > server.log 2>&1 &   # from the worktree root; its own ports from .env
# wait for "[agent-mcp] listening on", then ~15 s more; then:
scripts/agents/mcp --list
scripts/agents/mcp login '{"username":"t1","password":"pw123456"}'
```

`yarn start` runs the server under nodemon: saving anything in `plugins/player-sdk` or another server file restarts it, but not a file in `plugins/bots/bot-scripts` or `plugins/bots/plans` (call `reload_scripts`) (bots and
logged-in players drop; log them in again). A server run from `dist` (`yarn --cwd server start`) needs `yarn build` and a
restart instead. Code you pass to `execute_code` needs neither. A password the person will type in the client must be at
least 8 characters.

## The loop

1. `list_scripts` to see what exists; reuse before writing.
2. Put a test account in the scenario with one account setup: `login { username, password, setup }`
   or `bot_plan { op: "run", players: [player], setup }` (any online player: location, skills, boosts, items, worn
   items, bank, quests, varbits, attributes ...; see testing.md). `command` (`::tele`, `::item`)
   is fine for what a setup does not cover. To watch, log in to that name in your own client and
   skip `login`/`logout`: every tool acts on your player.
3. `execute_code { player, code, params }`: the body of a `run` script (`sdk`, `log`,
   `params`, `state`; `execute_code` also has `sdk.admin` and `sdk.plan`, which a saved script never has). Poll with `execution_status` and `observe` (a second `execute_code` replaces
   the running one), and take screenshots for what the code cannot read.
4. When it works: move it into `plugins/bots/bot-scripts/<Name>.script.js` with its `<script>_solo` plan in
   `plugins/bots/plans/solo/` (with a `category`), `reload_scripts` (scripts and plan files, no restart), `list_scripts`, `bot_plan { op: "run", players: [name], script, params }`.
5. `bot_plan { op: "run", script, params, count: 1, location, setup? }`, watch `list_bots { filter }`.
   Every run is a plan's: it makes an automatic plan (in `list_bot_plans`; `bot_plan { op: "stop" }` ends it).
   Change a running run's parameters live with `bot_plan { op: "params", id: <run name>, params }` (rows or bots to narrow it), `bot_plan { op: "run", players, setup }`;
   `hold_bot` / `release_bot` pause and resume. Online players (yours too): `bot_plan { op: "run", players }` (one solo run each). Every script has a solo plan
   `<script>_solo` (a plan of one bot): `bot_plan { op: "run", id: "roam_solo", players: ["you"] }` runs it on one player;
   a plan of several bots refuses `players`. Only plans have a `category`; never call a plan a script.
   Make one script wait for a trigger: `bot_plan { op: "run", script, trigger, ask? }` (`op: "triggers"` lists them).
6. Plans: `bot_plan { op: "save", plan }` (1-12 rows, `$variables`), `bot_plan { op: "preview", id,
   location, variables }` to see what it would log in, then `bot_plan { op: "run", id }` (a run: a copy `<id>_1`; several run side by side); `stop` logs a run's bots out (`stop_all`: every run);
   `list_bot_plans` shows plans and their runs; `bot_plan { op: "get" }` shows every row's
   script parameters.
   When bots should come on their own (a real player waiting for a game), give the plan a
   `trigger: { id, ask? }` (`bot_plan { op: "triggers" }` lists them); `deploy` then waits for it (or `trigger: "now"` logs in at once). `stop` ends it. Trigger logic lives in the plan and `plugins/bots/plans/triggers/`,
   **never in the script** (it must run the same on an existing player; a script never gets `sdk.plan`)
   and **never in a content plugin** (deployment lives only in plans and `sdk.plan`). Reference: [bot-deployment.md](../../../server/docs/agents/bot-deployment.md).
7. Clean up: `remove_bot`, `bot_plan stop`, `logout`, and stop your server.

## Tell the person how to watch

Never start a game client: everything works headless. Do tell the person they can watch and steer
the player live from their own client (`yarn start`, the worktree's client URL). A player you made
with `login`: give its username and password, `logout` it before they log in (one login per
account), then keep driving the name without `login`. An existing player: give just the username.
Bots: the host panel's Bots section, Running, Watch. Details: `docs/agents/testing.md`.

## Iterate fast: patch a run while it is going

A long fight or loop is not a blocking call. Verified live over the agent MCP:

1. Start it with a short wait: `execute_code { player, code, waitSeconds: 1 }` returns at once with
   `status: "running"` and the run carries on (the default wait blocks you until it ends).
2. Watch it: `execution_status { player }` returns the run's status and its recent `log(...)` lines
   while it runs. Log the moments that matter (hp, boss hp, prayer, a decision) every N ticks, and
   always when something is hit; only the recent lines are kept, so do not log every tick.
3. When it goes wrong (the error texts and their usual causes: [bot-scripts.md, "When a bot script goes wrong"](../../../server/docs/agents/bot-scripts.md#when-a-bot-script-goes-wrong)), do not wait for the end: `stop_execution { player }`, or just send the
   fixed code with another `execute_code` (a new run for the same player replaces the running one).
   The game state stays as it is (position, fight, hp, prayers, items), so the fix continues from
   there. Only the script's own variables are lost: pass what must carry over in `params`, or keep
   it in `state` (kept between runs).
4. `interject` runs one action inside a running script without replacing it ("eat now").
5. Draft scripts (`define_script`) are for bots in a plan; redefining one restarts its bots with a
   fresh script state, so for a fight on one player patching with `execute_code` is quicker.
6. Starting point: one `bot_plan { op: "run", players: [name], script, setup }` puts a player back to a known
   state (gear, stats, position) in one call; keep that setup JSON in a file and reuse it for every retry.
   Never wait on a whole run to see one decision: shorten it (`params.ticks`) and read the log.

Setup notes: list a non-stackable item once per slot (`["Shark", "Shark", ...]`; an amount above 1 on one
fails with "does not stack"); a stackable takes its amount in every form (`["Dragon arrow", 3000]`,
`{ item, amount }`, `ensure`, and under `equipment` for worn ammo). In `execute_code`, `sdk.admin.setup(target, setup)`
takes a handle (`sdk.client.read.self()`) or an online player's name, and it does not throw: it returns
`{ ok, applied }` or `{ ok: false, error }`, so read `ok` (a setup that failed changes nothing and says nothing
otherwise). `appearance: { gender, kits, colors }` changes the character's looks (the base body parts, not
worn items). `godmode` in a setup is for testing only; a test that must prove a script survives sets every mode to false.
To try one phase of a fight, set the boss's hitpoints: `::sethp <hp> [npc index or name]` (through `command`) or
`sdk.admin.setNpcHitpoints(npcIndex, hp)` in `execute_code`.

## Waits, delays and fallbacks (how to drive the code over the MCP)

Learned on a full trip (Wilderness, bank, travel, a fight; `BrutalBlackDragonsScript` on its own branch). A bot script and an
`execute_code` test both run at game speed: a click is acted on at the player's turn (one tick, 0.6 s), walks and teleports take
several, and a fight never lets the player stand idle.

- **Check the effect, not the call.** After a click, wait for what it should change (`waitForCondition` on the position, the
  inventory, a varbit, the bank being open) with a timeout, then read. Never read on the next line after a `sdk.client.write.*`.
- **Every action gets retry, then recovery.** Retry a failed click a few times (dismiss a blocking interface with
  `actions.dismissBlockingUI` between tries), then do something else (bank, leave, skip that drop for a while) or stop with a
  message saying what is missing. A task that can fail for ever stops every task below it.
- **Never wait for idle in a fight.** `actions.interactLoc` and other settle-waiting actions do not return while something attacks;
  use `write.interactLoc` and wait for arrival or the varbit.
- **Short legs.** Walk with a `timeoutTicks` of about 20 and loop, so eating, praying and leaving get a turn between legs.
- **Wait at least a tick per loop.** A task that clicks and returns at once must `waitForTicks(1)`; the SDK yields after 30
  checkpoints in one tick so the server is safe, but the script is still spinning.
- **Bank in one pass.** Open once, deposit, withdraw all, `actions.equipItem` while open (bank-side Wear, `write.bankWear`), close once.
- **Teleports are clicks with checks.** `write.useItemSubOption` (Rub), then wait for the landing tile; respect
  `queries.wildernessLevel` (20 or below for jewellery); no runes, no spell.
- **Test the start a player would have.** Start the bot where a player would be (in the Wilderness, without gear on, gear in the
  bank) with only what the plan's setup gives; never `sdk.admin.setup`, teleports or godmode on a real player's account to skip a
  step.
- **Watch it, do not take it over.** Panel, Bots, Running, Watch is read-only: the bot keeps playing. Look inside with
  `interject`; patch with `execute_code` only when you mean to replace the run.
- **Do not build while watching.** `yarn build` / `yarn test:player-sdk` write under `server/` and nodemon restarts the server.

Full list and the error table: [bot-scripts.md, the checklist](../../../server/docs/agents/bot-scripts.md#creating-a-new-bot-the-checklist)
and ["When a bot script goes wrong"](../../../server/docs/agents/bot-scripts.md#when-a-bot-script-goes-wrong).

## Pitfalls

- `execute_code` on a bot replaces its running script (and holds it until your code ends); look with `interject`,
  `list_bots`/`observe` or `execution_status`, never another `execute_code`. A script's log lines disappear when it ends: read `execution_status` before then.
- `execute_code` and `bot_plan op run` have `sdk.admin.*` on any player (a sandboxed run does not):
  `sdk.admin.setup(sdk.admin.self(), { skills: { fishing: 40 } })` changes the account as
  a `bot_plan op run` setup does.
- Searches of nearby objects/NPCs are per plane: a bot upstairs sees nothing on the ground floor.
- Loc options are not per player: an object you already used still shows its option, so a script
  must remember what it did.
- Bank withdraw/deposit X: the click comes first, then the amount (the SDK does this).
- Number params are whole numbers only. Toll gates and dig lairs make `walkTo` fail: set the route
  up, or use another entry.
- Random behaviour makes tests flaky: assert sets of acceptable outcomes.
- Reading state right after a click: it has not happened yet (the click is acted on at the turn). Use the action's result or wait a tick.
- A `::` line typed with `sdk.client.write.say` runs as a command with the account's rights, as a client's does; a model's text can never start with `:` (refused at the tools boundary).
- `sdk.llm` is `undefined` in `execute_code` and a draft: that is by design, not a missing grant.

## Before you push

```bash
node --test tests/bot-scripts-sdk-only.test.cjs tests/player-sdk-api.test.cjs tests/player-sdk-scripts.test.cjs
```

and say in the PR which MCP calls you ran and what you saw.

## Do not reach for the briefing

**The briefing is the last resort, not a convenience.** A new script declares no `briefing` unless it needs a fact no client could ever see (today only the plan's bot roster, the owner's whereabouts and a minigame instance). Before adding a field ask *"could the script read this from `sdk`, or remember it from what it saw (chat, shouts, hitsplats, nearby locs)?"*; if yes, do that instead. Scripts that once had briefing fields now read the game as a player does. A field is added only with a registered reason (`FIELDS`), and a reviewer should reject one that is a convenience.


## The flow, step by step

1. `execute_code { player, code, params }` on a test player (body gets `sdk, log, params, state`; `sdk.client.read`, `sdk.client.queries`, `sdk.client.write`, `sdk.client.actions`); check `status`, `result`, `logs`, and each action's `success`.
2. Watch it in the client: it must act as a player would.
3. `define_script { id, name, params, code }` as a draft; `list_scripts` shows `draft: true`.
4. `bot_plan { op: "run", plan: { id, rows: [{ script, count, location, setup }] } }`; `observe { player }` per bot; `bot_plan { op: "stop_all" }`.
5. Write the script as a file in `plugins/bots/bot-scripts`, its `<script>_solo` plan in `plugins/bots/plans/solo`, and `bot_plan { op: "save", run, id }` for a multi-bot plan.
6. `yarn test:player-sdk` from `server/` (it builds, then runs `player-sdk-api.cjs --check`, the audit, the coverage report and the player SDK, bot, plan and PvP tests, four files at a time; every step exits nonzero on a failure).

Full version with a worked chop-and-drop script and the namespace rules: `server/docs/agents/bot-scripts.md` ("Building a bot with the agent MCP: the flow") and `server/docs/player-sdk.md` ("The namespaces: what is and is not allowed").

- **No gameplay logic in the host or a script:** give items, regear or restock through the plan (`bot_plan` `setup`, a trigger, `onDeath`, `onKill`), never from the script or the bots host; `tests/bot-host-allowlist.test.cjs` fails otherwise.
