# Barbarian Assault bot

`barbarian_assault` (`server/plugins/bots/bot-scripts/minigames/BarbarianAssault.BotScripts.js`) plays the ten waves with what a
player sees. The Outpost, each role's screen, what every call means and where the arena's things stand come from
`sdk.data.server.bossFight("Barbarian Assault")` (`server/plugins/minigames/barbarianassault/Facts.BarbarianAssault.js`).

It takes a role at the ladder (`role`, or the free one fewest have), and in the arena reads its role from the screen it is shown.
Every role tells its partner what the screen says to tell, once each time that changes.

| Role | What it does |
| --- | --- |
| Attacker | Wields the called arrows and shoots Fighters, Rangers and Queen spawns; fetches more from the machine. |
| Collector | Takes the called eggs, loads the hopper and fires the launcher. |
| Defender | Lays the called bait in a trail to the traps, fetches the hammer and logs, repairs broken traps. Two defenders say who takes which trap. |
| Healer | Uses the called poison on Penance Healers, and the vial on whoever its screen shows hurt. |

In the last wave each does its step of the Queen's egg: yellow, poisoned, spiked, omega, into the hopper and at the Queen. Who
has which role it learns from the game's replies when it offers an egg.

It logs the waves won and the Honour Points of each. With `again` it joins another team. It does not spend its points. The
`barbarian-assault` plan brings four bots while a real player is at the Outpost; they take the roles that are left.
