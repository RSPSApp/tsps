---
name: tsps-bot-script-from-rsprox
description: Build a TSPS bot script from an RSProx log of a real client doing a task. Use when given an RSProx recording, transcript or packet log and asked to automate or reproduce what it shows.
---

# Bot script from an RSProx log

The player SDK is client-based: everything a script does is a client message, and everything it
reads is what a client sees. So a log of a real client doing the task is close to a spec. Follow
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
2. **Map each action to the SDK, lowest fitting layer first.**
   - A whole action: `actions.walkTo`, `interactLoc`, `interactNpc`, `useItemOnLoc`, `useItemOnItem`,
     `talkTo` + `navigateDialog`, `openBank`/`withdrawItem`/`depositItem`, `attack`, `eatFood`...
     (`server/plugins/player-sdk/API.md` lists them all).
   - A single click with no `actions.*` wrapper: `sdk.send*` (`sendInteractLoc(x, y, id, option)`,
     `sendUseItem`, `sendWalk`...).
   - Identify objects and NPCs by name from the cache, not by the logged index or coordinates:
     indexes change and the script must work from another position.
3. **Find what is missing and extend the SDK**, as the guide's "When to extend the SDK" says: a
   missing read or click goes into `sdk.*`, a repeated sequence into `actions.*`; a fact no client could
   know is plan data (a parameter or a chat message), never an `sdk` read. A client message with no `send*` yet is usually the gap: add the `send*`
   next to the others (the decoded message is in `server/src/main/typescript/elvarg/net/protocol/ClientProtocol.ts`),
   regenerate `plugins/player-sdk/API.md`, test it.
4. **Turn the sequence into a loop with conditions**, not a replay: wait on state (`waitForSettle`,
   `waitForInventoryItem`, `waitForCondition`), not on the logged tick gaps; check each `actions.*` result;
   handle the end states a log does not show (full inventory, no more objects, out of food, a dialogue).
5. **Make the variants parameters** (`params` with defaults: which object, which option, how many)
   and the requirements account `setup` (levels, items, place), not silent assumptions.
6. **Try it over the agent MCP before writing the file**: `execute_code` the body on a test
   account set up to match the log's starting state (see the MCP skill). Compare with the log:
   same options clicked, same order, same items gained.
7. **Promote** it to `plugins/bots/bot-scripts/<Name>Script.plugin.js`, restart, run it with
   `bot_plan op run`, and say in the PR what you ran and saw.

## Checks

- The script file uses only the SDK (`tests/bot-scripts-sdk-only.test.cjs`), and nothing outside
  `plugins/bots` and `plugins/player-sdk` changed for the bot: no hook, bot check or spawn
  in the content it plays.
- No ids, usernames, IPs or session data from the log remain in the repo.
- Members content has `members: true`.
