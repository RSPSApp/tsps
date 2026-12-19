# Boots of Brimstone and Devout boots

Creating the boots from a Drake's claw or tooth, and dismantling Devout boots. The code is
`server/plugins/items/DrakeBoots.plugin.js`.

## Behaviour

- A Drake's claw used on boots of stone makes Boots of Brimstone, and a Drake's tooth used on holy
  sandals makes Devout boots. Either item can be used on the other.
- A box shows both items (footwear on the left, drop on the right) and asks to confirm. Its continue
  opens "Select an option" with "Proceed with the alchemical combination." and "Cancel.". Only the
  Boots of Brimstone's box says "This cannot be reversed."
- One tick after Proceed, the new boots take the drop's inventory slot, the footwear's slot empties,
  the player plays sequence 4462 with spotanim 759 and sound 140, and a box shows the new boots.
- Devout boots' Dismantle asks "Are you sure you wish to dismantle your Devout boots into Holy Sandals
  and a Drake Tooth?", then offers "Proceed with the dismantling." and "Cancel.". One tick after
  Proceed the sandals take the boots' slot, the tooth goes to the first free slot, and a box shows
  both. Without a free slot nothing changes and the player is told so.
- The items are checked again when the change happens, so nothing is consumed if one has left the
  inventory.
- No level is checked and no experience is given. Noted, preset, untradeable or unbankable copies
  don't combine or dismantle.

## Sources

- [Drake's claw](https://oldschool.runescape.wiki/w/Drake%27s_claw) and its
  [transcript](https://oldschool.runescape.wiki/w/Transcript:Drake%27s_claw),
  [Boots of Brimstone](https://oldschool.runescape.wiki/w/Boots_of_Brimstone),
  [Drake's tooth](https://oldschool.runescape.wiki/w/Drake%27s_tooth) and its
  [transcript](https://oldschool.runescape.wiki/w/Transcript:Drake%27s_tooth),
  [Devout boots](https://oldschool.runescape.wiki/w/Devout_boots) and their
  [transcript](https://oldschool.runescape.wiki/w/Transcript:Devout_boots): the ingredients, texts
  and options, with no skill requirement or experience. Dismantle came on 28 January 2026.
- rsprox capture 1532 (revision 224), ticks 94-103: the Dragon hunter lance's combination, which has
  the same menu ([dragon-hunter-lance.md](dragon-hunter-lance.md)). The box layout, the one-tick
  delay, the slot, the sequence, spotanim and sound come from it.

## Not covered

- No capture shows either combination or the dismantle, so everything taken from capture 1532 is
  inferred. The Wiki lists 0 ticks for Boots of Brimstone and 2 for Devout boots; ours takes the
  captured tick for both.
- The dismantle's delay, slots and full-inventory line are ours, and it plays no animation, because
  no source gives them.
