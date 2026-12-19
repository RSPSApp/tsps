---
name: tsps-bot-scripts
description: Start here for any TSPS bot work - writing, porting, testing or deploying a bot script or plan, from a wiki guide, an RSProx log or a description, including bots that think with a model (sdk.llm). Routes to the right guide and skill and lists every resource.
---

# TSPS bot scripts: start here

One page that says which path to take and where everything is. It holds no rules of its own: the rules are in
[AGENTS.md](../../../AGENTS.md) ("Bots act as players do") and the guide
[server/docs/agents/bot-scripts.md](../../../server/docs/agents/bot-scripts.md). Read both before writing a script.

## The model in four lines

- A **script** (`plugins/bots/bot-scripts/<Name>Script.plugin.js`) is one player's brain. It gets `sdk` and nothing
  else: `sdk.client.read` / `sdk.client.queries` (what a client sees or works out), `sdk.client.write` (one client click each),
  `sdk.client.actions` (composed clicks and waits), and `sdk.llm` only when a plan granted the bot a model. Static facts are `sdk.data.cache|db` (a plan gets `sdk.plan` + `sdk.data`). There are no top-level `sdk.read|queries|write|actions`; a new static fact is never a new `sdk.client` method (`tests/player-sdk-client-purity.test.cjs`).
- A **plan** (JSON in `plugins/bots/plans/`) says who plays what, where, how many, with what setup and when. Every
  script ships a solo plan `plans/solo/<script>_solo.json` with a `category`.
