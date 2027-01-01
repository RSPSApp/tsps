# Sounds of an effect running out

Live OSRS plays a sound with most chat lines that say an effect is about to end or has ended. It comes in the tick of the
line, for the player alone. The counts are the lines in 562 rsprox recordings, and how many of them had the sound. The last
column is an example, one of those or not, on a normal world unless it names another; numbers are rsprox.net's.

| Line | Sound (loops) | Recorded | Example |
| --- | --- | --- | --- |
| Your (super) antifire potion is about to expire. | 3120 `clock_tick_1` (3) | 156 of 156 | rsprox.com [`f0d893de` t4030](https://rsprox.com/recordings/f0d893de3a4f427b95d521d0ecac9fee/?from=4030&to=4030#t4030), revision 241, normal world 338 |
| Your (super) antifire potion has expired. | 2607 `dragon_potion_finished` | 111 of 111 | rsprox.com [`f0d893de` t4050](https://rsprox.com/recordings/f0d893de3a4f427b95d521d0ecac9fee/?from=4050&to=4050#t4050), revision 241, normal world 338 |
| Your poison resistance is about to wear off. | 3120 (3) | 191 of 191 | 226/1692 tick 1112 |
| Your poison resistance has worn off. | 1792 `light_creature_down` | 190 of 190 | 226/1692 tick 1142 |
| Your venom resistance is about to wear off. | 3120 (3) | 93 of 93 | 231/3030 tick 12051 |
| Your venom resistance has worn off, but you are still resistant to poison. | 1792 | 591 of 591 | 231/3030 tick 12081 |
| Your divine potion effect (divine ranging potion) is about to expire. | 4195 `clock_tick_single` (3) | 369 of 369 | 236/3932 tick 2047 |
| The effects of the divine potion have worn off. | 2607 | 303 of 303 | 236/3932 tick 2077 |
| The effects of your Goading potion have worn off. | 2607 | 98 of 98 | 238/4242 tick 4753 |
| The effects of your Prayer Regeneration potion have worn off. | 2607 | 12 of 12 | 239/4269 tick 120 |
| The effects of overload have worn off, and you feel normal again. | 2607 | 4 of 4 | 234/820 tick 6757, Grid Master |
| Your prayer enhance effect has worn off. | 2607 | 1 of 1 | 234/3285 tick 15777, Grid Master |
| The effects of the saturated heart have worn off. | 228 `wave_wand` | 15 of 15 | 226/1702 tick 7362 |
| Your magical charge fades away. | 1650 | 1 of 1 | 238/4167 tick 1472 |
| The freeze cast upon you is beginning to thaw. | 2380 `bell1` | 16 of 16 | 233/451 tick 275 |
| The holding effect is beginning to fade. | 2380 | 18 of 18 | rsprox.com [`1a3c5b91` t966](https://rsprox.com/recordings/1a3c5b91a91a4375af6c31303e1e9fd5/?from=966&to=966#t966), revision 243, normal world 385, a [Chaos druid](chaos-druids.md)'s |

The stamina potion's two lines had their sounds before ([extended-stamina.md](extended-stamina.md)).

These lines are silent on live, and here:

- "Your Goading potion has almost run out!" (88 of 88), and the same line for Prayer Regeneration (5). Live has it for the
  overload too (9, silent); ours doesn't send that one.
- "Your imbued heart has regained its magical power.", and the saturated heart's when it comes alone (three recordings).

The sound goes with the line: an effect that ends without one stays silent, such as a divine potion's on death or an overload's
on leaving the Chambers of Xeric. Dying ends Prayer Regeneration with its line, and so with its sound, as recorded.

Tests: `server/tests/effect-end-sounds.test.cjs`; the Charge spell in `charge-spell.test.cjs` and the Chaos druid in
`chaos-druid.test.cjs`.
