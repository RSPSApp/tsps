# Shared bank placeholders

The cache gives many items no placeholder of their own. Live lends some of them another form's: withdrawing an uncharged Scythe of Vitur leaves the charged Scythe's placeholder. The cache records no link, so the observed pairs come from recordings, listed below, and the rest follow their family; all are in `plugins/items/data/shared-bank-placeholders.json`. Jewellery, Barrows equipment, elemental tomes and the other families that already share a placeholder are handled by their own plugins.

## One per family

A bank keeps one placeholder per family, in whichever tab it is. Withdrawing another form while the family's placeholder is already there empties the slot, with the game message "You already have a placeholder for that item." All 131 such withdrawals of family forms found in 112 public recordings do this (revisions 228 to 243), among them Watering can(8) in 234/819 t807 and Watering can(1) in 230/2856 t328; the others are jewellery. An item with a cache placeholder of its own and no family is not covered: it leaves one placeholder per stack, so two abyssal tentacles with different charges withdraw to two abyssal tentacle placeholders with no message (233/738 t147, t152; 233/771 t39, t383).

## Evidence

The public recordings were searched for bank updates where one slot changes between an item and a placeholder. Changes that move more than one slot at once were ignored, since items swapping places look the same.

### Seen in a public recording (37 items)

Each row is a bank slot that held the item and then became the other item's placeholder, or the reverse, in a change to that one slot. `227/1845 t3707` is revision, rsprox.net recording id and tick. Up to three recordings are cited per row; "Recordings" counts all of them. The charged Dragonfire shield, ward and wyvern shield use the uncharged item's placeholder, and `11907` is the partly charged Trident of the Seas.

