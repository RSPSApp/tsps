# The Giants' Foundry bot

`giants_foundry` (plan `giants_foundry_solo`) makes swords for Kovac: it takes a commission, sets the mould that suits it best of those it knows, fills the crucible with 28 bars from the bank there, pours, cools and picks up the preform, then works it at the hammer, grindstone and polishing wheel. It heats and cools it at the lava pool and waterfall to stay in the zone of the tool asked for, hits the sweet spots, and hands the sword in, until the bars are gone or the number of swords asked for is made.

The commission, the mould, the heat, the progress and the zones are read from the foundry's own varbits and scripts. What each mould part scores, the metals and how wide the zones are is `sdk.data.server.bossFight("Giants' Foundry")`, from the plugin's own tables (`Facts.GiantsFoundry.js`). Without ice or smiths gloves it cools the preform with a bucket of water. Buying from the reward shop is not covered.

Test: `server/tests/giants-foundry-bot.test.cjs`.
