# Items kept on death

How `PlayerDeathTask` (`server/src/main/typescript/elvarg/game/task/impl/PlayerDeath.ts`) decides what a player keeps, and what an upgraded Nightmare staff turns into when it's lost to a player.

## The kept items (Wiki: Items Kept on Death)

- **How many:** 3, or 0 when skulled; Protect Item adds one (a red skull keeps none).
- **Which:** the most valuable items carried, **tradeable and untradeable alike**. An untradeable item among them takes one of the slots. Before, untradeable items were left out of the ranking, so a cheaper tradeable item took the slot: with Protect Item and a skull, a 125k light ballista was kept over a 4.6m volatile Nightmare staff.
- **An open window counts:** what is in Guide prices or on offer in a trade as the death begins is the player's as the rest is, also when the inventory has no room for it ([player saves](player-saves.md)).
- **Ranked by:** each item's Grand Exchange guide price (`item-guide-prices.json`; the live quote in `item-prices.json` only for an item with no guide price), or its high alchemy value when it has neither. A thin live quote does not take a kept slot: an iron longsword quoted at 1,000,000, with a 122 guide price, ranks at 122 (Wiki: "the highest value determined first by effective Grand Exchange value, and then by alchemy value"). A stack is ranked by one item's price, as before. Before, items were ranked by their cache store value, which can run the other way: unskulled with a rune platebody, platelegs and kiteshield (store 54,400-65,000) and ranger boots, a berserker ring and dragon boots (store 200-20,000, but each worth more on the Grand Exchange), a death kept the rune armour.
- **Untradeable items outside the kept ones** go to the player's grave on a PvM death ([gravestones](gravestones.md)). A [player's kill](#a-players-kill-untradeables-in-the-grave) sends them there too, unless they split (below), break ([broken items](broken-items.md)), are never kept (below, on any unsafe death), or are quest rewards that become coins for the killer: barrows gloves and the barrelchest anchor (Quest rewards that become coins, below). With graves turned off they stay with the player.
- **Moon equipment** (`MoonEquipment.plugin.js`; Wiki: Items Kept on Death, degradeable items): an unkept new or used piece goes to the killer on a [PvP death](#which-deaths-are-pvp-deaths) as its broken form; after a PvM death nothing breaks, and an unkept used piece goes to the grave ([Moon equipment](moon-equipment.md)).
- **Barrows equipment** (`BarrowsEquipment.plugin.js`): an unkept piece, new or degraded, goes to the killer on a PvP death as its broken form, and the PvP preview shows it lost, a degraded piece without the Wilderness toggle too; a PvM death, or one that keeps everything, breaks nothing.
- **Ornamented items** are kept beyond the count on a non-PvP death outside the Wilderness unless the player turns "Death protection from cosmetics" off ([settings](settings.md#death-protection-from-cosmetics-row-386)).
- **Preset items** (from `::presets`, flagged with item metadata) are always lost and never take a kept slot. That's by design: they're free.

## A player's kill: untradeables in the grave

An unprotected untradeable that a player's kill neither breaks, takes apart nor turns into coins goes to a gravestone where the victim died, below and above level 20 Wilderness and on a PvP world: "other untradeable items will be stored in a grave where the victim died" ([Items Kept on Death, revision 15433911](https://oldschool.runescape.wiki/w/Items_Kept_on_Death?oldid=15433911)). A recording at revision 242 marks an untradeable Saradomin staff for the grave with the screen's PvP and Wilderness toggles on. It is a grave like a monster's kill makes ([gravestones](gravestones.md)): the same fee and timer, and a second death adds to it. Only its owner can open it.

- **It holds** the kits of [ornamented items](#ornamented-items) that are untradeable, a recoloured Slayer helmet's head, the bonecrusher of a [necklace](#bonecrusher-necklace-wiki) and containers such as a herb sack (their contents drop for the killer; a fish barrel keeps its fish).
- **What stays with the victim** (`gravestones:pvp-stays` { player, killer, item, preview, stays }, answered by the plugin that has the rule): broken and mangled items, a breakable item without a broken form, a locked item that did not break, the Max cape and its cosmetic versions, and Bounty Hunter's inactive equipment and imbue scrolls.
- **Always kept items** (`AlwaysKeptOnDeath.plugin.js`, `data/always-kept-on-death.json`): the Wiki's list on the same page, such as the skavid map and the crystal chime, stays in the inventory on a PvM and a PvP death, beyond the three kept items.
- **No grave:** an Ultimate Ironman's items all drop; a death to nobody in [the Revenant Caves](#in-the-revenant-caves) leaves untradeables with the player; so does one in Bounty Hunter's arena or Fort Daimon (ours: no source says what becomes of them there). Permanent Deadman has its [own rule](deadman-mode-preparation.md).
- **In the Wilderness** untradeable food and potions are deleted, as on a PvM death there. An existing grave moves to the new death (ours: the Wiki says it of a PvM death there and nothing of a player's kill).

## Which deaths are PvP deaths

`PlayerDeathTask.isPvpDeath(player, killer, location)` answers one question: was the victim killed by another player, on ground where that is dangerous, or by nobody where that costs the same? These rules ask it: the [broken items](broken-items.md), Barrows and Moon equipment, the Neitiznot faceguard, the imbues of the black mask and Slayer helmet, the upgraded Nightmare staffs and the other items with `deathComponents`, and the ether of the revenant weapons, the Webweaver bow and the [sceptres](powered-staves.md).

- **The Wilderness and a PvP world's ground** (`Wilderness.isIn`). In the Wilderness itself the death also has to come within 30 seconds of the last fight with another player ([below](#long-after-the-last-fight)).
- **Bounty Hunter's arena in Daimon's Crater**, which is no `pvp` zone. `Area.BountyHunter.js` claims its tiles through `player-death:pvp-ground` { player, location, level }, and other content can do the same for ground of its own. Fort Daimon, the crater's lobby, is not claimed.
- **Outside the Wilderness, within 30 seconds of another player's hit in it** ([below](#leaving-the-wilderness)).
- **The Revenant Caves,** where a death to a monster or poison counts as one too ([below](#in-the-revenant-caves)).
- Only the victim's tile counts, so a killer who leaves during the death animation doesn't undo the loss.

Other rules ask only for a player killer, wherever the death is (`PlayerDeathTask.costsAsPvp`, which also covers the caves), so they already ran in the arena, and run in Fort Daimon too: the quest rewards that become coins, rune and bolt pouches, ornament kits and cleaning-cloth recolours, the ornate maul handle, the ring of wealth's imbue and the storage containers.

`PlayerDeathTask.deathWildernessLevel` gives the level for the rules that change above level 20. The arena answers level 1, so an unprotected item breaks there and is never destroyed or mangled: the official post says untradeables such as "the Inferno cape will revert to a 'broken' state on death if not protected" ([Bounty Hunter is Back!](https://oldschool.runescape.wiki/w/Update:Bounty_Hunter_is_Back!), 24 May 2023), and the Wiki counts a PvP death outside the Wilderness as "a PvP death under 20 Wilderness" ([Items Kept on Death, revision 15433911](https://oldschool.runescape.wiki/w/Items_Kept_on_Death?oldid=15433911)). Before, the rules listed first never ran in the arena, and on its west side, which overlaps the map's levelled Wilderness strip, an unlocked Dizana's quiver was destroyed as if above level 20.

A player's kill on a PvP world's ground outside the Wilderness is also level 1: the Wiki gives it "the same consequences as a PvP death, depending if they died above or below level 20 Wilderness, including out of the Wilderness" (the same revision). Before, the level there was 0, so a Dizana's quiver, which goes by the level alone, came back whole while every other breakable item broke, and a Dizana's max cape broke with its stored ammo still in it.

An arena death to anything but a player follows the PvM rules, on both sides of the arena.

- **Not covered:** the Items Kept on Death preview goes by its own toggles and not by where the player stands (but for [the Revenant Caves](#in-the-revenant-caves)), so it shows the PvP breaks only with its Wilderness toggle on, in the arena as anywhere.

### Long after the last fight

`areas/wilderness/EscapeDeath.Wilderness.js`, for a death in the Wilderness with a player still credited for it (the most damage in the last 60 seconds). The official post ([Changes to Sailing & LMS Rewards Eligibility](https://oldschool.runescape.wiki/w/Update:Changes_to_Sailing_%26_LMS_Rewards_Eligibility), 27 May 2026): "if a player dies without having been in combat with another player within the last 30 seconds, their death will now be treated as a PvM death instead of a PvP death - even if they were attacked by another player earlier".

- **Within 30 seconds (50 ticks)** "standard PvP death mechanics will apply", at the level the player died on.
- **After them** the death is a PvM one: nothing breaks, the items go to the grave ("Your items can be reclaimed from your Gravestone or Death"; in the Revenant Caves [to the floor](#in-the-revenant-caves)) and none to the credited player ("The PKer can no longer receive your loot"). That player's loot keys get nothing, and the victim's own keys are lost ("removed instead", [Loot key](https://oldschool.runescape.wiki/w/Loot_key)). The entry fees of the [Revenant Caves](revenant-caves.md) and the [Wilderness bosses](wilderness-bosses.md) go as in a monster's kill. The rules that ask for a kill in the Wilderness hear it through `wilderness:pvp-death` { player, pvp }. A bonecrusher and an ash sanctifier, "always kept on PvM Death" ([Bonecrusher](https://oldschool.runescape.wiki/w/Bonecrusher), [Ash sanctifier](https://oldschool.runescape.wiki/w/Ash_sanctifier)), stay with the player, unless an Ultimate Ironman: their keep rule goes by the death's killer, not by who hurt them in the last 60 seconds.
- Before, it was a PvP death for as long as a player was credited with it, up to 60 seconds after their last damage.
- **Ours,** where the post doesn't say: being hit by a player (a splash or a 0 too), hurt by one in any other way (a recoil) and attacking one are all combat (the Wiki's page speaks of "any damage from other players recently"). Poison that runs on isn't: the server credits nobody with it. Only the time counts in the Wilderness: healing or banking (in Ferox Enclave) doesn't end the 30 seconds sooner, as it does after leaving. The bones and the kill in the statistics stay with the credited player, as after leaving.
- **Where:** the Wilderness map, its caves and boss lairs included, on every world. The post has the rule under "Wilderness QoL Change", so a PvP world's ground outside the Wilderness and Bounty Hunter's arena go by the ground, however long ago the last fight was.

### Leaving the Wilderness

`areas/wilderness/EscapeDeath.Wilderness.js`, for a player whom another player hit in the Wilderness and who then dies outside it, to anything ([Items Kept on Death, revision 15433911](https://oldschool.runescape.wiki/w/Items_Kept_on_Death?oldid=15433911), "Player versus Player death outside the Wilderness"):

- **Within 30 seconds (50 ticks) of the last hit,** "without banking, healing, or logging out": "a PvP death under 20 Wilderness". Unprotected items break and drop as in the Wilderness at level 1, wherever the hit was. How the player left (on foot or by teleport) makes no difference.
- **After "more than 30 seconds",** or once one of those three ended it: "a normal PvM death", so the items go to the grave and none to the player who hit them (the bones still do). The official post on the same change says so too: "The PKer can no longer receive your loot" ([Changes to Sailing & LMS Rewards Eligibility](https://oldschool.runescape.wiki/w/Update:Changes_to_Sailing_%26_LMS_Rewards_Eligibility), 27 May 2026).
- **The loot** goes to whom the server credits with the kill, as for any death: the player who did the most damage in the last 60 seconds. Loot keys work as in the Wilderness: the loot goes in the killer's key and the victim's own keys transfer, unless the killer last attacked more than 18 seconds before. After the 30 seconds the victim's keys are lost ("removed instead", [Loot key](https://oldschool.runescape.wiki/w/Loot_key)).
- Before, nothing broke outside the Wilderness, and the tradeable items dropped for the credited player for the full 60 seconds.
- **Ours,** where the sources don't say: a splash or a 0 counts as a hit; healing of any kind counts once the player is out of the Wilderness or in Ferox Enclave; hitpoints that regenerate by themselves (two at a time with a regen bracelet) or come with a level gained don't; opening a bank or a deposit in a deposit box counts as banking; a new loot key can be made outside the Wilderness. A player's hit that lands outside (an arrow in flight) neither starts nor extends the 30 seconds, and a player it kills after them loses items as before, not as in a PvM death. In a league whose Wilderness kills cost no items, these cost none either.
- **Unchanged:** a death in the Wilderness has [its own rule](#long-after-the-last-fight), one on a PvP world's other ground or in Bounty Hunter's arena goes by the ground, and a kill counts for the credited player in statistics as before.

### In the Revenant Caves

A death in the [Revenant Caves](revenant-caves.md) costs a player's items as another player's kill there does, whatever killed them, but makes no grave and gives nobody the loot. The Wiki: "dying to a revenant in the caves without taking damage from another player will be considered a player-versus-player death and follows its death mechanics accordingly" ([Revenant Caves, revision 15397220](https://oldschool.runescape.wiki/w/Revenant_Caves?oldid=15397220)), and "anywhere within the Revenant Caves ... they will keep only their three most valuable items" ([Items Kept on Death, revision 15433911](https://oldschool.runescape.wiki/w/Items_Kept_on_Death?oldid=15433911)).

- **How:** the caves' plugin settles it as the death begins and answers `player-death:counts-as-pvp` { player, pvp }, which `PlayerDeathTask.costsAsPvp` asks for a death to no player. Items then break, split and lose their ether by the same rules and at the same level as for a killer; the coins they turn into lie with the rest.
- **How long:** "up to 60 minutes" (`player-death:drop-options`). The drops are the victim's for the first minute and then everyone's.
- **The sources differ on that first minute.** Both Wiki pages have the items visible to everyone at once. The official post of 30 July 2025 fixed "an issue where one food item appeared immediately on death to monsters in the Revenant Caves; all tradable drops now appear after the intended delay" ([Varlamore: Bug Fixes & More](https://oldschool.runescape.wiki/w/Update:Varlamore:_Bug_Fixes_%26_More)), so there is a delay, of a length it doesn't give. Ours: a minute, as for any other drop here and for a player's kill.
- **Leagues** make a grave: "On Leagues worlds, dying to revenants no longer drops certain Inventory items to the ground instead of your gravestone" ([Chambers of Xeric Changes](https://oldschool.runescape.wiki/w/Update:Chambers_of_Xeric_Changes), 29 November 2023). `revenant-caves:counts-as-pvp` { player, pvp } lets a mode say so. Ours: in every league.
- Before, it was a PvM death with a grave, as elsewhere in the Wilderness.
- **Ours,** where the sources don't say: poison and a death more than 30 seconds after the last fight with a player count too, the second without loot for that player (else a friend's hit half a minute earlier would save the items); an untradeable that neither breaks nor turns into coins stays with the player; food and potions lie there with the rest; a grave made earlier elsewhere stays where it is; the victim's loot keys are lost, as in any death to a monster; Permanent Deadman keeps its three items and its gravestone for untradeables; a bot's death makes a grave as before, so bots don't stock the floor.
- **The Items Kept on Death screen** opened in the caves shows this death with its PvP toggle off too: no grave, the losses listed as dropped where the player dies, and the risk value with the break costs of the level the player stands at. The plugin answers `items-kept-on-death:place` { player, pvp } from the same decision, so a league and a bot see their grave. The toggles still open off. Ours: neither the Wiki nor a recording shows the screen opened in the caves. Before, it showed a grave there.

## Never kept on death (Wiki: Items Kept on Death, "Items that are never kept")

These items are destroyed on any unsafe death, PvP or PvM: they take no kept slot (even as the most valuable item, or with Protect Item), are not dropped for a killer, go to no grave and are not given back. The Wiki gives a PvP-only qualifier for the rune and bolt pouches alone.

- **Rune pouch and divine rune pouch** (`runepouch/Death.RunePouch.js`), on a PvP death only: the runes inside still drop for the killer ([rune pouch](rune-pouch.md)).
- **The rest** (`NeverKeptOnDeath.plugin.js`, names in `plugins/items/data/never-kept-on-death.json`): the clue box, the Chronicle, League trophies, the degraded amulet of the damned, and the items with no ground state: the Flamtaer bag, Lunar equipment and staff, the Ring of Charos, Steel gauntlets and their enchanted forms, and the magic butterfly net. Items with a death rule of their own keep it ([below](#items-destroyed-by-their-own-rule)). A noted clue box is a tradeable stack and is not one of them. The Items Kept on Death screen marks these items deleted (368), through `items:never-kept-on-death` { item, playerKill, neverKept }.
- **Not covered:** a rune pouch can still take a kept slot on a PvP death. "Most untradeable event rewards" and ancient artefacts, which the Wiki also lists, are not named.

### Items destroyed by their own rule

Some items are destroyed by an unprotected death through the plugin of their own quest or minigame. That plugin also answers `items:never-kept-on-death`, so the screen marks them deleted:

- **The enchanted symbol** ("Dying anywhere with the symbol will always cause it to be destroyed if it is not a protected item", [Enchanted symbol](https://oldschool.runescape.wiki/w/Enchanted_symbol); a recording at revision 242 marks it deleted with the PvP toggle off and on), and the three demon remains of Mage Arena II.
- **The Shadow sword** ([Shadow sword](https://oldschool.runescape.wiki/w/Shadow_sword)).
- **The Anger weapons** ("This weapon cannot be taken from the room", [Anger sword](https://oldschool.runescape.wiki/w/Anger_sword)). They never take a kept slot, on the screen or in the death.
- **The jar generator** ("always lost upon death", [Jar generator](https://oldschool.runescape.wiki/w/Jar_generator)).
- **Loot keys**, on a PvM preview. A player's kill passes them on, so the PvP preview shows them lost.

An unprotected ensouled head goes to the killer in the Wilderness, and the screen shows it lost there.

An **Ultimate Ironman** keeps nothing on an unsafe death ([Ultimate Ironman Mode](https://oldschool.runescape.wiki/w/Ultimate_Ironman_Mode)), so a bonecrusher and an ash sanctifier, which other players always keep on a PvM death, fall with the rest, and the screen shows it.

- **Bounty emblems** (`Emblems.plugin.js`): every tier on a PvM death, and tier 1 on a player's kill, which has no lower tier to drop. The screen shows a higher tier lost to a player, as it does a loot key and a charged bracelet of ethereum.

## Quest rewards that become coins (Wiki: Items Kept on Death, Barrows gloves, Barrelchest anchor)

Untradeable quest rewards with combat stats that are bought from an NPC turn into coins for the killer on a PvP death, unless they are among the kept items. The item is lost, and the coins drop for the killer as the rest of the loot does (an Ironman killer's go to the victim). A preset copy gives no coins.

- **Items** (`QuestRewardDeathCoins.plugin.js`, ids and amounts in `plugins/items/data/quest-reward-death-coins.json`): barrows gloves, 78,000 coins; the barrelchest anchor, 230,000 coins. They are matched by id: the broken barrelchest anchor and a second barrows gloves item share the names but give no coins.
- **The infernal axe and harpoon** follow the same rule from level 20 Wilderness on: 11,976 coins for the axe ([revision 15372562](https://oldschool.runescape.wiki/w/Infernal_axe?oldid=15372562)) and 11,000 for the harpoon ([revision 15372684](https://oldschool.runescape.wiki/w/Infernal_harpoon?oldid=15372684)), "if lost on death in level 20 or higher Wilderness". Level 20 counts, unlike the breakable items' rule, which starts above it. Ours: the uncharged ones give the same, as each page covers both forms and names no other amount. A Trailblazer kit comes off first and goes to the killer ([ornamented items](#ornamented-items)). The [infernal pickaxe's page](https://oldschool.runescape.wiki/w/Infernal_pickaxe?oldid=15386395) has no such rule, so it is left as any other untradeable, and so are the axe and harpoon below level 20.
- **PvM deaths** leave them to the grave, as any other untradeable.
- **Not covered:** the Wiki names no other items or amounts for this rule. It also says metal gloves become a cash drop, without an amount, so they are left as they were.

## The Items Kept on Death interface (rsprox captures)

Opened from the Worn Equipment tab (`deathkeep`, group 4), it shows what a death would keep, from the same ranking (`PlayerDeathTask.getItemsToKeep`), for the count its skull and Protect Item toggles give.

- **Untradeable items are among the kept ones**: recordings 430 and 1463 list `skillcape_max_worn` and `infernal_defender` in `deathkeep_init`'s kept items. Before, the interface left untradeable items out of its ranking, so it could show a different set from the one a death kept.
- **Items kept beyond the count** (locked items on a PvM preview, bonds and others a plugin keeps) are listed with the other items, marked kept, and not in the top row, which has four slots. Recorded: League items in 237/04060, 238/01240 and 238/01244, a locked infernal max cape in 234/00780 and 237/04030.
- **Guide risk value** adds up every item the death does not keep: lost, sent to the gravestone or deleted, untradeables included. Coins and platinum tokens count at face value; other items at their Grand Exchange guide price, else their alchemy value (`PlayerDeathTask.keepValue`). With the PvP and Wilderness toggles on, an item that death breaks (fire and infernal capes, defenders, Void and the rest of `broken-items.json`) counts at its Perdu repair cost instead (270,000 for a Dizana's quiver, 400,000 blessed), or 500,000 for a locked one that mangles, whether the broken item stays with the player or is lost (Wiki, Items Kept on Death (Interface): "Repair costs if the item becomes broken and must be repaired via Perdu"; BrokenItems and DizanasQuiver answer `broken-items:death-cost`). An unlocked quiver above level 20, which is destroyed, counts at the 9,600 coins it drops (ours). Recording 1463 shows one: an unkept infernal max cape (repair 225,000) with the PvP toggle on (clientscript 972 args `[0,0,21,0]`, then `[0,0,21,1]`) gives a 305,832,958 risk, which agrees with this pricing. Recorded difference: the PvM preview there shows the same 305,832,958, so live seems to count the repair cost in the PvM preview too (its six unkept items come to 141,274 at our PvM prices against 323,334 recorded; adding the cape at 225,000 comes within about 2,000). The Wiki ties the repair cost to the PvP preview, so the PvM preview keeps its prices. In recording 430, turning Protect Item on moved a sanfew serum(4) (store value 300) to the kept side and the risk value fell from 108,118 to 89,549: 18,569, over sixty times its store value. In recording 1463, 305,509,624 lost coins sit in a 305,832,958 risk, and in recording 435 keeping the untradeable Barrows gloves as the fourth item lowers it by 74,400. Ours: live prices some untradeables by its own value (those gloves at 74,400, here their 60,000 alchemy value).
- **Item markers** (`diango_hols_sack`, inventory 468, one object per listed item; clientscript 974 sorts the items by them): 323 kept; 367 to the gravestone, with a count of the item's grave fee plus one (1, 1,001, 10,001 or 100,001, per the [gravestone](gravestones.md) fee bands); 1991 lost to the killer, or dropped where the player dies; 7531 to the grave as coins; any other object deleted. Recordings 430, 780 and 4266 mark every unkept item 367 on a PvM preview, with 100,001 on the 10m+ items in 780 and 4266, and 1991 only once the PvP toggle is on (430). The Wilderness toggle doesn't change the markers (430). The looting bag is marked 368, deleted: the Wiki says it "disappears completely". Before, every unkept item was 1991, so a PvM preview listed it as lost to a killer and showed no grave fee.
- **Not covered:** the "as coins" (7531) and "deleted" sections for anything but the looting bag and the enchanted symbol (Wilderness supplies, the other never-kept items): no recording shows them. The Rusty coin has no death rule on the server or the Wiki, so it goes to the grave like other untradeables.
- **An untradeable a player's kill takes** is marked lost on a PvP preview (1991): what turns into coins, parts or an uncharged item for the killer, or is destroyed with a pouch, and above level 20 an unlocked item that could have been locked. Its plugin answers `items:lost-to-pvp-killer` { item, wildernessLevel, lost } by the rule its death hook has. One that breaks and stays is marked kept, and any other is marked for the grave. Food and potions are marked for it too on a PvM preview, with supply piles on, as recordings at revisions 241 and 242 show.
- **Permanent Deadman:** the untradeables a player's kill leaves the player go to the grave and are marked so, carried or worn; what the killer gets is marked lost.
- **Bounty Hunter risk skulls** (`RiskSkulls.BountyHunter.js`) price the lost tradeables the same way (untradeables and coins left out), so the skull tier follows the tradeables a death in Daimon's Crater loses. An untradeable that splits, breaks or drops its parts for the killer adds nothing to it. Before, they ranked the kept items by store value item by item, so with ranger boots and rune platebody, platelegs and sq shield the skull priced the boots as lost while a death dropped the shield.

## Upgraded Nightmare staffs (Wiki)

The harmonised, volatile and eldritch Nightmare staffs are untradeable. When one is lost on a [PvP death](#which-deaths-are-pvp-deaths), the killer gets the Nightmare staff and the orb.

- **Data:** `deathComponents` on the item in `item-gameplay.json`: `[24422, <orb>]` for each staff (orbs 24511, 24514, 24517). Other items with tradeable components can use the same field.
- **When:** a PvP death (`PlayerDeathTask.isPvpDeath`; the killer is `Combat.getKiller`), and the staff isn't one of the kept items. The components then go through the normal drop, so they land on the floor for the killer, or in a loot key.
- **Never for preset items:** they're deleted first, so a killer can't get a free staff and orb from spawned gear.
- **Everywhere else** (PvM deaths, other minigames) the staff is kept as before.

## Bonecrusher necklace (Wiki)

The bonecrusher necklace is untradeable. When an unkept one is lost on a PvP death, it splits into a bonecrusher, a dragonbone necklace and a hydra tail. The killer gets the tradeable dragonbone necklace and hydra tail. The bonecrusher is untradeable, so it takes the same path as a plain bonecrusher: it goes to the victim's grave, with its charges (they live on the player, not the item). A mode's own death rules (Ultimate Ironman) can take it instead, as they can any untradeable. The Wiki's Bonecrusher necklace page says the same: when unprotected, only the bonecrusher is kept with the charges, and the hydra tail and dragonbone necklace are dropped to the killer. A protected necklace is kept whole, with its charges.

- **Data:** `deathComponents` `[13116, 22111, 22988]` on item 22986 in `item-gameplay.json`, the same field as the Nightmare staffs, so the same conditions apply: a PvP death, not one of the kept items, never a preset item. Elsewhere it is kept whole as before.

## Cleaning-cloth weapon recolours (Wiki and cache)

An unprotected volcanic/frozen abyssal whip or painted dark bow lost to another player drops its base weapon and destroys the mix/paint. This follows [Items Kept on Death, revision 15403330](https://oldschool.runescape.wiki/w/Items_Kept_on_Death?oldid=15403330), under tradeable recolours. The existing death ranking, skull/Protect Item, safe-death and preset-item policies still decide whether a copy is lost; other ornament kits come back ([below](#ornamented-items)).

The TSPS-owned ornament table maps blue/green/yellow/white paint to current-cache dark bows 12766/12765/12767/12768. The former yellow/white results 15072/15074 are cache placeholders, not equipped bows. The same item changes to its base, preserving quantity and metadata; ordinary death routing decides the floor/key owner. Loot Keys collects after item conversions/destruction so its supply/value filter sees the final base. A captured killer leaving the area during the death animation does not undo the loss. The PvP preview marks these unprotected copies as lost even at Wilderness level zero.

Refs #6002 partially: the six cleaning-cloth recolours and their paint inputs only. Other reported equipment families and the whole Bounty Hunter/PvP report remain open. Focused checks cover actual fatal-hit/World death routing, protection, PvM, global PvP and the real Bounty Hunter arena-pair contract; these are not a whole-mode gameplay audit.

## Ornamented items

An unprotected ornamented item lost on a [PvP death](#which-deaths-are-pvp-deaths) comes apart as its Dismantle option would have it, into the plain item and the kit. Each is then lost by its own rule ([Items Kept on Death, revision 15433911](https://oldschool.runescape.wiki/w/Items_Kept_on_Death?oldid=15433911), Mechanics table; [Elder chaos robes ornament kit, revision 15333757](https://oldschool.runescape.wiki/w/Elder_chaos_robes_ornament_kit?oldid=15333757): "the item will be lost to the killer but the kit will be sent to the gravestone").

- **The kit** goes to the killer when it is tradeable (an Armadyl godsword ornament kit). An untradeable one goes to the victim's grave (elder chaos robes, heavy ballista, elder maul and the Bounty Hunter ornament kit, the cursed phalanx, the Menaphite ornament kit and the Masori crafting kit).
- **The plain item** goes to the killer when it is tradeable. An untradeable one follows its own rule: a Fighter torso (or) or a Void piece (or) leaves the victim the broken plain item and the killer its repair cost ([broken items](broken-items.md)). Charges and other metadata stay on the plain item, and an ornamented Barrows piece breaks as a plain one does.
- **The Tombs of Amascut's three** ([25 March 2026 update](https://oldschool.runescape.wiki/w/Update:Easter_2026_%26_PvP_QoL_Improvements?oldid=15159986)): the killer gets the Osmumten's fang and the phalanx goes to the victim's grave. An Elidinis' ward (or) goes there as the Elidinis' ward (f), which is untradeable, and its kit. A Masori assembler, or its max cape, leaves the victim the broken plain Ava's assembler or Assembler max cape, sends one kit to the grave, and the killer gets the 240,000 coin repair cost. It doesn't become a broken Masori assembler, which is repaired with its kit still on.
- **Locked Void (l)(or)** leaves the victim the broken or mangled locked piece, and its tradeable kit goes to the killer. In a death to no player, or one to a player that is not a [PvP death](#which-deaths-are-pvp-deaths), it stays with its owner whole, kit and all, as the plain locked piece does ([broken items](broken-items.md)).
- **How:** `OrnamentKits.plugin.js` answers `player-death:components` { player, killer, item, components }, which the death asks for each unkept item. Other content can answer it too; `deathComponents` in `item-gameplay.json` is its first answer.
- **The preview** of a PvP death shows an ornamented item as it shows the plain one: the screen has one marker for each item, so it does not show an untradeable kit going to the grave when the plain item is lost (a Fighter torso (or) above level 20).
- Before, every ornamented item with an untradeable form stayed whole with the victim, and the killer got nothing for it.
- **Not covered:** items whose kit, dye or paint is not given back when they are dismantled here (`refund` in `ornament-kits.json`): the dark graceful dye, recoloured graceful, imbued god capes with ancient fabric, Sanguine torva, the upgraded dragon pickaxe, the steam and lava staffs, the ward upgrades, the granite clamp, the abyssal dyes and the purifying sigils. They stay as they were. So do the locked Masori assembler and its locked max cape: they have no Dismantle option, and the Wiki doesn't say what becomes of their kit.

## Bounty Hunter equipment

`BountyHunterDeath.plugin.js`, prices and pairs in `plugins/items/data/bounty-hunter-death.json`, for an unprotected item on a [PvP death](#which-deaths-are-pvp-deaths) ([Bounty Hunter, revision 15436975](https://oldschool.runescape.wiki/w/Bounty_Hunter?oldid=15436975)):

- **Activated Ancient Warriors' equipment (bh):** "the coins used to activate the item are given to the killer, and players are left with the inactive item". Vesta's longsword is 50,000,000 coins, Statius's warhammer and Morrigan's javelin 10,000,000, every other piece 5,000,000 and every corrupted piece 1,500,000 (each item's own Wiki page). The Wiki marks the 50,000,000 as needing a citation; no other figure is given.
- **Imbued weapons (bh):** the dark bow, barrelchest anchor, dragon mace, dragon longsword and abyssal dagger: "the imbue scroll is kept, but the weapon is lost". The killer gets the plain weapon, and the victim keeps the scroll. A plain barrelchest anchor is a [quest reward](#quest-rewards-that-become-coins-wiki-items-kept-on-death-barrows-gloves-barrelchest-anchor), so it becomes 230,000 coins.
- **A loot key** holds the coins and the weapon. **Preset copies** leave nothing. **A bot** follows the same rules as a player, and its kill of another bot pays no coins where its plan withholds currency (`noBotDrops`).
- **The preview** of a PvP death marks an imbued weapon lost and counts an activated item at its activation coins.
- Before, all of it stayed whole with the victim, and the killer got nothing for it.
- **Not covered:** the item options themselves. Activate, Uncharge, Dismantle and using a scroll on a weapon do nothing yet, so only presets, bots and owners have this equipment.

## Special attack graphics (cache)

There are no captures of either staff, so these come from the cache's names:

| Special | Caster | Target |
| --- | --- | --- |
| Immolate (volatile) | `nightmare_staff_special` (8532), `nightmare_staff_volatile_cast_spotanim` (1760) | `nightmare_staff_volatile_hit_spotanim` (1759) |
| Invocate (eldritch) | 8532, `nightmare_staff_eldritch_cast_spotanim` (1762) | `nightmare_staff_eldritch_hit_spotanim` (1761) |

- A miss shows the usual magic splash (85) instead of the hit graphic.
- **Immolate's animation never showed before:** ending the special reset combat with the reset animation on the same tick, which cancelled `nightmare_staff_special`. It now resets without it.
- Immolate has no projectile (Wiki).
- **Inferred:** the Wiki gives Invocate its own attack animation; `nightmare_staff_special` is the only special attack animation the cache has for these staffs. Before, Invocate had no animation or graphics, and Immolate no graphics.

## Input while dying

Recordings: what a player clicks on the tick their hitpoints reach 0 is still answered (rsprox 237/01148, 237/01161, 237/01168); from the next tick until the respawn nothing is (237/01141, 237/01150, 237/01168). Prayer clicks are kept, and act on the tick after the respawn in the order they were made (227/00086 ticks 26128 to 26135). The other clicks made meanwhile are not answered later either.

- `Player.isInputHeldByDeath` says when: from the tick after the killing blow for as long as the death runs, 10 ticks at most. A death that content prevents holds nothing.
- `ClientConnection.dispatch` is the one place that asks it. Connection upkeep, logging out, chat, examining and closing a window go on working. Ours: so do the side tabs, the music tab and the settings tab's own choices (volume, layout, attack options, Accept Aid, skull prevention), but not its buttons that open a window (All Settings, House Options, the bond pouch).
- What the client already changed for a click that is not answered is sent back: a dragged item, the run orb, the attack style, auto retaliate, the special attack bar.
- **Not known:** what live does with a run orb click made while dying. In 237/04095 run comes on eight ticks after one, and in 241/911426 it comes on after a respawn with no click at all.
- Ours: the quick-prayer orb is kept as the prayers are. A bot's clicks follow the same rule.

## Not covered

- **Stacks:** neither the Wiki page nor the captures show whether a stack of a valuable item fills one kept slot or is counted item by item, so a stack is still kept or lost whole.
- **Dismantle and attaching orbs** (the Wiki's "reverted to its tradeable components at any time").

## How long a death takes

The task starts the tick after the killing blow. On that first tick it closes what is open and blocks walking and fighting, and `player:death-held` { player, killer } fires for content that ends with the death (a scene, a drink, a cart run); animation 836 and `player:dying` come on the third tick after the blow, the respawn (the line, the map rebuild, the items) on the seventh. Recordings of ordinary worlds, Deadman, Last Man Standing, PvP worlds and the 2026 Leagues revisions all show it (revisions 227 and 228 Leagues show the respawn on the eighth tick; not modelled). A plugin that settles a death as quicker sets `delay = 0` on its `onPlayerBeforeDeath` event: the Wintertodt's cold overcoming a player does it in one and five (rsprox 233/00732). A task built by hand (`new PlayerDeathTask(player)`) has no delay.
