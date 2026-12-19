# Tarnished items

The Maggot King and venators in Vampyrium (The Blood Moon Rises) drop nine tarnished items.
Their only option besides Drop is **Polish**, handled by
`server/plugins/items/TarnishedItems.plugin.js`, with the tables in
`server/plugins/items/data/tarnished-items.json`.

## Behaviour (OSRS Wiki, each item's page)

- Needs 64 Crafting.
- Gives 200-250 Crafting XP.
- Takes 1 tick (Changes, 15 July 2026: "Tarnished items now take 1 tick to polish, down from
  3 ticks"). The click starts it. The swap, animation, XP and message happen together when the
  tick ends, after checking again that the slot still holds the item and Crafting is still 64.
- Replaces the tarnished item with one random item, weights out of 10:

| Tarnished item | Outcomes |
| --- | --- |
| longsword | rune 5, adamant 4, dragon 1 |
| spear | rune 7, adamant 2, mithril 1 |
| 2h sword | rune 5, adamant 4, mithril 1 |
| battleaxe | rune 5, adamant 4, dragon 1 |
| halberd | rune 5, adamant 4, dragon 1 |
| ring | ruby 7, topaz 2, sapphire 1 |
| bracelet | ruby 5, diamond 4, topaz 1 |
| necklace | ruby 5, diamond 4, jade 1 |
| amulet | ruby (u) 6, sapphire (u) 3, diamond (u) 1 |

- Message: "You rub the tarnished <item> on your clothes and are surprised to find a shine
  underneath the grime." The Wiki quotes this for seven of the nine items. The battleaxe and
  necklace pages don't quote one, so those two use the same wording.

## Recording

Recording 243/930017 polishes a tarnished ring (tick 377) and a tarnished amulet (tick 2238).
The tick that swaps the item and sends the message also plays
`human_fletching_single_no_items_silent` (14415). The polished item takes the tarnished item's
slot. No sound plays.

## Ours (not in the recording or the Wiki)

- The XP is a whole number drawn uniformly from 200-250.
- The level check uses the current (boostable) Crafting level. Below 64 the player gets
  "You need a Crafting level of 64 to polish this."
- A second Polish clicked inside the tick is ignored, not queued.
- A logout inside the tick is answered after the tick's tasks, so the polish completes and is
  saved. The `isRegistered` guard in `finishPolish` only covers a player removed outside the
  normal tick order.

The weapons are free-to-play items on the Wiki. The jewellery is members-only, so the
FreeToPlay plugin's members-item rule covers it.
