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
  and the player"). 13 of the 25 recorded casts are the straight line alone, with no recorded
  tick where a player stood in it unseen.
- One at a time: from seeing a player until their teleport an elemental sees nobody else, and
  walks its loop on after the cast. Wiki, Sorceress's Garden, Trivia ("could only catch one
  player at a time") and Mass worlds; no recording shows two players near one elemental.
- Catch, by tick from the cast (the tick after the player is seen): the elemental stands,
  plays animation 5803 facing the player, projectile 109, spot animation 110 on the player
  and sound 187; +2 the message and fade to black (interface 174, script 948); +4 the teleport
  outside the gate; +5 fade back and sound 2727; +7 the fade interface closes.
- Not copied: the other 12 recorded casts follow a player running onto or behind summer's
  1801 (10) or 1802 (2: recording 1842 ticks 2719-2721, recording 1843 ticks 508-510). The
  elemental turns back to the player, then casts one or two ticks later; 1801 once walks off its
  loop after them. Here a player on an elemental's tile is caught like any other, from where the
  elemental stands and a tick sooner. Recording 1863 also has 5799 stand three ticks after a
  cast, which other recorded casts do not; not copied.
- Ours: the player is movement-locked from being seen to the teleport (recorded clicks in that
  window did not move them). The patrols go back to their spawns when a garden empties.

## Being asked for juice

The apprentice and the minigame teleport need the player to have asked Osman or, after Beneath Cursed
Sands, Selim for something to do. Selim, from
[RSProx recording 3170](https://rsprox.net/download/3170) (revision 232, normal world 367):

- Before the ask his menu is "Is there anything I can help you with?", the Keris and "I'm good,
  thanks." (t4457). The player says the first (t4459, head animation 588); with his answer varbit 3329
  (`osman_want_pomes`) goes from 0 to 1 (t4461), and his sq'irk questions follow (t4462).
- From then on "I'd like to talk about sq'irks." stands in that option's place (t4477).
- Ours: his transcript's two branches for "I'd like to talk about sq'irks." are told apart by whether
  the player carries juice, as they say; the recording never takes that option. The varbit is sent for
  Osman's ask too, and at login.

## House shelves (beer glasses)

`Shelves.SorceresssGarden.js`: the four shelves (loc 21794, "Shelves", Search) on each floor of
the Sorceress's house give the empty beer glasses that sq'irkjuice is brewed into.

- [RSProx recording 3169](https://rsprox.net/download/3169) (revision 232, normal world 367), four
  searches at 3319,3137,0:

  | | Last step | "You search the shelves ..." | "...and among the strange paraphernalia, you find an empty beer glass." and the glass |
  | --- | --- | --- | --- |
  | Walked up | t128 | t130 | t133 |
  | Already there | | t215, t221, t227 | t218, t224, t230 |

  Both messages are spam. A player who walked there waits out the arrive delay
  (`server/plugins/objects/ArriveDelay.js`), one already on the tile does not. Every search gives
  another glass; no animation or sound is sent.
- Wiki (Shelves (Sorceress's house)): "taking 4 ticks". It writes "... and among" with a space; the
  server sends the recording's text.
- Ours: moving away during the search, a teleport included, or a logout ends it with no glass.
- Ours: with a full backpack the search ends with "You don't have enough inventory space." and
  no glass; neither source covers it.

## Bots

The `sorceress_s_garden` script (plan `sorceress_s_garden_solo`) plays the best garden its Thieving opens (or the one asked for). At the gate it waits until
`Patrols.BotScripts.js` finds a way on which no elemental ever sees it, tick by tick from where each stands on its round, and follows it: 10 summer
sq'irks, 5 glasses and 15,000 Thieving XP in about 670 ticks. It drinks stamina, because a player who runs dry half way stands where it did not plan to.
What it knows is `Facts.SorceresssGarden.js`, read as `sdk.data.server.bossFight("Sorceress's Garden")`.
