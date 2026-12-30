# Replays

A replay is a recording of the game that plays in the game client itself, in 3D: pause it, change its speed, jump in time, fly around
and follow anyone. The agent MCP makes them; the client opens them at `<client>/?replay`, without logging in.

## Recording

With `AGENT_MCP=1`:

| Tool | What it does |
| --- | --- |
| `replay_start` | Starts a recording of `players` (names, or `"all"` for the whole world) or of an `area` (`fromX`, `fromY`, `toX`, `toY`, `level`) |
| `replay_stop` | Saves it and returns the link |
| `replay_list` | Saved replays with their links, and the recordings that run now |

- One recording is one file, with a stream for each player. For a file per player, start a recording for each.
- `range` is what is recorded around each player: `"client"` (what their own client sees) or a number of tiles up to 64 (default 32).
- With `"all"`, players who log in later are recorded too. In an area, everyone is while they are in it; with nobody in it, nothing is.
- A player is in one recording at a time. "all" and areas pass over who is already being recorded.
- A recording saves itself when the last named player logs out, after `maxMinutes`, at 200 MB, and when the server stops.
- Recording changes nothing for the players: their client, script and view stay as they are.

Files are in `exports/replays/` (not in git). They hold what the player's client was sent, **private chat and bank included**: share
them with that in mind. The server gives them only to a client on the computer it runs on; elsewhere, open the file.

## Watching

| | |
| --- | --- |
| `?replay` | All saved replays; a `.tsreplay` file can be opened or dropped here too |
| `?replay=<name>` | Opens one directly |
| Space | Play or pause |
| `,` and `.` | 10 seconds back or on |
| `[` and `]` | The previous or next recorded player, at the same moment |
| W A S D, E, Q, drag | The free camera |

The bar shows two tick numbers; type in either to jump. **Tick** counts from the start of the replay. **World tick** is the server's
own number (`World.getProcessCycle()`, what the agent MCP's tools report), so a moment in a log can be found in the replay. It starts
over when the server restarts.

Known limits:

- The client draws the area around the player being watched, also with a recording of the whole world. Switch player to see elsewhere.
- A window that was already open when the recording began shows once the server changes it.
- A replay plays in the version of the game it was made with. In another version it can show wrong things, or stop with a message.

## How it works

- **Server:** `net/ClientRecorder.ts` gives a player's `PlayerSession` a second stream with its own sync state, so it holds complete
  packets whatever the player's client already knew. It starts with what a login sends (`clientSnapshot`). A plugin that sends custom
  content at login also answers the `client:content` event. `plugins/agent/mcp/Replays.AgentMcp.js` turns the ticks into the file; its
  top comment describes the format.
- **Client:** `custom/replay/ReplayPlayer.ts` hands a tick's packets to the normal connection code through a socket of its own
  (`ReplaySocket.ts`). Everything on screen runs on `clientNow()` (`common/utils/ClientClock.ts`), which a replay slows, speeds up or
  stops: time new world animations by it, not by `performance.now()`. A jump back, or to another player, plays that stream again from
  its start, unseen.

Tests: `server/tests/replay-recorder.test.cjs`, `client/tests/replay-file.test.ts`.
