# The golem crafting bot

`golem_crafting` (plan `golem_crafting_solo`) takes a bag of hunter furs from the Castle Wars bank, rubs a necklace of passage to Wyrmscraig, mines sunstone from the monolith, makes a core, and builds golems on the two plinths: base, four sides (clicking along for the faster strokes), core from the front, and the gift off the ground. With the furs gone it rubs a ring of dueling back to the bank for more.

The plinths, which side of each is its front, the furs and the varbits are `sdk.data.server.bossFight("Golem crafting")`, from the plugin's own tables (`Facts.GolemCrafting.js`). It does not use fur pouches or gem bags.

`Activity.GolemCrafting.js` now takes a repeated click on the plinth that names its option by text as well as by number, as the packet listener does: such a click used to cancel the stroke.

Test: `server/tests/golem-crafting-bot.test.cjs`.
