# PvP Arena bot

`pvp_arena` (`server/plugins/bots/bot-scripts/minigames/PvpArena.BotScripts.js`) plays the ranked 1v1 duels of the
Emir's Arena with what a player sees. The panel, the staging area steps, the supply chest, the ways out and the lines at
the end come from `sdk.data.server.bossFight("PvP Arena")` (`server/plugins/minigames/duelarena/Facts.DuelArena.js`).

- On the arena's grounds it opens the PvP Arena panel from the Grouping tab, finds the official 1v1 Duels group and signs up.
- When it is invited it takes the staging area steps in the hospital and says it is ready at the supply chest.
- It waits for the count, then fights on the PvP engine with the week's build. The arena hands out the gear.
- The winner leaves by the trapdoor, the loser by the portal. It logs what the duel did to its rank and its points.
- With `again` it signs up for the next duel.

A duel needs two signed-up players, so `pvp_arena_solo` waits until somebody else signs up. The `pvp-arena` plan brings
in bots while a real player is on the arena's grounds.
