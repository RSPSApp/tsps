# Boots of Brimstone

Creating the boots from a Drake's claw. The code is `server/plugins/items/BootsOfBrimstone.plugin.js`.

## Behaviour

- A Drake's claw used on boots of stone (or the boots on the claw) opens a box showing both items
  (boots on the left, claw on the right): "Are you sure you wish to alchemically combine the Boots
  of stone and Drake's claw to create Boots of Brimstone? This cannot be reversed."
- Its continue opens "Select an option" with "Proceed with the alchemical combination." and
  "Cancel.". Cancel keeps both items.
- One tick after Proceed, the Boots of Brimstone take the claw's inventory slot, the boots of
  stone's slot empties, the player plays sequence 4462 with spotanim 759 and sound 140, and a box
  shows the new boots: "You successfully combine the Boots of stone and Drake's claw to create Boots
  of Brimstone."
- The items are checked again at that tick, so nothing is consumed if either has left the inventory.
- No level is checked and no experience is given. Noted, preset, untradeable or unbankable copies
  don't combine.

## Sources

- [Drake's claw](https://oldschool.runescape.wiki/w/Drake%27s_claw), its
  [transcript](https://oldschool.runescape.wiki/w/Transcript:Drake%27s_claw) and
  [Boots of Brimstone](https://oldschool.runescape.wiki/w/Boots_of_Brimstone): the ingredients, the
  texts and the options, with no skill requirement or experience.
- rsprox capture 1532 (revision 224), ticks 94-103: the Dragon hunter lance's combination, which has
  the same menu ([dragon-hunter-lance.md](dragon-hunter-lance.md)). The box layout, the one-tick
  delay, the slot, the sequence, spotanim and sound come from it.

## Not covered

- No capture shows this pair, so everything taken from capture 1532 is inferred. The Wiki lists the
  combination as 0 ticks; ours takes the captured tick.
