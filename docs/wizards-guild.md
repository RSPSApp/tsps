# Wizards' Guild

The Wizards' Guild in Yanille ([Wiki](https://oldschool.runescape.wiki/w/Wizards%27_Guild)) has two double doors: west at
x 2584 and east at x 2597, each with leaves on y 3087 and 3088. Its code is
`server/plugins/achievements/diaries/ArdougneMagicGuildDiary.AchievementDiaries.js`, because entering is also the
Ardougne diary's "Enter the Magic Guild" task. `Doors.plugin.js` swings the leaves.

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
- **Following someone in.** An open door doesn't let an underlevelled player walk through after someone else: the
  guild's area blocks their inward step.

## Not matched yet

- Live closes the door 2 ticks after a player opens it (the same recording, ticks 1457-1459). Ours stays open for the
  usual 500 ticks, so the block on following players is what keeps them out.
- Ours: a player blocked while following someone gets no line. No recording shows that case.
