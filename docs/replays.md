# Replays

A replay is a recording of the game that plays in the game client itself, in 3D: pause it, change its speed, jump in time, fly around
and follow anyone. Every player can record themselves with `::record`, and the agent MCP can record players, places and the whole world.
The client opens recordings without logging in, also live while they are still being recorded.

## Recording yourself

For every player, also without the agent MCP:

| Command | What it does |
| --- | --- |
| `::record start` | Records what your own client shows until you stop it. A message in the chat says so every minute |
| `::record start 60` | Stops and saves by itself after 60 seconds |
| `::record start hide` | Without the messages every minute; `::record start 60 hide` does both |
| `::record stop` | Saves it, as `<your name>-1` and so on |
| `::replays` | Opens your own replays in a new tab, to watch, mark, rename, download or delete |

- Download the file with `::replays` and check it for private information before attaching it to an issue. The server removes personal files after 24 hours, checking at startup and every minute.
- Personal recordings stop on logout, after 10 minutes or at the raw stream budget (8 MiB, checked every five seconds). A saved file may contain up to 16 MiB including custom content and annotations.
- Up to eight personal recordings can run or finish saving at once. The server reserves space for five files per player and 64 personal files in total. Delete old files after downloading them to free storage.
- A player the agent is recording cannot start one of their own until that has ended.

## Recording with the agent MCP

With `AGENT_MCP=1`:

| Tool | What it does |
| --- | --- |
| `replay_start` | Returns the link right away, to watch live. Follows `players` (names, or `"all"` for the whole world), or records a place: `area` (`fromX`, `fromY`, `toX`, `toY`, `level`) |
| `replay_stop` | Saves it and returns the link |
| `replay_event` | Marks a moment as an event on the timeline, while recording or later (`worldTick`), with what to `highlight` in the world, and returns a link that opens there; also changes or removes one |
| `replay_events` | The events of a replay, the agent's and the person's, with world tick, text, player and tile |
| `replay_list` | Saved replays and the recordings that run now, with their links |

- One recording is one file, with a stream for each player. For a file per player, start a recording for each.
- `range` is what is recorded around each player: `"client"` (what their own client sees) or a number of tiles up to 64 (default 32).
- `sound` (default on) records sound effects, jingles and music as each recorded player hears them, at their own volumes: a player who
  muted the game gives a silent replay. It adds very little to the file. The song that plays when the recording starts begins from its start.
  `sound: false` makes a silent replay. Pausing pauses the sound.
- With `"all"`, players who log in later are recorded too.
- An area covers up to 97 by 97 tiles. By default only the observer records the scene, without any player's private interface.
  Set `perspectives: true` to include visitors’ individual views inside the area. Also set `followOutside: true` to keep recording them after they leave.
- A player is in one recording at a time. "all" and areas pass over who is already being recorded.
- A recording saves itself when the last named player logs out, after `maxMinutes`, at 200 MB, and when the server stops.
- Recording changes nothing for the players: their client, script and view stay as they are. An area does change one thing in the world:
  it is awake while it is recorded, so its NPCs walk about as with a player near.

Files in `exports/replays/` can contain **private chat, bank contents and other sensitive messages**. The password-change confirmation omits the password. Older recordings may contain it. Admin commands such as `::ipban` and `::ipmute` can display IP addresses. Review the file before sharing it.

## Who can see what

| Who | Sees and changes |
| --- | --- |
| The local client using the agent MCP link with `AGENT_MCP=1` | Every recording |
| A player who typed `::replays` (`?replays`) | The same page with only what they recorded themselves |
| Anyone else | Nothing. A `.tsreplay` file they were given opens from the page, in their own browser: it is not sent to the server |

The game port only serves personal recordings. The `::replays` link contains a one-use code valid for one minute. The tab exchanges it for a key sent in the Authorization header. Closing the tab, restarting the server or reaching 30 minutes ends access. Type `::replays` again to reconnect. Each key permits ten changes per ten seconds. Each replay can hold 200 events.

For developer access, use the link from `replay_list`. It includes the worktree's `replayPort`. Only the loopback MCP listener serves this view, and it checks the client origin. Do not forward that listener through a public proxy.

**A file from someone else** holds game packets and text, nothing that runs. While a replay is open no page opens by itself, whatever the file says.
A file that is broken, or that would unpack to far more than a recording can be, is refused with a message.

Everyone is packed together, a minute at a time (Zstandard), as players near each other are sent much the same: 3.5 minutes with 60
players is about 1.5 MB. Replays from before that (format 1) still open.

## Watching

| | |
| --- | --- |
| `?replay` | The recordings that run now, to watch live or to stop and save, and all saved replays, to open, rename, download or delete. A `.tsreplay` file can be opened or dropped here too |
| `?replays` | The same, for a player's own recordings; `?replays=<name>` and `&event=` work as below |
| `?replay=<name>` | Opens one directly, also one that is still being recorded. After a rename the old link no longer works |
| `?replay=<name>&event=<number>` | Opens it at an event, on the player it is about |
| Space, K | Play or pause |
| `,` and `.` | One tick back or on, and pause there |
| J and L | 10 seconds back or on |
| `<` and `>` | Slower or faster |
| M | Mark this moment as an event |
| B and N | Previous and next event |
| F | Full screen; the bar hides while the mouse is still |
| `[` and `]` | Follow the previous or next recorded player, at the same moment |
| Arrow keys | Turn the camera, also while paused |
| W A S D | Fly; from someone followed too, and Center on the screen returns to them |
| E, Q | Up and down, while flying |
| Scroll wheel | Zoom in or out; with Free, move closer or further |

