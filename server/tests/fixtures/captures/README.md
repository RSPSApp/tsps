# Capture fixtures

Each file here is one stretch of a live OSRS RSProx recording turned into what a test can replay and
compare against (`tests/capture-diff.cjs`). Nothing from the recording that identifies the player is kept:
no world host, account hash or client name, and the player's display name is written as `{player}`.

## Format

```json
{
  "source": { "recording": 1718, "sha256": "...", "revision": 227, "worldActivity": "Leagues V",
              "ticks": [7068, 7098], "firstChatboxTick": 7072,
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

## World fixtures

For clicks on the world (`cooks-assistant-1718-gathering.json`), each fixture holds `windows`, each a stretch
of ticks counted from its first tick:

```json
{
  "ticks": [2132, 2216], "from": [3165, 3301, 0],
  "inventory": { "1931": 2, "1947": 2 }, "varpsBefore": {},
  "locsAtStart": [ { "x": 3166, "z": 3303, "level": 0, "loc": 1522, "shape": 0, "rot": 0 } ],
  "actions": [ { "t": 22, "type": "loc", "op": 1, "loc": 24961, "x": 3166, "z": 3307, "msBeforeFlush": 157 } ],
  "ops": [ { "t": 23, "op": "tile", "x": 3166, "z": 3308, "level": 2 } ]
}
```

- `from` is where the player stood the tick before the window; `inventory` what they carried (inventory 93).
- `locsAtStart` are the locs other players had changed nearby when the window began (gates left open, trees
  felled): `loc` null for one taken away. A replay sets the world up the same way.
- `actions` are `loc` (OPLOC1-5: op, loc id and tile) and `walk` (MOVE_GAMECLICK: the tile).
- `ops` add `tile` (the player's tile, each tick it changed, from PLAYER_INFO), `sound` (SYNTH_SOUND, or a
  SOUND_AREA on a clicked loc or the player's tile, with its radius) and `loc_add`, `loc_del`, `loc_anim` on
  a clicked loc's tile. Leagues task and league-point messages are left out.

## Files

| File | Recording | Ticks | What |
| --- | --- | --- | --- |
| `cooks-assistant-1718.json` | rsprox.net 1718 (rev 227, Leagues V) | 7068-7098 | Cook's Assistant started and finished in one conversation, all three ingredients carried, the scroll closed |
| `cooks-assistant-1718-gathering.json` | rsprox.net 1718 (rev 227, Leagues V) | 1986-2005, 2132-2216 | Two wheat picks; the windmill's ladders, hopper and controls twice each, two pots of flour, the dairy cow |

Made by a converter outside this repository (`capture_events.py events <recording.bin> <rsprox protocol src>
<from> <to> --varps 29,101,904 --id 1718`; for world fixtures `world_fixture.py <recording.bin> <src> --window
1986:2005 --window 2132:2216 --varps 203,695 --id 1718`, which follows the player's tile through PLAYER_INFO
and the zone packets with RSProx's revision 227 decoders); the recording's sha256 is in `source`.