- **`sdk.plan`** runs plans and **`sdk.admin`** sets players up; both are the agent MCP's and throw for a script.
- A fact no client could see is a plan parameter or briefing field, never an `sdk` read.
- **Model a new script on `gather` / `walk_to` / `roam`, never on the PvP engine.** A new script requires nothing from `plugins/player-sdk/`, passes its own `sdk` to its helpers, and never uses `read.client(handle)`, `turnView`, `handleOf`, `currentTurnServer` or `setMovementRules` (legacy in `bot-scripts/pvp/`, ratcheted by `tests/bot-scripts-legacy-side-doors.test.cjs`). [What not to copy, and what to do instead](../../../server/docs/agents/bot-scripts.md#building-a-new-script-the-shape-and-what-not-to-copy).

## Pick your path

| You have | Do this |
| --- | --- |
| A wiki guide or a description of the task | [From a wiki guide](#from-a-wiki-guide-or-a-description) below, then the checklist |
| An RSProx log or recording of a real client doing it | [tsps-bot-script-from-rsprox](../tsps-bot-script-from-rsprox/SKILL.md) |
| A script to try, run, tune, deploy or stop | [tsps-bot-scripts-mcp](../tsps-bot-scripts-mcp/SKILL.md) (the agent MCP loop, draft scripts, `bot_plan`) |
| Several bots that cooperate, a crowd, a trigger, a mid-run change | [bot-deployment.md](../../../server/docs/agents/bot-deployment.md) (plans, rows, variables, triggers, live params) |
| A bot that talks or decides with a model | [bot-deployment.md, "Giving a bot an LLM brain"](../../../server/docs/agents/bot-deployment.md#giving-a-bot-an-llm-brain-sdkllm-and-sdkplanbrain); `llm_chat` is the example script |
| A call the SDK does not have | [bot-scripts.md, "When to extend the SDK"](../../../server/docs/agents/bot-scripts.md#when-to-extend-the-sdk-and-which-part) and [player-sdk.md](../../../server/docs/player-sdk.md#how-to-extend-each-namespace) |

Whatever the path, finish with [the checklist](../../../server/docs/agents/bot-scripts.md#creating-a-new-bot-the-checklist)
and [Before you push](../../../server/docs/agents/bot-scripts.md#before-you-push).

## From a wiki guide or a description

0. **Check whether it is already data**: a gathering task (chop, mine, fish, pick) is usually a plan for the existing
   `gather` script with its parameters (target, option, whenFull), not a new script.
1. **Write down the player's loop** from the guide: where it is done, what is clicked (object or NPC name and option
   text), what it needs (levels, quests, items, tools), what ends a round (full inventory, no resource left, low
   hitpoints) and what the player does then (bank, drop, eat, move on).
2. **Check it against the game, not the guide**: the option text and names in the cache (`cache_search` /
   `describe_object` over the agent MCP), what the server does when clicked (the content plugin; for example
   `plugins/objects/data/pickables.json` for flax), and the client's own messages. A guide can be out of date; a
   public RSProx recording of the same task settles timing and messages (see the RSProx skill).
3. **Map each step to a call** in [API.md](../../../server/plugins/player-sdk/API.md): use the exact names there
   (a name that is not listed throws `... is not a function` at run time). Prefer a composed `sdk.client.actions` call
   (`gather`, `interactLoc`, `talkTo`, `openBank`, `walkTo`) to a chain of clicks.
4. **Requirements are the plan's**: levels, items and the start tile go in the solo plan's row `setup` or a
   `default-<script>` plan; the script checks what it carries and fails or waits.
5. **Try it as a draft** (`define_script`, then `bot_plan op run` with an inline plan), watch the logs with
   `list_bots`, then promote it to a file with its solo plan (the MCP skill has the loop).

## Resources

| What | Where |
| --- | --- |
| Every SDK call, grouped, with who may call it and why it is there | `server/plugins/player-sdk/API.md` (generated: `node scripts/player-sdk-api.cjs`) |
| What a model may call (`<group>_<method>`) | `server/plugins/player-sdk/llm-tools.json` (generated with API.md) |
| Which reads are client reads, and where each comes from | `CLIENT_READS`, `READ_SOURCES` in `server/plugins/player-sdk/Reads.PlayerSdk.js` |
| Why each method exists | `server/plugins/player-sdk/Reasons.PlayerSdk.js` |
| Every way to train a skill (level, XP, tools, inputs, outputs, what to click; Prayer's burying, altar offerings and Ectofuntus too) | `sdk.data.server.skillMethods({ skill, level })`, exported from the skill plugins by `scripts/player-sdk-data.cjs` |
| The SDK's design, namespaces and what is left | `server/docs/player-sdk.md` |
| Writing scripts, the boundary, the checklist | `server/docs/agents/bot-scripts.md` |
| Plans, triggers, `sdk.plan`, LLM brains | `server/docs/agents/bot-deployment.md` |
| Running and testing with the agent MCP | `server/docs/agents/testing.md`, `scripts/agents/mcp <tool> '<json>'` |
| Briefing fields (facts no client could see) | `FIELDS` in `server/plugins/bots/Briefing.Bots.js` |
| Existing scripts to copy from | `server/plugins/bots/bot-scripts/`: `GatherScript` (any gathering skill, by parameters: most skilling bots are a `gather` plan, not new code), `WalkToScript`, `RoamScript`, `LlmChatScript`, `minigames/`, `pvp/` |
| Shipped plans | `server/plugins/bots/plans/` (solo plans in `solo/`) |
| Quoting an RSProx capture in a PR | `scripts/rsprox-excerpt.mjs` (never commit a raw log) |
| Where the SDK work stands | `server/docs/player-sdk-handoff.md` |

## Lessons from real runs

When something goes wrong, the symptom table is [bot-scripts.md, "When a bot script goes wrong"](../../../server/docs/agents/bot-scripts.md#when-a-bot-script-goes-wrong)
(error text, usual cause, what to check); known gaps are under "Open" in the [handoff](../../../server/docs/player-sdk-handoff.md).


- Look a name up in API.md before using it; the error for a wrong one only shows when the bot runs.
- `sdk.data.cache.objectSites({ name })` lists sites in map order, across the whole world; pass `near: { x, y, z }`
  (and `radius`) for the nearest first.
- A draft script lives in memory: a server restart (nodemon restarts on any saved `.js`, `.ts` or `.json`) drops it
  and every bot running it. Redefine it after a restart.
- A bot spawned by `bot_plan op run` is not online at once; wait a few seconds, or read `list_bots`, before an
  `execute_code` on it.
- A client login needs a password of at least 8 characters (`?username=X&password=Y` on the client URL).
- Before pushing: `yarn test:player-sdk` from `server/` (it builds, then runs `player-sdk-api.cjs --check`, the audit, the coverage report and the player SDK, bot, plan and PvP tests, four files at a time; every step exits nonzero on a failure). Do not run the whole test suite with many workers while a server runs in the same
  worktree: use `--test-concurrency=4` and stop the server first.
- `sdk.llm` is absent in drafts and `execute_code` by design; try a model-using script as a saved file.

- **No gameplay logic in the host or a script:** a script does client actions only; when something happens (items mid-run, after a death or a kill, who goes where) is the plan's (`setup`, a trigger, `onDeath`, `onKill`); the host only carries it out. `tests/bot-host-allowlist.test.cjs` fails otherwise.
