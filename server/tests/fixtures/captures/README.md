# Capture fixtures

Each file here is one stretch of a live OSRS RSProx recording turned into what a test can replay and
compare against (`tests/capture-diff.cjs`). Nothing from the recording that identifies the player is kept:
no world host, account hash or client name, and the player's display name is written as `{player}`.

## Format

```json
{
  "source": { "recording": 1718, "sha256": "...", "revision": 227, "worldActivity": "Leagues V",
              "ticks": [7068, 7097], "firstChatboxTick": 7072,
              "varpsBefore": { "101": 47 }, "levelsBefore": { "7": 50 } },
  "actions": [ { "t": 2, "type": "resume", "widget": [231, 5], "sub": -1, "msBeforeFlush": 301 } ],
  "ops": [ { "t": 0, "op": "opensub", "group": 231, "into": [162, 565] } ]
}
```

- `t` counts ticks from the first chatbox interface the server opened (`firstChatboxTick`). The walk to
  the NPC is not compared: it depends on where the player stood.
- `actions` are the client's packets: `npc_option`, `resume` (RESUME_PAUSEBUTTON, `sub` -1 for a plain
  continue) and `close_modal`. `msBeforeFlush` is how long before that tick's packets left the server the
  click reached the proxy; a click only a few ms before was read the next tick.
- `ops` are the server's packets, decoded with revision 227's field orders: `opensub`, `closesub`, `text`,
  `npchead`, `playerhead`, `anim`, `item`, `script`, `message` (MESSAGE_GAME type and text), `jingle`,
  `varp` (only the varps asked for), `inv` (inventory 93 change per item) and `xp` (change per stat).
- `varpsBefore` and `levelsBefore` are the state the stretch started from, so a test can compare changes
  (quest points differ between accounts) and start a stat where a level-up would happen as live's did.

## Files

| File | Recording | Ticks | What |
| --- | --- | --- | --- |
| `cooks-assistant-1718.json` | rsprox.net 1718 (rev 227, Leagues V) | 7068-7097 | Cook's Assistant started and finished in one conversation, all three ingredients carried |

Made by a converter outside this repository (`capture_events.py events <recording.bin> <rsprox protocol src>
<from> <to> --varps 29,101,904 --id 1718`); the recording's sha256 is in `source`.
