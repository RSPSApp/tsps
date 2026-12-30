# The Mahogany Homes bot

The contracts and their sources are in [construction.md](construction.md). The `mahogany_homes` script (plan `mahogany_homes_solo`):

1. packs a hammer, a saw, two steel bars, its runes and as many planks as fit at the bank nearest to it: those of the best tier (or the `tier` it is given) that its level and its planks allow;
2. asks the nearest contractor for a contract. A new worker goes to Amy first, and buys a house for 1,000 coins from an estate agent when the contractors ask for one;
3. goes to the client named in the answer, by teleport when it has the runes and that is quicker, else on foot;
4. repairs, removes and builds what the home's display varbits still ask for, on both floors, taking the home's own stairs;
5. speaks to the client for its pay, and starts again.

It does not spend its Carpenter points. Contractors, banks, homes, hotspots and the most planks a home can take are `sdk.data.server.bossFight("Mahogany Homes")` (`Facts.MahoganyHomes.js`), made from the content's own tables.
