# Woodcutting

Trees, axes and logs are `server/plugins/skills/Woodcutting.plugin.js`; units with their own rules sit in
`server/plugins/skills/woodcutting/`. XP bonuses: [woodcutting-xp.md](woodcutting-xp.md); the guild:
[woodcutting-guild.md](woodcutting-guild.md); Vampyrium's sap trees: [bloodwood-trees.md](bloodwood-trees.md).

## Rolls and the skilling timer

- **First roll:** with the skilling timer clear, 2 ticks after the swing message, then every 4 ticks (rsprox
  captures: oak 1297, willow 293, maple and yew 1850). A row's `firstRollTicks` and `actionTicks` override them
  (sulliusceps).
- **The timer carries over:** every roll sets the player's skilling timer to the next roll's tick. A click on this
  tree or another while it runs rolls when it runs out: on the click's own tick (the swing and the log together) or
  a tick after it, never the clear timer's 2. Clicking a tree again never rolls sooner than every 4 ticks.
  Main-game rsprox captures: 1540 t116-122, an oak clicked on every tick, logs at 114, 118 and 122; 1540 t118,
  4072 t107, 105423 t862 and t2027, 105424 t107, a re-click on the tick the timer runs out, the log with the swing.
- **A felled tree leaves no timer:** the next tree's first roll is 2 after its swing, even when the felling roll's
  interval had not run out (363 main-game captures, none on the old beat).
- **Tick manipulation** (Wiki [Tick manipulation](https://oldschool.runescape.wiki/w/Tick_manipulation), the
  skilling timer): an action that delays the skilling timer (`skills:delay`, `SkillActions.delaySkilling`; a knife
  on teak or mahogany logs, 3 ticks) replaces the interval the last roll left with its own, so a tree clicked
  meanwhile rolls when it runs out: used on the tick of each log, 3-tick woodcutting. While the timer is still
  running a delay does nothing (Wiki: it is set "if the timer is not positive"), so a delay used partway through the
  axe's interval doesn't push the roll back and one already running is not extended. Tests: `server/tests/woodcutting-emote-interruption.test.cjs`.

## Logs handed over on Miscellania and Etceteria
- Maples on Miscellania go to Lumberjack Leif: "You get some maple logs and give them to Lumberjack Leif.", no log and no
  log count, experience as usual (rsprox 227/910508 ticks 2764-7704). He says "Thanks!" when the log raises approval.
- Etceteria's evergreens, teaks and mahoganies go to Carpenter Kjallak and only give experience (Wiki, Etceteria). His line and
  thanks are ours, as Leif's. Managing Miscellania answers `woodcutting:hand-over`.

## Free worlds

- A free world's trees are the normal tree, oak, willow, maple and yew (Wiki, Free-to-play). A tree whose log is a members' item is
  refused there: "You need to be on a members' world to chop down this tree." (ours, no recording shows it). It matters for the two
  magic trees by the Mage Training Arena, which stand on free land; the Wiki's
  [Magic tree](https://oldschool.runescape.wiki/w/Magic_tree) page calls them members' as well.

## Not done

- One skilling timer is shared by Mining, Woodcutting and Fishing (`plugins/skills/SkillingTimer.js`, docs/mining.md), a
  rod at a deep sea shoal included, so a roll in one delays the first roll in another. No capture shows 3-tick
  woodcutting or a switch between gathering skills.
- One main-game re-click on a standing tree (1637 t5916, its swing a tick after the click) started afresh at +2,
  against the 6 that kept the timer. Leagues V and VI captures show many more such restarts (about a third of
  re-clicks, every one with the swing a tick or two after the click); their cause is not known.
- A level-up box seems to hold the timer while it is open (Leagues V 1723 t925: a log with the swing 6 ticks after
  the last one); here the timer runs on and a box closed late starts afresh.
