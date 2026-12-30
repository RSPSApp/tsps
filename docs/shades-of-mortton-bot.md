# Shades of Mort'ton bot

The minigame is `server/plugins/minigames/ShadesOfMortton.plugin.js` and its units; what each takes from recordings and the Wiki is in its header.

The `shades_of_mortton` script (plan `shades_of_mortton_solo`) slays Loar shades in the streets until it has remains for all its pyre logs, burns them one by one on the nearest free pyre, picks the keys and coins off the stands, opens a bronze chest in the catacombs with every key, and banks and restocks in Burgh de Rott; about 500 ticks a round of nine remains. It needs the quest far enough for pyre logs. The places, logs, keys and chests are `sdk.data.server.bossFight("Shades of Mort'ton")` (`Facts.ShadesOfMortton.js`). It plays the shades of the streets only, not those of the catacombs and their better keys.
