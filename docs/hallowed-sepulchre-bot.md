# Hallowed Sepulchre bot

`hallowed_sepulchre` (`server/plugins/bots/bot-scripts/minigames/HallowedSepulchre.BotScripts.js`, the traps in
`SepulchreTraps.BotScripts.js`) runs [the Hallowed Sepulchre](hallowed-sepulchre.md) again and again: down the lobby stairs, floor by floor,
and out by the obelisk, or on floor 5 with what the Grand Hallowed Coffin holds.

- Parameters: `runs` (0 = until stopped) and `floors` (the lowest floor to go down to). It also turns back where its Agility ends.
- Plan: `hallowed_sepulchre_solo`. The default setup is 95 Agility, 85 Thieving, graceful clothes, stamina potions and a lockpick.
- It does not loot the coffins on the way, and takes only the ways that need no other skill.

The floors come from `sdk.data.server.bossFight("Hallowed Sepulchre")` (`server/plugins/minigames/hallowedsepulchre/Facts.HallowedSepulchre.js`),
which builds them with the run's own code: the way from each start to the stairs, and every trap with its tiles and its cycle. A trap
whose timing changes in the content changes for the bot when the data is exported again (`node scripts/player-sdk-data.cjs`).

A cycle counts from the message that begins the floor, which a player sees too. So the bot knows when each fire, sword and lightning bolt
strikes; which lanes a crossbow shoots down it can only see once the bolts fly. Each tick it searches 14 ticks ahead for the steps that
bring it furthest without being caught, and weighs a hit as 25 ticks lost.
