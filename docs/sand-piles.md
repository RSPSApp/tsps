# Sand piles

`server/plugins/objects/SandPiles.plugin.js` answers Look on the sand piles (loc name "Sand").
The piles stand on the Hobgoblin Peninsula and in Shilo Village (Wiki, Sand (pile)).

## Look

| Loc | Size | Line | Source |
|---|---|---|---|
| `sand1` (14914) | large | "This looks like a large pile of sand." | rsprox 3030 tick 650 (Shilo Village, 2848,2989); Wiki |
| `sand2` (14915) | medium | "This looks like a medium pile of sand." | rsprox 469 tick 90 (Hobgoblin Peninsula, 2906,3291); Wiki |
| `sand3` (14948) | small | "This looks like a small pile of sand." | Wiki (Transcript) only |

- Both recordings (revisions 231 and 233) send the line as a normal game message one tick after
  the player's last step. That is the handler tick, with no arrive delay. Nothing else is sent.
- The lumpy piles (31718, 31719) have no Look option in the cache.

## Not covered

- Filling an empty bucket or sack from a pile, and the pile shrinking as it is used. The Wiki says
  each fill takes 1 tick, a large pile becomes medium, then small, then disappears, and both a
  depleted pile and a partly used pile return after 30 seconds. No source gives the messages, the
  animation or the number of fills per size, and no recording shows a fill.
- No small pile spawns in the cache map: Shilo Village's three piles (2847,2990, 2848,2989 and
  2848,2990) are large and the Hobgoblin Peninsula's is medium. A small pile would only appear as
  one shrinks, which this change does not add.
