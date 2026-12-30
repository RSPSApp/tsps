# Tai Bwo Wannai Cleanup

Plugin: `server/plugins/minigames/TaiBwoWannaiCleanup.plugin.js` and `taibwowannaicleanup/`; the numbers and their sources are in `server/plugins/minigames/data/tai-bwo-wannai-cleanup.json`.

## The bot

`tai_bwo_wannai_cleanup` (`server/plugins/bots/bot-scripts/minigames/TaiBwoWannaiCleanup.BotScripts.js`) hears from Murcaily what there is to do, hacks the best jungle its Woodcutting allows, puts the spars into the village fence eight or more at a time, and has its favour paid out in trading sticks: from Murcaily first, then from the nearest villager who holds sticks. It fights what jumps out of the bushes; on a Broodoo victim it uses what that one cannot stand (food on the white one, sanfew serum on the green and yellow ones), as blows hardly hurt them. It leaves gout tubers and gem rocks alone. Short of food it goes to the bank of Shilo Village.

- Parameters: `claims` (0 = until stopped), `claimAt` (the favour, in percent, it claims at after the first time).
- Plans: `tai_bwo_wannai_cleanup_solo` (new bot, you or another player), `default-tai_bwo_wannai_cleanup` (the kit).
- Who, what and where: `sdk.data.server.bossFight("Tai Bwo Wannai Cleanup")` (`Facts.TaiBwoWannaiCleanup.js`). Test: `server/tests/tai-bwo-wannai-cleanup-bot.test.cjs`.
