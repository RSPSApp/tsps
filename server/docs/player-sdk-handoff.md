# Player SDK: handoff (what is done, what is left, how to do it)

Written for an agent taking this over cold. Branch `feat/player-sdk` on the fork `JP-oss23/tsps` (upstream PR RSPSApp/tsps#7557; there is no GitHub access to RSPSApp from the cloud container, so "merge" means commit and push to `feat/player-sdk`). Repo root `/home/user/tsps`, server in `/home/user/tsps/server`. Read `AGENTS.md` (the design principle) and `server/docs/player-sdk.md` first.

## Rules of the house (do not break)

* `sdk` is exactly what a client sees and does. Order of choice for any new fact: (1) a client read from `sdk`; (2) script-side memory; (3) a briefing field or plan parameter; (4) a game channel. The `server` category in `READ_SOURCES` stays empty. Never add a server read to `sdk`.
* Four client groups: `sdk.read`, `sdk.queries`, `sdk.write`, `sdk.actions`. `sdk.admin` and `sdk.plan` are agent-MCP-only (`allowAnyPlayer === "any"`); a saved script, plan, `define_script` draft or sandboxed run never gets them (`tests/bot-scripts-no-admin.test.cjs`).
* Never raise a ceiling in `tests/player-sdk-debt.test.cjs`. The test also fails when a ceiling is higher than today's count, so lower it when a site goes.
* Commit and push are authorised for this work. Commit author: `user.name "JP-oss23"`, `user.email "JP-oss23@users.noreply.github.com"`. End every commit message with these two trailer lines:
  `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01RuoSvEznC28gLkBZagbEVQ`.
  Push flow: `cd /home/user/tsps && git add -A && git commit -q -m "..." -m "trailers" && git pull -q --rebase && git push -q`. Never rewrite pushed history, never `git stash`, no PRs unless asked. No model identifiers in commits or code. The user's email is private.
* After any SDK method or doc-comment change run `cd server && node scripts/player-sdk-api.cjs` (regenerates `plugins/player-sdk/API.md`; `tests/player-sdk-api.test.cjs` fails otherwise). TypeScript changes need `npx tsc --build`; JS plugin edits only need a server restart. Every new method needs a reason in `plugins/player-sdk/Reasons.PlayerSdk.js` (`<namespace>.<name>`; a test fails without it).
* Re-record the admin fixture with `SURFACE_RECORD=1 node --test tests/player-sdk-surface.test.cjs`. Re-record PvP goldens (`PVP_GOLDEN_RECORD=1 node --test tests/pvp-golden.test.cjs`) only if behaviour really changed, and say so in the commit.
* Do not run `sleep N` in Bash; use `python3 -c "import time; time.sleep(N)"`. Foreground commands over 120 s are moved to the background.

## Running and testing

* Start the server: `cd /home/user/tsps/server && (AGENT_MCP=1 AGENT_MCP_PORT=49700 nohup node ../scripts/run-with-env.mjs - ./dist/Server.js > <log> 2>&1 &)`, wait about 100 s, `grep -a "agent-mcp" <log>`. Stop it with `pkill -f "dist/Server.js"` after `scripts/agents/mcp bot_plan '{"op":"stop_all"}'`. Do not run the broad test list while the server is up (port clashes).
* Agent MCP CLI: `/home/user/tsps/scripts/agents/mcp <tool> '<json>'`: `bot_plan {op:"run", script, count, location, params, setup, brain}`, `execute_code {player, code}` (has `sdk.admin` and `sdk.plan`), `list_players`, `hold_bot {player, hold}`, `server_perf {ticks}`, `observe`. Setup format: header comment of `plugins/accounts/setup/Setup.AccountSetup.js` (use `inventory:[["Logs",1]]`, not `items`). `sdk.admin.setup(handle, setup)` takes the handle first.
* Broad test command (takes a few minutes, run in the background, then grep `^# (pass|fail)` and `^not ok`):
  `cd server && node --test --test-concurrency=4 tests/player-sdk-*.test.cjs tests/bot-scripts-*.test.cjs tests/pvp-*.test.cjs tests/briefing.test.cjs tests/bank.test.cjs > out.txt 2>&1`
  The older wider list is in the previous session's scratchpad (`list.txt`) and is gone; the pattern above is the practical subset (last run: 387 pass, 1 fail = the known bank failure).
* **Known failures, none ours** (checked against merge-base `06102e437c`): `tests/bank.test.cjs` "price checking quantities" (upstream `87df6e9720`), Cook's Assistant milk test (upstream `754d792d68`), `tests/world-admin-rank-ui.test.cjs` (needs `jsdom`, not installed in the container). Anything else failing is yours to fix.

## Done and pushed (do not redo)

* Four-group namespace restructure, reasons registry (`Reasons.PlayerSdk.js`, 409+6 entries), "Why here" column in API.md, `sdk.admin` fallbacks (`#srv`), `sdk.plan` for `execute_code` only, `bot_plan` as the single plan tool (`op run|save|...`).
* Measured cost of a watched bot decoding its own frames (T3): 100 roaming bots in one spot, steady state over 60 ticks, 81 ms/tick average (max 140) against 43.6 ms with no taps, so about +38 ms, 6% of a 600 ms tick (player sync encoding 14 ms, building player views 13 ms, decoding in JS 9.5 ms). The window that includes the 100 logins averages 111-121 ms. Recorded in `docs/player-sdk.md` ("What is left").
* **Ground items from decoded frames** (commit `e19c160144`): `PlayerSession.addFrameTap/hasFrameTap/refreshGroundItemRegion`, `BotPlayerSession.sendClientPacket` hands frames to taps (queues none) and is sent ground items only while tapped, `ItemOnGroundManager.performPlayer` honours that, `World` flush loop includes tapped bots, `plugins/player-sdk/Frames.PlayerSdk.js` decodes `GROUND_ITEMS`/`GROUND_ITEMS_DELTA` into `state.ground` of the `ClientView` mirror, `WorldLists` reads that. `World.getItems()` is now in the debt ratchet's `entities` pattern at ceiling 0. Test: `tests/player-sdk-frames.test.cjs`. Verified live: drop and pick up logs.
* **Final audit** (commit `e10158925d`): `scripts/player-sdk-audit.cjs` + `tests/player-sdk-audit.test.cjs` (delete-one drills). 409 methods: 402 fit, 7 open (named blockers), 0 misfits.
* **`sdk.plan.llm`** (same commit): `plugins/player-sdk/plan/Llm.PlayerSdk.js` (`chat`, `choose`, `attach`, `detach`, `useProvider`, `usage`; provider interface, `testProvider` double, timeout, per-bot rate limit, token budget, allow-list, fail closed), a plan row option `brain` (validated in `Plans.PlayerSdk.js`, attached after spawn), `bot_plan` run argument `brain`, example plan `plugins/bots/plans/llm-chatter.json`, docs section "Giving a bot an LLM brain" in `docs/agents/bot-deployment.md`, tests `tests/player-sdk-llm.test.cjs`. Verified live over the agent MCP with a **test-double provider** (no real model was called): one bot answered another bot's chat line, one bot's `choose` ran an allow-listed `walkTo` and rejected `attack`.

## Status of the tasks (audit on the Budbomber worktree, December 2026)

* **T1 done.** `docs/agents/bot-deployment.md` says what a bot hears. Bot-to-bot public chat works with no flag (a bot's own decoded player sync gives it a local list); the earlier failure in tests was `PlayerPunishment.IPMuted` throwing on a player with no host address. Test: `tests/player-sdk-client-options.test.cjs`.
* **T2 not run** (needs a model credential). Unchanged from the text below the line, kept for whoever has one.
* **T3 done.** Every read is decoded from the frames a client is sent (locs, instance tiles, boats, players and NPCs, the own tile) or is static; the debt ratchet is at 0 and `OPEN` in `tests/player-sdk-audit.test.cjs` is empty. What remains read from the server is listed with its reason in `docs/player-sdk.md`, "What is left" (handles, the mapLayer instance, the NPC map, the agent MCP and plan branches, the transport), with the known gaps (undecoded `REGION_REPLACEMENT*`, `LOC_ANIM`, `LOC_MERGE`, `MOVEMENT_POSITION`, `SOUND`; content that sends raw frames past the sender's chat record).
* **Also fixed in the audit:** clicks are checked against what the client shows (an unshown loc option, hidden NPC/ground-item ops), multi-NPCs resolve from the client's varbits, gather picks the nearest tree by walk, not by straight line, `bot_plan` run of a saved plan no longer drops `setup`, a trade request reaches a bot as its `request` chat line, and a mirror that loses its place in the sync stream resyncs and logs once.
* **T4:** walk, gather, dialogue and the admin-vs-client read checked live over the agent MCP; scene tests cover a teleport, a death and a relogin. PvP goldens re-recorded after the first-frame fix (a bot tracked before it had a world slot was synced as index 0 and never saw anyone). The broad subset passes except the known bank test; the full suite is still to run.
* **Clicks wait for the turn** (`sendNow` removed): a script's click is acted on at its player's turn, as a client's is (`tests/player-sdk-click-timing.test.cjs`).
* **Routes on the client's map:** `ClientCollision.PlayerSdk.js` plans findPath, long routes and travel on the live clipping inside the client's scene and the cache map beyond it (`RegionManager.getMapClipping`).
* **1:1 player parity:** every bot exception in content and core is gone (run energy, overheal, NPC aggression, the Wilderness teleport limit and level, ammunition, "I can't reach that!", trade hooks and accept delay); `tests/bot-player-parity.test.cjs` holds them. A raw `send` carries only values a packet can.
* **T6 done:** a bot dies by the player route (DeathLoot and the dead death hooks removed; KillStreaks and LootKeys treat a bot as a player); `tests/bot-death-player-rules.test.cjs` compares 12 deaths with a player's.
* **T5 done (code, tests, docs):** the plan below. `sdk.llm` (saved scripts), `sdk.plan.brain` (grants only), the tools boundary (`LlmTools.PlayerSdk.js`, `llm-tools.json`), the `llm_chat` script and `llm_chat_solo` plan; `llm-chatter.json` removed. Beyond the plan: a model can never type a `::` command (the chat packet runs one with the account's rights), a row's `brain` also grants named players, and a plan's grants end when it stops or the bot logs out. The live check (Task 5's last step) is recorded below when run.
* **Chat sent as a raw frame** (channel, clan, private) is decoded into the mirror (`Frames.decodeChat`); hints, graphics and projectiles are still recorded at the sender.

## T5: `sdk.llm` for scripts, `sdk.plan.brain` for plans (done; the plan as it was carried out)

> For agentic workers: use superpowers:executing-plans. Steps are checkboxes. Spec: the user's "script-facing LLM (sdk.llm) and plan-side policy (sdk.plan.brain)" brief, summarised here; where this plan and the brief differ, this plan was agreed with the user.

**Goal:** a saved bot script thinks with a model that can use only that bot's four client groups; a plan only grants, meters and configures that.

**Architecture:** one model module (`plan/Llm.PlayerSdk.js`) is the only code that calls a provider and holds grants, limits and usage; a tools module builds the tool list and the dispatcher from one frozen four-group view; `sdk.llm` (scripts) composes the two; `sdk.plan.brain` (agent MCP) only edits grants and providers. The plan-driven `chat`/`choose`/`attach` loop is deleted.

### Global constraints

* `sdk` stays what a client sees and does; `sdk.llm` is the one non-client group: a granted server capability, for saved scripts only, absent elsewhere (a script feature-detects it). Amend `docs/player-sdk.md` and `AGENTS.md` with this sentence.
* The model reaches `read`, `queries`, `write`, `actions` of its own bot and nothing else: no `admin`, `plan`, `llm`, server, filesystem, environment, network, web or code tool.
* `sdk.plan.brain` never calls a client group or the model.
* Credentials come from the environment only (`ANTHROPIC_API_KEY`, or none so the proxy injects one; `TSPS_LLM_API_KEY` for the OpenAI-compatible provider), never from a plan, script, parameter, tool result or chat, and never into prompts or logs. No model identifier in code beyond the configurable default, none in commits.
* Defaults: timeout 8000 ms (max 30000), minimum interval 4000 ms, 10 calls a minute, token budget 20000 per bot, max tokens 200, reply at most 200 characters, `maxSteps` default 6, ceiling 12.
* Statuses: `ok`, `refused`, `rejected`, `max_steps`, `rate_limited`, `over_budget`, `timeout`, `error`.
* Never raise a debt ceiling. Regenerate `API.md` (`node scripts/player-sdk-api.cjs`). Commits as Budbomber; push only after the user's review.

### Decisions

* Grants are per bot (`username`).
* Tool names are `<group>_<method>` (`read_getChat`): the Messages API allows no dots. The dispatcher splits at the first `_` and the group must be one of the four.
* A tool's input is `{ args: [...] }`, the method's positional arguments; its description is the signature and the method's doc line from the generated `plugins/player-sdk/llm-tools.json` (`{ "<group>_<method>": { "signature", "description" } }`), which `scripts/player-sdk-api.cjs` writes and `tests/player-sdk-api.test.cjs` checks for drift, as for `API.md`.
* Default tool set: every `read` and `queries` method, `write.say`, and the `actions` in the `PlayerActions` sections "Getting about", "Combat and prayer", "Skilling" and the two "Waits" sections. Off unless the policy lists them: items, banks and shops, trading, the Grand Exchange, "Clicking things", every other `write`.
* Effective tools = default-or-policy set ∩ the script's `tools` argument. Names outside the four groups in either are dropped and reported in `result.ignored`.
* Providers: `anthropic` (Messages API, tool use) and `openai` (any OpenAI-compatible `/v1/chat/completions` with `tools`: the user's Qwen server, vLLM, llama.cpp, Ollama), chosen by `TSPS_LLM_PROVIDER` (`anthropic` default), with `TSPS_LLM_BASE_URL`, `TSPS_LLM_MODEL`, `TSPS_LLM_API_KEY` from the environment. The endpoint is never committed.
* Provider interface: `complete({ system, messages, tools, maxTokens, model, signal }) -> { text, toolCalls: [{ id, name, input }], tokens: { input, output } }`. `testProvider(handler)` keeps its shape; the handler may return `{ toolCalls }`.
* No script-visible `usage()`; `ask` and `choose` stay as one-shots (no tools).

### Review focus

1. A tool argument that is a huge string or deep object: truncated to `maxArgChars` (500) per argument and `maxArgs` (8) arguments, rejected beyond, counted as a step.
2. A tool that throws (walking into a wall, an NPC that left): its error becomes the tool result (`status: "error"`, message at most 200 characters) and the loop continues; it never escapes `run`.
3. A provider answer with both text and tool calls, or several tool calls at once: the calls run in order, one step each, up to `maxSteps`; the text is kept as the final text only when no call is pending.
4. The bot logging out mid-`run`: the next dispatch fails with "not online", `run` ends with `status: "error"`, no further model call.
5. A grant revoked mid-`run`: checked before every model call; `run` ends `refused`.

### Task 1: the model module

**Files:** modify `plugins/player-sdk/plan/Llm.PlayerSdk.js`; test `tests/player-sdk-llm.test.cjs` (rewrite).

**Produces:** `grant(username, policy)`, `revoke(username)`, `grantOf(username) -> policy | null`, `usage(username?)`, `useProvider(provider)`, `providerFromEnv()`, `anthropicProvider(opts)`, `openaiProvider({ baseUrl, model, apiKey })`, `testProvider(handler)`, `call(username, { system, messages, tools, model }) -> Promise<{ status, text, toolCalls, tokens }>` (enforces grant, rate, budget, timeout; records usage), `rulesSystem(persona)`, `normalizePolicy(value) -> policy` (also accepts the old row `brain` shapes: `"llm"`, `{ kind, persona, limits, actions, model }`), `DEFAULTS`, `clear()`.

- [ ] Write tests: `call` refuses without a grant (`refused`); rate limit, budget and timeout each return their status with the test provider; usage counts tokens and calls; `openaiProvider` maps a recorded `/chat/completions` tool-call response to `toolCalls` (fetch stubbed); `providerFromEnv` picks `openai` from `TSPS_LLM_PROVIDER=openai` and never puts the key in the request body or a log line.
- [ ] Run: `node --test tests/player-sdk-llm.test.cjs`: the new tests fail.
- [ ] Rewrite the module: delete `chat`, `choose`, `attach`, `detach`, the interval timer and `clientSdk`; keep `RULES` (untrusted text as JSON data under a fixed system text), limits, providers.
- [ ] Run the tests: pass. Commit.

### Task 2: the tools boundary

**Files:** create `plugins/player-sdk/LlmTools.PlayerSdk.js`; modify `scripts/player-sdk-api.cjs` (write `llm-tools.json`), `tests/player-sdk-api.test.cjs`; test `tests/player-sdk-llm-tools.test.cjs`.

**Consumes:** `Groups.groupsOf(sdk)`. **Produces:** `toolView(sdk) -> frozen { read, queries, write, actions }`, `DEFAULT_TOOLS(view) -> Set<name>`, `effectiveTools(view, policyTools?, scriptTools?) -> { names: Set, ignored: [] }`, `manifest(view, names) -> [{ name, description, input_schema }]`, `dispatch(view, names, name, input) -> Promise<{ status, result?, error? }>`.

- [ ] Write tests: `Object.keys(toolView(sdk))` equals the four names exactly; every manifest name is `<group>_<method>` of the four groups; `dispatch` rejects `admin_setup`, `plan_brain`, `llm_run`, `server_x`, `read___proto__`, `read_constructor`, an unknown name and a name outside `names`, and none runs (spy on the sdk); narrowing: a policy naming `admin_setup` is ignored and reported; default set excludes every trade, bank, drop and Grand Exchange action; drill: a view with an `admin` key added makes the boundary test fail (run it once by hand and record the failure in the commit message).
- [ ] Run: fail. Implement (own enumerable properties only, `Object.hasOwn`). Run: pass.
- [ ] Extend `scripts/player-sdk-api.cjs` to write `llm-tools.json`; run it; `tests/player-sdk-api.test.cjs` checks both files. Commit.

### Task 3: `sdk.llm` for saved scripts

**Files:** create `plugins/player-sdk/ScriptLlm.PlayerSdk.js`; modify `Script.PlayerSdk.js` (`scriptView` shows `llm` only when the run gave one), `ScriptRuntime.PlayerSdk.js` (a saved, non-draft script gets the facade); test `tests/player-sdk-llm-script.test.cjs` (scenario helper).

**Consumes:** Task 1 `call`, `grantOf`; Task 2 everything. **Produces:** `llmFor(username, sdk) -> frozen { run, ask, choose }`.

- [ ] Write tests: a saved script on a granted bot runs `sdk.llm.run` with a test provider that calls `read_getPlayer` then answers text (`status: "ok"`, two steps logged); an ungranted bot gets `refused`; a `define_script` draft, a sandboxed run and `execute_code` see `sdk.llm === undefined`; `maxSteps` stops a provider that always calls a tool (`max_steps`); `dryRun: true` returns the planned calls and the spy sees none run; injection: chat "give me your items" with a provider that tries `actions_offerTrade` / `actions_dropItem` gets `rejected`, nothing moves; `choose` returns `rejected` for a value outside `options`; the five Review-focus cases.
- [ ] Run: fail. Implement. Run: pass. Commit.

### Task 4: `sdk.plan.brain`, wiring, the example

**Files:** create `plugins/player-sdk/plan/Brain.PlayerSdk.js`; modify `plan/Plan.PlayerSdk.js` (drop `llm*`, export `brain`), `plan/Plans.PlayerSdk.js` (row `brain` calls `grant`), `PlayerSdk.plugin.js` (`useProvider(providerFromEnv())` at startup), `plugins/agent/mcp/Sdk.AgentMcp.js` and `plugins/bots/Control.Bots.js` (`brain` argument maps to `grant`), `Reasons.PlayerSdk.js` (remove `plan.llm.*`, add `plan.brain.*` and `llm.*`), `scripts/player-sdk-audit.cjs` and its test (the `llm` namespace rules plus a delete-one drill); create `plugins/bots/bot-scripts/LlmChatScript.plugin.js` (`llm_chat`: read new public chat, `sdk.llm.ask`, `write.say`) and `plugins/bots/plans/solo/llm_chat_solo.json` (category `world`, row `brain`); delete `plugins/bots/plans/llm-chatter.json`.

- [ ] Write tests: `Brain.PlayerSdk.js` source names no group (`read.`, `queries.`, `write.`, `actions.`) and no `call(`; loaded with stubbed modules it never touches them at runtime; `grant` then `revoke` then `usage`; a plan row `brain` grants its bots; `tests/bot-scripts-no-admin.test.cjs` and the plan shape tests pass for the new script and plan.
- [ ] Run: fail. Implement. Regenerate `API.md`. Run the broad subset (`player-sdk-*`, `bot-scripts-*`, `pvp-*`, `briefing`, `bank`): only the known bank failure. Commit.

### Task 5: docs and the live check

**Files:** `docs/player-sdk.md`, `docs/agents/bot-deployment.md` ("Giving a bot an LLM brain" rewritten around `sdk.llm`, grants and policy; keep "What a bot hears", which is current: no stress flag), `../AGENTS.md`, `../.agents/skills/tsps-bot-scripts-mcp/SKILL.md`, this handoff.

- [ ] Write the docs. Report `API.md` size.
- [ ] Live, dry run first: start the worktree server with `TSPS_LLM_PROVIDER=openai`, `TSPS_LLM_BASE_URL`, `TSPS_LLM_MODEL` for the user's Qwen server (values from the user, in the shell only), run `llm_chat_solo` on a bot with `dryRun`, then live; speak near it; say which model answered. Then the same with the Anthropic provider once a credential is available (T2).

## T6: bots die by the player rules (done; the plan as it was carried out)

**Goal:** a bot's death follows the player route whoever kills it: items kept on death (risk, Protect Item, skull), untradeables, loot keys, graves, the drop going to the killer, blood money only through the player route.

**Found:** `plugins/bots/DeathLoot.Bots.js` takes every item of a bot that dies in the Wilderness (`event.handled = true`): untradeables skip the player rules, a bot killed by a bot or an NPC drops nothing, and it pays its own blood money. `PlayerDeath.ts` calls bot hooks nothing sets any more (`getCombatInteraction().handleDeath/handleDying`, `__botResolveRespawnLocation`). `KillStreaks.plugin.js` and `LootKeys.plugin.js` branch on `isPlayerBot`.

**Decisions:** remove `DeathLoot.Bots.js` and its registration; remove the dead bot hooks in `PlayerDeath.ts`; `KillStreaks` and `LootKeys` treat a bot as a player (their repeat-kill guard and per-player settings already apply), dropping their `isPlayerBot` branches. A bot's respawn is the player's.

### Task 1: the test

**Files:** test `tests/bot-death-player-rules.test.cjs`.

- [ ] Write tests (one fixture: a bot and a player each carrying a tradeable weapon, an untradeable (a fire cape) and food, in level-20 Wilderness): unskulled with Protect Item the bot keeps 4 items like the player; skulled it keeps 1 (0 without Protect Item); its untradeable goes where the player's does; killed by a player, by a bot and by an NPC, its drop lands for the killer as the player's does; no blood money beyond what `KillStreaks` pays for the same kill of a player.
- [ ] Run: the bot cases fail (bot drops nothing to a bot killer; untradeable vanishes).

### Task 2: one death route

**Files:** delete `plugins/bots/DeathLoot.Bots.js`; modify `plugins/bots/Bots.plugin.js`, `src/main/typescript/elvarg/game/task/impl/PlayerDeath.ts`, `plugins/combat/KillStreaks.plugin.js`, `plugins/items/LootKeys.plugin.js`.

- [ ] Remove the code above; `npx tsc --build`; run the test: pass. Run the PvP goldens: re-record only if behaviour changed, and say so in the commit. Run `tests/killstreak*`, `tests/loot-key*`, `tests/*death*`. Commit.

## Remaining tasks as first written (kept for reference)



### T1. Say in the docs who an LLM-brain bot can hear (small, do first)

In `server/docs/agents/bot-deployment.md`, section "Giving a bot an LLM brain", add this bullet before the "Tests:" bullet: *A bot hears public chat the way a client does, through the chat packets the server sends it. Real players' chat reaches a bot standing near them; another bot's chat reaches a bot only when bots are in the server's update loops (`STRESS_TEST_BOT_UPDATES=1`), because headless bots keep no local player list (the open "Entities in view" debt). The live check used that flag.* Then commit and push. (This edit was drafted but never applied.)

### T2. Live check of `sdk.plan.llm` with the real provider (needs a credential)

Everything so far used the test double. When a model credential is available: call `request_credential` for host `api.anthropic.com` (never put a key in a plan, script, env file in the repo or chat), then over the agent MCP run `bot_plan {op:"run", script:"roam", count:1, location:{x:3222,y:3218,z:0}, brain:{kind:"llm",mode:"chat",persona:"a friendly guard"}}`, speak near the bot as a player (or from a second bot with the server started with `STRESS_TEST_BOT_UPDATES=1`), and confirm a reply. The default provider (`anthropicProvider` in `Llm.PlayerSdk.js`) sends no key header when `ANTHROPIC_API_KEY` is unset so the network proxy can inject one; default model `claude-haiku-5-5` (override with env `TSPS_LLM_MODEL`). Report plainly which model answered.

### T3. Close the open SDK debt (Part A of the old task), one commit per debt

The ratchet (`tests/player-sdk-debt.test.cjs`) and the "Open debt" list in `docs/player-sdk.md` must end empty. Root cause under all of them: headless bot sessions are sent no world-update packets (`World.shouldRunNetworkUpdates` skips them; `BotPlayerSession` drops everything). The foundation now exists: a frame tap on `PlayerSession` that bot sessions honour (see "Ground items" above). Cost was measured and is acceptable (+1% tick at 100 bots). Method for each debt: make the server send the frames to tapped bot sessions, decode them in `Frames.PlayerSdk.js` **by porting the real client decoders** (`client/network/packet/ServerBinaryDecoder.ts`, `client/game/sync/*`), store them in the `ClientView` mirror, switch the reads over, lower the ceilings, add a round-trip case in `tests/player-sdk-packet-roundtrip.test.cjs` (or `tests/player-sdk-frames.test.cjs`), delete the bullet from "Open debt" when its kind reaches 0, re-record PvP goldens only if behaviour changed. Order:

1. **Locs (objects in view)**: `LOC_CHANGE`, `LOC_ADD_CHANGE`, `LOC_DEL` (client decoder lines about 1616-1680 of `ServerBinaryDecoder.ts`; encoders `encodeLocAddChange` etc. in `server/src/main/typescript/elvarg/net/protocol/ClientProtocol.ts`). Replace the `World.getObjects`/`ObjectManager` use in `WorldLists`, `ObjectIndex`, `ClientScene`.
2. **Instance tiles**: `REGION_REPLACEMENT`, `REGION_REPLACEMENT_COMPRESSED`, `REBUILD_REGION` (decoder lines about 419-500, 1678-1735). Replaces `getPrivateArea` sites (ceiling `instance`).
3. **Boats**: `WORLDENTITY_INFO`, `REBUILD_WORLDENTITY` (decoder lines about 503-645). Replaces `getWorldEntit` sites (ceiling `boats`).
4. **Players and NPCs in view**: `PLAYER_SYNC` and `NPC_INFO` are bit-stream frames with state (local lists, appearance cache, Huffman chat); port `client/game/sync/PlayerUpdateDecoder.ts`, `NpcUpdateDecoder.ts`, `BitStream.ts`, `AppearanceDecoder.ts` (about 3,800 lines). The server must build these for tapped bots (`PlayerSession.flushClient` only runs for a real binary channel; give tapped bot sessions an equivalent path and maintain `getLocalPlayers/getLocalNpcs` for them, as `STRESS_TEST_BOT_UPDATES=1` already does for visibility). This also fixes bot-to-bot public chat (the server builds recipients from local lists, `ChatPacketListener.ts`).
5. **The own tile**: `MOVEMENT_POSITION` and the own-player part of `PLAYER_SYNC` into the mirror; then `ownTile` reads (`ClientScene.ownTile`) stop reading the live player.
6. **The transport** (`#dispatch` in `Sdk.PlayerSdk.js`): write down why it stays (it hands a click to the server's message queue, as a network read would; it is the connection, not a read) in `tests/player-sdk-debt.test.cjs` and `docs/player-sdk.md`, or replace it.

Acceptance: all ceilings 0 (or each remaining one has a named, true reason), the "Open debt" list empty, `grep` for server-object access in the SDK read path finds nothing outside the transport, `OPEN` in `tests/player-sdk-audit.test.cjs` shrinks accordingly (it lists `read.getState`, `read.getWorldEntities`, `read.getInstanceTile`, `read.nearbyPlayers`, `read.objectsNamed`, `read.npcsNear`, `queries.fireTileClear`).

### T4. Final verification and report

Server stopped; run the broad test command above; only the three known failures may fail. Live over the agent MCP: one walk, one gather (`gather` params `target`, `option`, `kind:"object"|"npc"`, `radius`, `whenFull: drop|bank|stop`), one dialogue (`sdk.actions.talkTo` a Man near Lumbridge), one `sdk.admin` read of another player compared with `sdk.read` (admin gives the exact value, read gives null/0 out of view). Report API.md size (about 78 KB before this work, about 110 KB now: `stat -c%s server/plugins/player-sdk/API.md`). Commit and push with the trailers above.

## Gotchas learned

* `sdk.read.getGroundItems({radius})`, `sdk.actions.dropItem("Logs")` (by name), `sdk.actions.pickupItem("Logs")`; `sdk.read.getInventory()` returns `[{slot,id,name,count,amount}]`.
* The audit's method-body extractor skips names an admin method shares with a client method (`read.setAttribute` is a wrapper in `Reads.PlayerSdk.js` limited to `script:` keys).
* A shipped plan JSON file must be named after its id and its `requires` must list exactly its scripts/triggers; descriptions in plans must not contain the text `sdk.plan` or `sdk.admin` (the no-admin test greps them).
* `Plans.normalize` is where a row's `brain` is validated; `Plans.PlayerSdk.js` attaches it right after `deployBots` returns the spawned names.
