# Clan Wars bot

`clan_wars` (`server/plugins/bots/bot-scripts/minigames/ClanWars.BotScripts.js`) fights a battle for a chat-channel with
what a player sees. The hall, the portal, the screens, the lines and the arenas come from
`sdk.data.server.bossFight("Clan Wars")` (`server/plugins/minigames/clanwars/Facts.ClanWars.js`).

- A `captain` switches on their own chat-channel, joins it and calls in public chat: "Clan Wars team 1: join my chat-channel".
  With `size` fighters in it, or after three minutes with at least one, they challenge the other captain. They accept the terms
  as they stand. A challenge from a real captain is answered too.
- A `fighter` joins the captain who calls for their `team` (0: any). One who is in a chat-channel already fights for it.
- When the battle is agreed everyone takes the Challenge portal. They fight whoever is not in their chat-channel, and go
  round by the middle between the two starts when nobody is in view. The fallen wait in the jail.
- It logs whether its team won. With `again` the same teams agree the next battle.

The chat-channel's member list is `sdk.client.read.getChatChannel()`. The `clan-wars` plan brings in two teams while a real
player is in the hall; the player can fight for either by joining that captain's chat-channel. Clan Wars pays no rewards.
