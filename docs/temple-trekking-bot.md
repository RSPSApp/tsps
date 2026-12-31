# Temple Trekking bot

`temple_trekking` (`server/plugins/bots/bot-scripts/minigames/TempleTrekking.BotScripts.js`) escorts people between Burgh de Rott and
Paterdomus as a player does. The people, the ways out of an event and what mends what come from
`sdk.data.server.bossFight("Temple Trekking")` (`server/plugins/minigames/templetrekking/Facts.TempleTrekking.js`).

- Parameters: `direction` (temple or ramble), `route` (slow, moderate, fast), `companion` (easy, medium, hard), `reward` and `again`.
- It gives its companion food for the way (only when it carries other food for itself) and more in an event when they are hurt.
- It fights whoever is on its companion first, then the nearest; tentacles before the head. A ghast is shown with a druid pouch. Without
  one it evades the event, or escapes where that is not allowed.
- It mends the bridge with planks or logs, from its bag, the lumberjacks or the dead trees, and cuts, twists, throws and swings from the
  vines at the river, with the knife in the backpack if it has none.
- It trades the token at once. If its companion falls it tries again; three in a row and it stops.
- With `again` it stocks up at the bank by that end and takes somebody back the other way.

With the default kit: 9 of 9 treks with an easy companion, 8 of 9 with a medium one and 7 of 9 with a hard one got there on the first try.
