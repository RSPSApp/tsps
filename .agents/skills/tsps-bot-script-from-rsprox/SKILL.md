---
name: tsps-bot-script-from-rsprox
description: Build a TSPS bot script from an RSProx log of a real client doing a task. Use when given an RSProx recording, transcript or packet log and asked to automate or reproduce what it shows.
---

# Bot script from an RSProx log

The player SDK is client-based: everything a script does is a client message (`sdk.client.write.*`, or
`sdk.client.actions.*` built from them), and everything it reads is what the server sent the client (`sdk.client.read.*`, decoded from
the same frames the log shows) or the cache and map. So a log of a real client doing the task is close to a spec: its
client messages are the writes, its server frames are what the reads see. Follow
root/server AGENTS.md and [server/docs/agents/bot-scripts.md](../../../server/docs/agents/bot-scripts.md).

## Handle the log

- Read it, but do not commit it or paste it into docs or a PR: logs carry account details. Keep
  only the facts the script needs (ids, option names, the order of actions).
- Check every id in it against the cache (`server/caches`): a live revision can be newer.
- The log is the client's side. It shows the clicks, not the server's rules; the server stays the
  authority, so a script built from it still has to check results.

## Steps

1. **Segment the log into actions.** Group consecutive client messages into what a player meant:
   walk to a place, click an object or NPC option, use an item on something, dialogue
   continue/choice, bank withdraw/deposit, wait for an animation. Note the gaps (ticks) between them
   and what each waited for (arrival, an item appearing, a dialogue opening, a level gain).
2. **Map each action to the four `sdk.client` groups** (`server/plugins/player-sdk/API.md` lists every call, grouped).
   - A whole action: `sdk.client.actions.walkTo`, `interactLoc`, `interactNpc`, `useItemOnLoc`, `useItemOnItem`,
     `talkTo` + `navigateDialog`, `openBank`/`withdrawItem`/`depositItem`, `attack`, `eatFood`...
   - A single click with no action around it: `sdk.client.write.*`, one client message each (`sdk.client.write.interactLoc`,
     `sdk.client.write.useItem`, `sdk.client.write.walk`...). The flat `sdk.send*` names are gone: a script that uses one throws and says the new name.
   - What the client was shown (an inventory update, a varbit, a dialogue, chat, an NPC in view): `sdk.client.read.*`. A frame
     the log shows that no read decodes yet (`REGION_REPLACEMENT*`, `LOC_ANIM`, `LOC_MERGE`, `MOVEMENT_POSITION`, `SOUND`
     are the known ones) is a gap in the mirror (`ClientView.PlayerSdk.js`), not a reason to read the server.
   - Identify objects and NPCs by name from the cache, not by the logged index or coordinates:
     indexes change and the script must work from another position.
3. **Find what is missing and extend the SDK**, as the guide's "When to extend the SDK" says, in the one group it belongs to:
   a click is a `sdk.client.write` (a `send<Name>` method on `PlayerSDK`, which becomes `sdk.client.write.<name>`, building its message
   with a `Messages.PlayerSdk.js` builder; the decoded message is in `server/src/main/typescript/elvarg/net/protocol/ClientProtocol.ts`);
   a read is a `sdk.client.read` built on the frames (`packets`) or the cache/map (`static`), classified in `READ_SOURCES`
   (`Reads.PlayerSdk.js`), never a live server read; a repeated sequence is a `sdk.client.actions` method. Every new method records a
   reason in `Reasons.PlayerSdk.js` (a test fails without one). A fact no client could know is plan data (a parameter or a
   chat message), never an `sdk` read. Regenerate `plugins/player-sdk/API.md` (`node scripts/player-sdk-api.cjs`) and test it.
4. **Turn the sequence into a loop with conditions**, not a replay: wait on state (`sdk.client.actions.waitForSettle`,
   `waitForInventoryItem`, `waitForCondition`), not on the logged tick gaps; check each `sdk.client.actions.*` result. A click is
   acted on at the player's turn, as in the log: read its effect after the action returns or a tick later, never on the next
   line. Handle the end states a log does not show (full inventory, no more objects, out of food, a dialogue, run energy out:
   a bot lives by the player rules).
5. **Make the variants parameters** (`params` with defaults: which object, which option, how many)
   and the requirements the plan's account `setup` (levels, items, place: a row's `setup` or a `default-<script>` plan), never
   the script's: a script checks what it carries and fails or waits.
6. **Try it over the agent MCP before writing the file**: `execute_code` the body on a test
   account set up to match the log's starting state (see the MCP skill). Compare with the log:
   same options clicked, same order, same items gained.
7. **Promote** it to `plugins/bots/bot-scripts/<Name>.script.js` with its `<script>_solo` plan in
   `plugins/bots/plans/solo/` (with a `category`), call `reload_scripts`, save the plan with `bot_plan op save` or let a restart load it, run it with `bot_plan op run`, and say in the PR
   what you ran and saw.

## Checks

- The script file uses only `sdk.client` and `sdk.data` (`tests/bot-scripts-sdk-only.test.cjs`, `tests/bot-scripts-no-admin.test.cjs`), and nothing outside
  `plugins/bots` and `plugins/player-sdk` changed for the bot: no hook, bot check or spawn
  in the content it plays.
- No ids, usernames, IPs or session data from the log remain in the repo.
- Members content has `members: true`.
