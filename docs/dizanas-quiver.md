# Dizana's quiver

The plugin is `server/plugins/items/DizanasQuiver.plugin.js`. This page records what its
ammunition slot and item options do on live, and where each rule comes from.

Ticks are from public rsprox.net recordings, written `revision/id tick`. All are of seasonal
worlds: 238/04144, 238/04147, 238/04148 and 237/01156 are Leagues VI, 234/00801 is Grid Master
(Forestry). No normal-world recording of a quiver was found, so none of these qualifies the normal
game mode on its own. The slot, its messages and the item ops are cache content.

## The slot

- It works while a quiver is worn or only carried (238/04147 t600, 238/04148 t1135). The quiver's
  ammunition is fired only while it is worn.
- A blessing, or anything else in the ammo slot that is neither an arrow nor a bolt, stays there
  beside the quiver's ammunition.
- The same slot is on the equipment tab, the equipment stats screen and the bank's worn-items view
  (cache script 5023).

| Action | Result | Source |
| --- | --- | --- |
| Wield arrows or bolts with a blessing worn | Into the quiver, "You put the ammo into Dizana's Quiver." | 238/04147 t5958; 238/04148 t368 |
| The same, quiver holding other ammunition | "You swap some ammo into Dizana's Quiver.", the old stack comes back | 238/04147 t5674, t5926, t7767; 238/04148 t1135, t1488 |
| Wield a mith grapple | Into the quiver | 238/04148 t974 (blessing worn); 234/00801 t693 |
| Wield arrows or bolts with other arrows or bolts in the slot | They replace them in the slot | 238/04147 t5975 (bolts over arrows), t5977 (arrows over bolts) |
| Wield arrows with the slot empty | Into the slot | 238/04148 t362 |
| Wield below 75 Ranged, slot occupied | "You need 75 Ranged to use Dizana's Quiver.", then a normal wield | 237/01156 t20533 |
| Swap with a blessing worn | Stored ammunition into the slot, blessing into the backpack | 238/04147 t600; 238/04148 t375 |
| The same with a full backpack | "You don't have enough free space to do that." | 238/04147 t718 |
| Fill with a blessing worn | "You have nothing in your worn quiver to fill your Dizana's Quiver with." (red) | 238/04144 t2315 |

Moving ammunition with the slot's ops plays sound 2244. Wielding or using a stack takes that stack
only: another of the same ammunition (a preset one) stays.

## Item options

| Action | Result | Source |
| --- | --- | --- |
| Sunfire splinters on the quiver | Asks how many charges, then "You use N Sunfire splinters to charge Dizana's quiver." | 238/04147 t178-182 |
| The same when full | "Dizana's quiver is already fully charged." | 238/04147 t187 |
| The same below 75 Ranged | "You need 75 Ranged to use Dizana's quiver." | 237/01156 t20250 |
| Check (worn) | Charges and blessing progress | 238/04147 t240 |
| Uncharge | Asks "Uncharge Dizana's Quiver?" first; refuses with a full backpack | 238/04147 t1298-1301, t1383 |
| Empty | Ammunition into the backpack, or "Dizana's quiver is already empty." | 237/01156 t23674, t23717 |
| Use on the Shrine of Ralos | Without the splinters, says they are required; with them, the cost, then "No." / "Yes." | 237/01156 t23819-23848 |

## Not recorded

- Which way a wield goes when the slot already holds different arrows and the quiver is empty, at
  75 Ranged or more: the wield goes to the slot.
- Wielding the ammunition the quiver already holds, with the slot empty: it joins the quiver.
- Using arrows on the quiver below 75 Ranged: refused with the same level line.
- Ghommal's lucky penny saving charges is not implemented.
