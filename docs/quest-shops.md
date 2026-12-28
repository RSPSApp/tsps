# Quest-gated shops and the Lost Property shop

Issue 1971. Every way into a shop (Trade, a dialogue's `open_shop` step, a plugin) goes through
`ShopManager.open`, so gates sit there and on the stock list, not on each NPC's options.

## Shops that wait for a quest

`server/plugins/quests/Shops.Quests.js`, from `server/plugins/quests/data/quest-shops.json` (OSRS
Wiki shop and owner pages):

- `shops`: a shop that won't trade until the quest is complete (`started`: once it is started),
  and, where listed, while the player isn't carrying an item (Mos Le'Harmless wants the Book o'
  Piracy). The refusal is the Wiki's own: the trader's line (Transcript:<NPC>, "Trying to trade"),
  a box, or a game message ("Only Fremenniks may purchase fish here."). A shop with no recorded
  refusal says "You need to complete <quest> to trade here." (ours).
- `stock`: items a shop sells only after a quest (the Quartermaster's dragon halberd, Regicide).
  They are hidden, so they take no slot.
- `versions`: shop versions whose names don't name their quest ("Battle Runes (Post-miniquest)",
  Enter the Abyss), picked for `npc-dialogue:shop`.

A quest this server doesn't have leaves its shop open, as `Equipment.Quests.js` does for
equipment. Player bots are never gated.

## Shop versions on Trade

When several shops.json shops share one NPC option (Daga's Default and Monkey Madness I smithies,
Raetul's Before/After Contact! stores, Baba Yaga's two Lunar Diplomacy shops, Battle Runes),
Shopkeepers gives the option no fixed binding. Trade now asks `npc-dialogue:shop` which version
applies (QuestRuntime answers "(After X)"-style names), else opens the Default version, as an
`open_shop` dialogue step does. With neither, the option stays unhandled. Razmire's two different
shops share his Trade with no Default, so his Trade still opens nothing.

## Lost Property shop

`server/plugins/npcs/LostProperty.plugin.js`, from `server/plugins/npcs/data/lost-property.json`
(Wiki: Lost Property shop, Perdu, and each item's page; rsprox captures 1000372 t5822-5827 and
3178, revisions 227 and 232, and 1001441, revision 241):

- Trade on Perdu or Chris opens the cache's `lost_property` interface (557), not a shops.json
  shop: the list gets Buy/Examine (OP1, OP10, children 0-103) and `lost_property_init` (226)
  gets two masks of the entries the player may buy (bits 0-31, then 32-51) and the entry just
  bought (-1 on opening). The script draws enum 767's items and enum 768's prices itself.
- An entry shows once a row on it is unlocked: its quest or miniquest is complete (Boots of
  lightness: Temple of Ikov started), a god cape came from the Mage Arena statues, the collection
  log has the item (Colossal blade, Thread of Elidinis), or, for the diary rows, a tier's reward
  was claimed. Rows whose quest or miniquest this server doesn't have stay hidden.
- Ava's assembler needs Vorkath's head in the inventory (Wiki), and each one bought takes a head with the coins
  (rsprox 227/910530 t34186). It asks how many, as the other two devices do (t34184).
- An entry also hides while the player owns one (inventory, worn or bank, not a bank placeholder), unless the item is on
  the Wiki's exceptions list (diary rewards, god capes and books, Ava's devices, and so on).
- Buy takes the entry's price (inventory coins, then the bank) and gives one item, then reopens
  the list with that entry picked. Short of coins: "That costs <n> coins."; no room: "You don't
  have space to take that."
- The god cape, imbued god cape and Ava's device entries close the list for a "Select an option"
  menu of the unlocked items ("Saradomin|Zamorak|Guthix|Cancel", "Ava's Attractor|Ava's
  Accumulator|Cancel"). The regular god capes and Ava's devices offer a quantity.
  The Chronicle does too (capture 1001441). The god books, Book of the Dead, Lunar ring and
  Beacon ring use the same quantity control based on the Wiki; their prompts lack a recording.
  Cancel reopens the list with the entry picked.
- Talk-to's "Show me what you've found." (Perdu) / "Show me what you've got." (Chris) opens the
  same list, the tick after the player's line is continued (live: the same tick).
- An owned exception item asks "You already own this item." with "Buy more for <n> coins.",
  "Buy more, and don't ask me again." (remembered) and "Don't buy any more."
- The diary entries sell the highest claimed tier of their diary's reward.

Ours: which refusal comes first when the player has neither room nor coins (space is checked
first); the imbued capes' and the assembler's menu labels follow the captured ones, and the
imbued capes sell one at a time; "Don't buy any more." reopens the list as Cancel does. Not done:
items stored in the player-owned house counting as owned. A full inventory rejects the purchase
and keeps the coins, as in capture 3178; the Wiki describes a ground drop instead.

## Events

| Event | Payload | Emitted by |
| --- | --- | --- |
| `shop:stock-visible` | `{ player, shopId, shopName, itemId, visible }` | `ShopManager`, for each stock row a player sees and before a purchase |
| `collection-log:obtained` | `{ player, itemId, count }` | asked of the CollectionLog plugin |
| `mage-arena:cape-received` | `{ player, received }` | asked of the Mage Arena statues |