| Item | Uses the placeholder of | Recordings | Examples |
|---|---|---|---|
| Scythe of Vitur (uncharged) `22486` | Scythe of Vitur `22325` | 1 | 227/1845 t3707 |
| Toxic blowpipe (empty) `12924` | Toxic blowpipe `12926` | 1 | 238/4122 t3076 |
| Magma helm (uncharged) `13198` | Magma helm `13199` | 1 | 237/1074 t107 |
| Venator bow (uncharged) `27612` | Venator bow `27610` | 1 | 226/1703 t373 |
| Ring of shadows (uncharged) `28329` | Ring of shadows `28327` | 1 | 226/1698 t61 |
| Eye of Ayak (uncharged) `31115` | Eye of Ayak `31113` | 1 | 235/3342 t4953 |
| Trident of the Seas `11907` | Trident of the Seas (full) `11905` | 8 | 233/470 t180, 235/901 t3106, 224/1534 t765 |
| Iban's staff (u) `12658` | Iban's staff `1409` | 1 | 225/1590 t134 |
| Dragonfire shield `11283` | Dragonfire shield `11284` | 15 | [rsprox.com rev 243 0a236e21 t162](https://rsprox.com/recordings/0a236e213234420db59715fc51e418de/?from=162&to=162#t162), [rsprox.com rev 243 203666a7 t33057](https://rsprox.com/recordings/203666a727fc47c49761cce0dd37aa52/?from=33057&to=33057#t33057), [rsprox.com rev 243 2868d44e t4340](https://rsprox.com/recordings/2868d44e310244c49f1501c15a083ea2/?from=4340&to=4340#t4340) |
| Dragonfire ward `22002` | Dragonfire ward `22003` | 1 | 230/2974 t53 |
| Ancient wyvern shield `21633` | Ancient wyvern shield `21634` | 2 | 227/198 t578, 227/240 t46 |
| Bracelet of ethereum `21816` | Bracelet of ethereum (uncharged) `21817` | 2 | 226/1674 t341, 235/3399 t432 |
| Infernal cape (l) `24224` | Infernal cape `21295` | 2 | 235/1032 t4285, 235/3456 t2108 |
| Infernal max cape (l) `24133` | Infernal max cape `21285` | 16 | 232/426 t3734, 233/464 t175, 233/470 t139 |
| Ava's assembler (l) `24222` | Ava's assembler `22109` | 1 | 239/4266 t439 |
| Assembler max cape (l) `24135` | Assembler max cape `21898` | 3 | 232/3191 t1513, 235/3448 t277, 239/4288 t28403 |
| Ghommal's avernic defender 6 `27552` | Avernic defender `22322` | 7 | 234/819 t9930, 234/820 t28, 234/829 t70 |
| Open herb sack `24478` | Herb sack `13226` | 4 | 235/960 t4254, 235/1029 t22967, 230/2960 t337 |
| Open gem bag `24481` | Gem bag `12020` | 2 | 228/2250 t348, 228/2277 t53 |
| Open seed box `24482` | Seed box `13639` | 5 | 235/960 t4233, 235/1029 t22966, 235/3898 t293 |
| Large pouch `5513` | Large pouch `5512` | 1 | [rsprox.com rev 242 dff3559d t6233](https://rsprox.com/recordings/dff3559d392d472b9d88f898e22049e0/?from=6233&to=6233#t6233) |
| Watering can(1) `5333` | Watering can `5331` | 5 | 229/243 t1822, 229/258 t50, 229/2594 t1146 |
| Watering can(2) `5334` | Watering can `5331` | 1 | 230/2856 t2656 |
| Watering can(3) `5335` | Watering can `5331` | 1 | 230/2881 t43 |
| Watering can(4) `5336` | Watering can `5331` | 2 | 229/2800 t61, 230/2856 t327 |
| Watering can(7) `5339` | Watering can `5331` | 1 | 229/2791 t1920 |
| Watering can(8) `5340` | Watering can `5331` | 3 | 227/1839 t4031, 230/2856 t2665, 234/3275 t27924 |
| Waterskin(3) `1825` | Waterskin(4) `1823` | 2 | 230/333 t4839, [rsprox.com rev 241 428dcf6b t8484](https://rsprox.com/recordings/428dcf6b287543c3b26398200d78ac47/?from=8484&to=8484#t8484) |
| Waterskin(0) `1831` | Waterskin(4) `1823` | 1 | 230/324 t14121 |
| Ogre bellows (3) `2872` | Ogre bellows `2871` | 1 | 228/2278 t67 |
| Ogre bellows (2) `2873` | Ogre bellows `2871` | 1 | 227/2173 t20 |
| Teleport crystal (2) `6101` | Teleport crystal (1) `6102` | 1 | 229/690 t957 |
| Brown spice (2) `7490` | Brown spice (4) `7488` | 1 | 229/271 t2568 |
| Black mask (10) `8901` | Black mask `8921` | 1 | 227/76 t6850 |
| Imp-in-a-box(1) `10028` | Imp-in-a-box(2) `10027` | 1 | 228/2256 t796 |
| Phoenix `24485` | Phoenix `20693` | 2 | 229/2779 t963, 229/2783 t216 |
| Tumeken's damaged guardian `27386` | Tumeken's guardian `27352` | 2 | 227/1753 t5133, 227/1755 t76 |

### Seen in a private live recording (1 item)

Avernic treads (pr)(et) `31095` uses the Avernic treads (max) `31097` placeholder: withdrawing it leaves that placeholder, and depositing it fills the same slot (revision 243; the recording carries account details, so it stays private).

### Applied from the family, not seen (79 items)

These are other charges, doses, spice colours, pouch sizes, ornamented and locked forms, and part-built states of the items above. Weaker than the rest: none of the imbued black masks was seen; the ornamented, recoloured and locked forms follow the cache's matching placeholders and the same family pattern; and Ghommal's avernic defender 5 rests on the Wiki's defender change note ("Ghommal's defenders will now share the same bank placeholder as the avernic defender").

| Placeholder of | Items with no public recording of their own |
|---|---|
| Trident of the Seas (full) (o) `33323` | Trident of the Seas (o) `33322` |
| Avernic defender `22322` | Avernic defender (l) `24186`, Ghommal's avernic defender 5 `27550`, Ghommal's avernic defender 5 (l) `27551`, Ghommal's avernic defender 6 (l) `27553` |
| Medium pouch `5510` | Medium pouch `5511` |
| Giant pouch `5514` | Giant pouch `5515` |
| Watering can `5331` | Watering can(5) `5337`, Watering can(6) `5338` |
| Waterskin(4) `1823` | Waterskin(2) `1827`, Waterskin(1) `1829` |
| Ogre bellows `2871` | Ogre bellows (1) `2874` |
| Teleport crystal (1) `6102` | Teleport crystal (3) `6100`, Teleport crystal (4) `6099` |
| Red spice (4) `7480` | Red spice (3) `7481`, Red spice (2) `7482`, Red spice (1) `7483` |
| Brown spice (4) `7488` | Brown spice (3) `7489`, Brown spice (1) `7491` |
| Yellow spice (4) `7492` | Yellow spice (3) `7493`, Yellow spice (2) `7494`, Yellow spice (1) `7495` |
| Orange spice (4) `7484` | Orange spice (3) `7485`, Orange spice (2) `7486`, Orange spice (1) `7487` |
| Black mask `8921` | Black mask (9) `8903`, Black mask (8) `8905`, Black mask (7) `8907`, Black mask (6) `8909`, Black mask (5) `8911`, Black mask (4) `8913`, Black mask (3) `8915`, Black mask (2) `8917`, Black mask (1) `8919` |
| Black mask (i) `11784` | Black mask (10) (i) `11774`, Black mask (9) (i) `11775`, Black mask (8) (i) `11776`, Black mask (7) (i) `11777`, Black mask (6) (i) `11778`, Black mask (5) (i) `11779`, Black mask (4) (i) `11780`, Black mask (3) (i) `11781`, Black mask (2) (i) `11782`, Black mask (1) (i) `11783` |
| Black mask (i) `25276` | Black mask (10) (i) `25266`, Black mask (9) (i) `25267`, Black mask (8) (i) `25268`, Black mask (7) (i) `25269`, Black mask (6) (i) `25270`, Black mask (5) (i) `25271`, Black mask (4) (i) `25272`, Black mask (3) (i) `25273`, Black mask (2) (i) `25274`, Black mask (1) (i) `25275` |
| Black mask (i) `26781` | Black mask (10) (i) `26771`, Black mask (9) (i) `26772`, Black mask (8) (i) `26773`, Black mask (7) (i) `26774`, Black mask (6) (i) `26775`, Black mask (5) (i) `26776`, Black mask (4) (i) `26777`, Black mask (3) (i) `26778`, Black mask (2) (i) `26779`, Black mask (1) (i) `26780` |
| Iban's staff (o) `33330` | Iban's staff (u) (o) `33332` |
| Serpentine helm `12931` | Serpentine helm (uncharged) `12929` |
| Tanzanite helm `13197` | Tanzanite helm (uncharged) `13196` |
| Phoenix `20693` | Phoenix `24483`, Phoenix `24484`, Phoenix `24486` |
| Holy Scythe of Vitur `25736` | Holy Scythe of Vitur (uncharged) `25738` |
| Sanguine Scythe of Vitur `25739` | Sanguine Scythe of Vitur (uncharged) `25741` |
| Masori assembler `27374` | Masori assembler (l) `27376` |
| Masori assembler max cape `27363` | Masori assembler max cape (l) `27365` |
| Avernic treads (max) `31097` | Avernic treads (pr) `31091`, Avernic treads (pe) `31092`, Avernic treads (et) `31093`, Avernic treads (pr)(pe) `31094`, Avernic treads (pe)(et) `31096` |

## Additional forms

The shared table also includes these forms. With placeholders enabled, withdrawing the last copy leaves the listed placeholder; depositing either form reuses its slot without changing the item or its charges.

| Form | Placeholder of |
|---|---|
| Sanguinesti staff (uncharged) `22481` | Sanguinesti staff `22323` (display `22480`) |
| Empty Cowbell amulet `33103` | Charged Cowbell amulet `33104` (display `33105`) |
| Onions(3) `5444` | Onions(10) `5458` (display `13751`) |

The active revision 243 cache supplies these item and placeholder ids. The Wiki describes the [Sanguinesti staff's charged and uncharged forms](https://oldschool.runescape.wiki/w/Sanguinesti_staff), the [Cowbell amulet's empty and charged forms](https://oldschool.runescape.wiki/w/Cowbell_amulet), and [onion sacks containing one to ten onions](https://oldschool.runescape.wiki/w/Onions). Other partial onion sack sizes are outside this addition.

`tests/shared-bank-placeholder-families.test.cjs` exercises native bank clicks with real players, inventories and movement queues: quantities, charged-copy metadata, full-bank last-slot reuse, placeholder toggling and cross-tab duplicates. Client rendering and save/relog were not checked in this change.

## Left out

- Drygore blowpipe (empty) `30373`: live says "This item cannot leave a placeholder." (227/96 t5617), though the charged one has a placeholder. So a charged form's placeholder does not prove the empty form shares it, and three similar mode-only items with no recording are left out too: Blazing blowpipe (empty) `28687`, Corrupted Scythe of Vitur (uncharged) `28545` and Echo venator bow (uncharged) `30436`.
- Three items that have a cache placeholder of their own but turned into another item's on live: JalRek-Jad (TzRek-Jad's), uncharged Tonalztics of Ralos (the charged one's) and Echo Ahrim's robetop 100 (the base robetop's, one recording). Lending over an item's own placeholder needs a core change.
- Other uncharged, locked, broken and open-container items with no recording (for example the open coal bag, fish barrel and log basket, Dizana's max cape (l) and the locked forms of the other max capes). They may share too.
