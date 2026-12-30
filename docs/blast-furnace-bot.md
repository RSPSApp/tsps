# The Blast Furnace bot

`blast_furnace` (plan `blast_furnace_solo`) works the dwarf-operated furnace under Keldagrim: it pays the coffer (and the foreman, under 60 Smithing), brings coal or tin until the pot has enough for a full load, then the ore, takes the bars out and banks them. It makes the best bar it has the level and the ore for, or the one it is told to, until the ore, the coins or the number of bars asked for is reached.

It reads the pot, the dispenser and the coffer from the furnace's own varbits. The bars, what goes into them and what the dwarves charge are `sdk.data.server.bossFight("Blast Furnace")`, from the plugin's own tables (`Facts.BlastFurnace.js`). Without ice gloves it waits for the bars to cool. Lead and cupronickel bars, manual worlds and coal bags are not covered.

Test: `server/tests/blast-furnace-bot.test.cjs`.
