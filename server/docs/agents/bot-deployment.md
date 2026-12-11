# Bot deployment: where it lives, how to change it

Deployment is everything about *which players run which scripts, when and where*: logging bots in
and out, plans, triggers, asking a waiting player whether they want bots. It lives in one place:

```text
server/plugins/bot-scripts/deploy/
  Plans.BotScripts.js          plans: load, save, deploy now, arm/disarm, the keeper of kept rows
  Triggers.BotScripts.js       defineTrigger, the trigger registry, the per-tick run of armed plans
  Prompt.BotScripts.js         the host's question to a waiting player (the game's chatbox options)
  triggers/                    the triggers themselves (Minigames.Triggers.BotScripts.js)
  data/plans.json              the plans the server ships with
```

Around it, in `server/plugins/bot-scripts/`: `Host.BotScripts.js` logs bots in and out and runs
their scripts each tick, and `Control.BotScripts.js` is the one control surface (`bot-scripts:control`)
that `::bots`, `::bot`, the host panel and the agent MCP all go through.

## The hard rules

1. **No deployment logic outside `plugins/bot-scripts`.** A content plugin (a minigame, a quest, a
   skill) never logs bots in, deploys or arms a plan, prompts a player about bots, or decides when
   bots should come. A minigame is the same game with or without bots. Only the operator surfaces
   (the agent MCP in `plugins/agent`, the world-admin panel in `plugins/tools/worldadmin`) may
   pass a person's or an agent's request on to `bot-scripts:control`.
2. **Trigger logic lives in the plan, never in the script.** *When* bots come is a plan's trigger;
   *what* a player does is its script. So a script runs the same on a bot a trigger logged in, on a
   plan deployed now, and on an existing player (yours), who needs no trigger at all. A script has no
   `fill` or `trigger` field and never requires `Plans`, `Triggers`, `Host` or `Prompt`.
3. **One script = one player's brain.** Triggers and plans are world-level: they read the world and
   ask the host to log players in or out. They never drive a player; scripts do.

`tests/bot-scripts-sdk-only.test.cjs` (both rules, over every plugin and every script) and
`tests/minigame-bot-scripts.test.cjs` (the minigames know nothing of bots) enforce them.

## Why not in the player SDK?

The player SDK (`plugins/player-sdk`) is *one player's* view and hands: what its client sees, what
its client can click, and `sdk.server` acting on that player only. It works the same for a server
bot, a real account and an agent-driven test player. Deployment is the opposite: it creates and
removes players and reads the whole world to decide when. Putting it in the SDK would give every
script the power to spawn and control other players, which breaks rule 3, and would make the SDK
depend on the bot host. So: the SDK is the player layer, `plugins/bot-scripts/deploy` is the
operator layer, and a script only ever sees the first.

## The pieces

```text
 content plugin (Castle Wars)          plugins/bot-scripts
 knows nothing of bots       ───────>  deploy/triggers/  reads the world: a real player waits
                                         │               (and, when the plan asks first, said yes)
                                         ▼
                                       deploy/Plans      which scripts, how many, params, where
                                         │
                                         ▼
                                       Host              logs bots in / out, runs their scripts
                                         │
                                         ▼
                                       scripts/          one player's brain: plays through the
                                                         player SDK, like a client
```

- **A script** (`scripts/`) plays: `castle_wars` joins through the portal its `team` param names and
  plays its role. Its params are the choices a player makes (Castle Wars `team`, Pest Control
  `lander`, Last Man Standing `mode`).
