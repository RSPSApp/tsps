# The Fishing Trawler bot

`fishing_trawler` (plan `fishing_trawler_solo`) takes swamp paste and ropes out of the chest at Port Khazard, crosses the gangplank and sails, alone or with whoever is aboard. At sea it drives the kraken off first, mends the net while it has rope, bails when the water is at 45% until it is down to 20%, fixes a broken rail and otherwise fills leaks. A bucket, axe or hammer it does not have it takes from the crates on the upper deck. Back ashore it looks in the net on the quay, which sends its share to the bank, and goes again until the paste or rope is gone. If the trawler sinks it climbs on a barrel and swims back.

The net rips about nine times a trip, seven of them by the kraken, so it carries fourteen ropes: with six it ran out and lost half the catch.

What is aboard, and what the trip's varbits say, is `sdk.data.server.bossFight("Fishing Trawler")` (`Facts.FishingTrawler.js`, from the plugin's own data).

Test: `server/tests/fishing-trawler-bot.test.cjs`: ten seeds alone bring it home with the full 255 contribution and twelve to fourteen fish.
