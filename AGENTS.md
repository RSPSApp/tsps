# AGENTS.md

Server rules and plugin conventions are in [server/AGENTS.md](server/AGENTS.md).

## Content progress

Before selecting missing content, read [docs/progress/README.md](docs/progress/README.md)
and the relevant item in [docs/progress/osrs-progress.json](docs/progress/osrs-progress.json).
Reconcile recorded gaps with current source and merged PRs. Include the affected task
statuses, delivered behavior, public evidence and remaining scope in the content PR;
follow that guide rather than waiting for the external progress page to update.
Run `node scripts/check-content-progress.mjs` after editing the inventory.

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

To fix GitHub issues unattended (claim, fix, verify in game, PR, next), follow
[the repo-owned bugfix skill](.agents/skills/tsps-bugfix-loop/SKILL.md).
Its helpers are in `scripts/agents/`; [docs/bug-loop.md](docs/bug-loop.md) is the docs entry point.

## Bots act as players do (the design principle; read before touching a bot script)

**A bot script plays exactly as a normal player does: it sees what a client sees and does what a client clicks. No server
hacks.** A script that can reset its own combat state, push itself a route, read a fact no player could know or give itself
items will use it, because it is easier than playing; the bot then stops testing the game. So:

- `sdk.*` is how a player sees and acts (reads of what the client shows, clicks, waits, whole actions made only of those).
  A script gets nothing else in the end state. `sdk.server` exists for the host and the agent MCP; for scripts it is a
  **legacy surface that only shrinks** (`tests/fixtures/script-server-hacks.json` lists the hack calls still left, per file;
  `tests/bot-scripts-no-server-hacks.test.cjs` fails on any new one and on any stale entry; the goal is `{}`).
- **Never add a server hack to a script, and never add one to `sdk.server` for scripts.** Need an item? It is the plan's
  setup or the script's default plan (`plans/default/default-<script>.json`), or the script plays to get it. Need to
  teleport? Cast the spell / read the tablet. Need to re-gear? The presets interface. A fact a player cannot know? It goes
  away, or the plan hands it in as a parameter. Bots coordinating? Chat, clan chat, trades, or plan data; no hidden channel.
- `sdk.server.setup` throws for scripts (account changes are the plan's). Details and the script-vs-plan table:
  [server/docs/agents/bot-scripts.md](server/docs/agents/bot-scripts.md#bots-act-as-players-do-no-server-hacks) and
  [bot-deployment.md](server/docs/agents/bot-deployment.md).

## Bot scripts

Anything a player (a bot or a real account) does on its own is a bot script, built on the
player SDK only, and it lives only in `plugins/bots`: content (minigames, quests, skills)
never gets bot brains, bot hooks, bot checks or bot spawning; bots play it as players do.
**One script = one player's brain**: a script reads anything but acts only on the player it runs on
(enforced: `sdk.server` actions on another player throw), so every script also works on your own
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
`fill-areas` with its `args`); *`sdk.plan`* is the machinery that runs plans; `sdk.*`/`actions.*`/`sdk.server` is what a script may call.
No `.js` beside a plan, no plan logic in a script, no bot-playing logic in a trigger. Most new bots are data or parameters of an
existing script, not new code. **Extend the SDK only when nothing existing can be composed to do it, once, in the one right part, by
extending an existing call before adding a near copy, and always backward compatible** (every existing script, plan and saved plan keeps
working), with a test and a regenerated `API.md`. When the plan engine cannot say what you need (follow a named player, a second wave after
half the first is gone), extend `sdk.plan` with a general optional argument other plans could use, never a script, never code beside the plan.
**Where a call belongs**: `sdk.*` is what a client sees and clicks, `sdk.server` is server facts and
actions on the script's own player, `sdk.plan` is everything about who plays what, where and when
(bot orchestration included); never plan logic in `sdk.server`, and scripts stay reactive
([the table](server/docs/agents/bot-scripts.md#when-to-extend-the-sdk-and-which-part)).
**No bot state in separate files (hard rule)**: a bot's account, levels, Living World life and a player's
favourites are saved players and persisted player attributes (a plan row with `persistent: true`, a setup
`generate`), never a JSON file of their own; the only bot files are the plans (`plans.json`, `bot-plans.json`),
enforced by `tests/bot-scripts-sdk-only.test.cjs`. Who logs in is the plan's, never a script's.
**Creating a bot starts at the checklist** in [server/docs/agents/bot-scripts.md](server/docs/agents/bot-scripts.md#creating-a-new-bot-the-checklist):
try it over the agent MCP, write the script, add its `<script>_solo` plan (with a category), then a starting
account or a trigger only if it needs one. How to write, extend the SDK for, try and deploy them is in the same file.
Skills: `tsps-bot-scripts-mcp` (create/test/deploy with the agent MCP) and
`tsps-bot-script-from-rsprox` (build a script from an RSProx log).
