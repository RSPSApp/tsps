# Writing a bot script

A bot script is the one way to make a player (a bot or a real account) do something on its own.
ScriptBots, the Living World, deployment plans, the `::sbots` window and the agent MCP all run
the same scripts. Design background: [docs/player-sdk.md](../player-sdk.md).

## Rules

1. **Only the SDK.** A script under `plugins/scriptbots/scripts` may require other scripts,
   `plugins/sdk` and node builtins, nothing else (`tests/bot-scripts-sdk-only.test.cjs`). It acts
   through `bot.*` (whole actions that check their result) and `sdk.*` (state and single clicks),
   the way a player could. It never reaches into core classes, other plugins or the server
   process, and it spawns, teleports or edits nothing the game would not let a player do.
2. **No separate server script, no spawn command.** Bots are started from `::sbots`, `::sbot`,
   a deployment plan or the MCP, never by a new command or hook of your own. Setup that a player
   cannot do (levels, items, a location) goes in the script's `setup`, which the framework applies.
3. **Missing capability goes into the SDK.** If a script needs something `bot`/`sdk` lacks,
   add it in `plugins/sdk` (a `bot` action that checks its result, or a read in `sdk`), then
   `node scripts/player-sdk-api.cjs` to regenerate [plugins/sdk/API.md](../../plugins/sdk/API.md),
   and use it from the script. Do not work around it with core access inside the script.
4. **Members content exports `members: true`**, like any plugin (AGENTS.md rule 6).
5. **Parameters, not copies.** A variant (another tree, another place) is a `params` entry with a
   default, not a second script. Parameters show up in `::sbots`, the panel and `list_bot_scripts`.
6. **A script says what it needs.** Items and levels belong in `setup`; the script then fails or
   idles visibly instead of looping silently.

## Shape

One file `plugins/scriptbots/scripts/<Name>.plugin.js`; see the example in
[docs/player-sdk.md](../player-sdk.md#a-script-is-a-plugin) for `defineBotScript`
(`tasks`, `run` or `tick`, `params`, `setup`, `capacity`, `on`). `register` only attaches
(`sdk:collect-scripts`). Copy a small existing one (`GatherScript.plugin.js`,
`MinigameScripts.plugin.js`) rather than starting empty.

## Try it with the agent MCP

Use your own worktree's agent MCP ([testing.md](testing.md)); never another worktree's.

1. Log in a test account and, if it needs gear or levels, set them with `execute_code`
   (that is what `setup` will do later).
2. `list_bot_scripts` shows your script, parameters and defaults, so you know it registered.
3. `run_script { player, script, args }` runs it on that player. Watch it with
   `execution_status`, the screenshot/vision tools, and stop it with `stop_execution`.
4. Iterate on the logic with `execute_code` (same context as `run`) before editing the file.
5. `run_script_on_players` runs it on several online players; `deploy_bots` logs in new bots
   with it; `bot_plan` saves and deploys a plan of rows (a row can use a plan variable, `$name`).

## Plans, variables and the Living World

A deployment plan is a saved list of rows `{ script, count, params, location }`, or
`{ script, players: [names] }` for players already online. `variables` let a plan expose
numbers, text, switches or choices (`$skillers`, `$where`) that you set in `::sbots` before
deploying. The Living World is a script (`living_world`, a director that picks each account's
next job) plus plans over it; it has no commands of its own.

## Before you push

```bash
node --test tests/bot-scripts-sdk-only.test.cjs tests/player-sdk-api.test.cjs tests/player-sdk-scripts.test.cjs
```

and say in the PR how you ran the script in game (MCP calls and what you saw).
