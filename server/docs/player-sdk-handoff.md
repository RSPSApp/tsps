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
* **T3 done.** Every read is decoded from the frames a client is sent (locs, instance tiles, boats, players and NPCs, the own tile) or is static; the debt ratchet is at 0 and `OPEN` in `tests/player-sdk-audit.test.cjs` is empty. What remains read from the server is listed with its reason in `docs/player-sdk.md`, "What is left" (handles, the mapLayer instance, the NPC map, the agent MCP and plan branches, the transport), with the known gaps (live clipping for routes; undecoded `REGION_REPLACEMENT*`, `LOC_ANIM`, `LOC_MERGE`, `MOVEMENT_POSITION`, `SOUND`; content that sends raw frames past the sender's chat record).
* **Also fixed in the audit:** clicks are checked against what the client shows (an unshown loc option, hidden NPC/ground-item ops), multi-NPCs resolve from the client's varbits, gather picks the nearest tree by walk, not by straight line, `bot_plan` run of a saved plan no longer drops `setup`, a trade request reaches a bot as its `request` chat line, and a mirror that loses its place in the sync stream resyncs and logs once.
* **T4:** walk, gather, dialogue and the admin-vs-client read checked live over the agent MCP. PvP goldens re-recorded after the first-frame fix (a bot tracked before it had a world slot was synced as index 0 and never saw anyone). The broad subset passes except the known bank test; the full suite is still to run.
* **T5 (next, same branch): `sdk.llm` / `sdk.plan.brain`** from the spec the user supplied. Starts after this PR's review.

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
