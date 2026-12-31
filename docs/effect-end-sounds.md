# Sounds of an effect running out

Live OSRS plays a sound with most chat lines that say an effect is about to end or has ended. It comes in the tick of the
line, for the player alone. The counts are the lines in 562 rsprox recordings, and how many of them had the sound.

| Line | Sound (loops) | Recorded | One of them |
| --- | --- | --- | --- |
| Your (super) antifire potion is about to expire. | 3120 `clock_tick_1` (3) | 156 of 156 | 1788 tick 605 |
| Your (super) antifire potion has expired. | 2607 `dragon_potion_finished` | 111 of 111 | 1788 tick 1776 |
| Your poison resistance is about to wear off. | 3120 (3) | 191 of 191 | 3389 |
| Your poison resistance has worn off. | 1792 `light_creature_down` | 190 of 190 | 3389 |
| Your venom resistance is about to wear off. | 3120 (3) | 93 of 93 | 3389 tick 2035 |
| Your venom resistance has worn off, but you are still resistant to poison. | 1792 | 591 of 591 | 3389 tick 2065 |
| Your divine potion effect (divine ranging potion) is about to expire. | 4195 `clock_tick_single` (3) | 369 of 369 | 3932 tick 2047 |
| The effects of the divine potion have worn off. | 2607 | 303 of 303 | 3932 tick 2077 |
| The effects of your Goading potion have worn off. | 2607 | 98 of 98 | 1148 tick 613 |
| The effects of your Prayer Regeneration potion have worn off. | 2607 | 12 of 12 | 4269 tick 120 |
| The effects of overload have worn off, and you feel normal again. | 2607 | 4 of 4 | 820 tick 6757 |
| Your prayer enhance effect has worn off. | 2607 | 1 of 1 | 3285 tick 15777 |
| The effects of the saturated heart have worn off. | 228 `wave_wand` | 15 of 15 | 1702 tick 7362 |
| The freeze cast upon you is beginning to thaw. | 2380 `bell1` | 16 of 16 | 451 tick 275 |
| The holding effect is beginning to fade. | 2380 | 18 of 18 | 1102 tick 4580 |

The stamina potion's two lines had their sounds before ([extended-stamina.md](extended-stamina.md)).

These lines are silent on live, and here:

- "Your Goading potion has almost run out!" (88 of 88), the same line for Prayer Regeneration (5) and overload (9).
- "Your imbued heart has regained its magical power.", and the saturated heart's when it comes alone (three recordings).

Only a line that runs out by itself, or by a cup of tea or a teleport where that ends the effect, has the sound. An effect
that ends without its line (death, leaving the Chambers of Xeric) stays silent.

Tests: `server/tests/effect-end-sounds.test.cjs`.
