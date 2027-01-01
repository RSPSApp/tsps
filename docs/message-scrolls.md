# Message scroll locs

`server/plugins/objects/MessageScrolls.plugin.js` handles `Read` on locs whose only effect is
a message scroll: the plain one (`messagescroll`, 220, fifteen lines) or, where an entry's
`interface` says so, `messagescroll2` (221, twelve lines). Each entry in
`server/plugins/objects/data/message-scrolls.json` lists its locs, the recordings, an optional
`readRange` and the lines. `open(core, player, lines, name)` opens the same scrolls for an item
that reads as one (Santa's letter in the Christmas 2026 event); without a `name` it is the plain one.

- **Falador bank notice boards** (`fai_falador_noticeboard` 24098, `fai_falador_noticeboard2`
  24099; Falador east and west banks and their Kourend copies): Bank PIN advice. Read from up
  to 5 tiles away with a clear line, as the guide signposts are (`readRange` 5).
- **Varrock's Combat Scroll** (`fai_varrock_combat_scroll1_mirror` 5094): Ali Morrisane's
  "A Beginner's Guide to Killing Things". Normal reach: the player walks up to it.
- **The Stronghold of Security's Notice** (`sos_thankplayers` 7054, at 2349,5211 by the Cradle of Life): thanks to the
  players whose questions the 2018 rework took. `messagescroll2`; normal reach.

## Capture facts (rsprox captures)

- Every read of the plain scroll writes all fifteen `messcroll1`-`messcroll15` components, blanks included, then
  `toplevel_mainmodal_open` (2524) `[-1, -1]`, then `if_opensub` messagescroll (220) as the
  main modal. Busy (varbit 12393) goes 0 -> 1 the tick after the open and back to 0 when the
  scroll closes (241/1001398 ticks 254-256; 240/1001336 tick 3727). No animation or sound.
- Notice boards, reach: in 233/03237 the player stood at 3012,3357 and read 24099 at 3009,3356
  (3 tiles) at tick 1269, then 24098 at 3017,3358 (5 tiles) at ticks 1280, 1473 and 1484,
  without moving; each scroll opened that tick (the next for t1473). In 241/1001398 the player
  clicked 24099 from 3003,3365, walked, and the scroll opened on arriving at 3011,3357
  (tick 254).
- Combat Scroll, reach: in 232/03220 the player walked up to it each time, including from
  3251,3439 (3 tiles); in 240/1001336 it opened on arrival at 3254,3437.
- Notice: 232/03211 (normal world 367) ticks 643-646. Clicked from 2343,5217, six tiles away; the player ran up to
  2349,5212 and it opened the tick after the last step: `ms1`-`ms12`, blanks included, script 2524 `[-1, -1]`, then 221 as
  the main modal. Busy isn't written there at all. For the same scroll elsewhere (Glarial's tombstone) it goes to 1 the tick
  after the open and to 0 on the close: rsprox.com
  [e5579b81](https://rsprox.com/recordings/e5579b81dc9c42dcace916ba2d46b71b/?from=900&to=906#t902) t902-904 (revision 241,
  normal world 662) and [cb02245d](https://rsprox.com/recordings/cb02245d27f14bc1a5b372fa2eaf5110/?from=4110&to=4118#t4113)
  t4113-4117 (revision 241, normal world 394).

## Recorded differences

- Busy 1 is sent with the open, not a tick later, as `QuestRuntime.openLongScroll` does.
- A board further than 5 tiles away is not recorded: the walk stops at 5 tiles with a clear
  line, as for the signposts. Ours.
