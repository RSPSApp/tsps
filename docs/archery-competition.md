# Archery Competition

The minigame is `server/plugins/minigames/archerycompetition/`; what each unit takes from recordings and the Wiki is in its header.

## The bot

The `archery_competition` script (plan `archery_competition_solo`) pays the Competition Judge, puts on his ten arrows, fires them from the pen and hears its score from him, round after round while its coins last (it fetches ten rounds' worth from the bank at a time). A round takes about 65 ticks. The judge, fee, pen and targets are `sdk.data.server.bossFight("Archery Competition")` (`Facts.ArcheryCompetition.js`).
