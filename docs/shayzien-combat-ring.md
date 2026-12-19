# The Shayzien combat ring

Five soldiers in the Shayzien Encampment's ring, one per tier of Shayzien armour, duel a player one at
a time and drop a piece of their tier when beaten. `server/plugins/areas/ShayzienCombatRing.plugin.js`
does this (issue 7856). The lines come from the soldiers' Wiki transcripts (`npc-dialogues.json`); the
plugin only picks which conversation applies.

## Captured (rsprox 101580: 26 won duels over all five tiers, on a Leagues world)

| tick | what live sends |
| ---: | --- |
| 0 ("To the arena!" shows) | varbit 4904 `shayzien_armour_challenge` takes the tier, which hides that soldier from the challenger; his fighting form appears on a tile within 1541-1545, 3621-3625; the hint arrow moves onto him. He waits to be attacked |
| the soldier's death animation (836) | he says "You win!" overhead |
| 2 later | one piece lies on his tile, only for the winner; varbit 4904 is 0 again |

| tier | talks (spawn) | Talk-to form | fights | armour |
| ---: | ---: | ---: | ---: | --- |
| 1 | 6507 | 6904 | 6905 | 13357-13361 |
| 2 | 6508 | 6906 | 6907 | 13362-13366 |
| 3 | 6760 | 6908 | 6909 | 13367-13371 |
| 4 | 6761 | 6910 | 6911 | 13372-13376 |
| 5 | 6763 | 6912 | 6913 | 13377-13381 |

Five wins gave the five different pieces in every tier, in no fixed order. A duel fought for duplicates
also gave one piece. The player no longer had tier 1 while fighting for tier 3: only the set directly
below counts.

## From the Wiki

[Combat Ring (Shayzien)](https://oldschool.runescape.wiki/w/Combat_Ring_(Shayzien)) and the soldiers'
transcripts:

- 20 Defence, and the full set of the tier below. Pieces in the bank or the player-owned house count.
- Magic and Ranged cannot be used. That covers a dwarf cannon and blasts spreading from another target, which are refused without a message.
- No duplicates until the whole set is owned.
- Running away ends the duel. Losing is an ordinary, unsafe death.

## What was wrong

The soldiers stood in the ring with their stats, animations and dialogue, but nothing chose between
their conversations or started a duel, so none of the armour could be earned here.

The Magic refusal also showed a fault in `Combat.ts`: a spell refused on its target stayed selected, so
the next plain Attack was taken for the same spell and refused again without a message. A refused attack
now drops the selected spell.

## Ours (not captured, not on the Wiki)

- "You can only use melee in the combat ring." is our wording.
- The duel ends when the player steps past the palisade (1538-1549, 3618-3628). One accepted from
  outside it waits within 8 tiles for the player to step in.
- A soldier already falling still drops his piece if the winner leaves.
- Logging out ends the duel. Losing the connection does not: the fight goes on until the player is
  logged out.
- The piece is chosen evenly among those still missing, or among all five for duplicates.
- "Fancy another fight?" is said once at least one piece of the tier is owned.
- Other players see the fighting soldier but cannot attack him.
