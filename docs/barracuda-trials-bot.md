# Barracuda Trials bot

`barracuda_trials` (`server/plugins/bots/bot-scripts/minigames/BarracudaTrials.BotScripts.js`, the steering in `Helmsman.BotScripts.js`)
sails [the Barracuda Trials](barracuda-trials.md) again and again: it boards its own skiff at The Pandemonium, sails to the trial's
master, hears them out the first time, and sails a rank's round past every lost supply and errand.

- Parameters: `trial` (the Tempor Tantrum so far), `rank` (the highest to sail; each rank below is beaten first) and `runs` (0 = until stopped).
- Plan: `barracuda_trials_solo`. The default setup is 90 Sailing and a skiff with the best hull, keel, sails and helm.
- Not covered yet: the Jubbly Jive and the Gwenith Glide, whose errands (toads, portals) and boat facilities it does not know.

The round comes from `sdk.data.server.bossFight("Barracuda Trials")` (`server/plugins/skills/sailing/barracudatrials/Facts.BarracudaTrials.js`),
which works it out from the trial's own supplies, ships and water when the data is exported (`node scripts/player-sdk-data.cjs`).

A boat under sail turns one of its 16 headings a tick and never stops for it, so one that only points at the next crate circles it for
good. The helmsman looks 16 ticks ahead over the sea chart (`queries.seaMap`) for the turns that pass the next five stops soonest.
