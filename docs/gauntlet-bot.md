# Gauntlet bot

`gauntlet` (`server/plugins/bots/bot-scripts/minigames/Gauntlet.BotScripts.js`, the maze in `GauntletMaze.BotScripts.js`, the fight in
`Hunllef.BotScripts.js`) plays [the Gauntlet](gauntlet.md) run after run: Bryn, the maze, the Hunllef, the chest. What is made of what,
what gives it, and how the Hunllef shows what it does come from `sdk.data.server.bossFight("The Gauntlet")`
(`server/plugins/minigames/gauntlet/Facts.Gauntlet.js`, from the content's own tables).

- Parameters: `runs` (0 = until stopped), `armour` (basic, attuned, perfected), `fish`, `potions`, and `demis` (fight demi-bosses for
  perfected weapons).
- Plan: `gauntlet_solo`. The default setup needs Song of the Elves and brings nothing: the maze gives everything.

In the maze it works out what it is short of for the wanted armour, a bow, a staff, food and potions, and goes for the nearest thing that
gives some of it, or lights another room, those round the middle first. It stays with one goal until that is done or gives nothing for a
while. It goes home to the singing bowl when it can make its first weapon, when everything is there, or when time runs short.

Against the Hunllef it prays against the style it last turned to, holds the weapon it does not guard against, and each tick looks four
ticks ahead for where to stand: off a floor that is about to burn, away from the tornadoes, not under the boss. It takes a shot
whenever its weapon is ready, unless standing still for it costs more.

The Corrupted Gauntlet is not offered. Even with full attuned gear the bot won only 1 fight of 4 there: it needs perfected weapons, which it
cannot prepare in that maze's 750 ticks yet.
