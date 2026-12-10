# Writing and running player scripts

A player script is the one way to make a player (a bot or a real account) do something on its own.
PlayerScripts, the Living World, deployment plans, the `::sbots` window and the agent MCP all run
the same scripts. Design background: [docs/player-sdk.md](../player-sdk.md).

## The one rule: a script uses the player SDK and nothing else

> **A script acts and reads only through `bot.*` and `sdk.*`, the way a player can.**
> No core classes, no other plugin, no `api.core`, no server process, no commands, no direct
> edits to the world. A script file may `require` only:
>
> - other scripts (`plugins/player-scripts/scripts/...`),
> - the SDK (`plugins/sdk/...`),
> - node builtins.
>
> `tests/player-scripts-sdk-only.test.cjs` fails the build otherwise.

| Need | Do this | Never this |
| --- | --- | --- |
| Walk, click, bank, fight, skill, trade | `bot.*` (checks its result) or `sdk.send*` | write to `player`/`Bot` objects, call core handlers |
| Read the world, inventory, skills, nearby NPCs | `sdk.*` reads | `require` core classes, read `api.core` |
| Server facts a player cannot see (bot-only) | `sdk.server.*` | reach into server state yourself |
| Items, levels, a start location a player could not make | the script's `setup` (the framework applies it) | spawn/teleport/give in the script |
| A capability that is missing | **add it to `plugins/sdk`**, regenerate `plugins/sdk/API.md` (`node scripts/player-sdk-api.cjs`), then use it | work around it with core access in the script |
| Start bots | `::sbots`, `::sbot`, a plan, or the MCP | a new command, hook or spawn of your own |

Also: no separate server script per player script, members content exports `members: true`
(AGENTS.md rule 6), variants are `params` with defaults rather than copies, and a script says what
it needs (in `setup`) instead of looping silently without it.

## Creating a script

A script is one file, `plugins/player-scripts/scripts/<Name>.plugin.js`, built with
`definePlayerScript` (`tasks`, `run` or `tick`, `params`, `setup`, `capacity`, `on`); the full field
list and an example are in [docs/player-sdk.md](../player-sdk.md#a-script-is-a-plugin).
`register` only attaches (`sdk:collect-scripts`). Copy a small existing one
(`GatherScript.plugin.js`, `MinigameScripts.plugin.js`) instead of starting empty.
Give it a `group` (`skilling`, `combat`, `quests`, `minigames`, `world`; no group lists it under
Tools): `::sbots` Scripts sorts by it, and the first params with their defaults become its
"Usually set" line, so put the ones people change first.

There is no MCP tool that writes a script file: a new or changed script is an edit to the repo,
and the server must be restarted (`yarn start`) to load it. Everything before that, you can do
over the MCP without a file:

1. Write the behaviour as an `execute_code` body. It is the same async body a `run` script has
   (`{ bot, sdk, state, signal, log, args }`).
2. Run and fix it on a test account until it works.
3. Paste it into a `definePlayerScript({ run })` (or split it into `tasks`), declare `params` and
   `setup`, restart, then confirm with `list_scripts`.

## Using the agent MCP

Use your own worktree's agent MCP ([testing.md](testing.md)); never another worktree's.

| I want to | Tool | Notes |
| --- | --- | --- |
| See which scripts exist | `list_scripts` (also `list_bot_scripts`) | id, parameters, types, defaults |
| Try code without a file | `execute_code { player, code, params }` | `interject` runs a step beside the running script |
| Run a script on one player | `run_script { player, script, params }` | replaces that player's running execution; `then: "hold"` stands still afterwards |
| Run a script on several online players | `run_script_on_players { players, script, params }` | bots get it as their script, others run it through the SDK |
| Deploy new bots | `deploy_bots { script, params, count, location, setup? }` | logs bots in running the script |
| Check a deploy first | `bot_plan { op: "preview", id, location?, variables? }` | the rows with variables filled in, bots per row and where, and what would stop it; starts nothing |
| Deploy a whole set | `bot_plan { op: "deploy", id, location?, variables? }` | `list_bot_plans` shows plans, rows and variables |
| Stop | `stop_execution { player }` (a run), `remove_bot { player }` (log a bot out), `bot_plan { op: "stop", id }` (the plan's bots, and scripts it ran on players) | |
| Watch | `execution_status { player }`, `list_bots { filter? }`, vision tools | status, last result, errors, log lines |
| Alter a running bot | `set_bot_params` (merges, restarts at once), `set_bot_routine` (another script), `set_bot_setup` (levels, items, place) | |
| Pause / resume | `hold_bot`, `release_bot` | release also ends a takeover |
| Create or change a plan | `bot_plan { op: "save", plan }` | rows `{ script, count, params?, location?, keep? }`, `{ script, count, near: "wilderness-players", perRegion }` or `{ script, players: [...] }`, 1-12 rows |
| Delete a plan | `bot_plan { op: "delete", id }` | |

A typical loop for a new script: `execute_code` until it works, add the file, restart,
`list_scripts`, `run_script` on a test account, `execution_status` plus a screenshot to
check it, then `deploy_bots` with `count` 1, and a plan once it should run many.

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

Set them in `::sbots` (Plans tab, which also lists what a deployment would log in, and where, as you change them) or pass `variables` to `bot_plan` deploy; a count of 0 skips
the row. The Living World is a script (`living_world`, a director that picks each account's next
job) plus plans over it; it has no commands of its own.

A row with `keep: true` holds its count while the plan is deployed: a bot that dies or logs out is
replaced at the row's location (a new bot logs in; it is not walked back from where it respawned).
A `near: "wilderness-players"` row is kept too but has no location: it keeps `perRegion` bots in
each 64x64 map square of the Wilderness a real player is in, `count` at most in all, and logs a bot
out once no player has been within a square of it for a minute. The built-in `wilderness-pvp` plan
is both: a kept row per PvP hotspot and the roamers around players.

## Before you push

```bash
node --test tests/player-scripts-sdk-only.test.cjs tests/player-sdk-api.test.cjs tests/player-sdk-scripts.test.cjs
```

and say in the PR how you ran the script in game (the MCP calls and what you saw).