- **A plan** is data: rows of `{ script, count | players, params?, location?, keep?, prefix?, setup? }`,
  optional `variables` (a row's count or a param may be `"$name"`), and optionally a `trigger`.
- **Deploy now** logs the rows in at once (`plan-deploy`), on new bots or, with `players`, on players
  already online (one per bot, in row order). **Stop** logs them out again.
- **Arm** (`plan-arm`, with variables and `ask`) means: nothing logs in until the plan's trigger fires.
  The trigger fills the rows (a row's count is how many players it fills that place to, real
  players included) while someone waits, and its bots leave once no one is left. **Disarm** stops it
  and logs its bots out. Nothing armed, nothing happens.
- **Ask first** (`trigger.ask`, or `ask` when arming): the waiting player gets the game's own chatbox
  options, "Fill the game up with bots? Yes / No", once per wait, never over another dialogue or
  interface. Yes fills; No leaves them alone; a player who leaves is asked again next time.

## Where plans are stored

| What | Where | Who changes it |
| --- | --- | --- |
| Shipped plans (Varrock oaks, Wilderness PvP, the five minigames) | `plugins/bot-scripts/deploy/data/plans.json` | developers, in a PR |
| Code-built plans (the Living World's, built from its roster) | `plugins/bot-scripts/living/Plans.LivingWorld.js`, registered with the `bot-scripts:plan` event | developers, in a PR |
| Saved and edited plans, deleted defaults, and how each plan is armed | `data/saves/bot-plans.json` (the world's save data, beside the other saves) | admins and agents at runtime: `::bots`, the panel, `bot_plan` |

The three are merged by id, later winning: shipped, then code-built, then saved. Editing a shipped
plan at runtime saves an edited copy (`source: "edited"`) and keeps how it was armed; deleting it
hides it. The `BotScripts:population` world config names plans to deploy at startup.

## Changing things

**Adjust a plan at runtime** (no code): `::bots` (Plans tab: variables, *Trigger* arm/disarm, *Ask
first*, deploy on new bots, you or named players), the host panel (Plans: settings, *Arm with these
settings*, *Edit* for rows, variables and trigger), `::bot plan deploy|arm|disarm|stop|delete <id>`,
or the agent MCP's `bot_plan`:

| op | does |
| --- | --- |
| `get` | one plan: rows, variables, trigger, deployed and armed state |
| `save` | add or replace a plan |
| `update` | change part of one: name, description, rows, variables (merged, null removes), trigger (null removes); arming is kept |
| `delete` | delete (a shipped plan is hidden) |
| `preview` | what a deploy would log in, where, and what would stop it; with `players` on named players |
| `deploy` / `stop` | deploy now (new bots, or `players`), log its bots out |
| `arm` / `disarm` | arm with `variables` and `ask`, or disarm |
| `triggers` | the triggers a plan can name |

**Change a shipped plan**: edit `deploy/data/plans.json`. `tests/bot-scripts-plans.test.cjs` checks
every shipped plan is valid and names real scripts, params and triggers.

**Add a trigger**: write it with `defineTrigger` in `deploy/triggers/` (one file per area of content,
like `Minigames.Triggers.BotScripts.js`), add it to `loadBuiltIns` in `deploy/Triggers.BotScripts.js`,
and name it in a plan (`trigger: { id, ask? }`). A trigger gets only `t`:

| `t.` | |
| --- | --- |
| `rows` | the plan's rows with its variables filled in (`index`, `script`, `count`, `params`, `location`) |
| `realPlayersIn(box, z)`, `playersIn(box, z)`, `inBox` | who stands where (box `[x0, y0, x1, y1]`) |
| `bots()` | the bots this plan's trigger logged in: `name`, `row`, `params`, `at`, `instanced`, `online` |
| `wants(players)` | whether those real players want bots: yes unless the plan asks first; then each is asked once a wait |
| `deploy({ row, params, at })` | log one bot in on a row (its script, params, prefix, setup), `params` over the row's |
| `remove(name)` | log one of its bots out |
| `config(key, fallback)` | a world config value (a minigame's own minimum players) |

It reads, decides and asks the host; it never acts as a player. Test it like
`tests/minigame-bot-scripts.test.cjs` does: a fake world, `Triggers.tick(deps)`, and what it deployed,
removed and asked.

**Add a plan for new content**: write the script first (it must run on your own player), then a plan
row for it, then a trigger only if bots should come on their own.

**Change how bots log in** (names, accounts, kits, where they appear): `Host.BotScripts.js` `deploy`
and a script's `setup` / `accounts`. **Restrict it per world**: `BotScripts:allowedActivities` (a
trigger's bots count as their script's `activity`, e.g. `castle-wars`).
