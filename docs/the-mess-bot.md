# The Mess bot

The minigame is `server/plugins/minigames/TheMess.plugin.js` and its units; what is recorded and what is an approximation is in `Shared.TheMess.js`.

The `the_mess` script (plan `the_mess_solo`) walks to the Mess of Hosidius with an empty pack, picks the dish that pays most for the clicks it takes at the soldiers' present appreciation (the three bars, inventory 173), takes a batch of ingredients from the cupboards, cooks it step by step and serves it, then picks again. Leftovers of a batch are dropped, except what the next dish uses, such as the bowls the dough gave back. The stations, dishes and steps are `sdk.data.server.bossFight("The Mess")` (`Facts.TheMess.js`, made from the content's own recipes). At 70 Cooking 25 dishes take about 460 ticks.
