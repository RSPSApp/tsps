# Grand Exchange

Plugin: `server/plugins/interface/GrandExchange.plugin.js` (offers, collection, history), with
`grandexchange/Sets.GrandExchange.js` and `grandexchange/Prices.GrandExchange.js`.

## Abort offer

From the details screen (465:23, dynamic child 0) or an offer's right-click in the list (465:7-14, dynamic child 2:
op 1 View, op 2 Abort, op 3 Modify; [flags](https://rsprox.com/recordings/eebd69e9a9da42048b61c057a9dba430/?from=9&to=15#t10)).
Either sends the spam line "Sending Abort request..." and stops the offer, its input waiting in the collection slot
([details](https://rsprox.com/recordings/387b0757f46c45e29ae209dbb689dc90/?from=3502&to=3506#t3504),
[list](https://rsprox.com/recordings/55eb951085de40f1bdfe8a34ded7649e/?from=193&to=200#t195), which stays open). An
offer that has already completed answers only "You cannot abort this offer at the moment.", without the request line
([recorded](https://rsprox.com/recordings/7a81e7746a5f43e2bb9ed71cd61d6dcf/?from=2983&to=2985#t2984)); two clicks in one
tick give the request line once, then the refusal
([recorded](https://rsprox.com/recordings/68af9cfd89fc42c7ba5ec91a8eedd215/?from=2015&to=2019#t2017)).

## Paying from the bank

A buy that the inventory cannot cover takes its coins and platinum tokens first and the rest from the bank (Wiki, Grand
Exchange, Changes, 14 June 2023). In the tick of Confirm, with the offer's sound (3925), live says "Payment has been taken
from your bank." when the player carried no coins, and "Some of your payment has been taken from your bank." when they did:
35 offers in 15 recordings, for example rsprox.net 226/1636 (normal world 367), ticks 120 (503 coins carried) and 4519 (none).
Nobody carried platinum tokens in those; ours counts tokens as coins carried.

## Modify offer

The offer details screen has Abort (465:23, dynamic child 0) and Modify (dynamic child 1). The
Wiki's Grand Exchange page does not describe Modify, so this follows rsprox captures: local
recordings 1001438 (ticks 10289-16394, 18 modifies of sell offers) and 1001441 (ticks 3620-7230,
15 modifies of buy and sell offers), revision 241.

- Tick 0: `popuploading` (916) opens as an overlay on `ge_offers:contents` (465:1), with script
  7882 (`popuploading`: 916:1, 916:2, 916:4) and script 4217 (`loading_icon_init`: 916:6, 916:7,
  enum 3787, 10, 1000, 3000, 512, 1024, 0, 3, "Please wait..."). The offer stops trading.
- Tick 1: the offer's input shows in its collection slot.
- Tick 2: the input moves to the inventory, as Collect-all hands it over: a sell's items as notes
  from two up and as the item when there is one, a buy's coins. The collect sound plays (3928 for
  items, 3924 for coins); no game message is sent. The popup closes and the setup screen opens on
  the same slot with the offer's item, quantity and price (`ge_newoffer_price` is sent with the
  guide price first, then the offer's own price), ready to change and confirm as a new offer.

Ours (no recording covers them): an exchange closed or reopened during the two ticks, a move to
another view in it (home, another offer, a new setup), or an inventory without room for the input,
leaves the stopped offer in its collection slot, as Abort does. The countdown belongs to the view
that started it, so it never collects or replaces a setup the player has opened since.

Modify from the offer list (465:7-14, dynamic child 2, op 3) does the same as from the details screen: the popup
covers the list, and two ticks later the input is back with the collect sound and the setup opens on the same slot
([recorded](https://rsprox.com/recordings/a916d5c954c6446296b251aa6bdfc54e/?from=1568&to=1570#t1568)). Modify on an
offer that has just completed changes nothing and says nothing, with no popup (local rsprox 243/922279 tick 1102 and
243/923485 tick 166).
