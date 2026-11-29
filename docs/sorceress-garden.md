# Sorceress's Garden

The minigame lives in `server/plugins/minigames/SorceresssGarden.plugin.js` with its units in
`server/plugins/minigames/sorceressgarden/`.

## Elementals

`Maze.SorceresssGarden.js` and `Routes.SorceresssGarden.js`. Evidence: rsprox captures,
recordings 1842, 1843 and 1863 (revision 227), which hold all 26 elementals.

- Routes: each walks a fixed loop, one tile a tick. The loops are the corner lists in
  `Routes.SorceresssGarden.js`; laps are 10 to 26 ticks. Elementals pass through each other.
- Sight: a player straight ahead (the way the elemental last stepped), 1 to 3 tiles off with
  line of sight, or on its tile. The Wiki gives the range ("two or fewer squares between them
  and the player"). 15 of the 25 recorded casts are explained by the straight line, with no
  recorded tick where a player stood in it unseen.
- Catch, by tick from the cast (the tick after the player is seen): the elemental stands,
  plays animation 5803 facing the player, projectile 109, spot animation 110 on the player
  and sound 187; +2 the message and fade to black (interface 174, script 948); +4 the teleport
  outside the gate; +5 fade back and sound 2727; +7 the fade interface closes.
- Not copied: the other 10 recorded casts are all summer's 1801 with a player who walked under
  or behind it. It turns to the player, casts one or two ticks later and in one case walks off
  its loop after them. Here a player on an elemental's tile is caught like any other.
- Ours: the player is movement-locked from being seen to the teleport (recorded clicks in that
  window did not move them). The patrols go back to their spawns when a garden empties.

## House shelves (beer glasses)

`Shelves.SorceresssGarden.js`: the four shelves (loc 21794, "Shelves", Search) on each floor of
the Sorceress's house give the empty beer glasses that sq'irkjuice is brewed into.

- rsprox captures, recording 3169 (four searches at 3319,3137,0): "You search the shelves ..."
  on the tick the player arrives, then three ticks later the find message and one beer glass in
  the backpack. Every search gives another glass; no animation or sound is sent.
- Wiki (Shelves (Sorceress's house)): "taking 4 ticks" (click to glass) and the messages
  `You search the shelves ...` and `... and among the strange paraphernalia, you find an empty
  beer glass.`
- Recorded difference: the recording's second message reads "...and among" with no space; the
  server uses the Wiki's text.
- Moving away during the search cancels it (the task is keyed to the player).
- Ours: with a full backpack the search ends with "You don't have enough inventory space." and
  no glass; neither source covers it.
