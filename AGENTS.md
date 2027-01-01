# AGENTS.md

Server rules and plugin conventions are in [server/AGENTS.md](server/AGENTS.md).

## Reuse and plugin boundaries

- Optional custom gameplay and enhancements ship through the Hub by default.
- Find and extend the existing system first. Use server hooks, server-defined interfaces and the RuneLite plugin lifecycle. Keep content rules and visuals in their owning plugins.
- Expose narrow operations through `api.core` or events. Never expose whole plugin modules or import core internals from plugins.
- Use namespaced aliases for plugin resources and stable keys in saves. Reject conflicts before registration. Validate incoming data and test two plugins together, one disabled and a world switch.

## Content progress

Before selecting missing content, read [docs/progress/README.md](docs/progress/README.md)
and the relevant item in [docs/progress/osrs-progress.json](docs/progress/osrs-progress.json).
Reconcile recorded gaps with current source and merged PRs. Include the affected task
statuses, delivered behavior, public evidence and remaining scope in the content PR;
follow that guide rather than waiting for the external progress page to update.
When the PR follows a recording, list it as [evidence in the note](docs/progress/README.md#evidence-in-a-note),
not only in its text. Run `node scripts/check-content-progress.mjs` after editing the inventory.

## Generated data

Manual modifications to `npc-dialogues.json` or **any generated JSON dumped from
[RSPSApp/osrsreboxed-db](https://github.com/RSPSApp/osrsreboxed-db) are strictly forbidden,
including conflict resolutions, one-off repairs and post-dump patches. Fix the source,
parser or export logic in `../osrsreboxed-db`, then regenerate and import its output.
Preserve the fix in the dumper with a regression check; repeat generation from the same
inputs must produce identical content. Resolve generated-file conflicts by regeneration,
and report any remaining difference. Generated files change only through this process.
Inspect the original source and fix parser/runtime bugs at their cause; moving a
repaired output subtree into a dumper override does not satisfy this rule.

## Worktrees

Several agents work at once, each in its own worktree with its own ports. They are in the
worktree's root `.env`, written by `scripts/wt` ([docs/worktrees.md](docs/worktrees.md)). Start
with `yarn start` and never override them; the defaults (3000, 43594, 49700) belong to the main
checkout.

- **Your ports:** `scripts/wt ls` lists every worktree with its branch, client URL, game port
  and agent MCP port. A worktree without a slot gets one with `scripts/wt slot`.
- **Checking your work:** use the agent MCP on your own port
  ([server/docs/agents/testing.md](server/docs/agents/testing.md)). Never connect to another
  worktree's server, or stop it.
- **When it's ready for the user:** end with `Ready to test: http://localhost:<PORT> (<branch>)`
  and what to look at.
- **New worktrees:** `scripts/wt new <branch>`, not plain `git worktree add`; it writes the
  ports and copies `node_modules`.

## Working through issues

For an individual contribution, follow [CONTRIBUTING.md](CONTRIBUTING.md) before branching and
again before submission: check for overlapping work, group related changes and small fixes of
the same kind, and correct the PR you already have instead of opening another. Write the PR body from the
[template](.github/pull_request_template.md), including through a CLI.

To fix GitHub issues unattended (claim, fix, verify in game, PR, next), follow
[the repo-owned bugfix skill](.agents/skills/tsps-bugfix-loop/SKILL.md).
Its helpers are in `scripts/agents/`; [docs/bug-loop.md](docs/bug-loop.md) is the docs entry point.

## Bots act as players do (THE design principle; read before touching a bot script)

**`sdk` is exactly what a client could see and do, and nothing else.** (One named exception: `sdk.llm`, a model the plan grants to a saved script, which acts only through that bot's client groups; see below.) A bot script sees what a client shows and does
what a client clicks, so a bot test tells you whether *a player* can do the thing. Anything outside that makes the test
lie: a script that can reset its own combat state, push itself a route, read a fact no player could know or give itself
items will use it, because it is easier than playing.

**Everything a player could not do is the plan's, through `sdk.plan`** (the orchestrator, which a script never gets):

| Need | Who does it | How |
| --- | --- | --- |
| Items, levels, tools, a boat, a PvP kit at login | the plan | a row's `setup`, or the script's default plan `plans/default/default-<script>.json` |
| Items or levels *during* a run | the plan | `sdk.plan.setup` / a plan **trigger** firing mid-run |
| Several bots working together, who goes where and when | the plan | rows, variables, triggers (`sdk.plan`) |
| Information a player could not know (where the other bot is, what the leader decided) | the plan | handed in as a parameter, or sent to the bots **through game channels** (chat, clan chat, a trade), which they read as a player reads them |
| Teleport, equip, re-gear, walk, fight | the script | client actions: cast the spell, click Wield, the presets interface, a walk click, an attack click |

Rules that follow, all enforced by tests:

- **There are no server hacks left in any script, and they cannot come back.** Every own-player action that is not a
  client click (`resetCombat`, `setFollowing`, `queueRoute`, `holdMovement`, `approachObject`, ...) **throws for a script**
  (`HACKS` in `Queries.PlayerSdk.js`; the agent MCP and the bot host are not scripts). Walk, follow, attack and stand still
  are client clicks (`sdk.client.write.walk`, the Follow and Attack options of `interactPlayer`, a walk click onto its own tile).
  `tests/bot-scripts-no-server-hacks.test.cjs` also fails on any call in a script file (its fixture is `{}`).
- **There is no `sdk.server`.** A script is given `sdk` and nothing else; the reads it needs are `sdk.client.read.*` and `sdk.client.queries.*` (where things are on the map `sdk.data.cache.objectSites(query)`, `sdk.data.server.salvageSites()`, `sdk.client.read.location(h)`, `sdk.client.read.inventory(h)`, `sdk.client.read.hitpoints(h)`, `sdk.client.queries.canAttack(h)`, ...), and the SDK has only
  what a client could see or work out, plus the client's actions. `sdk.plan` throws for a script; `sdk.admin` (setup,
  spawning, acting on any player) belongs to the agent MCP's code alone and throws for a script. Which names are
  client reads is `CLIENT_READS` in `server/plugins/player-sdk/runtime/Reads.PlayerSdk.js`; **add a new read to `sdk`
  only if a player could see it** (a test classifies every method). `tests/player-sdk-surface.test.cjs` fails when a
  script names `sdk.plan`, `sdk.admin`, `sdk.server` or an own-player hack, and when a ClientQueries method is not classified.
- **Facts no client could know** (is that player a bot, which instance, where a wreck rose, a contract's work list) are
  `PLAN_READS`: **not on `sdk`, and no script can read them. There are no hidden reads and no debt.** Only the plan's side (the bots
  host, `plugins/bots/Briefing.Bots.js`) reads them, to write the script's **briefing** parameter. **Order of choice (prefer the earliest):
  (1) a client read from `sdk`; (2) a script-side memory built from client reads** (what the `pvp_fighter` keeps in its own state: hitsplats, who
  targets whom, health bars, overhead prayers, worn gear, chat; a script knows only the fights it saw, as a player does); **(3) a plan
  parameter or briefing field, only for what no client could ever see, each field registered with a one-line reason in `FIELDS` (`Briefing.Bots.js`; a test fails without one), and tuning values are plain parameters, not fields; (4) a game channel (chat, trade).** Never add a server read to
  `sdk`. A player is on screen or unknown to the script: `playerNamed`/`online` do not look anyone up across the world, another player's
  private state throws or answers "no". **When a read is borderline, restrict it** (the test: *could a player get this by looking at
  the screen, or by asking another player?*; the grey cases and decisions are in bot-scripts.md and next to `CLIENT_READS`).
- **Who may call which namespace** (saved script, saved plan, `define_script` draft, agent MCP): [the access table in API.md](server/plugins/player-sdk/API.md#who-may-call-what); drafts follow the saved-file rules, `execute_code` is the route for admin. **What each namespace may and must never do** (read, queries, write, actions, plan, admin), the decision table and the open debt: [server/docs/player-sdk.md](server/docs/player-sdk.md#the-namespaces-what-is-and-is-not-allowed); a ratchet (`tests/player-sdk-debt.test.cjs`) holds the debt and it only goes down.
- **A bot that thinks with a model: the plan grants, the script asks.** `sdk.llm` is the one group of `sdk` that is not a client's: a server capability the plan grants (`sdk.plan.brain`, a plan row's `brain`), for saved scripts only, absent elsewhere (a script feature-detects it). **Two mirror-image hard limits, both tested:** the model acts only through that bot's own `read`/`queries`/`write`/`actions` (never `sdk.admin`, `sdk.plan`, `sdk.llm`, the server, or the script's own notebook, log or raw messages, whatever the plan's policy lists), within the plan's tools and limits, never types a `::` command (checked as the server reads chat, tags stripped), and fails closed; `sdk.plan.brain` is the plan's side only and never reaches the model's call, a client group or `sdk.admin` ([bot-deployment.md](server/docs/agents/bot-deployment.md#giving-a-bot-an-llm-brain-sdkllm-and-sdkplanbrain)). Every method is audited by `tests/player-sdk-audit.test.cjs`.
- **The namespace charter** ([server/docs/player-sdk.md](server/docs/player-sdk.md#the-namespace-charter)): scripts get `sdk.client` + `sdk.data` (+ `sdk.llm` when granted), plans get `sdk.plan` + `sdk.data`; static facts live in `sdk.data.cache` (the client cache), `sdk.data.db` (osrsreboxed-db) or, as a last resort, `sdk.data.server` (exported JSON, a ceiling that only goes down); nothing under `sdk.data` requires a content plugin at runtime. There are **no top-level aliases** (`sdk.read`, `sdk.queries`, `sdk.write` and `sdk.actions` do not exist; a script that names one gets an error with the new path). `sdk.client` is what a client sees and does: `read` is server-sent state and the script's own notes, `queries` are derived only from `client.read` and constants, `write` is one client message each, `actions` compose the other three plus waits; a map or cache fact is `sdk.data` (`tests/player-sdk-client-purity.test.cjs` counts the direct cache and map accessors per method, ceilings only down).
- **Extending any namespace** (read, queries, write, actions, admin, plan): every method needs a recorded reason in `server/plugins/player-sdk/runtime/Reasons.PlayerSdk.js` (a method without one fails the build); the four questions per namespace are in [How to extend each namespace](server/docs/player-sdk.md#how-to-extend-each-namespace).
- **The agent MCP's plan tool is one tool, `bot_plan`**: `op: "run"` (a saved plan, an inline plan or one script; `location`, `variables`, `trigger`, `ask`, `players`, `setup`), `op: "save"` (refuses drafts), `stop`, `get`, `update`, ... There is no separate `run_plan` or `save_plan`. `execute_code` and `bot_plan` run may use `sdk.admin` and `sdk.plan` (to prototype orchestration, a new trigger say; extend `sdk.plan` as in [bot-deployment.md](server/docs/agents/bot-deployment.md#extending-sdkplan-adding-a-trigger-or-an-orchestration-function)); a saved script, a saved plan, a `define_script` draft and a sandboxed run never do (`tests/bot-scripts-no-admin.test.cjs`).
- **Every `sdk.client` method lives in one of four groups** (generated into `server/plugins/player-sdk/API.md`, a test fails on an unclassified one): **`sdk.client.read.*`** (raw: the packets the server sent, the cache and map, the script's own notes, each with its source), **`sdk.client.queries.*`** (derived reads: only reads and other queries), **`sdk.client.write.*`** (raw writes: one client message each) and **`sdk.client.actions.*`** (derived writes: writes, queries and waits composed, including `waitForTicks`). Dependencies point one way (`tests/player-sdk-groups.test.cjs`). The old flat names and the separate `actions` object are gone.
- **Where a read comes from: what the server sent the client, or what a client has locally (hard rule).** Live state must be built on **the
  packets the server sends the client** (the `ClientView` mirror: inventory, chat, varbits, interfaces; a client can never see more than
  it was sent), and static world knowledge on **the cache and the map** (coordinates of things, names, collision, wiki-style lookups:
  `sdk.data.cache.objectSites`, `sdk.data.server.npcClusters`, `sdk.data.server.salvageSites`, read from the server's own map so they are always current).
  `READ_SOURCES` in `Reads.PlayerSdk.js` classifies every client read as `packets`, `static`, `rule` or `own`; the old `server` category (live reads of the
  server's objects) is **empty and stays empty**: the test allows none (`tests/player-sdk-read-sources.test.cjs`). **The read side of `sdk` is extended only from
  the packets the server sends the client (add the packet to the `ClientView` mirror or the field to the client scene) or from the cache and the map; never
  from a server object.** A `rule` is not a loophole: its inputs are only other packet-built or static reads (or constants), never a server object. Today the own inventory, worn equipment, skills, run energy, special bar, prayers and retaliate setting are packet-built, and other players and NPCs are read from the **client scene** (`ClientScene.PlayerSdk.js`: only the entities in view, only the fields a client draws: tile, name, health bar, who it faces, head icons, death/teleport/freeze).
- **The write side is covered the same way.** Every message a client can send in play has a click in the SDK (`Messages.PlayerSdk.js` builder + `sdk.client.write.*`), or a named reason it has none; `tests/player-sdk-click-coverage.test.cjs` fails on a new `ClientMessage` type (`ClientProtocol.ts`) with neither. A new click sends exactly the message a client sends, nothing more (`sdk.send(message)` is the generic fallback).
- **The briefing is the last resort, not a convenience.** A new script declares no `briefing` unless it needs a fact no client could ever see (today only the plan's bot roster). Before adding a field ask *"could the script read this from `sdk`, or remember it from what it saw (chat, shouts, hitsplats, nearby locs)?"*; if yes, do that instead. Scripts that once had briefing fields now read the game as a player does. A field is added only with a registered reason (`FIELDS`), and a reviewer should reject one that is a convenience.
- **A plan talks to a running script**: `sdk.plan` changes a running script's arguments (`bot_plan params`, a row's
  `params` on a live edit with `applyToRuns`), and a script that declares `onParams`/`liveParams` takes them mid-run without restarting (any other restarts; `restart: true` forces it; `tests/live-params.test.cjs`); the plan also sends chat, clan chat and trades. That is
  how hidden information, a new target or a changed goal reaches a script without the script being able to ask the server.
- **Need insider knowledge? Extend `sdk.plan` and hand it to the script as an argument. Never put it in `sdk`.** The core
  `sdk` is *purely* what a client can see and do; it must stay that way. When a script needs a fact only the server has (which
  players are the plan's bots, which private instance a minigame runs in, another bot's decision), the **plan** (which
  may know anything) works it out and gives it to the script: as a **parameter** the script declares and reads from `ctx.params`
  (a plan can change it while the script runs: `onParams`/`liveParams`, so it can keep it current), or through a **game channel** the script reads as a
  player does (chat, clan chat, a trade). If the plan engine cannot compute or deliver what you need, extend `sdk.plan` with a
  general optional capability other plans could use (backward compatible, a test, docs), never a new `sdk` read and never a script
  reaching into the server. Recipe: [bot-scripts.md, "Insider knowledge"](server/docs/agents/bot-scripts.md#insider-knowledge-the-plan-knows-the-script-is-told).
- `sdk.admin.setup` throws for scripts: a script never changes its account. It checks what it carries and fails or waits.
- A script that wants something only a hack gives: **do not write the hack.** Move it to the plan (setup, a trigger, a
  parameter), or make the script play to get it. If neither is possible, the feature does not belong in a bot yet.

Details, the script-vs-plan table and the migration recipe:
[server/docs/agents/bot-scripts.md](server/docs/agents/bot-scripts.md#bots-act-as-players-do-no-server-hacks) and
[bot-deployment.md](server/docs/agents/bot-deployment.md).

- **Where does this logic go? Three layers, one job each.** **A script does client actions only** (what a client sees and clicks). **The plan decides when something happens** (a row's `setup`, a trigger, `onDeath`, `onKill`, a parameter: `sdk.plan`). **The host carries it out** through a short allowlist of primitives (log in, log out, apply a setup, restore a loadout; the rest are reads) and never acts on its own initiative (a **dumb operator**: how a bot is deployed, including whether it is already onboarded past the welcome screen and Death's tutorial (`onboarded` in a setup), is the plan's data; the table is in [bot-deployment.md](server/docs/agents/bot-deployment.md#the-host-allowlist-what-the-bots-host-may-do)): no combat, death, kill or item hook, no refill or restock, no new write to a player's inventory, equipment, hitpoints, tile or special bar. A bot that needs items mid-run gets them from the plan, never from the script or the host. Enforced by `tests/bot-host-allowlist.test.cjs` (events, primitives, a mutation ceiling that only goes down, no kill refill in the host, no server or core module in a script) and `tests/bot-scripts-sdk-only.test.cjs`; they make drift visible but cannot see logic put where they do not look, so review still matters. How to add a primitive: [bot-deployment.md, "The host allowlist"](server/docs/agents/bot-deployment.md#the-host-allowlist-what-the-bots-host-may-do).

## Bot scripts

Anything a player (a bot or a real account) does on its own is a bot script, built on the
player SDK only, and it lives only in `plugins/bots`: content (minigames, quests, skills)
never gets bot brains, bot hooks, bot checks or bot spawning; bots play it as players do.
**One script = one player's brain**: a script reads anything but acts only on the player it runs on
(enforced: a script's own-player server throws on another player), so every script also works on your own
player; bots that cooperate share data and each acts on its own turn.
**Deployment lives only in plans and `sdk.plan`** (hard rule): who runs what, where and when is a
plan (its data and its trigger), carried out by `sdk.plan` (`server/plugins/player-sdk/plan/`); the
shipped plans and triggers are data in `server/plugins/bots/plans/`. No content plugin logs
bots in, runs a plan, asks a player about bots, sets players up for bots or decides when
bots should come, and **a script never gets `sdk.plan`** (it throws there). **Trigger logic lives in
the plan, never in the script**: *when* bots log in is a plan's trigger, run now or waiting; *what* a
player does is its script, which therefore runs the same on new bots, on a plan run now and on
existing players. **Every login is a plan's**: running one script makes an automatic plan. Tests
enforce all of it: [server/docs/agents/bot-deployment.md](server/docs/agents/bot-deployment.md).
**Plans are the unit, and naming keeps it so (hard rule)**: a thing that runs is a *plan*, never a "script" in the
UI, docs or messages. A plan of exactly one bot is a **solo plan** and is named `<script>_solo` (`woodcutting_solo`,
shown as "Woodcutting solo"); every script has one, and it is how you run one script on a new bot, on yourself or on
another player. **Only a solo plan has the `Run on` argument** (new bot, you, one player); a plan of several bots has
none and always logs new bots in (enforced in `sdk.plan`: `players` on a plan of more than one bot throws). **Only plans
have categories** (`category`: skilling, combat, quests, minigames, world, tools): a script file declares none, and the
lists in `::bots` and the panel group plans by it. A new script ships its `<script>_solo` plan, with its category, in
`plans/solo/` (one plan per file; tests check the shape and that no script declares a `group`).
**The boundary (hard rule; full version and the "make me a skilling bot" recipe in
[bot-scripts.md](server/docs/agents/bot-scripts.md#where-does-it-go-the-boundary-read-this-before-you-write-anything))**: a
*script* (JS, `plugins/bots/bot-scripts`) is what one player does, reactively; a *plan* is **JSON only**, one file per plan in
`plugins/bots/plans` (who plays what, how many, where, with what setup, when: rows, variables, a `trigger` that uses the built-in
`fill-areas` with its `args`); *`sdk.plan`* is the machinery that runs plans; `sdk.client.read/write/queries/actions.*` is what a script may call (and nothing else).
No `.js` beside a plan, no plan logic in a script, no bot-playing logic in a trigger. Most new bots are data or parameters of an
existing script, not new code. **Extend the SDK only when nothing existing can be composed to do it, once, in the one right part, by
extending an existing call before adding a near copy, and always backward compatible** (every existing script, plan and saved plan keeps
working), with a test and a regenerated `API.md`. When the plan engine cannot say what you need (follow a named player, a second wave after
half the first is gone), extend `sdk.plan` with a general optional argument other plans could use, never a script, never code beside the plan.
**Where a call belongs**: `sdk.*` is what a client sees and clicks (there is no `sdk.server`), `sdk.plan` is everything
about who plays what, where and when (bot orchestration, setup mid-run, params and chat to running scripts), `sdk.admin` is the
agent MCP's; never plan logic in `sdk`, and scripts stay reactive
([the table](server/docs/agents/bot-scripts.md#when-to-extend-the-sdk-and-which-part)).
**No bot state in separate files (hard rule)**: a bot's account, levels and a player's
favourites are saved players and persisted player attributes (a plan row with `persistent: true`, a setup
`generate`), never a JSON file of their own; the only bot files are the plans (`plans.json`, `bot-plans.json`),
enforced by `tests/bot-scripts-sdk-only.test.cjs`. Who logs in is the plan's, never a script's.
**A new script is built like `Gather.script.js` (hard rule)**: it requires nothing from `plugins/player-sdk/`, takes
`sdk` from its context and passes it to its helpers, and keeps no module state. `pvp_fighter` (`bot-scripts/pvp-fighter/`) is the worked example of a large script built this way: one script is one player's brain, it knows only what a client knows, and kits, hotspots, re-gear and the roster are the plan's (`sdk.plan`: `rollKit`, `onDeath`, `onKill`). The host has no PvP code. Tests: `tests/bot-scripts-legacy-side-doors.test.cjs` (no side door, all lists empty), `tests/bot-scripts-sdk-calls.test.cjs` (every `sdk` call in a script exists in `API.md`), `tests/bot-host-allowlist.test.cjs`. The SDK's files are laid out by what they are (`tests/player-sdk-layout.test.cjs`): `client/{read,queries,write,actions}/` hold the four groups, one file per topic (the folder is the group), with `client/mirror/` (what the client was sent), `client/navigation/`, `admin/`, `data/`, `llm/`, `runtime/` (the cores and the script runner), `core/` (the one door to the game's core) and `plan/`; a method has one home, and requires point one way (read, queries, actions; write, actions; no client file requires `admin/`, `plan/` or `llm/`). Where the code lives: the "Where the code lives" paragraph in [player-sdk.md](server/docs/player-sdk.md). Shape and checklist: [bot-scripts.md, "Building a new script"](server/docs/agents/bot-scripts.md#building-a-new-script-the-shape-and-what-not-to-copy).
**Creating a bot starts at the checklist** in [server/docs/agents/bot-scripts.md](server/docs/agents/bot-scripts.md#creating-a-new-bot-the-checklist):
try it over the agent MCP, write the script, add its `<script>_solo` plan (with a category), then a starting
account or a trigger only if it needs one. How to write, extend the SDK for, try and deploy them is in the same file.
Skills: start at [`tsps-bot-scripts`](.agents/skills/tsps-bot-scripts/SKILL.md) (which path to take, every resource), then
`tsps-bot-scripts-mcp` (create/test/deploy with the agent MCP) or `tsps-bot-script-from-rsprox` (build a script from an RSProx log).
