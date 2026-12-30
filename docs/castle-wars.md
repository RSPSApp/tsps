# Castle Wars

The game is `server/plugins/minigames/castlewars/`.

## The bot

`castle_wars` (`plugins/bots/bot-scripts/minigames/CastleWars.BotScripts.js`) plays a whole game in one role. Both
castles (stairs, barriers, doors, stands) come from `sdk.data.server.bossFight("Castle Wars")`
(`castlewars/Facts.CastleWars.js`, read from the plugin's own tables), so there are no hand-drawn routes.

- One rule finds the way anywhere: out of the spawn room by its barrier, a floor up or down by the nearest stairs, and
  in or out by a door. A door opens from inside or for its own team. An attacker batters the large door down or picks
  the side door's lock.
- `flag` goes in by the side door and `attacker` by either. Both carry the standard home. `guard` holds its own stand
  and `doorman` the large door.
- A standard lying nearby is picked up by whoever is free.
- "The team is full" only means that the sides are uneven, so it tries again after a few seconds.
- After a game it logs the result and the tickets.

In five headless games (2026-12-26), four of ten a side and one of five, every bot was paid its tickets.
