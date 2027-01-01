# Chat filters

The chatbox's filter buttons (All, Game, Public, Private, Channel, Clan, Trade) keep one saved
attribute per player, `chat.filters`, in `server/plugins/interface/FriendsChatManager.js`
(`FriendsList.plugin.js` wires the clicks and the login). It is `[public, private, trade, game, channel, clan]`.
A save with fewer entries (the first three, or four) loads the rest as On.

| Button | Op | Value | Who applies it |
| --- | --- | --- | --- |
| Public | 2 to 6 | 0 On, 1 Friends, 2 Off, 3 Hide, 4 Autochat (client packet `chat_filter`) | the server: `PlayerRelations.canReceivePublicChatFrom` before a message is sent |
| Private | 3 to 5 | 0 On, 1 Friends, 2 Off (client packet `chat_filter`) | the server: who sees you online and may message you |
| Trade | 3 to 5 | 0 On, 1 Friends, 2 Off (client packet `chat_filter`) | saved and sent back; the server never reads it |
| Game | 2 (Filter) | varbit 26 `game_filter`, 1 is Filtered | the client's chat script hides spam lines (type 105) |
| Channel | 3 to 5 | varbit 928, 0 On, 1 Friends, 2 Off | the client's chat script |
| Clan | 3 to 5 | varbit 929, 0 On, 1 Friends, 2 Off | the client's chat script |

## How it behaves

- **Public, Private and Trade** arrive in the client's `chat_filter` packet (all three modes at once). They are
  saved on every change and sent to the client at login.
- **Game, Channel and Clan** are set in the client by the chatbox's cache scripts (175 and 184), so the server only learns
  of a change from the click: `chatbox:chat_game` op 2, and ops 3 to 5 of `chatbox:chat_friendschat` and
  `chatbox:chat_clan`. The server saves the value and sends the varbit back (a Game click is answered with
  `game_filter` on the same tick in rsprox.net 237/04060 tick 1212 and 237/01104 tick 11764). Op 1 only switches tab.
- **Before the game frame** the server sends the Private, Game, Channel and Clan varbits, as live sends varp 1054 before
  `IF_OPENTOP` (rsprox.com, rev 241, tick 0 of f31903ebe79747f59829d457af41bf24, normal world 335, and
  0f128412a4894985b15d03f0064ab75b, normal world 326). The chatbox's script compares the private mode with varbit 13674 as it
  opens; with that still at 0 the browser client set the mode to On and reported it, and the server saved On over the choice.
- **After the game frame is up** (`player:bootstrap-complete`) the server sends the private mode and the varbits
  again. Live sends the private mode after the frame's `IF_OPENTOP` and before `FRIENDLIST_LOADED` (rsprox.net
  237/04029 tick 2, 237/01104 tick 6). The official client drops a private mode that arrives earlier, then reports
  On in its own `chat_filter` packet, which the server saved over the choice. The login itself
  (`PlayerRelations.onLogin`) still sends the modes once before the frame too; the client ignores that one.
- **Varbit 13674 `chat_filter_private`** (bits 13 to 15 of varp 1054, with the Channel and Clan varbits) follows the private
  mode: the server sends varp 1054 whole when it sets the Channel or Clan varbit, so with those bits at 0 it put the
  client's private mode back to On. Live answers a private change with it on the same tick (rsprox.net 233/00755
  tick 199, 237/04029 tick 49).
- **A private mode change** also sends the friendnotification line "Changes will take effect on your friends channel
  in the next 60 seconds." before the varbit (rsprox.net 227/01757 tick 5378, 229/02567 tick 531, 233/00755 tick 199,
  237/04029 tick 49). The client sending the private mode it already has, as it does at login, or a change to Public or Trade only,
  gets neither.

## Left out

- Hiding Game, Channel, Clan and Trade lines is the client's cache script 90; it was not exercised here.
- Trade requests are not filtered on the server.
- The notice above is from rev 227 to 237 captures; no rev 243 capture is cited.
