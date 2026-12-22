# Player SDK: handoff (what is done, what is left, how to check it)

Written for an agent or reviewer taking this over cold, or auditing it. Branch `feat/player-sdk`. It started on the fork
`JP-oss23/tsps` as **RSPSApp/tsps#7967** ("Player SDK: reads from packets and the client scene, clicks for every client
message, interface mirror"; the earlier one-bot-system work merged as #7557) and continues on `Budbomber/tsps`, from which a new
PR to `RSPSApp/tsps` `main` replaces #7967 (its author closes it and links the new one). #7967 keeps the earlier review history. Read [AGENTS.md](../../AGENTS.md) ("Bots act as players do") and
[player-sdk.md](player-sdk.md) first; the entry point for writing bots is the skill
[`tsps-bot-scripts`](../../.agents/skills/tsps-bot-scripts/SKILL.md).

## Execution plan for Claude after the December review

Start here. The review covered the ten local commits after merge `c2ff4e94aa` through
`5930745861` on `feat/player-sdk`. The findings below describe that snapshot. Fixes were
already in progress when this plan was written. The T1–T6 sections below are history.

Read the [root rules](../../AGENTS.md), [server rules](../AGENTS.md), [bot skill](../../.agents/skills/tsps-bot-scripts/SKILL.md),
[SDK design](player-sdk.md), [script guide](agents/bot-scripts.md) and [deployment guide](agents/bot-deployment.md).
Use `git status -sb`, `git log --oneline 5930745861..HEAD`, `git diff 5930745861 -- server`
and `git diff --cached` to reconcile completed and in-flight work. Preserve other contributors'
changes. Check which tests are already running before starting another suite. Work from
`server/` for Node commands below. Use only this worktree's ports.

### 1. Verify the fixes already underway

For each checkbox, use the existing regression test if it exercises the production path.
Otherwise add the smallest failing case to the named suite, fix the owning code, and rerun.
Keep a short result beside each checked item with the test name and commit. Skip duplicate
implementations. Use local providers and captured packets for these checks.

