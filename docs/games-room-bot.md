# The Games Room bot

`games_room` walks down from Burthorpe castle into the Runesquares room, takes any challenge it is given, and challenges whoever is in the room itself after a short wait. On its turn it thinks for a tick or three and draws an edge: one that closes a square when there is one, otherwise one that leaves every square with two open sides or more, otherwise the one that gives the fewest squares away. It reads the board from the varps the client draws it from.

- `games_room_solo`: one player, who waits there for you or anyone else.
- `games-room`: two or more who play each other, and you when you challenge one.

Other players' requests are refused for a bot unless its script says `answersPlayers: true` (`Spawn.Bots.js`, "player:can-answer"): this script does, so a player's Challenge reaches it.

It plays Runesquares only. Draughts, Runelink and Runeversi draw their boards with client scripts.

Where the room and the board are is `sdk.data.server.bossFight("Burthorpe Games Room")` (`Facts.GamesRoom.js`).

Test: `server/tests/games-room-bot.test.cjs`: two bots walk in and play two games out on each of four seeds.
