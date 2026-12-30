# Intelligence Gathering bot

`intelligence_gathering` (`server/plugins/bots/bot-scripts/minigames/IntelligenceGathering.BotScripts.js`) hunts Kourend's gangs as a
player does. The board, the place each report means and the captain come from `sdk.data.server.bossFight("Intelligence Gathering")`
(`server/plugins/world/Facts.IntelligenceGathering.js`).

- It checks the information board in Shayzien, goes to the place the report names and waits there until the gang comes.
- It fights the gang boss with Protect from Melee, takes the Intelligence it drops and hands it to Captain Ginea for a training manual.
- If nobody comes, or somebody else has the papers, it goes back to the board.
- With `again` it goes on to the next meeting (one every half hour) and stocks up at the Shayzien bank when its food runs low.

The two meetings in and behind Port Piscarilius' foodhall have no walking route in the planner from Shayzien.
