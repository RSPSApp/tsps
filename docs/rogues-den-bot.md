# Rogues' Den bot

The minigame is `server/plugins/minigames/roguesden/`; what each unit takes from recordings is in its header.

The `rogues_den` script (plan `rogues_den_solo`) banks everything, has Brian O'Richard let it into the maze, follows a known way to the wall safes, cracks
one, banks what it finds and goes again; about 600 ticks a run. It stands on a trap only once the game has said it is disarmed, and blinds the last guard
with the flash powder that lies in that room. The way is `plugins/minigames/data/rogues-den-route.json`, read as
`sdk.data.server.bossFight("Rogues' Den").route` (`Facts.RoguesDen.js` says what each step means): the cheapest way over the maze's own collision,
obstacles and traps that comes no nearer than six tiles to any guard but the last. If the maze changes, `tests/rogues-den-bot.test.cjs` fails at the step.
