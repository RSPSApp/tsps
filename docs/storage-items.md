# Storage items

`server/plugins/items/StorageItems.plugin.js` (every world: the Forestry kit and what the containers share) and
`server/plugins/items/StorageItemsMembers.plugin.js` (members worlds: the rest, and death), with one unit per container in
`server/plugins/items/storage/`: the coal bag, gem bag, gem pouch and its upgrades, gem sack, fish barrel
(and fish sack barrel), log basket (and forestry basket), Forestry kit, plank sack, tackle box, and the
Hunters' Guild meat and fur pouches (`HunterPouches.StorageItems.js`).
The herb sack and seed box are in the Farming plugin.

## Replaces

The earlier `items/CoalBag.plugin.js`: its coal (`coal-bag:coal`) moves into the coal bag's store on
login, and Mining's `mining:ore` event it listened to is now `storage:gather`.

## Sources

- **OSRS Wiki** pages for each item: capacities, what each one takes, auto-fill, death and
  bank behaviour.
- **Jagex** [gem bag expansion](https://store.steampowered.com/news/posts/?enddate=1778665947&feed=steam_community_announcements):
  gem sack recipe, capacity and retention of the previous containers' contents.
- **rsprox captures** (https://rsprox.net/database): the tackle box (rev 227, recording 1858, a
  Leagues world) for its interface; the herb sack and seed box (rev 235/238) for the bank
  panel's op9, which empties a container into the bank with no message. Fill, Empty and Check
  on the bags, barrel, basket and sack were never captured.
- **Message wording** that client plugins parse from live chat, for the coal bag and the log
  basket. Every other line is marked "Ours (not captured)" in the code.

## How contents are kept

As with the rune pouch, a container's contents live on the player in the attribute
`storage-items:<family>` (`coal-bag`, `gem-bag`, `gem-pouch`, `gem-sack`, `fish-barrel`, `log-basket`, `forestry-kit`,
`plank-sack`, `tackle-box`, `meat-pouch`, `fur-pouch`, `flamtaer-bag`, `coffin`, `knapsack`), not on the item. Every copy a player owns shares one store (Wiki: Fish barrel,
Log basket, Tackle box). The open and closed variants are the same container (`Coal bag` /
`Open coal bag` and so on); Open and Close swap the item in place.

| Container | Holds | Fills itself | Used from it |
| --- | --- | --- | --- |
| Coal bag | 27 coal, 36 with the Smithing cape's perk (`skillcape:has-perk`) | open: mined coal | smelting, after the inventory's coal |
| Gem bag | 60 of each uncut sapphire to dragonstone | open: picked-up gems, mined gems, the gem stall, pickpocketed gems, Shooting Star gems | - |
| Gem pouch, gem satchel, gem tote | 5, 10 and 20 of each uncut opal, jade and red topaz | open: mined gems only | - |
| Gem sack | 60 of each of the eight uncut gems held by the bag and tote | open: precious gems from the gem bag's sources; semi-precious gems from mining | - |
| Fish barrel, fish sack barrel | 28 raw fish (no stackable fish) | open: caught fish | - |
| Log basket, forestry basket | 28 logs or bark, carried or worn | open: chopped logs | deadfall traps only, after the inventory's logs |
| Forestry kit (and the kit in a forestry basket) | enum 817: bark, nature offerings, rations, secateurs attachment, leaves; with the clothes/cape pouch the Lumberjack and Forestry outfits and the Woodcutting cape | carried or worn: Forestry bark and leaves | the Forestry Shop's bark |
| Plank sack | 28 planks | always: sawmill planks | Construction, after the inventory's planks |
| Tackle box | 35 kinds of tackle (`data/storage-items.json`) | - | fishing bait only; gear has to come out first |
| Flamtaer bag | 60 timber beams, 60 limestone bricks and 500 swamp paste | - | the Flamtaer temple repair, after the inventory's materials |
| Coffin | 3/8/14/20/28 shade remains by bronze/steel/black/silver/gold tier | open: picked-up remains | funeral pyres after the remains are emptied |
| Small and large meat pouch | 14 / 28 raw hunter meats (`hunterMeat`; no raw bird meat), by the largest carried | open: Hunter catches | - |
| Small, medium and large fur pouch | 14 / 21 / 28 hunter furs (`hunterFur`; no tatty or combat fur), by the largest carried | open: Hunter catches | - |
| Knapsack (Barbarian Gathering, Leagues VI) | 3 kinds, 140 in all: logs, raw and cooked fish, metallic ore, coal and clay, bars, pure essence (`knapsack*` lists) | open: whatever its owner gathers, Hotfoot's cooked fish and bars included | - |

Upgrading a tote and real gem bag to a gem sack transfers both family stores to the sack. If no sack
is owned but its store remains, the upgrade also preserves those gems, combining matching kinds up to
60 each. The server refuses the upgrade without consuming items if the combined contents exceed that
capacity, another lower-tier copy is owned, or a saved store is inconsistent; this is a conservative
policy for existing server saves, not an observed game rule.
The sack's action, sewing and pickup messages follow this server's pouch and bag wording; no sack
transcript is retained. Gem bag, gem sack and herb sack ground pickup use this server's ordinary
pickup sound; live container audio is not established. Semi-precious auto-storage is limited to
mining here; the source does not establish every live-game gather source.

## Meat and fur pouches

Sources: **rsprox captures** of the small and large meat pouch (recordings pyre-fur-and-smallpouch-1
to -4, rev 242: sewing, every option, the bank panel, Destroy and pyre fox deadfall catches), and the
OSRS Wiki (Small/Large meat pouch, Fur pouch, Small/Medium/Large fur pouch, Hunter meat, Bank-use item)
for levels, XP, sizes, what each holds and the fur pouches, which weren't captured.

- **Sewing** (`Leather.Crafting.js`, `skills/data/crafting.json` `huntersPouches`): a needle (with
  thread, or a costume needle) on the fur, or the fur on the needle, makes one pouch with **no menu**:
  `human_leather_crafting` at once, then 2 ticks later "You make a small meat pouch." (spam), the XP and
  the pouch, with the reel counted as the other needle crafts ("You use up one of your reels of
  thread." on the fifth). 4 fox fur make a small meat pouch (35 Crafting, 30 XP), 4 larupia fur a small
  fur pouch (35, 20 XP). Upgrades use 3 fur and the **closed** pouch below; the pouch takes the first free slot: sunlight antelope fur for a large meat pouch (65, 60 XP), graahk fur for a medium fur pouch
  (50, 40 XP), kyatt fur for a large fur pouch (65, 60 XP).
  - Without thread: messagebox "You'll need a needle and some thread to craft a small meat pouch."
  - Without the closed pouch below (an open one doesn't count): objectbox with that pouch, "You need a
    small meat pouch to upgrade into a large pouch."
  - Ours: the level box and the too-little-fur line; the fur pouches' versions of the lines above.
  - A Ruff Situation's grain-on-fox-fur menu ("Which item would you like to craft?") sews the small
    meat pouch through `crafting:sew-pouch` { player, furId }, with a needle that can sew (a needle
    with thread, else the costume needle), exactly as the needle on the fur.
- **One store per kind:** every meat pouch shares one store, as does every fur pouch. The largest pouch
  carried sets the room. An upgrade keeps the contents (captured: 11 meat before and after); destroying
  the only pouch loses them (captured: a new pouch then held only what went in).
- **Fill**, or a meat used on the pouch (open or closed): every meat carried goes in, silently. With
  none, "You don't have any meats that can go into this pouch."; with the pouch full, "Your pouch is
  full.".
- **Check:** "Your meat pouch is currently holding # meat." (0 included).
- **Open / Close:** "You open your small meat pouch." / "You close your large meat pouch.", the item
  swapped in place.
- **Catches** (trap collection and noose-wand tracking, through `catchExchange` in
  `Context.Hunter.js`): the catch needs inventory room for all of its loot, meat and fur included,
  even with an open pouch that has room (captured: "You don't have enough inventory space. You need 3
  more free slots." on a deadfall; rsprox.net rev 237 recordings 01102, 01108 and 01115 show it on
  bird snares and net traps, "1 more free slot." for one). Once it fits, an open pouch takes the meat or fur
  (`storage:gather`, skill Hunter), silently, also when that fills it. Falconry gives its loot item by item: what
  doesn't fit is discarded, but an open fur pouch with room still takes the fur ([falconry.md](falconry.md)).
- **Empty:** an empty pouch says "Your meat pouch is empty." anywhere. Away from a bank, "You can't
  empty your meat pouch here."; in one with the bank closed (below) or on the Hunters' Guild's top floor (Wiki; plane 2 inside the guild's walls, x
  1552-1564, y 3033-3053 in the cache map) the meat goes into the inventory silently; with no room the
  inventory-full line is ours. The bank panel's op9 (param 595 "Empty") puts it in the bank, "You
  deposit some meat into your bank." (spam), sound 2285. The fur pouch empties only into the bank (Wiki).
  - A bank chest and most bankers serve on the 5 by 5 tiles around them (Wiki, [Bank-use item](https://oldschool.runescape.wiki/w/Bank-use_item),
    "Bank tile mechanics"). rsprox [4051](https://rsprox.net/download/4051) (rev 237, Leagues VI) has it at the Hunters' Guild's chest, 1542,3039:
    refused at 1550,3042 (t1277), emptied silently at 1542,3040 (t1286). All four levels of the Ferox Enclave serve (same page).
  - The floor of a bank building serves ("any game square within the physical structure of a bank building", same page). Ours:
    that is the eight tiles around a booth, since the page lists no tiles. Of the banks the Wiki outlines, on their own pages or
    in [List of banks](https://oldschool.runescape.wiki/w/List_of_banks), six reach further than that, and their floors are given
    apart: Shilo Village's, Neitiznot's, the Woodcutting Guild's, Mount Karuulm's and the Wintertodt's, which have no booth, and
    Keldagrim's back row. So are the bank of Piscatoris, a building with a banker alone, the bank tent of the Ruins of Unkah and
    the bank room of the Legends' Guild, which have no outline. A chest inside some other building, as the Hunters' Guild's,
    serves on its 5 by 5 tiles alone (4051).
  - Not built: the additional floors of bank buildings, which the page gives bank tiles too, all but a few; the tiles next to some
    deposit boxes and poll booths; and the banks that depend on the player, which `league:near-bank` doesn't recognise, such as
    the Culinaromancer's Chest, Jatizso's banker, the banks of Corsair Cove, Ape Atoll and Burgh de Rott, and the chests a player
    builds, Fossil Island's among them. The larger cave around the Mage Arena's bank chest refuses outside the 5 by 5 tiles; no
    source says whether it counts.
  - It doesn't go into the inventory beside Eniola (Ourania Cave), Odovacar (Tarn's Lair) or Emerald Benedict (Rogues' Den)
    (Wiki, [Large meat pouch](https://oldschool.runescape.wiki/w/Large_meat_pouch)): they have no bank tiles (Wiki,
    Bank-use item), so the line is the one for "away from a bank". The bank chest
    in Rogues' Den does serve. On PvP worlds the page's bank chests don't serve; ours do.
  - Mor Ul Rek's two banks serve. The Wiki's Small meat pouch page has said since 18 July 2024 that they don't, but its Large meat
    pouch page dropped that on 8 August 2024, when a player reported that the inner one works, and the Bank-use item page gives
    both chests bank tiles.
- **Destroy:** "If you destroy this item, you will lose all contents stored within."

## Events

Other plugins reach the containers only through custom events (owned by `Common.StorageItems.js`):

| Event | Payload | Emitted by |
| --- | --- | --- |
| `storage:room` | `{ player, itemId, room }` | Mining, Fishing, Woodcutting: a full inventory doesn't stop them while an open container has room |
| `storage:gather` | `{ player, itemId, amount, stored, announce? }` | Mining, Fishing, Woodcutting, the sawmill, stall thieving, pickpocketed gems, Shooting Stars: open containers take what fits, the rest goes to the inventory |
| `storage:amount` | `{ player, itemId, amount, use? }` | Smithing (smelting), Construction, Fishing (bait), Hunter (`use: "deadfall"`, the only use the log basket answers) |
| `storage:take` | `{ player, itemId, amount, taken, use? }` | the same, after the inventory's own items |
| `storage:empty-to-bank` | `{ player, key, moved, left }` | Forestry's Woodcutting Leprechaun ("Yes, bank it all"): a carried or worn container of family `key` (the log basket) empties into the bank |

`DestroyItem` emits `destroy-item:destroyed` `{ player, itemId, amount }` after a confirmed
Destroy. When the last container of a family is destroyed, its contents go with it.

## Bank panel

The bank's **Empty containers** button is separate from the per-item action below. It deposits
from looting bags, herb sacks (including silklined), reagent pouches, fish barrels and fish sack
barrels, plank sacks, log and Forestry baskets, essence pouches, gem pouches/satchels/totes and
gem bags/sacks, Hunter meat and fur pouches, and coal bags. The Leagues Knapsack also supports it.
Worn log baskets, Forestry baskets and fish sack barrels are included, as are containers in
locked inventory slots. The container stays where it is, and anything that cannot be banked
stays inside it.

A Forestry basket first deposits its log-basket contents. If there are no logs at the start of
the click, it deposits only the leaves from its Forestry kit store. A standalone Forestry kit,
seed box, rune pouch, tackle box and shade coffin do not participate. Guardian essence stays
inside its essence pouch because it cannot be banked.

Sources: [Container items](https://oldschool.runescape.wiki/w/Container_items?oldid=15405728),
[Bank](https://oldschool.runescape.wiki/w/Bank#Empty_containers), and the
[4 February 2026 update](https://oldschool.runescape.wiki/w/Update:Deadman:_Annihilation_Tweaks,_Shellbane_Gryphon_CAs_%26_More!).
The Heavy bonesack on the current Wiki was released after the server's 3 November cache and is
not available in revision 242. The decoded widget is exercised in `server/tests/bank-empty-containers.test.cjs`.

The bank's inventory panel puts each container's bank op on op9 (cache script 297, text from
script 2576: the item's param 595, "Empty" or "Use"). The plank sack's op fills from the
inventory while it holds planks and otherwise empties into the bank (Wiki). Since 27 August 2025
its label follows: script 2576 shows "Fill" for every slot whose bit is set in varp 264 (`if4`),
which the plugin sets on each `bank:refreshed` (emitted by `Bank.refreshItems`).

**Coal bag** (open or closed): in the bank with coal in the inventory op9 is Fill, and it says what the bag then contains
(395 times in the recordings, e.g. 243/923607 t6412). Without coal, and always in the deposit box ("Coal bags can no longer be
filled from the Bank Deposit Box interface.", Wiki, changes of 30 September 2020), it is Empty: the coal goes into the bank and "The coal bag is now empty." (bank: 227/910554 t20422 and seven more; deposit box: 227/910554 t296,
t326, t1304, t1324). Ours, as no recording shows them: "The coal bag is empty." for an empty bag (recorded from the
inventory only), "still contains" when the bank has no room for all of it, and one of those two lines from the Empty containers
button when a bag gave up coal.

**The deposit box** has the same op on every container: "All items which have right-click uses within the bank, such as
"Empty" for various bags, now also have these uses within deposit boxes" (Wiki, changes of 27 September 2018; the client
labels it with the same script 2576). So its op9 emits the bank's own `Bank.INVENTORY_OP_EVENT` `{ player, item, slot, op,
handled, depositBox: true, deposited }`, once the can-bank check has let it through. A handler that needs an open bank asks for
`depositBox` as well, and one that banks something sets `deposited`. The rune pouch, essence pouches, herb sack, seed box,
giant egg sac, fish crates and nest boxes answer it too. `bank:deposit-box-refreshed` `{ player }` comes before its items
redraw, for the Fill labels.

The client used to send any item op named "Empty", "Fill", "Check" and so on as a plain
inventory option, even from the bank panel; it now leaves the bank panel's ops to the bank.

## Messages

| Container | Line | Source |
| --- | --- | --- |
| Coal bag | "The coal bag contains # pieces of coal." (one: "one piece") / "The coal bag still contains one piece of coal." after an Empty that filled the inventory (`74bcbb87` t506; several pieces as in the Coal Bag client plugin) / "The coal bag is empty." / "The coal bag is now empty." / "The coal bag can hold only # pieces of coal." | parsed from live chat |
| Gem bag | "You just found a/an [gem]!" / "You put it straight into your open gem bag." / "You open your gem bag, ready to fill it." / "You close your gem bag." / "Sapphires: # / Emeralds: # / Rubies: #" / "Diamonds: # / Dragonstones: #" / "Only uncut gems can be stored in the bag." / "Your bag is too full to hold all your gems." / "You have nothing suitable for storing in the bag." | Wiki; Fill itself has no line |
| Fish barrel | "The barrel is full. It may be emptied at a bank." | Wiki |
| Log basket | "The basket is full." / "Your basket is empty." / "The basket is empty." / "You empty your basket." / "You empty as many logs as you can carry." / "You empty your basket into the bank." | parsed from live chat |
| Log basket | "You empty some of your basket's contents into the bank." / "Your bank cannot hold the remaining contents of your basket." | Ours (not captured) |
| Tackle box | "The tackle box is now empty." | captured |
| Tackle box | "The tackle box cannot hold itself! How weird would that be?" | Wiki |
| Meat pouch | the lines in "Meat and fur pouches" above | captured (rev 242) |
| Fur pouches | the meat pouch's lines with "fur" | Ours (not captured) |
| Flamtaer bag | "The bag takes timber beams, not planks." | Wiki (trivia); Fill, Check and Empty wording ours |
| Coffin | "You hand over the coffin and lock to Dampe." / "You hear him clumsily attach the lock to the coffin." / "Finished, take it." / "Dampe hands you a broken coffin." | Wiki Transcript:Dampe; the remaining Fill, Empty, Check, Open/Close and Remove-lock wording is ours |

## The Knapsack

Barbarian Gathering's container in the Demonic Pacts League (Wiki: Knapsack;
`Knapsack.StorageItems.js`). Both forms are named "Knapsack" (`barbarian_knapsack` open,
`barbarian_knapsack_closed` closed), so open and closed are told apart by id.

- **Holds:** up to 3 different kinds, 140 in all. The Wiki names wood, raw and cooked fish, metallic
  ore with coal and clay, metal bars and pure essence. The logs and raw fish are the log basket's and
  fish barrel's lists, without bark; which ores and bars count as metallic is ours.
- **Fills itself** while open and not full, and then a full inventory keeps gathering. Its gathering
  is heard from the relics plugin after Hotfoot's processing (`Knapsack.gathering`), so Hotfoot's
  cooked fish and bars go in as they are (Wiki). Its `storage:room` answer is for the item it will be
  handed (Hotfoot's `product`), so a full inventory stops when Hotfoot's cooked fish or bar would be a
  fourth kind, rather than the catch being lost.
- **Fill, an item used on it, Open and Close** work as for the other containers.
- **Check** prints chat lines, as the Forager's pouch's recorded Check does (rsprox 237): "You look in
  your knapsack and see:", then "N x Item" per kind, or "Your knapsack is empty.".
- **Dispose** asks which kind to delete and deletes all of it (Wiki, Relics: "dispose option will ask
  what to destroy").
- **Taking things out:** only at a bank (Wiki). The bank's "Empty containers" button
  (`bank:empty-containers`) and the bank panel's Empty (its param 595) bank the contents. There is no
  Empty op elsewhere.
- **Lines:** all ours. rsprox.net's database has no recording with either Knapsack item.
- **A lost Knapsack:** the Leagues Tutor's Collect-items in Yama's Lair gives it back, open (Wiki;
  `Collect.LeagueRelics.js`). Either form, carried, worn or banked, counts as owning it
  (`storage:owned`), so a closed one isn't replaced by a second bag. The contents are kept on the
  player, so a replacement holds them unless the bag was destroyed.

## Coffins and the Flamtaer bag

Dampe's transcript supplies his dialogue. The broken coffin is handed out once (he refuses a second while any coffin is owned, bank included), and locks are fitted from the dialogue or by using them on him. He works on a coffin that is carried or worn; with one in the bank he says that there is none to fix. A lock that is no better than the coffin's own is not consumed, and his talk ends with the refusal. Remove lock (Configure) returns the tier's lock, turns the coffin back into a broken one and loses the stored remains. An open coffin takes remains picked up from the floor; Empty withdraws the highest tier first. The bank panel's op 9 — the slot the cache labels from param 595 ("Empty") — deposits every stored remain into the bank, and as many as fit when the bank is short; the coffin is not a wearable whose bank op is Wear, and it is excluded from the bank's "Empty Containers" button (Wiki: Update:Deadman: Annihilation Drops This Friday!, 28 January 2026). The quest's temple repair counts a carried bag's materials after the inventory's and takes them through `storage:amount` / `storage:take`. The bag is lost with its contents on death.

The barrel's and basket's Check opens a box that starts "The barrel contains:" or "The basket
contains:" and lists "# x Item" per kind.

## Tackle box interface

Captured, rev 227: View sends inventory 651, runs script 917 (-1, -1), opens 683 (main modal)
and 684 (side modal), and sets OP1-5, OP10, DEPTH1 and DRAGTARGET on 683:11 and 684:0. The
rev 241 cache sizes inventory 651 at 35, so the grid flags go to slot 34.

The quantity buttons 683:4-7 set varbit 11795 (`ii_elnock_storage_selectedquantity`, which the
box's scripts share): 0 = 1, 1 = 5, 2 = All, 3 = X. Cache scripts 4052 (Withdraw) and 4053
(Deposit) put the selected quantity on op1 and fix ops 2-5 as 1, 5, X and All. Fill (683:8)
moves everything the box takes, silently; Empty (683:9) says "The tackle box is now empty."

## Forester's rations and ordinary axes

On a successful chop with a carried or worn one-handed ordinary axe, a ration in
the inventory or a carried/worn Forestry kit has a 30% chance to restore 20 run
energy points when energy is below 90%. The proc consumes one ration. This
combines [Jagex's original rule](https://secure.runescape.com/m=news/forestry-the-way-of-the-forester---part-one?oldschool=1)
with the current [Forestry kit threshold](https://oldschool.runescape.wiki/w/Forestry_kit);
it is not a captured numeric observation. A felling axe's successful chop also spends its
ration: it gives the felling axe's extra Woodcutting XP and may skip the log, and the ration's
30% run-energy restore is then rolled without spending a second ration.

## Tree leaves

Oak, willow, maple, yew and magic trees drop one of their leaves on a quarter of the logs cut
while a Forestry kit or forestry basket is carried or worn (Wiki: the leaves' pages and the trees'
drop tables, quantity 1, rarity 1/4). The leaves go into the kit, with the spam line "Some <tree>
leaves fall to the ground and you place them into your Forestry kit." Captured (rsprox 293, rev
229, a normal world): 202 lines on 919 willow logs, each sent straight after its log's "You get
some willow logs." line, and none on a nest or a full inventory. Leagues recordings 1098, 1104 and
1108 (rev 237) have the same line for oak, maple, yew and magic, with 4 or 8 leaves a drop there
(the league's resource multipliers). `Woodcutting.plugin.js` rolls it on each log line
(`rollTreeLeaves`), through `storage:gather` with no skill so league resource relics leave it alone.
Ours: an infernal axe's burnt log still rolls, as its log line is still sent; a felling-axe log
skip does not.

## Forestry kit interface

Captured (rsprox 1704, rev 227; 1104, rev 237): View sends inventory 814, runs script 917
(-1, -3), opens 823 (main modal) and 822 (side modal), and sets events 1150 (ops 1-6, op 10) on
823:21 slots 0-252 and 1180734 on 822:0 slots 0-27. Fill with nothing storable says "You have
nothing that can be stored in the forestry kit."; bark awarded during an event went straight
into the worn kit.

The withdraw buttons 823:11-14 set varbit 14985 (`forestry_kit_selectedquantity`), with the tackle
box's values (0 = 1, 1 = 5, 2 = All, 3 = X); script 1768 puts the selected quantity on the side
panel's op1 and fixes ops 2-5 as 1, 5, X and All. The main grid is taken to work the same way
(not captured). Fill (823:15) and Empty (823:16) move everything.

The forestry basket's "Forestry kit" sub-options on Fill and View reach the same store, and
Configure > Dismantle splits the basket into its log basket, the Forestry kit and the sturdy
harness, each keeping its contents. The kit's bank op ("Use") empties it into the inventory
(Wiki). The Forestry Shop spends bark from the inventory and then from a carried or worn kit; this
is ours, as neither the Wiki nor a capture shows it.

The Lumberjack and Forestry outfits and the Woodcutting cape are also in enum 817, but only
with the clothes or cape pouch installed (Wiki). The clothes pouch is made from its blueprint (leather used on it, or its Craft option),
leather and a needle (with thread, or a costume needle) at Crafting and Woodcutting 50, 47 XP and
3 ticks; the cape pouch comes from the Forestry Shop. Using a pouch on a carried Forestry kit or
basket installs it for that player's kit store, irreversibly; the cape pouch needs 99 Woodcutting.
Installed, the kit accepts the matching pieces (the outfits' four slots, or the Woodcutting cape
and its trimmed form) through the normal View/Fill/deposit paths. A carried or worn kit with the
clothes pouch lends the stored outfit's slots to the Lumberjack XP bonus (worn and stored pieces
may mix); a worn kit with the cape pouch lends the Woodcutting cape's nest bonus. Wearing another
set-effect outfit in a slot is not used to suppress that slot's stored piece (not verified).

## The Forestry kit on free-to-play worlds

The kit is a free-to-play item (Wiki: Free-to-play, "The forestry kit and felling axe handle are also available in
free-to-play."), and of what it stores only the bark is (Wiki: Forestry, "only available to members (except for the
reward currency which can be collected by free-to-play players"; Wiki: Update:Forestry Q&A Summary 09/06/23, "The
Forestry Kit itself will be F2P. The items that go in it will be members."); the cache marks the rest of enum 817 as
members items. A free-to-play video shows the kit worn and viewed, and a Struggling Sapling's bark going into the worn
kit (https://www.youtube.com/watch?v=VDCJGRqp2g8 at 8:38-8:57). So on a free-to-play world the kit takes earned bark and
stores bark, and takes no leaves; the client already marks the members items in it. Ours:

- a members item is refused with the members line, "To use this item please login to a members' server.", as anywhere
  on a free-to-play world;
- what is already inside still comes out (View, Empty, the bank's Use), as only using a members item is members-only;
- a forestry basket, a members item, holds no kit there.

## Death

`deathDrops` in `Events.StorageItems.js`, which `StorageItemsMembers.plugin.js` attaches on members worlds only, decides, once per death, what happens to the contents of
the fish barrel and tackle box, and of the containers other plugins add through
`storage:death-containers`: the rune pouch, the essence pouches, the herb sack and the seed box
(`tests/container-death.test.cjs`).

- **PvM deaths:** the contents stay in the container, kept or lost; a lost one goes to the grave
  with them. With its "Always empty ... on death" setting on (All Settings 354-359), the contents
  go to the grave as items, and the container, kept or lost, is left empty. A fish barrel that
  falls to the floor (no grave) takes its contents along. A tackle box keeps them in its storage
  wherever it goes, an Ultimate Ironman's death pile or a deathbank (the Mimic's strange casket,
  Torfinn) included, so a box that is lost leaves them for the next one (Wiki: Ultimate Ironman
  Guide/Item Management, revision 15426949, ghost storage; `tests/mimic-retrieval.test.cjs`).
- **PvP deaths** always empty them, kept or lost, and the contents drop for the killer with the
  rest of the loot ("The pouch is always emptied ... if the death is in PvP", the setting's own
  text). A seed box's seeds go to the bank first, where it has room (Wiki: Seed box, 7 March 2019).
  A fish barrel the death keeps keeps its fish. For the tackle box, the Wiki's Tackle box page
  (revision 15374654) says the tradeable contents are saved when the box is protected; this
  server follows the game's own setting text instead ("The box is always emptied if it is
  destroyed, or if the death is in PvP, regardless of this option", cache rev 243 struct 4683
  param 1096; Wiki: Settings, revision 15430119), and no recording shows a protected tackle box
  kept through a PvP death (issue #8189). `server/tests/container-death.test.cjs` covers the
  empty-on-PvP-death result with the box kept or lost.
- **Safe deaths** change nothing.
- Every other container (coal bag, gem bag, log basket, plank sack, ...) keeps its contents on the
  player.

## Superheat Item

`server/plugins/skills/smithing/Superheat.Smithing.js`, a unit of the Smithing plugin (the spell is
free-to-play). It reuses the furnace recipes: the same Smithing level (but 10 for blurite, a furnace's
13), coal and XP, with the coal bag's coal used after the inventory's. Iron ore with two coal (and 30
Smithing) makes steel, otherwise iron, never failing (Wiki). 43 Magic, 4 fire and 1 nature rune, 53 Magic XP, one
cast every 3 ticks.

Captured (rev 227, recordings 100, 1749, 1834, 1835): sequence 725 (`human_castsuperheatitem`)
with spotanim 148 (`superheatitem_casting`) at height 92, the ores swapped for the bar, script
915 (6) to switch back to the spellbook tab, sound 190, then Magic and Smithing XP, all on the
cast tick. Cast on coal (rev 237, recording 1149): "You need to cast superheat item on ore.",
spotanim 85 (`failedspell_impact`) at height 92, script 915 (6) and sound 191; no runes or XP.
Elemental ore: "Even this spell is not hot enough to heat this item." (Wiki).

## Tackle box extras

- Lit lanterns go in by gameval (`oil_lantern_lit`, `bullseye_lantern_lit`,
  `candle_lantern_lit`), because lit and unlit lanterns share their names.
- Dragging within the grid swaps the two slots, as cache script 4056 redraws them. The box keeps
  its items packed, so a drop on an empty slot moves the item to the end.

## Reagent pouch

`items/storage/ReagentPouch.StorageItems.js`, the Mastering Mixology reward. Sources: the Wiki
(Reagent pouch: 26 of each kind, its "Storable items" list, Empty only near a bank, the bank
panel's Fill / Empty to bank) and rsprox.net recordings 4218, 4220, 4226, 4227 (Leagues VI,
rev 238; the pouch has no league rule of its own).

- **One store** for the closed and open pouch, 26 of each storable secondary (stackable and noted
  copies refused). Destroy clears it.
- **Fill:** "You search your inventory for items appropriate to put in the pouch..." and "You
  add the items to your pouch." (spam); "You don't have enough space for the items." when none
  fit; "You have no items in your inventory that can be stored in the pouch." with none held.
- **A secondary used on it:** one held goes straight in; more opens "Add one or all of this
  type?" (One. / All of this type.); either says "You add the <name> to your sack." A full kind:
  "You don't have enough space for the <name>." Anything else: "You can't possibly put that in
  there. It would spoil your pouch."
- **Empty:** near a bank (the shared `league:near-bank` check: booths, bankers and bank chests within 8 tiles), "You rummage around to see if
  you can extract any items from your Reagent pouch." and the contents into the inventory as far
  as they fit; "You have no space to put any items!"; "This isn't a suitable place to empty your
  pouch." elsewhere; "The Reagent pouch is empty."
- **Check:** "You look in your Reagent pouch and see:" and "N x <name>" per kind, in the order
  they went in.
- **Open / Close:** "You open your Reagent pouch, ready to fill it." / "You close your Reagent
  pouch." Open, a picked-up secondary goes in: "You put the <name> into your Reagent pouch."
  (spam) with the pickup sound.
- **Bank panel and deposit box:** Fill (as above) while the inventory holds a secondary, otherwise "You empty
  your Reagent pouch into the bank."
- Mixing next to a bank takes the rest of a secondary from the open pouch.

## Not done

- The Ultimate Ironman bank-booth emptying of the fish barrel.

## Huntsman's kit

The kit's View, Fill and Empty actions use native interfaces 871 and 872 and inventory
855. It holds 32 different item IDs in stable slots; withdrawing the last item from a
slot leaves a gap. Empty starts at the last slot and moves what fits into inventory.
The native 1/5/X/All controls apply to both item grids, and dragging swaps slots.
Using a storable item on the kit, or the kit on it, moves every plain copy in with no
message (Leagues VI captures 4046, 1128, 4051 and 4054, rev 237: nets, ropes, a teasing
stick and a stack of box traps); other items fall through to the usual use response.
Equipment must be withdrawn before Hunter can use it. The kit's player-owned contents
persist through banking, save/load, death and reclamation, including Wilderness PvP;
confirmed destruction clears them. A kit awaiting grave, Death's Office or item-retrieval
reclamation counts as owned when opening loot sacks. Pending sack rewards recheck kit
ownership at delivery while retaining every other reward roll.

The eligibility list in `server/plugins/items/data/huntsmans-kit.json` uses canonical
cache gamevals, excluding notes, placeholders and unrelated same-name quest items.
The current Wiki's insect net names refer to cache 242's butterfly net IDs. Both
imp-in-a-box charge variants, normal and worn camouflage pieces, Guild hunter clothing,
charged/empty Horns of Plenty, gryphon feathers and net traps are included. Metadata and
preset items stay physical so storing them cannot discard their properties. Amounts
are bounded by the server's signed-int inventory representation; this is a conservation
safeguard, not a claim that retail imposes that per-ID limit. The Wiki does not specify
one. The separate Verity kit exchange is outside this action/storage implementation.

Behavior source: [Wiki revision 15400877](https://oldschool.runescape.wiki/w/Huntsman%27s_kit?oldid=15400877).
Cache reference: [242 dump 853150e3f75e1463391b470f98caf5d3bf796339](https://github.com/Joshua-F/osrs-dumps/tree/853150e3f75e1463391b470f98caf5d3bf796339).
That cache defines 33 display slots; the supported storage slots remain 0–31.
The following citations identify a **frozen shared decoded snapshot** of RSProx
recordings 1206 and 1207, both revision 238.1. They refer to different decoded files
from the maintainer's local `rsprox_transcripts/238/01206.txt` and `01207.txt` exports;
the line offsets below must not be applied to those local files. We re-streamed every
retained decoded byte and re-read these complete bounded intervals:

| Recording | Decoded bytes | Physical LF lines | Inspected interval | Decoded SHA-256 |
| --- | ---: | ---: | --- | --- |
| 1206 | 386,444 | 3,803 | 1990–2190 | `7c47d3989aac8bc9ce3c73461666f6aed6f127b95d10e8ba60d040d15f98a0e7` |
| 1207 | 1,148,713 | 15,086 | 11530–11635 | `6575be6ca7fc3d7c35e292658f929ce0fe3adb855e0df01544f8d271ffe3e144` |

Stable event anchors in this snapshot are the bracketed transcript markers and item
transitions, not a claim about elapsed retail timing. In 1206, marker `[52]` has
inventory 855 at line 2046, script 917 at 2047, interfaces 871/872 at 2048–2049 and
slot flags 0–31/0–27 at 2050–2051. Its stored list includes an interior empty slot.
The first withdrawals at `[56]` and `[58]` move one net 303 (5→4) and rope 954 (3→2),
respectively. Later `[59]` repeats both operations: lines 2137/2140 and 2150–2151
show physical +1 each and stored net 4→3 / rope 2→1. In 1207, `[939]` has the same
inventory/script/open/flags at 11557–11562; `[942]` deposits one rope (1→2) at
11586/11596–11597 and `[943]` one net (3→4) at 11603/11612–11613.

[Maintainer review 5883193461](https://github.com/RSPSApp/tsps/pull/4860#pullrequestreview-5883193461)
reports alternate local decoded exports: 01206 hash prefix `e006c23e…`, opening at
3593–3596 and withdrawals at 3633–3700; 01207 prefix `83686661…`, opening at
10527–10529. These are **maintainer-reported alternate-export pointers**. We have not
acquired or independently hashed those alternate bytes; their full hashes, line counts
and decoder provenance are not asserted here. The maintainer's reported net 4→3 / rope
2→1 observation corresponds to the later `[59]` transitions in our inspected snapshot,
not its first withdrawals.

These historical observations support View, unit transfers and the observed interior
hole. They do not prove arbitrary quantity limits, death behavior, Fill/Empty messages,
drag behavior or a rendered current client. The supplied decoder build and capture
dates for our frozen snapshot remain unknown. Native cache and gameplay validation use
`node --test --test-concurrency=1 tests/huntsmans-kit-native.test.cjs` after the server build.
The fixture supplies items and positions, drives decoded `ClientConnection` inputs and
real `World` turns, and uses actual save/death/grave services. Skulled PvM cases explicitly
assert that the kit reached a grave before reclaiming it. Unique-ownership checks use
actual grave expiration into Death's Office and supplied Mimic retrieval state through
its real query consumer; they do not claim a natural boss fight. Uncaptured refusal
wording and the signed-int safety ceiling are TSPS choices. The fixture does not claim
natural loot-sack acquisition or a rendered client playthrough.

For an inventory check, carry a kit, several ropes, a small fishing net and an unlit torch. View opens
the native kit; Fill stores the eligible inventory. Withdraw 1/5/X/All from the grid,
leave an interior gap, then Empty with one free inventory slot to check reverse-slot
order. Stored tools are unavailable until withdrawn. The maintained native fixture
passed 13 cases; the separate existing storage and Hunter-rumour suites passed 21
and 14 cases. Those latter suites include component/unit controls, rather than 35
additional native playthroughs.

The accepted Linux x64 run used Node **v22.17.0** in
`node@sha256:b04ce4ae4e95b522112c2e5c52f781471a5cbc3b594527bcddedee9bc48c03a0`.
Preparation downloaded Yarn **4.12.0** from its versioned distribution and verified
its SHA-512 against `server/package.json`'s `packageManager` pin, then ran
`node <verified-yarn-cli> install --immutable --mode=skip-build`.
It downloaded the [node-datachannel 0.32.1 NAPI-v8 Linux-x64 archive](https://github.com/murat-dogan/node-datachannel/releases/download/v0.32.1/node-datachannel-v0.32.1-napi-v8-linux-x64.tar.gz):
archive SHA-256 `1a31d28a7aec9c1538cb96b76260d062399715b4dcea0ff3a0ebd6f58df5e391`,
exact member `build/Release/node_datachannel.node`, binary SHA-256
`98ad24d9b992a7974628b339ce81dfe159ca8d255459da5531dfcd7be659af06`.
Native `ldd` and load checks exited 0 with `NATIVE_LOAD_OK`.
The [existing public preparation reference](https://github.com/RSPSApp/tsps/blob/fecb70473f9540ff2faae324ea26901e706a15e2/docs/steel-key-ring.md#reproducing-the-verification)
links the equivalent shell download/hash/extraction recipe. It requires `curl`,
`tar`, `sha256sum`, `ldd` and network access to Yarn, GitHub releases and OpenRS2.
Those shell steps reproduce the preparation; the actual executor performed its
bounded download/hash/member checks in Node. Ordinary Yarn lifecycle installation
was not the executed preparation.

After that preparation, the literal build/cache/test arguments from `server/` were:

```sh
node --max-old-space-size=3072 node_modules/typescript/bin/tsc --build tsconfig.json --pretty false
node --max-old-space-size=4096 node_modules/ts-node/dist/bin.js --compiler-options '{"target":"es2020"}' scripts/ensure-cache.ts
node --max-old-space-size=3072 --test --test-concurrency=1 --test-reporter=tap tests/huntsmans-kit-native.test.cjs
node --max-old-space-size=3072 --test --test-concurrency=1 --test-reporter=tap tests/storage-items.test.cjs
node --max-old-space-size=3072 --test --test-concurrency=1 --test-reporter=tap tests/hunter-rumours.test.cjs
```

The target was `osrs-242_2026-11-03`, OpenRS2 2757, with all 28 cache files checked.
This run did not generate documentation. The later reproduction-documentation edits
change no tested gameplay, data or fixture bytes.
