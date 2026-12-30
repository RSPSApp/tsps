# The Mage Training Arena bot

The minigame and its sources are in [mage-training-arena.md](mage-training-arena.md). The `mage_training_arena` script (plan `mage_training_arena_solo`) plays the rooms its Magic level lets it in, one visit each in turn, or only the `room` it is given:

| Room | A visit | How |
| --- | --- | --- |
| Telekinetic Theatre | five mazes in a row, with their bonus | finds the shortest run of slides over the walls on the map, and stands on that side of the maze for each pull |
| Alchemists' Playground | 1,000 coins | reads the costs off the overlay; one cupboard tells it what all six hold |
| Enchanting Chamber | 40 orbs | takes the bonus shape the overlay shows, with the highest enchantment it has the level and runes for |
| Creature Graveyard | five packs of fruit | grabs as many bones as turn into a full pack of bananas |

It carries nothing but runes, since the rooms let no coins, fruit or clues in. When a spell comes to nothing five times it plays the other rooms; with none left it fetches all its runes from the bank at Emir's Arena, and it stops when the bank has no more. It does not spend its Pizazz Points. The rooms, spells and overlays are `sdk.data.server.bossFight("Mage Training Arena")` (`Facts.MageTrainingArena.js`), made from the content's own data.
