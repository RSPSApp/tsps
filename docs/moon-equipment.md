# Moon equipment

The Blood, Blue and Eclipse Moon helm, chestplate and tassets from the Perilous Moons
([Moons of Peril](moons-of-peril.md)) wear out in combat, break at 0 and are repaired for coins.
The plugin is `server/plugins/items/MoonEquipment.plugin.js`; the combat clock is shared with
Barrows equipment (`server/plugins/items/CombatWear.js`) and the repair is
`server/plugins/items/EquipmentRepair.plugin.js` ([Barrows equipment](barrows-equipment.md#repair)).

Sources: the Wiki's [Moon equipment](https://oldschool.runescape.wiki/w/Special:PermanentLink/15363383)
page and the piece pages, the cache (revision 243) and the rsprox recordings 2600 (revision 229),
3926 (revision 236) and 4057 (revision 237, Leagues VI).

## Forms

Each piece has three ids: new (Wear), used (Wear and Check, worn option Check, untradeable) and
broken (Drop only, no stats). Their gamevals are `blood_moon_helm`, `blood_moon_helm_degraded`
and `blood_moon_helm_broken` (the Blue set is `frost_moon_*`). The Last Man Standing copies
(29840 to 29848) have no used form and never wear.

## Wear

- **Points:** 3,000 per piece, kept on the piece (item meta `moon-equipment` `{ charges }`, as
  Barrows keeps its count). Wiki: "A piece of Moon equipment will immediately degrade when the
  player enters combat, and deduct one more point from the total if the player is still in
  combat after 90 ticks (54 seconds) have passed", also with protection prayers or no damage.
- **Combat entry:** the player's own first swing, or an incoming hit that lands. In 2600 the
  player swings on tick 2671 and on 2672 the new pieces become used. In 3926 tick 624 they
  become used on the tick an incoming hit of 0 lands on a player who is not attacking; the clock
  enters combat on that hit
  ([Barrows equipment](barrows-equipment.md#combat-entry-degradation)). In 4057 one worn piece
  wears the tick after the player's Wind Surge.
- **Lines:** "<col=ff3045>Your Blood Moon helm has degraded slightly.</col>" when a new piece
  turns used, one per piece in the order chestplate, tassets, helm, after a Barrows line on the
  same tick (2600). Recorded difference: the colour is e00a19 in 2600 (revision 229) and ff3045
  in 3926 and 4057; the newest is used. The pieces were renamed from "Blood moon helm" on
  16 September 2026 (Wiki), so the lines use the cache's names.
- **Broken:** at 0 the piece turns broken and stays worn; it cannot be put on again until
  repaired. The set effects still count it (Wiki, each set's page).

## Check

"Your Blood Moon helm has 2,996 charges remaining.", carried or worn (2600 ticks 197 to 202 and
1660), with thousands separators; recorded as "Blood moon helm" before the rename.

## Repair

500 coins per point lost (Wiki; Module:Moons item repair calculator 15110655), back to the new
piece, at Bob, Aneirin, Dunstan, Tindel Marchant, the Void Knights' smith squire and the armour
repair stand, on the menu Barrows equipment shares (2600 ticks 224, 1649, 2792, 3564 to 3572). A
broken piece costs 1,500,000 coins at an NPC.

## Death, drop and trade

- **Death** (Wiki: Items Kept on Death, degradeable items): an unkept new or used piece goes to the
  killer on a [PvP death](items-kept-on-death.md#which-deaths-are-pvp-deaths) (the Wilderness, a
  PvP world, Bounty Hunter's arena) as its broken form, in their loot key when they use one. After
  a PvM death nothing breaks and an unkept used piece goes to the grave; a player kill anywhere
  else breaks nothing. A kept piece stays as it is, and a death that keeps everything
  (an owner's or a developer's) breaks nothing. The Items Kept on Death preview follows this:
  in the Wilderness it shows an unkept used piece as lost.
- **Trade:** new and broken pieces are tradeable, used ones are not (cache).

## Ours

Each of these has no recording or Wiki text:

- The break line "<col=ff3045>Your Blood Moon helm has fully degraded.</col>": the recorded
  colour and the Barrows break line, without "and can no longer be used" because the piece stays
  worn.
- No line for the points in between, as Barrows has none between its stages.
- A used piece with no saved count has 2,999, since the used form only exists once a point is
  spent.
- Dropping a used piece breaks it, after Barrows' warning "If you drop this item it will break.
  Are you sure you want to drop it?". The update of 8 January 2025 fixed Moon pieces that broke
  too early when dropped, so they do break; a new piece is a tradeable item and drops whole.
- Putting on a broken piece another way than its options (it has none) is refused with "This
  Moon equipment is broken and must be repaired before you can wear it.", as Barrows does.
- Across mixed sets the lines go by slot (chestplate, tassets, helm), the recorded order within
  one set.
- Check at exactly 1 point says "1 charge", singular, as the Slayer's staff (e)'s Check does.

## Not covered

- No recording shows a later point, a piece breaking, Check at 1 charge or a drop, so their
  words are ours (above).
- The Lunar Chest and Eyatlalli are unchanged: the chest gives new pieces (rsprox 1104) and
  Eyatlalli takes undamaged ones (Wiki).
