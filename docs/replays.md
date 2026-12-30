# Replays

A replay is a recording of the game that plays in the game client itself, in 3D: pause it, change its speed, jump in time, fly around
and follow anyone. The agent MCP makes them; the client opens them at `<client>/?replay`, without logging in.

## Recording

With `AGENT_MCP=1`:

| Tool | What it does |
| --- | --- |
| `replay_start` | Follows `players` (names, or `"all"` for the whole world), or records a place: `area` (`fromX`, `fromY`, `toX`, `toY`, `level`) |
| `replay_stop` | Saves it and returns the link |
| `replay_list` | Saved replays with their links, and the recordings that run now |

- One recording is one file, with a stream for each player. For a file per player, start a recording for each.
- `range` is what is recorded around each player: `"client"` (what their own client sees) or a number of tiles up to 64 (default 32).
- With `"all"`, players who log in later are recorded too.
- An area is recorded from start to stop, also with nobody there, and everyone in it from their own view too, while they are in it. It is
  at most 97 by 97 tiles, what the client can draw at once; record a larger place as several areas.
- A player is in one recording at a time. "all" and areas pass over who is already being recorded.
- A recording saves itself when the last named player logs out, after `maxMinutes`, at 200 MB, and when the server stops.
- Recording changes nothing for the players: their client, script and view stay as they are. An area does change one thing in the world:
  it is awake while it is recorded, so its NPCs walk about as with a player near.

Files are in `exports/replays/` (not in git). They hold what the player's client was sent, **private chat and bank included**: share
them with that in mind. The server gives them only to a client on the computer it runs on; elsewhere, open the file.

## Watching

| | |
| --- | --- |
| `?replay` | All saved replays; a `.tsreplay` file can be opened or dropped here too |
| `?replay=<name>` | Opens one directly |
| Space, K | Play or pause |
| J and L (or `,` and `.`) | 10 seconds back or on |
| `<` and `>` | Slower or faster |
| F | Full screen (not with the free camera, which flies with it); the bar hides while the mouse is still |
| `[` and `]` | The previous or next recorded player, or the area, at the same moment |
| Click a recorded player | Watch them, their interface included; "Back to area" returns to the overview |
| W A S D, E, Q | Fly with the free camera |
| Arrow keys | Turn the camera |

**World tick** in the bar is the server's own number (`World.getProcessCycle()`, what the agent MCP's tools report), so a moment in a log
can be found in the replay: type one to jump to it, or step with the up and down keys. It starts over when the server restarts. The
settings (the gear) have the speed, the game interface on or off, and the tick counted from the start of the replay.

Known limits:

- The client draws the area around the player being watched, also with a recording of the whole world. Switch player to see elsewhere.
- A window that was already open when the recording began shows once the server changes it.
- A few plugins send an effect only to players within a distance of their own; at the edge of a large area it can be missing.
- A replay plays in the version of the game it was made with. In another version it can show wrong things, or stop with a message.

## How it works

- **Server:** `net/ClientRecorder.ts` gives a player's `PlayerSession` a second stream with its own sync state, so it holds complete
  packets whatever the player's client already knew. It starts with what a login sends (`clientSnapshot`). A plugin that sends custom
  content at login also answers the `client:content` event. `plugins/agent/mcp/Replays.AgentMcp.js` turns the ticks into the file; its
  top comment describes the format.
- **Area:** `recordArea` puts an observer in the world (`World.addObserver`): a viewer without a character, outside the player list, that
  is sent what a player there would be. Its stream has no interface.
- **Client:** `custom/replay/ReplayPlayer.ts` hands a tick's packets to the normal connection code through a socket of its own
  (`ReplaySocket.ts`). Everything on screen runs on `clientNow()` (`common/utils/ClientClock.ts`), which a replay slows, speeds up or
  stops: time new world animations by it, not by `performance.now()`. A jump back, or to another player, plays that stream again from
  its start, unseen.

Tests: `server/tests/replay-recorder.test.cjs`, `client/tests/replay-file.test.ts`.
