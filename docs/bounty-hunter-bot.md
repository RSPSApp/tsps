# Bounty Hunter bot

`bounty_hunter` (`server/plugins/bots/bot-scripts/minigames/BountyHunter.BotScripts.js`) makes one visit to the crater
with what a player sees. The crater, the fort, the gates, the sigils and the overlay's target name come from
`sdk.data.server.bossFight("Bounty Hunter")` (`server/plugins/minigames/bountyhunter/Facts.BountyHunter.js`).

- At Ferox Enclave it takes the portal and accepts the rules. In the fort it puts its coins in the Coffer and takes a gate.
- It hunts the target that its overlay names. When the target is out of sight it walks to where the hint arrow points.
- Without a target it fights the nearest free player within five combat levels. With nobody about it walks from sigil to
  sigil, because players arrive there.
- When food runs low its profile decides: it fights on, or it leaves by the nearest gate. Against an opponent with less
  health it always fights on while it has food.
- Each paid target kill is logged. The visit ends back in the fort, after a gate or a death.

Its kit and its coins are the plan's (`plans/default/default-bounty_hunter.json`). The `bounty-hunter` plan brings in
bots of every combat band while a real player is in the crater.

In five headless runs of thirty hunters, six of every band (2026-12-26), 1 to 6 targets were killed and paid each time.
Twelve hunters of the top band alone sometimes paid nobody: with that much food and brew, both sides often walk away.