A recording under way opens at what happens now, a second or two behind the game, with a red **LIVE** in the bar. Pause it, go back or
slow it down as any replay, while the recording goes on: **GO LIVE** returns to now. Live itself always plays at 1x; other speeds are
for behind it, and catching up puts it back to 1x. When the recording stops it stays open, as the
saved replay.

The bar switches between two views:

| | Follow | Free |
| --- | --- | --- |
| Camera | On a player or NPC, picked from the list beside the switch | Flies around |
| Interface | The recorded player's own; an NPC, or a player who was not recorded, has none | None |
| Shows | What was near the followed player | The whole recorded area. Without one: what was near the player followed last |

The map button (with Follow and with Free) opens the world map with a dot for every recorded player, wherever they are, and for whoever
else is near. Drag to move, scroll or use + and − to zoom. Click a dot to open the list of players with that one on top, and Follow them.
Recordings made before the map have no saved positions: their map shows only who is near. Esc closes it.

With Free, click a recorded player to follow them. Follow goes back to who was followed last. When a player's recording ends (they logged
out, or left an area with `followOutside: false`), a message on the screen says so and the view goes to Free, or without an area to another player who is still there.

**Events** are moments marked on the timeline: yellow dots by the agent, blue ones by the person watching. Click one to jump there, or pick it
from the Events list, which also copies, renames and deletes them. Each has a number that stays its own, so both sides can name it: "look at
event 3 in general-graardor". The agent reads the text, the world tick, who was followed and where they stood, and what was highlighted, not the picture; it is not told of
a new event, it looks when asked. Events are kept in the replay file, so they come along with a shared one; there they can be read, not changed.

An event can **highlight** things. The form can be dragged by its title when it is in the way. While the form of a new event is open, click an NPC, player, object or tile in the world to give it a blue
outline, and click it again to undo that; when things overlap, the game's right-click menu has a line for each (with an interface on the
screen, so while following a player). The agent does the same with `highlight`. Whoever jumps to the event sees the outlines and its text, until about three seconds after the replay plays on.

**The interface** of the followed player can be highlighted too: an item, an orb, a tab, a button, a line of text. While the form of a
new event is open and you follow someone, what a click would take gets a dashed outline; a tab's button still switches tabs, so click the
open one to highlight it. Such a highlight belongs to the player of the event: it shows while following them, and opening the event goes
to them and opens the tab. The agent gives a `component` (`orbs:healthbutton`) or an `item` id instead, with `player` on the event.

**Sound** can be turned off and on with the speaker button in the bar. It is greyed out for a replay recorded with `sound: false`.

### Finding and fixing a bug with a replay

1. Record while it goes wrong, or ask the agent to (`replay_start`).
2. Watch, pause where it goes wrong, press M, say what is wrong and click what it is about. The agent can mark moments itself too.
3. Ask the agent to look: "look at event 2 in general-graardor". It reads the text, the world tick, the player, the tile and the highlights,
   and finds the same moment in its logs and the code. It does not get the picture, so say in the text what you see.
4. After the fix, have the same thing recorded again, with an event at that moment. An old replay keeps showing the bug: it is what was
   sent then.

**The tick** in the bar is the server's own number (`World.getProcessCycle()`, what the agent MCP's tools report), so a moment in a log
can be found in the replay: type one to jump to it, or step one tick at a time with the arrows beside it (hold one to keep going). It starts over when the server restarts. Over
the timeline the label also has the tick counted from the start of the replay.

Known limits:

- The client draws the area around the player being watched, also with a recording of the whole world. Switch player to see elsewhere. Flown
  far out of it there is only black, and turning the camera shows no difference: Center, or Follow, brings you back.
- A window that was already open when the recording began shows once the server changes it.
- A few plugins send an effect only to players within a distance of their own; at the edge of a large area it can be missing.
- A jump replays everything before it, unseen, so that nothing is lost: chat, open windows, items. It takes longer further into a recording: about
  a second after half an hour of one player, two after an hour.
- `::replays` needs a client on a web page that reaches the server directly: not the desktop app, nor a world that is hosted from a browser.
- A replay plays in the version of the game it was made with. In another version it can show wrong things, or stop with a message.

## How it works

Also in the file is a stream of the recorded players' tiles at each tick, for the map. Older files lack it and still open; an older page
skips it.

- **Server:** `net/ClientRecorder.ts` gives a player's `PlayerSession` a second stream with its own sync state, so it holds complete
  packets whatever the player's client already knew. It starts with what a login sends (`clientSnapshot`). A plugin that sends custom
  content at login also answers the `client:content` event. `plugins/tools/replays/Recordings.Replays.js` turns the ticks into the file; its
  top comment describes the format. Beside it are the commands and the keys; `plugins/agent/mcp/Replays.AgentMcp.js` has the agent's tools. Who watches live asks it twice a second for what is new (`/services/replays/<name>/live?from=<tick>`).
  Saves and edits use asynchronous file operations. The separate replay service handles changes. The public content API remains read-only.
- **Area:** `recordArea` puts an observer in the world (`World.addObserver`): a viewer without a character, outside the player list, that
  is sent what a player there would be. Its stream has no interface.
- **Client:** `replay/ReplayPlayer.ts` hands a tick's packets to the normal connection code through a socket of its own
  (`ReplaySocket.ts`). Everything on screen runs on `clientNow()` (`common/utils/ClientClock.ts`), which a replay slows, speeds up or
  stops: time new world animations by it, not by `performance.now()`. A jump back, or to another player, plays that stream again from
  its start, unseen: until its last ticks nothing is drawn and no player models are built (`setPassingOver`).

Tests: `server/tests/replay-recorder.test.cjs`, `client/tests/replay-file.test.ts`.
