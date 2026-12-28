# Broken items and Perdu

Untradeable combat items (fire capes, defenders, Void, Fighter torso and others) break when they're lost on a PvP death. Perdu repairs them, and locks the strongest ones so they aren't lost in deep Wilderness. The plugin is `server/plugins/items/BrokenItems.plugin.js`, with its parts in `brokenitems/` and its data in `items/data/broken-items.json`.

## When an item breaks (Wiki: Items Kept on Death, (broken), (l))

- **PvM deaths:** nothing breaks, in or out of the Wilderness, but for an unlocked Dizana's quiver (below). An unlocked item goes to the grave like any other untradeable ([gravestones](gravestones.md)).
- **Locked items on a PvM death** stay with the player, whole, at any Wilderness level, and take none of the kept slots ([Wiki: (l)](https://oldschool.runescape.wiki/w/(l)), "will stay with the player, in unbroken and unmangled form"; [Items Kept on Death](https://oldschool.runescape.wiki/w/Items_Kept_on_Death), "automatically protected"). Recorded: the PvM preview in 234/00780 and 237/04030 marks a locked infernal max cape kept, outside the three kept items, and unlocked breakables for the grave. Worn ones stay worn ((l): "they will stay equipped after respawning"; 236/911325 tick 4332 clears every worn slot in use but the locked infernal cape's), a raid wipe that takes items included; `player-death:stays-worn` asks for each kept item. A locked piece with an ornament kit on it (Void `(l)(or)`) is kept the same way ([Items Kept on Death, revision 15433911](https://oldschool.runescape.wiki/w/Items_Kept_on_Death?oldid=15433911), "Locked items with tradeable ornament kit": "automatically protected"). An `(l)` item Perdu no longer locks behaves like the plain one, and an Ultimate Ironman keeps nothing.
- **PvP deaths:** a player killer, in the Wilderness (within 30 seconds of the last fight with a player), on a PvP world or in Bounty Hunter's arena, or anything in the Revenant Caves ([items kept on death](items-kept-on-death.md#in-the-revenant-caves)), or within 30 seconds of a player's hit in the Wilderness after leaving it ([which deaths are PvP deaths](items-kept-on-death.md#which-deaths-are-pvp-deaths)). The arena, a PvP world's ground outside the Wilderness and a death after leaving follow the rule up to level 20.
- **Protected items** (the 3 or 4 a death keeps) never break.
- **A death that keeps everything** (an owner's or a developer's) breaks nothing and pays the killer nothing. A Dizana's quiver, a looting bag and a ring of wealth (i)'s imbue are kept the same way.
- **Up to level 20 Wilderness:** an unprotected breakable item stays in the victim's inventory as its `(broken)` form, and the killer gets its repair cost in coins.
- **Ornamented items** (Void and Fighter torso `(or)`, Dragon defender `(t)`, Masori assembler) come apart first: the plain item then breaks as any other, and the kit goes to the killer, or to the victim's grave when it is untradeable ([ornamented items](items-kept-on-death.md#ornamented-items)).
- **Above level 20:**
  - Items Perdu can lock (infernal capes, Void, Fighter torso, ancient sceptres, Dizana's max cape) are lost unless locked. The killer still gets the repair cost.
  - Locked `(l)` items become `(l) (mangled)`, and the killer gets 500,000 coins.
  - Items Perdu can't lock break, as they do below level 20.
- **Dizana's max cape's stored ammo** follows the quiver's rule (Wiki: Dizana's quiver, locking applies to "its max cape variant"). On a Wilderness death up to level 20 (or one to a player in Bounty Hunter's arena or on a PvP world's ground), or above it unlocked, the ammo drops where the player died; a locked cape above 20 loses it. A cape the death protects keeps its ammo, unless an unprotected quiver is lost with it (they share one stack). `Death.BrokenItems.js` emits `broken-items:pvp-death` { player, killer, item, location } before an item breaks, so `DizanasQuiver.plugin.js` sees the cape before it changes; a Wilderness death to an NPC reaches the quiver's own death hook, and leaves a locked cape's ammo alone.
- **Locks from before the Trouver rework:** a fire cape (l) and other `(l)` items Perdu no longer locks break into the plain `(broken)` form.

Before this, every kept item with a broken form came back broken after **any** death, PvM included, and the killer got nothing.

## Which items, and the costs

`broken-items.json` lists each item by name, with its repair cost from the Wiki's (broken) table. The plugin finds every form in the cache by name:

| Form | Name |
| --- | --- |
| The item | `Fire cape` |
| Broken | `Fire cape (broken)` |
| Locked | `Infernal cape (l)` |
| Locked, broken | `Infernal cape (l) (broken)` |
| Locked, mangled | `Infernal cape (l) (mangled)` |

- **Ancient sceptres:** they cost 200,000 plus the Grand Exchange price of an ancient staff to repair (Wiki).
- **Rune pouches and Dizana's quivers** follow their own death rules, kept in their own plugins. A locked rune pouch is emptied by a player's kill but never broken, mangled or paid for ([rune pouch](rune-pouch.md#death)).
- **An unprotected Dizana's quiver** ([Dizana's quiver](https://oldschool.runescape.wiki/w/Dizana%27s_quiver), [Blessed Dizana's quiver](https://oldschool.runescape.wiki/w/Blessed_Dizana%27s_quiver), [(mangled)](https://oldschool.runescape.wiki/w/(mangled))):

  | Wilderness death | Quiver | Killer gets | Repaired |
  | --- | --- | --- | --- |
  | Up to level 20 | `(broken)`, or `(l) (broken)` if locked | 270,000 (400,000 blessed) and the stored ammo | Uncharged; a blessed one stays blessed |
  | Above level 20, unlocked | Destroyed | 9,600 and the stored ammo | - |
  | Above level 20, locked | `(l) (mangled)`; its ammo is lost | 500,000 | Uncharged and locked; a blessed one stays blessed |

  A player's kill in Bounty Hunter's arena or on a PvP world's ground outside the Wilderness counts as one up to level 20. The Wiki gives no amount for an unlocked blessed quiver above level 20, only "a lesser amount"; 9,600 is ours there. A Wilderness death to no player leaves a locked quiver whole, with its charges and ammo. An unlocked one breaks or is destroyed as in the table, without the coins. Broken, it stays in the inventory with no grave fee, as after a player's kill: "it will remain in the player's inventory" ([Dizana's quiver, revision 15376019](https://oldschool.runescape.wiki/w/Dizana%27s_quiver?oldid=15376019)). Ours: a quiver that was broken before stays the same way up to level 20, or a second death would send to the grave what the first one left. No source covers that case in a monster's kill (the change of 26 January 2017 that has broken items "remain in your inventory" is about [PvP](https://oldschool.runescape.wiki/w/Update:Prayers_Scrolls,_QoL_%26_a_Quest)). `DizanasQuiver` answers `gravestones:pvm-stays` for both. Before, a monster's kill put the broken quiver in the grave, and the Items Kept on Death screen named the whole quiver's fee for it. An Ultimate Ironman keeps nothing, and permanent Deadman's grave takes every untradeable. The Wiki disagrees with itself there: Dizana's quiver says it breaks "if the player dies" and names a player's kill only for the coins, while (broken) and Items Kept on Death say unlocked items break only in PvP. The quiver's own page is followed. No recording shows a broken or mangled quiver.
- **A protected Dizana's quiver:** a quiver the death protects does not break: the repair fee is due "if not a protected item in a PVP death" ([Wiki: Spindel/Strategies, revision 15433868](https://oldschool.runescape.wiki/w/Spindel/Strategies?oldid=15433868)). Inferred from that: it keeps its charges and ammo as well, and the same goes for a Wilderness death to anything but a player. The stored ammo is one stack per player, so it is still lost when an unprotected quiver is carried too. Before, it broke, or was destroyed above level 20, even while it took a kept slot. Perdu still locks them, and repairs the quivers.

## Perdu (Wiki: Transcript:Perdu; rsprox captures, rev 224-232)

Every interaction is using an item on him.

- **Broken or mangled item:** a menu, "What would you like to do?":
  - "Repair that item: N coins."
  - "Repair all items: N coins.", shown when more than one item needs repairing.
  - "Cancel."

  He takes coins from the inventory first, then from the bank: "You can pay me with cash you're carrying, or I can take payments from your bank". A mangled item costs 500,000 and repairs into its locked form.
- **An item he can lock, without a Trouver parchment:**
  - "...but I'll need a Trouver parchment."
  - A parchment box about the merchant in Ferox Enclave.
  - "Bring the parchment here, then show me the item again."
- **With a parchment:**
  - "...It'll cost you 500,000 coins and a Trouver parchment."
  - Then "Select an option": "Lock item (*name*)", "Lock all available items" (when several can be locked) and "Cancel".
  - Locking takes the parchment and the coins and swaps the item, with no message.
- **A locked item:**
  - "I've locked that item to you ... returning your parchment and 475,000 coins."
  - Then "*name*: Unlock it?", Yes or No.
  - Yes swaps it back and gives the parchment and 475,000 coins, with the box "Perdu unlocks your item and returns the parchment and some money."
- **A breakable item he can't lock:** "You don't need me to lock that item, it won't vanish if you die in deep Wilderness."
- **The parchment, coins or anything else:** the Wiki's lines for each.

The "About items that break..." talk option stays as the dialogue transcript has it: "For a fee, yes. Just show me the broken item." Asked to stop items vanishing in deep Wilderness, he goes by whether a Trouver parchment is in the inventory (the Wiki's words, so a banked one doesn't count): "Not bad for a human! Okay, show me the item you want to protect", or where to buy one. Before, nothing handled an item used on Perdu, so a broken item could never be repaired. `DizanasQuiver`'s own Perdu "Repair" option never fired, because Perdu's only options are Talk-to and Trade.

### Not captured

- **A repair at Perdu:** the menu follows the captured format of Bob's repairs.
- **The messages for too few coins or inventory space:** ours.
- **When "Lock all available items" is shown:** the rev 232 capture shows it with one lockable item carried, while the Wiki lists it only for ornamented items.

The lock captures predate the Trouver rework of 17 June 2026, so the lockable items follow the Wiki's (l) list instead.

## Not covered

- **Decorative armour:** the Castle Wars gold pieces share one name across many ids, so they can't be paired by name.
- **Chris and the PvP world armour stands**, which also repair.