- [x] **Chat, two paths** — In `player-sdk-llm-script` and `player-sdk-llm-tools`, drive
  `llm_chat` through final quote and character filtering, then exercise `write_say` through
  the actual 80-character splitter. Check every resulting public packet against the listener's
  normalization. Cover exact boundaries, whitespace and tags. Ordinary multiline speech must still work.
  Done in `37c72c90cf`: `player-sdk-llm-script` "llm_chat never says a command…", "a line that is not a command never becomes one when say splits it…", "say at the exact 80-character boundary…"; `player-sdk-llm-tools` "text a model sends can never become a '::' command…" (checked against `ChatPacketListener`'s strip-and-trim, asserted to still be there).
- [x] **Nested scripts** — In `Script.PlayerSdk.js` and `ScriptRuntime.PlayerSdk.js`, check
  saved → draft via `combo`, director and tick children. Drafts receive no model, admin or plan.
  A saved parent retains its own permissions when the child returns. Test a draft at the top level too.
  Done in `37c72c90cf`: `player-sdk-llm-script` "a script run inside another gets its own view…", "a saved parent keeps sdk.llm after a draft child returns; director and tick children…", "a saved script gets sdk.llm; a draft and execute_code do not".
- [x] **Grant ownership** — Exercise `Plans.deploy`, `applyRows`, trigger spawn and removal,
  named-player login failure, logout, replacement and stop. Check policy changes with unchanged
  params. A failed row leaves no orphaned grant. Stopping an older run cannot revoke its replacement.
  Verify both direct `bot_plan` runs and saved rows in `player-sdk-llm`.
  Done in `37c72c90cf` for grants: `player-sdk-llm` "a named player whose script fails to start…", "a live update reconciles grants…", "a trigger's bots get their row's grant…", "stopping an older run does not take away the grant a newer run gave…". The same overlap still unplayed the newer run's *script*; that is fixed separately (see section 2b).
- [x] **In-flight calls** — Hold a provider response, revoke or replace the grant, then release it.
  Check the write spy stays empty even if the result says refused. Repeat between two tools in one
  answer and during a stop. Ignore stale replies from `ask` and `choose` too.
  Done in `37c72c90cf`: `player-sdk-llm-script` "a grant revoked while the model is answering…", "a grant replaced while the model answers…", "a grant revoked during one tool…", "ask and choose discard an answer…", "a run whose grant is revoked while the model writes its final line…" (write spies stay empty).
- [x] **Default limits** — Have a fast provider read, then answer, under unmodified defaults.
  Demonstrate completion while enforcing the configured interval, per-minute cap, budget and step
  limit. Test cancellation during any wait. Keep the independent-call rate-limit test.
  Done in `37c72c90cf`: `player-sdk-llm-script` "a multi-step run works under the default limits…"; the independent-call test "the rate limit holds…" is kept. There is no wait to cancel: a call inside the interval returns `rate_limited` at once.
- [x] **Collision** — In `player-sdk-sync`, place a two-tile object across x=3199/3200 and
  check both tiles plus x=3136 on the same row. The distant cache view must preserve the original
  flags on all three. Repeat across y, with a rotated object and after removal. Exercise
  `RegionManager.getMapClipping` and the SDK route lookup. Rebuild TypeScript before testing.
  Done in `37c72c90cf`: `player-sdk-sync` "the map-only clipping is right across a region edge…" and "across the y edge too, with the object turned, and after it is gone…" (TypeScript rebuilt; reverting `buildMapOverlay` fails both).

### 2. Close the live-parameter gap

- [x] Extend `tests/live-params.test.cjs` through both `startScript` and `startTurnScript`
  with the real restricted view. At the review commit both returned false from `applyLiveParams`
  for an opted-in script. The old fixture bypassed the view. Check both `liveParams` and `onParams`.
  Done in `5b442c8b38`. Confirmed first: through the script view `sdk.execution` is undefined, so `runScriptHere` never registered the run, and `startTurnScript` never did; both returned false (the new tests failed 4 of 4). `live-params` "startScript: a run script with onParams…", "startScript: liveParams without a hook…", "startTurnScript: a tick script with onParams or liveParams…" (both opt-ins), and the not-opted-in cases for both paths.
- [x] Register the top-level context using the runtime's execution reference. Keep `execution`
  hidden from script code. A nested child cannot take over its parent's update target. Verify a
  changed value is visible on the next turn, one hook fires, the execution and state survive,
  and an unchanged value fires no hook. Confirm stopped runs reject updates.
  Done in `5b442c8b38`: the Runner hands its execution to `runScript` (`startScript`'s `run` takes it; `startTurnScript` sets `run.live`), never through the script's sdk; only depth 0 registers. `live-params` "a nested child cannot take over its parent's update target" (also: a non-opted-in parent with an opted-in child is not live). Hook once, unchanged values fire none, the same execution carries on, stopped runs return false. `turn-scripts`' stale `immediate` fixture was updated (it failed on the branch before this).
- [x] Exercise the host's `setParams` with a briefing change. Assert `applied: "live"` and
  no restart for opted-in scripts. Verify explicit restart and non-opted-in fallback separately.
  Done in `5b442c8b38`: `live-params` "the host's setParams with a new briefing is applied live…": `applied: "live"`, no `sdk:stop`, the script reads the new briefing; `restart: true` and a script that does not opt in give `applied: "restart"` with one `sdk:stop`. Reverting the fix fails all five real-path tests.

### 2b. Overlapping runs on one named player

- [x] Stopping an older run that named the same player as a newer run unplayed the newer run's script (a live edit that dropped
  the player did too). Done in `c0166f22da`: `Plans` notes which run last played each named player (`playedBy`) and unplays only
  its own. `plan-apply-to-runs` "stopping an older run leaves a newer run's script…" and "editing an older run that drops a shared
  player…"; reverting fails both.

### 3. Make the documented workflow reproducible

- [x] Extend `player-sdk-namespace-docs` to cover the quick start and the skill examples.
  Require nonempty examples, check grouped calls against the registry, normalize example plans,
  and validate MCP argument objects against tool schemas offline. Include a negative case for a
  removed method and for an operation outside the JSON argument. Keep examples in their existing guides.
  Done: `player-sdk-namespace-docs` "the guides' and skills' examples…" checks `bot-scripts.md`, `testing.md`, `bot-deployment.md` and the three bot skills: every grouped call exists in its group, no flat call that moved, every `scripts/agents/mcp` line is `<tool> '<one JSON object>'` valid against the tool's own schema (loaded offline from the tool modules, unknown keys refused), every example plan normalizes, each guide still has examples, and the quick start keeps its three parts. "the examples check catches…" holds the negative cases (removed method, flat call, `op` outside the JSON, bad op, misspelt key, unknown tool, bad JSON, empty plan). It found and fixed a stale `sdk.self()` in the MCP skill.
- [x] Test `scripts/agents/mcp` with a stub transport. Require clear nonzero failures for malformed
  input, wrong worktree port, timeout, HTTP error, JSON-RPC error and tool failure. Handle JSON and
  event-stream success. Preserve the current CLI and `--list`. Keep checks offline.
  Done: the logic moved to `scripts/agents/mcp.cjs` (the `sh` file runs it; same CLI, `--list` kept). `agents-mcp-cli` (12 tests, a stub HTTP server): tools/call and tools/list bodies, JSON and event-stream answers, malformed input (exit 2, nothing sent), a shell `AGENT_MCP_PORT` that is not the worktree's (exit 2), no server, timeout (`MCP_TIMEOUT_MS`), HTTP error, JSON-RPC error, `isError` tool failure, a non-JSON-RPC answer (exit 1), and the `sh` entry forwarding.
- [x] Extend the existing audit and coverage scripts. Provide a strict nonzero exit on a misfit,
  keep the existing table output, bound test concurrency and distinguish sampled methods,
  field assertions and exclusions. Expose one documented package command using existing tests.
  First run it locally from a clean build, then wire the offline subset into PR checks with the
  required cache available. Do not start servers or call paid providers in CI.
  Done, without CI (left out on the owner's call): the audit exits 1 on any misfit; the coverage report reads the round-trip table from `tests/helpers/packet-roundtrip-cases.cjs` (no longer by requiring the test), reports sampled / field-asserted / excluded separately (68 state methods: 54 sampled, of which 2 are field-asserted from the bytes; 14 excluded), exits 1 on an unaccounted method, and runs its guard tests four at a time. The decode test now asserts the item and amount of `sendItemOnInterface` too. One command: `yarn test:player-sdk`.
- [x] Update the existing guides and skills with the verified command. Keep the same pre-push
  instructions everywhere. Follow the server rule against adding standalone smoke scripts.
  Done: `bot-scripts.md` step 6, both bot skills and this handoff name `yarn test:player-sdk`; `player-sdk.md` describes the audit's exit and the coverage categories.

### 4. Verify and report

- [ ] Run the focused tests below and `node scripts/player-sdk-api.cjs --check`. If an SDK
  signature or doc comment changed, regenerate using the existing generator first. Run
  `node scripts/player-sdk-audit.cjs` and inspect open and misfit counts. Recheck affected
  behaviour through the worktree MCP when available. Record what was actually exercised.
- [ ] Reconcile the background full run with its starting revision. A run spanning edits cannot
  certify the final tree. Run the final suite once on a stable build with the server stopped,
  compare failures to the matching upstream base and rerun branch-only failures in isolation.
  Record revision, commands, totals, skips, differences and untested paths here. Review
  `git diff --check` and stage only owned changes. Leave publication to the owner.

**Result (December 2026, `b8716df4db`, upstream `95ac0191bf` merged, server stopped):** `yarn test:player-sdk` 483 tests,
481 pass, 0 fail, 2 skipped. Full suite, 2,687 files: 37,019 tests, 36,852 pass, 154 fail, 10 skipped, 3 todo. Every failing file
was rerun at concurrency 4 here and on a clean upstream checkout: all fail the same way on upstream except three load flakes (they
pass when rerun) and one of ours, the stale generated plugin table in `docs/world-configuration.md`, regenerated in `2c80dc59e3`.
At concurrency 10 the late files run out of memory (`Fatal process out of memory: Zone`); use 4.

### Follow-up work after verification

Everything still to do is in **Open** below, in one list; take it from there. Leave the owner's decisions as they are until decided.

## Rules of the house (do not break)

* `sdk` is exactly what a client sees and does. Order of choice for any new fact: (1) a client read from `sdk`; (2) script-side
  memory; (3) a briefing field or plan parameter; (4) a game channel. The `server` category in `READ_SOURCES` stays empty. Never add
  a server read to `sdk`.
* Four client groups: `sdk.client.read`, `sdk.client.queries`, `sdk.client.write`, `sdk.client.actions`. `sdk.admin` and `sdk.plan` are agent-MCP-only
  (`allowAnyPlayer === "any"`); a saved script, plan, `define_script` draft or sandboxed run never gets them
  (`tests/bot-scripts-no-admin.test.cjs`). `sdk.llm` is the one non-client group: present only in a saved script on a bot a plan
  granted a model; `sdk.plan.brain` grants and never calls the model or a client group.
* Bots live by the player rules: no exception for a bot anywhere in content or core (`tests/bot-player-parity.test.cjs`,
  `tests/bot-death-player-rules.test.cjs`, `tests/content-bot-checks.test.cjs`).
* Never raise a ceiling in `tests/player-sdk-debt.test.cjs`; the test also fails when a ceiling is above today's count, so lower
  it when a site goes.
* After any SDK method or doc-comment change run `cd server && node scripts/player-sdk-api.cjs` (regenerates
  `plugins/player-sdk/API.md` and `llm-tools.json`; `tests/player-sdk-api.test.cjs` fails otherwise). Every new method needs a
  reason in `plugins/player-sdk/Reasons.PlayerSdk.js` (`<namespace>.<name>`). TypeScript changes need `npx tsc --build`.
* Re-record the admin fixture with `SURFACE_RECORD=1 node --test tests/player-sdk-surface.test.cjs`. Re-record PvP goldens
  (`PVP_GOLDEN_RECORD=1 node --test tests/pvp-golden.test.cjs`) only if behaviour really changed, and say why in the commit.
* No model identifier in code beyond the configurable default, none in commits; credentials only from the environment. No
  `git stash`, no rewriting pushed history, push only after the owner's review. Commit author and trailers: match the branch's
  recent commits.

## Running and testing

* **Server in a worktree:** `AGENT_MCP=1 yarn start` from the worktree root (ports from its `.env`, written by `scripts/wt`; never
  override them). Ready when the log shows `[agent-mcp] listening on`. `yarn start` runs nodemon: saving any `.js`, `.ts` or
  `.json` under `server/` restarts it, dropping every bot, player and draft script. From a build: `node ../scripts/run-with-env.mjs -
  ./dist/Server.js` in `server/`.
* **Agent MCP:** `scripts/agents/mcp <tool> '<json>'` on your own port. The tools: `bot_plan {op: run|save|preview|get|update|params|parameters|stop|stop_all|delete|triggers}`,
  `define_script` / `list_scripts` / `remove_script` (draft scripts), `list_bots`, `execute_code {player, code}` (has `sdk.admin`
  and `sdk.plan`, no `sdk.llm`), `command {player, text}` (a `::` command as a developer), `login`, `observe`. Setup format: header
  comment of `plugins/accounts/setup/Setup.AccountSetup.js` (`inventory:[["Logs",1]]`).
* **A model for live checks:** `TSPS_LLM_PROVIDER=openai` with `TSPS_LLM_BASE_URL`, `TSPS_LLM_MODEL`, `TSPS_LLM_API_KEY` (any
  OpenAI-compatible `/v1/chat/completions`), or the default `anthropic` with `ANTHROPIC_API_KEY`; in the shell that starts the
  server, never in a file in the repo.
* **Focused tests** (a few minutes): `yarn test:player-sdk` from `server/` (it builds, then runs `player-sdk-api.cjs --check`, the audit, the coverage report and the player SDK, bot, plan and PvP tests, four files at a time; every step exits nonzero on a failure).
* **Full suite:** `node --test --test-concurrency=4 "tests/*.test.cjs"` with the server **stopped** (about 23,000 results). At 8
  workers beside a running server it ran the machine out of processes and took the server down with it. Compare failures with a worktree of `upstream/main`
  (`scripts/wt new`), file by file, and rerun the branch-only ones alone before calling them ours.
* **Historical baseline.** The last completed full run (before T5): 117 failures in 56 files, of which 52 files fail the same way
  on `upstream/main` 010a0195b0; the other branch-only ones were fixed, and the two left fail identically on upstream ("a client
  flooding one turn with input is disconnected", "every quest a cache hint names is a registered quest"). Other upstream failures
  seen: `qh728-q003` (Karuulm elevator), `world-config-docs`, the teleport-warning tests, `bank` "price checking quantities". The
  branch adds no failing test there. Record the post-T5 result with the revision it tested.

## What the branch does (each claim and the test that holds it)

| Area | What changed | Held by |
| --- | --- | --- |
| Reads from packets | A watched bot is sent the frames a client is sent (frame tap, its own encoder stream); `Sync.PlayerSdk.js` and `Scene.PlayerSdk.js` port the client's decoders (player and NPC sync, appearance, rebuilds with instance palette, locs, world entities, ground items, chat). An idle watched bot (nothing moved, fought or changed in its own state or view) is synced every `BOT_IDLE_FLUSH_STRIDE` ticks (3; 1 turns it off) instead of every tick; anything that changes (its own state; a nearby player or NPC moving, animating, arriving or leaving, one swapped for another on the same tick; an NPC's options or head icon) is sent the tick it happens, and with a boat in view it is synced every tick. A bot with a stream of its own (a second watcher, or a mirror that restarted) skips the same way once that stream has started. Every client read is `packets`, `static`, `rule` or `own`; the debt ratchet is at 0 and the audit's `OPEN` list is empty. | `player-sdk-sync`, `player-sdk-frames`, `player-sdk-packet-roundtrip`, `player-sdk-read-sources`, `player-sdk-debt`, `player-sdk-audit`, `player-sdk-mirror-coverage` |
| Clicks a client could make | A click is checked against what the client shows (unshown loc options, hidden NPC and ground-item ops, multi-NPC forms from the client's varbits); `sdk.client.write.send` refuses values no packet field carries. | `player-sdk-client-options`, `player-sdk-click-coverage`, `player-sdk-no-server-clicks` |
| Clicks wait for the turn | `sendNow` is gone: a script's click is acted on at its player's turn, as a client's is. | `player-sdk-click-timing`, `bot-turn-input` |
| Routes on the client's map | findPath, long routes and travel plan on the collision the client builds: inside its scene the map (or an instance's palette templates, turned) with the loc frames it was sent laid over it, the cache map beyond it (`ClientCollision.PlayerSdk.js`, `Scene.paletteClipAt`, `RegionManager.getMapClipping`). | `player-sdk-sync` ("routes are planned on the client's map", hidden, owned and instance tests), `player-sdk-nearest-by-walk` |
| Server collision = client collision | The server walks every player on what their client was sent: a map object hidden for one player no longer blocks them, an object shown only to its owner blocks its owner (`RegionManager.playerObjectLayer`, through `Mobile.getWalkClipArea`), and a template loc anchored outside an instance that covers its tiles is kept and clipped, as the client places it (`TemplatedInstanceArea` spill index). Bugs for players too, found by the parity tests. | `player-sdk-sync` (server and client agree tile by tile; each fails with its fix reverted) |
| 1:1 player parity | Removed every bot exception: unlimited run energy, overheal that never decayed, no NPC aggression, Wilderness teleport limit and level, free ammunition, suppressed "I can't reach that!", trade hooks and accept delay. | `bot-player-parity`, `content-bot-checks` |
| Deaths (T6) | A bot dies by the player route (`DeathLoot.Bots.js` and dead hooks removed; KillStreaks and LootKeys treat a bot as a player). 12 cases match a player's death. | `bot-death-player-rules`, `pvp-golden` |
| A model for scripts (T5) | `sdk.llm.run/ask/choose` in saved scripts on granted bots; the model's tools are only that bot's four groups (`LlmTools.PlayerSdk.js`, generated `llm-tools.json`); limits, budgets, timeouts and statuses in `plan/Llm.PlayerSdk.js`; `sdk.plan.brain` grants; `llm_chat` script and `llm_chat_solo` plan. Hard limits no policy lifts: a never-list (the script's own reads but `self`, `write_send`, `write_logout`, `write_reportAbuse`), and no string in a write or action that the server would read as a `::` command once it strips tags (`<::item` included); replies lose leading spaces, colons and tags. `sdk.plan.brain` reaches only the model module (its source, import and facade are tested). | `player-sdk-llm`, `player-sdk-llm-tools`, `player-sdk-llm-script`, `player-sdk-reasons`, `player-sdk-api-access` |
| Script view everywhere | A tick script a bot runs at its turn gets the script view (and `sdk.llm` when granted), as a looping script does. | `player-sdk-llm-script` ("a tick script a bot runs at its turn ...") |
| Plans | `bot_plan` run of a saved plan applies its `setup` to named players and refuses it for new bots; a row's `brain` grants its bots however they log in (run, keeper, trigger) and its players once their script started; a live update reconciles the grants; they end when the plan stops. | `bot-plan-run-setup`, `player-sdk-llm` (grants follow the deployment), `live-params` |
| Chat sent as raw frames | Channel, clan and private chat written as raw frames reaches the mirror once (`Frames.decodeChat`, `senderCalls`). | `player-sdk-sync` ("chat a client is sent as a raw frame ...") |
| Fixes found in game | Tree choice by walk, not straight line; a tap that cannot decode logs once and resyncs; trade requests reach a bot; `PlayerPunishment.IPMuted` no longer throws for a player with no address; a bot tracked before it had a world slot no longer syncs as index 0; only a server bot's session binds at creation. | `player-sdk-nearest-by-walk`, `player-sdk-sync`, `player-sdk-client-options` |
| Watching a bot does not stop it | Panel Watch (`controlPlayer` read-only) gave the bot a new session: its clicks were dropped and its SDK frame taps stayed on the old session. The watched bot's own input still runs (`NetworkBuilder`: `attachBotInput`, the turn processor runs the target's connection, `inject` goes to it); `Player.setSession` moves the frame taps (`PlayerSession.takeFrameTapsFrom`, `onRestart` resets the scene and rewraps the widget tap), so a bank opened while watched shows in the mirror. A restarted stream is decoded into a scene of its own, and the client keeps the scene it had until the new one has its own player, so it never stands nowhere (reads come before the flush; `getPlayer` and `waitForSettle` threw on it live). `waitForSettle` also waits through an unknown tile, as after a login. An amount or text prompt the bot answers is closed on the viewer's screen (`trigger_ondialogabort`). | `player-sdk-watched-bot` (each part fails reverted) |
| No tick starvation | A task loop whose actions return at once (`attack` on a target already fighting) never yielded and froze the server. `checkpoint()` waits a tick after 30 checkpoints in one tick; `actions.attack` waits for its own target when already in combat. | `player-sdk-scripts` (both fail reverted) |
| Banking as a player does | `actions.openBank` takes a bank chest's *Use* (Ferox) as well as a booth or banker; new `sdk.client.write.bankWear(slot)` is the bank side panel's Wear/Wield, and `actions.equipItem` uses it while the bank is open, so gear goes on in one bank visit. The bank mirror keeps every display slot (placeholders and the gaps a tab still shows), so a withdraw after a withdraw clicks the slot the client draws; it clicked the gap the last item left. | `player-sdk-watched-bot` ("equipItem with the bank open ...", "withdrawing one item after another ...", both fail reverted), `player-sdk-api`, `player-sdk-reasons` |
| Docs and skills | `docs/player-sdk.md`, `docs/agents/bot-scripts.md`, `docs/agents/bot-deployment.md`, `AGENTS.md`, the skills `tsps-bot-scripts` (entry point), `tsps-bot-scripts-mcp`, `tsps-bot-script-from-rsprox`. | `player-sdk-namespace-docs`, `player-sdk-api` |

Measured cost of a watched bot decoding its own frames: 100 roaming bots in one spot, 60 steady ticks, 81 ms/tick average (max
140) against 43.6 ms with no taps: about +38 ms, 6% of a 600 ms tick. `API.md` is 114,695 bytes (about 78 KB before this work).

## Live checks (December 2026, on a worktree server)

* **Model, through an OpenAI-compatible endpoint (a Qwen model):** `sdk.llm.ask` answered; `sdk.llm.run` called
  `read_getInventory` then `write_say` ("I have 3 logs."); in game an `llm_chat_solo` bot answered a player's public chat and
  refused a `::item` injection; `sdk.plan.brain.usage` counted calls and tokens; stopping the plan ended the grant. The Anthropic
  provider has unit tests only; no live call was made with it.
* **`::bots` and the local panel** list "Chat with a model solo" under World life, with New bots / Players in the game.
* **Plans over the agent MCP:** `define_script` drafts (shown `draft: true`; in a draft `sdk.llm` is undefined and `sdk.admin` and
  `sdk.plan` throw); an inline plan run with a draft; `bot_plan params` changed a live parameter without a restart; redefining
  the draft restarted its bots on the new code; `save` refused a plan that uses a draft; a saved plan's save, preview, get, run,
  `update` with `applyToRuns` (a live bot's parameters changed), stop and delete; a plan with a `brain` row and a draft talker bot:
  the brain bot answered in chat and `usage` showed the grant.
* **The RSProx path:** public recordings of picking flax (option "Pick" on Flax, "You pick some flax.", +1 flax) reproduced
  by a draft script with `sdk.client.actions.gather` on a bot at Seers' Village: 5 of 5, same messages.
* **A money-making trip, as a player plays it (Wiki: brutal black dragons, ranged):** a maxed bot started in the Wilderness with
  three anglerfish and its gear in the bank. It walked out (no teleport above level 20), opened the Ferox bank chest, wore ten pieces
  from the bank's side panel, took supplies, charged Xeric's talisman, went Xeric's Heart, King Rada's statue, the Catacombs, opened
  the den's hole by the vine, came back through the hole and killed from the Wiki's safe spot, looting the drops; watched from the
  panel throughout. It found the starvation, watch, bank-chest and bank-equip fixes above. The script is not in this PR (its own
  branch, an example plugin); its lessons are in bot-scripts.md (the checklist and "When a bot script goes wrong") and the
  `tsps-bot-scripts-mcp` skill ("Waits, delays and fallbacks").
* **Earlier:** walk, gather, dialogue, admin-versus-client reads, a teleport, a death, a relogin, two bots fighting in the
  Wilderness.

## Open (not done here; name them in the PR)

When a script or a call misbehaves, start at [bot-scripts.md, "When a bot script goes wrong"](agents/bot-scripts.md#when-a-bot-script-goes-wrong)
(symptom, usual cause, what to check). The list below is what is known and not done, roughly in the order to take it.

**Follow-up debt, to consolidate (owner's call: listed, not blocking this PR)**
* **The mirror reads state from the sender's calls, not from the frames.** Scene, ground items, chat and widgets are decoded
  from frames; varps, varbits and most other state are recorded from `PacketSender` method calls, and 14 content plugins and 32
  core places send raw frames that bypass those methods. Consolidate on one source: decode every state frame the client decodes,
  then drop the sender-call recording. Until then a raw-frame send can leave a bot's view behind a player's.

**What the client is sent (the mirror)**
* **Field-by-field frame replay against the client.** Of 68 `state` sender methods, 54 are sampled on the real sender and 14
  excluded with a reason; only 2 (`sendInterfaceDisplayState`, `sendItemOnInterface`) are decoded back from the bytes and compared.
  The rest are checked for a frame and a mirror change only, and varps, varbits and most state are recorded from the sender's calls,
  not decoded from frames (`yarn test:player-sdk` prints the counts). Start with a region transition, a changed object and a reconnect.
* **Frames not decoded yet:** `REGION_REPLACEMENT*`, `LOC_ANIM`, `LOC_MERGE`, `MOVEMENT_POSITION`, `SOUND`. Hints, graphics and
  projectiles are still recorded at the sender.
* The `server` read source is empty (no client read takes live server state); keep it so (`player-sdk-read-sources`).

**The map**
* Done here: routes and the server's walk agree for hidden, owned and instance locs (above). Still on the server's shared or
  private-area clipping, not the player's walk layer: `tileBlocked`, `fireTileClear` and `projectileClear` (`Queries.PlayerSdk.js`),
  and server checks that take `getPrivateArea()` rather than `getWalkClipArea()` (`RegionManager.canProjectileAttack`).
  They differ only on a tile with a hidden or owned object.
* `RegionManager.removeClippingForVariableObject`: a misplaced brace clears the tall/projectile flags for wall types 1-3 even
  when the wall is not tall. Upstream's; not changed here.

**The runtime and plans**
* **The stall check is not wired.** `scriptAction` offers `madeProgress` (position, inventory, XP, hitpoints, then the script's
  `progress`), but no host calls it: a routine that makes no progress runs until it throws (then 5/15/30/60 s back-off, failed after
  6). Either call it from the bots host with a timeout, or drop it and the `progress` field from the docs.
* Stalled-action diagnostics: `walkTo` (across planes too) and `sailTo` time out with where they stopped; check that every waiting action
  does (a click the server ignores should end with what it waited for) and that `execution_status` shows it.
* **Settle-waiting actions never return in a fight.** `actions.interactLoc` (and others that wait for the player to settle) wait for
  idle, which never comes while something attacks; a script clicks with `write.interactLoc` and waits for the effect. Give them a
  "settled or arrived" condition, or a timeout result that says why.
* **Watching a bot: an interface the bot opened before the watching began (the bank) is not shown to the viewer**: a new viewer
  is not sent the bot's open interfaces. Cosmetic; the bot is not affected. (A prompt the bot answers while watched is closed on the
  viewer's screen: `trigger_ondialogabort`, sent by `NetworkBuilder.closeAnsweredPrompt` once the answer is acted on.)
* **The brutal black dragons bot** (`BrutalBlackDragonsScript`, its solo and default plans) goes on its own branch as the example
  plugin. Still to cover there: a full trip review (where to bank and heal, teleporting out, a death and its grave), and a report of it
  holding prayer with no new kills at the end of one trip (not diagnosed; the server restarted).
* Plan preview validation: `bot_plan preview` checks scripts, counts and locations, not parameter values or setup items; a wrong
  one shows only when the run starts.
* `Plans` remembers which run last played a named player (`playedBy`); the entry is replaced by the next play and dropped on that
  run's stop, not on logout. Harmless today; clear it in `forget` if a player-logout hook is added there.
* Performance under sustained load (many bots, many tracked mirrors): measure with the existing benchmarks before raising counts.

**`sdk.llm` and `sdk.plan.brain`**
* A live run with the Anthropic provider (only the OpenAI-compatible one was run live, against Qwen).
* Named providers (today one provider for the whole server, from the environment).
* Chat tags (`<img=1>`) in names reach the model as text; two chat bots answer each other until their budgets run out;
  `llm_chat` is a minimal example (no game knowledge, no memory beyond the last lines).
* Measure the default limits (4 s between asks, 10 calls a minute, 20,000 tokens, 8 s timeout) on real conversations.

**Tooling**
* CI: wire the offline part of `yarn test:player-sdk` into PR checks (left out for now on the owner's call); it needs the cache.
* `player-sdk-coverage.cjs` still requires the click-coverage and cache-smoke test files for their lists; move those tables to
  helpers as the round-trip's were (`tests/helpers/packet-roundtrip-cases.cjs`).
* The guides' check loads every agent MCP tool's schema offline except `Perf`'s (it needs a live world); its tools are unchecked.
* `scripts/agents/mcp` now needs Node (it was `sh` and `curl`); Node is in every checkout already.
* Windows-only baseline failures (for example the deadman-preparation tests' symlink `EPERM`) are upstream's, not this branch's.

**Decisions for the owner**
* Bots get no random events (they would stop every script); PvP statistics count bot kills apart; provider selection.

## The first task list (T1-T6), for the record

* **T1** (say who an LLM-brain bot hears): done; bot-to-bot public chat works with no flag, `docs/agents/bot-deployment.md` says so.
* **T2** (a live model check): done with an OpenAI-compatible model; the Anthropic provider is still unit-tested only.
* **T3** (close the SDK debt by decoding frames): done; the ratchet is at 0 and the audit lists nothing open. What is still read from the server, and why, is in `docs/player-sdk.md`, "What is left".
* **T4** (final verification): the focused tests and the live checks above; the full suite as in Running and testing.
* **T5** and **T6**: the plans below, as carried out.

## T5: `sdk.llm` for scripts, `sdk.plan.brain` for plans (done; the plan as it was carried out)

> For agentic workers: use superpowers:executing-plans. Steps are checkboxes. Spec: the user's "script-facing LLM (sdk.llm) and plan-side policy (sdk.plan.brain)" brief, summarised here; where this plan and the brief differ, this plan was agreed with the user.

**Goal:** a saved bot script thinks with a model that can use only that bot's four client groups; a plan only grants, meters and configures that.

**Architecture:** one model module (`plan/Llm.PlayerSdk.js`) is the only code that calls a provider and holds grants, limits and usage; a tools module builds the tool list and the dispatcher from one frozen four-group view; `sdk.llm` (scripts) composes the two; `sdk.plan.brain` (agent MCP) only edits grants and providers. The plan-driven `chat`/`choose`/`attach` loop is deleted.

### Global constraints

* `sdk` stays what a client sees and does; `sdk.llm` is the one non-client group: a granted server capability, for saved scripts only, absent elsewhere (a script feature-detects it). Amend `docs/player-sdk.md` and `AGENTS.md` with this sentence.
* The model reaches `read`, `queries`, `write`, `actions` of its own bot and nothing else: no `admin`, `plan`, `llm`, server, filesystem, environment, network, web or code tool.
* `sdk.plan.brain` never calls a client group or the model.
* Credentials come from the environment only (`ANTHROPIC_API_KEY`, or none so the proxy injects one; `TSPS_LLM_API_KEY` for the OpenAI-compatible provider), never from a plan, script, parameter, tool result or chat, and never into prompts or logs. No model identifier in code beyond the configurable default, none in commits.
* Defaults: timeout 8000 ms (max 30000), minimum interval 4000 ms between asks (not between a run's own steps), 10 calls a minute, token budget 20000 per bot, max tokens 200, reply at most 200 characters, `maxSteps` default 6, ceiling 12.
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

- [x] Write tests: `call` refuses without a grant (`refused`); rate limit, budget and timeout each return their status with the test provider; usage counts tokens and calls; `openaiProvider` maps a recorded `/chat/completions` tool-call response to `toolCalls` (fetch stubbed); `providerFromEnv` picks `openai` from `TSPS_LLM_PROVIDER=openai` and never puts the key in the request body or a log line.
- [x] Run: `node --test tests/player-sdk-llm.test.cjs`: the new tests fail.
- [x] Rewrite the module: delete `chat`, `choose`, `attach`, `detach`, the interval timer and `clientSdk`; keep `RULES` (untrusted text as JSON data under a fixed system text), limits, providers.
- [x] Run the tests: pass. Commit.

### Task 2: the tools boundary

**Files:** create `plugins/player-sdk/LlmTools.PlayerSdk.js`; modify `scripts/player-sdk-api.cjs` (write `llm-tools.json`), `tests/player-sdk-api.test.cjs`; test `tests/player-sdk-llm-tools.test.cjs`.

**Consumes:** `Groups.groupsOf(sdk)`. **Produces:** `toolView(sdk) -> frozen { read, queries, write, actions }`, `DEFAULT_TOOLS(view) -> Set<name>`, `effectiveTools(view, policyTools?, scriptTools?) -> { names: Set, ignored: [] }`, `manifest(view, names) -> [{ name, description, input_schema }]`, `dispatch(view, names, name, input) -> Promise<{ status, result?, error? }>`.

- [x] Write tests: `Object.keys(toolView(sdk))` equals the four names exactly; every manifest name is `<group>_<method>` of the four groups; `dispatch` rejects `admin_setup`, `plan_brain`, `llm_run`, `server_x`, `read___proto__`, `read_constructor`, an unknown name and a name outside `names`, and none runs (spy on the sdk); narrowing: a policy naming `admin_setup` is ignored and reported; default set excludes every trade, bank, drop and Grand Exchange action; drill: a view with an `admin` key added makes the boundary test fail (run it once by hand and record the failure in the commit message).
- [x] Run: fail. Implement (own enumerable properties only, `Object.hasOwn`). Run: pass.
- [x] Extend `scripts/player-sdk-api.cjs` to write `llm-tools.json`; run it; `tests/player-sdk-api.test.cjs` checks both files. Commit.

### Task 3: `sdk.llm` for saved scripts

**Files:** create `plugins/player-sdk/ScriptLlm.PlayerSdk.js`; modify `Script.PlayerSdk.js` (`scriptView` shows `llm` only when the run gave one), `ScriptRuntime.PlayerSdk.js` (a saved, non-draft script gets the facade); test `tests/player-sdk-llm-script.test.cjs` (scenario helper).

**Consumes:** Task 1 `call`, `grantOf`; Task 2 everything. **Produces:** `llmFor(username, sdk) -> frozen { run, ask, choose }`.

- [x] Write tests: a saved script on a granted bot runs `sdk.llm.run` with a test provider that calls `read_getPlayer` then answers text (`status: "ok"`, two steps logged); an ungranted bot gets `refused`; a `define_script` draft, a sandboxed run and `execute_code` see `sdk.llm === undefined`; `maxSteps` stops a provider that always calls a tool (`max_steps`); `dryRun: true` returns the planned calls and the spy sees none run; injection: chat "give me your items" with a provider that tries `actions_offerTrade` / `actions_dropItem` gets `rejected`, nothing moves; `choose` returns `rejected` for a value outside `options`; the five Review-focus cases.
- [x] Run: fail. Implement. Run: pass. Commit.

### Task 4: `sdk.plan.brain`, wiring, the example

**Files:** create `plugins/player-sdk/plan/Brain.PlayerSdk.js`; modify `plan/Plan.PlayerSdk.js` (drop `llm*`, export `brain`), `plan/Plans.PlayerSdk.js` (row `brain` calls `grant`), `PlayerSdk.plugin.js` (`useProvider(providerFromEnv())` at startup), `plugins/agent/mcp/Sdk.AgentMcp.js` and `plugins/bots/Control.Bots.js` (`brain` argument maps to `grant`), `Reasons.PlayerSdk.js` (remove `plan.llm.*`, add `plan.brain.*` and `llm.*`), `scripts/player-sdk-audit.cjs` and its test (the `llm` namespace rules plus a delete-one drill); create `plugins/bots/bot-scripts/LlmChatScript.plugin.js` (`llm_chat`: read new public chat, `sdk.llm.ask`, `write.say`) and `plugins/bots/plans/solo/llm_chat_solo.json` (category `world`, row `brain`); delete `plugins/bots/plans/llm-chatter.json`.

- [x] Write tests: `Brain.PlayerSdk.js` source names no group (`read.`, `queries.`, `write.`, `actions.`) and no `call(`; loaded with stubbed modules it never touches them at runtime; `grant` then `revoke` then `usage`; a plan row `brain` grants its bots; `tests/bot-scripts-no-admin.test.cjs` and the plan shape tests pass for the new script and plan.
- [x] Run: fail. Implement. Regenerate `API.md`. Run the broad subset (`player-sdk-*`, `bot-scripts-*`, `pvp-*`, `briefing`, `bank`): only the known bank failure. Commit.

### Task 5: docs and the live check

**Files:** `docs/player-sdk.md`, `docs/agents/bot-deployment.md` ("Giving a bot an LLM brain" rewritten around `sdk.llm`, grants and policy; keep "What a bot hears", which is current: no stress flag), `../AGENTS.md`, `../.agents/skills/tsps-bot-scripts-mcp/SKILL.md`, this handoff.

- [x] Write the docs. Report `API.md` size.
- [x] Live, dry run first: start the worktree server with `TSPS_LLM_PROVIDER=openai`, `TSPS_LLM_BASE_URL`, `TSPS_LLM_MODEL` for the user's Qwen server (values from the user, in the shell only), run `llm_chat_solo` on a bot with `dryRun`, then live; speak near it; say which model answered. Then the same with the Anthropic provider once a credential is available (T2). Done with the OpenAI-compatible provider (see Live checks); the Anthropic run is still open.

## T6: bots die by the player rules (done; the plan as it was carried out)

**Goal:** a bot's death follows the player route whoever kills it: items kept on death (risk, Protect Item, skull), untradeables, loot keys, graves, the drop going to the killer, blood money only through the player route.

**Found:** `plugins/bots/DeathLoot.Bots.js` takes every item of a bot that dies in the Wilderness (`event.handled = true`): untradeables skip the player rules, a bot killed by a bot or an NPC drops nothing, and it pays its own blood money. `PlayerDeath.ts` calls bot hooks nothing sets any more (`getCombatInteraction().handleDeath/handleDying`, `__botResolveRespawnLocation`). `KillStreaks.plugin.js` and `LootKeys.plugin.js` branch on `isPlayerBot`.

**Decisions:** remove `DeathLoot.Bots.js` and its registration; remove the dead bot hooks in `PlayerDeath.ts`; `KillStreaks` and `LootKeys` treat a bot as a player (their repeat-kill guard and per-player settings already apply), dropping their `isPlayerBot` branches. A bot's respawn is the player's.

### Task 1: the test

**Files:** test `tests/bot-death-player-rules.test.cjs`.

- [x] Write tests (one fixture: a bot and a player each carrying a tradeable weapon, an untradeable (a fire cape) and food, in level-20 Wilderness): unskulled with Protect Item the bot keeps 4 items like the player; skulled it keeps 1 (0 without Protect Item); its untradeable goes where the player's does; killed by a player, by a bot and by an NPC, its drop lands for the killer as the player's does; no blood money beyond what `KillStreaks` pays for the same kill of a player.
- [x] Run: the bot cases fail (bot drops nothing to a bot killer; untradeable vanishes).

### Task 2: one death route

**Files:** delete `plugins/bots/DeathLoot.Bots.js`; modify `plugins/bots/Bots.plugin.js`, `src/main/typescript/elvarg/game/task/impl/PlayerDeath.ts`, `plugins/combat/KillStreaks.plugin.js`, `plugins/items/LootKeys.plugin.js`.

- [x] Remove the code above; `npx tsc --build`; run the test: pass. Run the PvP goldens: re-record only if behaviour changed, and say so in the commit. Run `tests/killstreak*`, `tests/loot-key*`, `tests/*death*`. Commit.

## Gotchas learned

* `sdk.client.read.getGroundItems({radius})`, `sdk.client.actions.dropItem("Logs")` (by name), `sdk.client.actions.pickupItem("Logs")`; `sdk.client.read.getInventory()` returns `[{slot,id,name,count,amount}]`.
* The audit's method-body extractor skips names an admin method shares with a client method (`read.setAttribute` is a wrapper in `Reads.PlayerSdk.js` limited to `script:` keys).
* A shipped plan JSON file must be named after its id and its `requires` must list exactly its scripts/triggers; descriptions in plans must not contain the text `sdk.plan` or `sdk.admin` (the no-admin test greps them).
* `Plans.normalize` checks a row's `brain` (`Llm.normalizePolicy`, which also takes the old `"llm"` and `{ kind, mode, actions }` shapes and drops any credential); `Plans.PlayerSdk.js` grants it right after `deployBots` returns the spawned names, and `stop` revokes it for the run's bots and players.
* A script file must not even *mention* `sdk.plan` or `sdk.admin` in a comment: `bot-scripts-no-admin` and `bot-scripts-sdk-only` grep the source.
* Anything a bot says goes through the client chat packet, where text starting with `::` runs a command with the account's rights. The server strips `<` `>` and trims first, so `<::item` is a command too; `LlmTools.commandLike` reads text as the server does and a test fails if the server's rule changes. Use it for any new path from untrusted text to chat.
* There are two script entry points that build the script view: `Script.PlayerSdk.js` (`runScript`) and `ScriptRuntime.PlayerSdk.js` (`startTurnScript`, tick scripts). A change to what a script sees goes in both.

