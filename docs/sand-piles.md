# Sand piles

`server/plugins/objects/SandPiles.plugin.js` answers Look on the sand piles (loc name "Sand") and fills buckets and sacks from them.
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

## Filling

An empty bucket or an empty sack used on a pile becomes a bucket of sand or a sandbag (Wiki, Sand (pile) and Sandbag).
Each fill shrinks the pile for everyone: large, medium, small, gone. It is whole again 50 ticks (the Wiki's 30 seconds)
after the last fill. The lumpy piles at Corsair Cove never shrink.
On a free world neither can be filled (Wiki, Sand (pile)); the player is told that it takes a members' world, in the words the
other skills here use. Look works there as elsewhere.

No recording shows a fill. Ours: one container a use, one fill a size, and the sand pit's own line, animation and sound
("You fill the bucket with sand.", 895, 2584; "You fill the bag with sand.", 5155, 2584).
