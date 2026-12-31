# Nightmare Zone bot

`nightmare_zone` (`server/plugins/bots/bot-scripts/minigames/NightmareZone.BotScripts.js`) dreams as a player does. The lobby, the
prices, the screens and the power-ups come from `sdk.data.server.bossFight("Nightmare Zone")`
(`server/plugins/minigames/nightmarezone/Facts.NightmareZone.js`); what each boss hits for and with comes from its wiki page
(`sdk.data.db.monsters`), so there is no table of bosses.

- It puts the fee in Dominic's coffer, has him make the dream (`dream`: rumble or endurance; `level`: normal or hard) and drinks the vial.
- It prays against the style most of the harm about comes in and fights with melee, the boss first that does the most harm for the
  time it takes to beat. Between bosses its prayers are off and it waits in the middle.
- In a Rumble it takes every power-up but Ultimate force, which kills for no points.
- With its food gone and little health left it wakes by the dream's vial. A death costs nothing either. It logs the points.
- With `again` it stocks up at the Yanille bank and dreams again. It does not spend its points.

With the default kit (`default-nightmare_zone`) it beat all 50 bosses of a normal Endurance in 9 of 10 runs (217,722 points);
a normal Rumble paid between 62,000 and 250,000.
