# Soul Wars

The game is `server/plugins/minigames/soulwars/` with its data, sources and calibrated values in
`server/plugins/minigames/data/soul-wars.json`.

## Recorded behaviour

From rsprox captures 79 and 3277 and local 1000302, 1000426 and 1000427:

- **Attack option.** Players get "Attack" on each other as a match starts. A ghost loses it for its 17 ticks and
  gets it back after them, and the end of the match removes it.
- **Activity bar.** It holds 800 and loses 3 a tick. These refill it (the net change on that tick):

| What the player did | Refill | Seen |
| --- | --- | --- |
| Hit a creature or an avatar for 0 | 10 | 1,009 of 1,028 ticks with a hit, with the row below |
| Hit a creature or an avatar for damage | 20 | |
| Drank a potion of power, used a bandage | 75 | 348 of 362 |
| Stood in a place as their team took it | 200 | 20 of 21 |
| Hit another player | none | 37 of 40 ticks without one |

Kills, bones, sacrifices and barricades fill the bar; that is calibrated.

## The bot

`soul_wars` (`plugins/bots/bot-scripts/minigames/SoulWars.BotScripts.js`) plays a match with what a player sees. The
lobby, the bases, the places and the supplies come from `sdk.data.server.bossFight("Soul Wars")`
(`soulwars/Facts.SoulWars.js`).

- It takes bandages and ten potions of power from its base, then plays its role: souls and the obelisk, the places its
  team lacks, or the enemy avatar once that is weak. With every place held it hunts souls.
- It watches its activity bar. When the bar runs low it drinks a dose, and without one it hits a soul.
- From far away it walks to a soul or an avatar before it clicks, because an attack click only finds a short way.
- Its default kit trains the skills outside combat to 25. The novice kit alone has a total level of 360, and the game asks for 500.

In three headless matches of twenty (2026-12-26) 55 of 60 bots were paid Zeal; the bar put the other five out.
