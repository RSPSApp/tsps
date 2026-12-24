# Configure-Charges at the bank

With "Bank item options" on in the bank's settings, a banked item that takes charges has the option Configure-Charges.
It asks how many charges the item is to have on withdrawal, and from then on a withdrawal tops it up from the
bank's own supplies (Wiki: [Configure-Charges](https://oldschool.runescape.wiki/w/Configure-Charges)).

Hofuthand (weapons and armour) at the Grand Exchange sets one amount for all items at once. It can still be changed for
each item afterwards. His talk and both texts are the Wiki's
([transcript](https://oldschool.runescape.wiki/w/Transcript:Hofuthand_(weapons_and_armour))).

Code: `server/plugins/items/BankCharges.js`, which each item's plugin calls with its own charges and costs, and
`server/plugins/npcs/Hofuthand.plugin.js`.
Tests: `server/tests/bank-configure-charges.test.cjs`, `server/tests/hofuthand-bank-charges.test.cjs`.

## Wording

Both lines are live's, as [Bryophyta's staff](bryophytas-staff.md) quotes them for the toxic blowpipe (rsprox_transcripts/229/911020.txt,
ticks 41-49, not a public recording):

- `How many charges would you like the item to have on withdrawal? (0 - 16,383)`
- `<col=ff3045>You did not have enough resources to charge your Toxic blowpipe up to 16383.`

The cache marks the items with param 2257, whose value is a group: one for each item, or one for several that belong
together. The client draws the option from that param as bank item op 9 (cs2 669).

## Items

Most charges and what a charge costs, from the Wiki's table and the item pages.

| Items | Group | Most | Cost |
| --- | --- | --- | --- |
| Trident of the seas, (o) | 4326 | 2,500 | 1 death, 1 chaos and 5 fire runes, 10 coins |
| Trident of the seas (e), (e) (o) | 4327 | 20,000 | the same |
| Trident of the swamp, (o) | 4330 | 2,500 | 1 death, 1 chaos and 5 fire runes, 1 Zulrah's scale |
| Trident of the swamp (e), (e) (o) | 4331 | 20,000 | the same |
| Warped sceptre | 4328 | 20,000 | 2 chaos and 5 earth runes |
| Tumeken's shadow | 4329 | 20,000 | 2 soul and 5 chaos runes |
| Toxic and blazing blowpipe | 4332 | 16,383 | 1 Zulrah's scale |
| Serpentine, tanzanite and magma helm | 4333 | 11,000 | 1 Zulrah's scale |
| Toxic staff of the dead | 4334 | 11,000 | 1 Zulrah's scale |
| Bow of faerdhinen | 4335 | 20,000 | 1 crystal shard per 100 |
| Blade of saeldor | 4336 | 20,000 | 1 crystal shard per 100 |
| Crystal armour | 4337 | 20,000 | 1 crystal shard per 100 |
| Crystal axe, felling axe, pickaxe and harpoon | 4338 | 20,000 | 1 crystal shard per 100 |
| Crystal bow, shield and halberd | 4361 | 20,000 | 1 crystal shard per 100 |
| Arclight | 4339 | 10,000 | 1 ancient shard per 333, or 3 per 1,000 |
| Bonecrusher and its necklace | 4341 | 2,147,483,647 | 1 ecto-token per 25 |
| Ash sanctifier | 4342 | 2,147,483,647 | 1 death rune per 10 |
| Circlet of water | 4343 | 500,000 | 5 water runes |
| Celestial ring and signet | 4345 | 10,000 | 1 stardust |
| The Wilderness weapons: Craw's bow and Webweaver bow, Viggora's and Ursine chainmace, Thammaron's and Accursed sceptre, (a) too | 4346 | 16,000 | 1 revenant ether |
| Bracelet of ethereum | 4347 | 16,000 | 1 revenant ether |
| Sanguinesti staff | 4348 | 20,000 | 2 blood runes |
| Ring of suffering (r) and (ri) | 4349 | 100,000 | 1 ring of recoil per 40 |
| Xeric's talisman | 4350 | 1,000 | 1 lizardman fang |
| Ring of shadows | 4351 | 1,000 | 1 soul, blood, death and law rune |
| Tonalztics of Ralos | 4353 | 20,000 | 1 sunfire splinter |
| Dizana's quiver | 4354 | 20,000 | 1 sunfire splinter |
| Echo boots | 4355 | 60,000 | 1 echo crystal per 6,000 |
| Amulet of blood fury | 4356 | 30,000 | 1 blood shard per 10,000 |
| Alchemist's amulet | 4362 | 5,000 | 1 amulet of chemistry per 10 |
| Giantsoul amulet | 4363 | 16,000 | 1 big bones and 1 law rune |
| Pendant of ates | 4364 | 1,000 | 1 frozen tear |
| Eye of Ayak | 5187 | 50,000 | 1 demon tear, or 2 death runes and 1 chaos rune |
| Sailors' amulet | 7040 | 10,000 | 1 law and 10 water runes per 10 |
| Cowbell amulet | 9644 | 1,000 | 1 air rune |

The Wiki's table says 60,000 blood runes for a full Sanguinesti staff, but its own
[item page](https://oldschool.runescape.wiki/w/Sanguinesti_staff) says two a charge since the change it lists, as the
staff costs here.

[Bryophyta's staff](bryophytas-staff.md), the [soul bearer](quests/bear-your-soul/README.md), the
[Venator bow](venator-bow.md) and the [elemental tomes](elemental-tomes.md) have the option from their own code.

## Ours

- The items of a group share one amount.
- Hofuthand's amount replaces every item's own. Above the most an item holds, the item gets its most. He takes any number.
- Charges are only ever added. An item that already holds more than the amount keeps it. 0 turns it off.
- Where one unit buys several charges, the last one may pass the amount (10,050 up to 15,000 with crystal shards
  gives 15,050). It never passes the most an item holds: 19,950 up to 20,000 still takes a whole shard, as the
  Wiki's 85,899,346 ecto-tokens for a bonecrusher are rounded up. The ring of suffering, the sailors' amulet and the
  alchemist's amulet refuse such a unit by hand, so the bank doesn't use one either ("the bankers can only charge items
  you'd be able to do in your inventory", [update of 5 March 2025](https://oldschool.runescape.wiki/w/Update:Game_Jam:_Charges_QoL)).
- Where the uncharged item is another item, it doesn't have the option and is not topped up. An item that keeps the option
  when empty is, from 0: the bonecrusher, its necklace, the ash sanctifier, echo boots, the activated Wilderness weapons
  and a blowpipe that still holds darts.
- A crystal bow, halberd or shield with exactly 2,500 charges, as sung, is an item of its own that the cache gives no
  option. It isn't topped up until a charge is used. The bow and shield are recorded changing so; the halberd follows
  them, as the cache has the same pair for it.
- An Arclight takes the fewest shards that reach the amount: one from 1,000 up to 1,333, two up to 1,666, three up to 2,000
  ([Arclight](https://oldschool.runescape.wiki/w/Arclight): 333 charges a shard, 1,000 for three at once). With too few it takes them all.
  By hand it is filled with the fewest shards too.
- With several materials the one that runs out first decides, and the shortfall line follows.
- An item or supplies from a preset neither get charged nor pay.
- An Eye of Ayak is topped up with what it holds, tears or runes, as it can't hold both.
- Tumeken's shadow is topped up with soul runes, never aether runes.
- Splinters from the bank count towards a quiver's blessing.
- A used-up stack leaves no placeholder.
- The answer is dropped when the bank has closed or the item has left it.

## Not built

- Hofuthand's amount doesn't reach the Venator bow, whose option charges it at once and keeps no amount.
- The Horn of plenty has the option, but nothing here charges it yet.
- The Obligator, Zorya's tome and the Archivist's folio are charged here, but not from the bank yet: they belong to
  [The Fractured Archive](fractured-archive.md), which is being worked on.
