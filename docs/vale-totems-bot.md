# The Vale Totems bot

`vale_totems` (plan `vale_totems_solo`) takes five totems' worth of logs and bows out of Auburnvale's bank and goes round the nearest free sites. At each it claims the offerings of the last totem, builds one of the best wood it can, carves the three animals whose spirits are about and adds four decorations. Back at the bank it rummages through the offerings and banks what they give. When every site has a standing totem it waits for one to fall; when the logs or bows run out it claims what is left and stops.

The bows are made ahead: it does not fletch on the way. It does not walk the ents' trails for the experience and offerings they add, and it does not trade with Ranulph.

Where the sites are, which varbits say how each stands and what decorates which wood is `sdk.data.server.bossFight("Vale Totems")` (`Facts.ValeTotems.js`, from the plugin's own data). The default kit has every quest done, so it also has been to Varlamore and Kourend: without those varbits the ships there refuse it.

Test: `server/tests/vale-totems-bot.test.cjs`, with the ents walking.
