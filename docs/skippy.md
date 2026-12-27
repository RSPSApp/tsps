# Skippy and the Mogres

`server/plugins/quests/quests/SkippyAndTheMogres.Quest.js` runs the miniquest and Skippy's patrol;
`server/plugins/npcs/Mogre.plugin.js` runs the Mogres it unlocks ([mogre.md](mogre.md)).

## Captured

RSProx captures 3299 (rev 234), 101150 (rev 227) and 105705 (rev 242) each play the whole
miniquest; 468 (rev 233) has the post-quest talk.

### The miniquest

| step | what live does |
| --- | --- |
| Sober-Up with a bucket of water | the player's "Well, I could dump this bucket..." line, then `Throw the water!` / `I think I'll leave it for now.` |
| `Throw the water!` | "Hey, Skippy!", "What?"; continuing it sets varbit 1344 to 1, swaps the bucket, plays the player's animation 2771 (delay 2), spotanim 456 (height 50, delay 3) on Skippy, area sound 1399 (delay 30, radius 10) and closes the chatbox; two ticks later "Ahhhhhhhhhhgh!" |
| the same, with Skippy 6-7 tiles off | message box "He seems to be moving too fast, try again when he has stumbled to a halt." (101150, 105705). It lands at 2 and 4 tiles, even while he walks |
| nettle tea used on him | starts at "I've come to give you your tea."; Talk-to with tea in the pack greets him first. The tea goes and the varbit becomes 2 on continuing the item box |
| Talk-to with the cure | greeting, then continuing "What is it anyway?" takes the cure and sets the varbit to 3 |
| cure used on him | taken and completed at once, starting at "Well Skippy, ..." |
| completion and start | nothing but the varbit: no message, jingle or scroll |
| forlorn boot used on him | the boot goes, "Thanks! Now I have two right boots!", and he stands facing the player for about 8 ticks |

The empty bucket goes where the pack puts a new item, not back into the water's slot: in 105705 the
water sat in slot 4 with slot 1 free, and the same packet cleared slot 4 and filled slot 1 (3299 and
101150 had no free slot ahead of the water, so they cannot tell the two apart).

Direct item use keeps the selected bucket or bowl through the handover. In
[normal-world recording 3e1b1cf9](https://rsprox.com/recordings/3e1b1cf9b3ea405c996e730b19cb059a/?from=15813&to=15832#t15815)
the player uses tea from slot 2 at 15815 and that slot clears at 15830 as the stage becomes 2.
[The same player uses the cure](https://rsprox.com/recordings/3e1b1cf9b3ea405c996e730b19cb059a/?from=15910&to=15915#t15912)
from slot 0 at 15912 and the stage becomes 3 that tick. Duplicate items, interrupted handovers
and the choice between ordinary and bottomless cures are local regression cases.

The chathead follows the form of each line (2587 drunk, 2588 damp, 2589 hungover, 2590 sober), and
every captured line has its own chathead animation, written beside it in the plugin.

### Skippy himself

He never stops or turns to someone talking to him (the boot aside). Seen over many captures:

- A fixed loop from 2974,3194 to 2984,3195 and back, one tile a tick, by different rows each way,
  waiting 2 ticks at the west end and 1 at the east end.
- Every 31 ticks he stops facing 2981,3190; 2 ticks later he shouts one of six lines with
  animation 929, spotanim 50 (height 96), projectile 49 to that tile and area sound 1401
  (radius 5); 3 ticks after that he walks on and the bottle smashes (area sound 1400, radius 10).

## Estimates (not captured)

- The "too fast" reach: refused past 5 tiles.
- Using the bucket on him instead of Sober-Up plays the same talk with no reach check.
- Sober-Up on the damp or hungover forms does nothing (no wiki wording).
- Lines no capture reaches (talking before holding the tea or cure, the recipe for a player who
  has not learned it) use the wiki's wording and the default expression.
- The patrol clock starts when he is added, so its phase against the loop differs between worlds.
