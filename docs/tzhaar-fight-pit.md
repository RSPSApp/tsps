# TzHaar Fight Pit

The minigame is `server/plugins/minigames/TzhaarFightPits.plugin.js`; its sources are in its comments.

## Bots

The `tzhaar_fight_pit` script waits in the waiting room, fights whoever is on it or stands nearest on the PvP engine until one is left, walks back out
when that is itself (the TokKul is handed over there), and fetches food from the bank when it has little left. A round takes two players: the plan
`tzhaar-fight-pit` logs a group in at the pit, and `tzhaar_fight_pit_solo` one bot that waits for others. The kit is the PvP kit of its `tier`
(`pvpKit: { game: "fight_pit" }`). What it knows is `Facts.TzhaarFightPits.js`, read as `sdk.data.server.bossFight("TzHaar Fight Pit")`.
