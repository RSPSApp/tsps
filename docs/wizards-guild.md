# Wizards' Guild

The Wizards' Guild in Yanille ([Wiki](https://oldschool.runescape.wiki/w/Wizards%27_Guild)) has two double doors: west at
x 2584 and east at x 2597, each with leaves on y 3087 and 3088. Its code is
`server/plugins/achievements/diaries/ArdougneMagicGuildDiary.AchievementDiaries.js`, because entering is also the
Ardougne diary's "Enter the Magic Guild" task. `Doors.plugin.js` opens and shuts them.

## Getting in

- **66 Magic, boosts count.** Leaving and closing a door need nothing.
- **Under 66,** the door stays shut. The player turns to Wizard Distentor, who says why in a chat_left box with his
  head and no sound (rsprox captures: local recording 1002291, revision 242, tick 1449, a click on the north-west leaf,
  `magicguild_door_l` 1732 at 2584,3088). After a boost, the same player's next click on that leaf opened the door
  (tick 1457).
- **His line depends on the leaf.** The dialogue data (`npc-dialogues.json`, page Wizard Distentor) has a variant for
  each pair of leaves:
  - The north-west and south-east leaves (`magicguild_door_l`, `ObjectIdentifiers.MAGIC_GUILD_DOOR`): "You need a magic
    level of 66. The magical energy in here is unsafe for those below that level." This is the captured line.
  - The north-east and south-west leaves (`magicguild_door_r`): "You need a magic level of 66 for admittance to the
    guild. The magical energy inside the guild is unsafe for anyone below that level. For any other business please
    ring for attention." This line comes only from the Wiki transcript; no recording has it.
- **Through the door.** Open steps the player onto the clicked leaf's row if they stand beside it, then both leaves open
  inwards (synth 46), the player walks one tile through, and the door is shut two ticks later (rsprox 3139, revision 232,
  ticks 2427-2432; 911601, revision 241, ticks 327-331; the east door, opened by someone else, 3139 ticks 2497-2499).
  It is a pass-through gate in `Doors.plugin.js`, with a blocker in the doorway while it is open.
- **Following someone in.** The blocker stops anyone who didn't open the door, and the guild's area also blocks an
  underlevelled player's inward step.

## Not matched yet

- Ours: a player blocked while following someone gets no line. No recording shows that case.
