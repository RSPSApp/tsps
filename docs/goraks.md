# Goraks

`server/plugins/npcs/Goraks.plugin.js`. It covers both goraks: `fairytale2_gorak` (1834, the Gorak
Plane) and `godwars_gorak` (3141, the God Wars Dungeon and the Wilderness God Wars Dungeon). The
drop tables are described in [npc-drops.md](npc-drops.md).

## Combat against protection prayers

From the [Gorak](https://oldschool.runescape.wiki/w/Gorak) page:

- Their attack style is "Crush (100% prayer penetration)". They use typeless melee, so "Protect from
  Melee will not prevent or reduce damage". The accuracy roll is still against the player's crush
  defence. Only the protection prayer is bypassed (`combat:hit-roll` sets
  `bypassProtectionPrayer`).
- If a gorak successfully hits the player while any protection prayer is active, the chat says
  "Your protective prayer doesn't seem to work!". We check Protect from Melee, Protect from
  Missiles and Protect from Magic.
- Every successful hit drains a random stat other than Hitpoints by 1-4. The level never goes
  below 0.

rsprox captures: recordings 1463 (t1206, Wilderness God Wars Dungeon), 2960 (t1169, God Wars
Dungeon), 801 (t5138) and 3282 (t3366).
- The message arrives on the same tick as the gorak's damage splat (hitsplat value 3 to 12).
- In 2960, Crafting is lowered on that same tick.
- No hitsplat of 0 is followed by the message.

## Not covered

- Which stat is drained, and by how much, is uniform random (Ours). The Wiki gives no weights.
