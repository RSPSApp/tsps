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
- A successful hit is an accurate roll ([Successful hit](https://oldschool.runescape.wiki/w/Successful_hit)),
  which can still deal 0. Both the line and the drain follow accuracy (`hit.isAccurate()`), not the
  damage.

rsprox captures: recordings 1463 (t1206, Wilderness God Wars Dungeon), 2960 (t1169, God Wars
Dungeon), 801 (t5138, t5328), 3282 (t3366), 75, and the user's 1000402 and 1000459.
- The message arrives on the same tick as the gorak's hitsplat (values 0 to 12 seen).
- In 801 t5328 the message comes with a single 0 splat: an accurate hit that rolled 0 still gets
  the line. (That tick has no stat drained; see Not covered.)
- Other 0 splats in the same recordings (misses) have no line.
- In 2960, Crafting is lowered on that same tick.

## Not covered

- Which stat is drained, and by how much, is uniform random (Ours). The Wiki gives no weights.
- Recorded difference: in the user's recording 1000402, Hitpoints dropped by more than the splat
  twice (t21740: splat 6, Hitpoints 93 to 84; t21861: splat 10, 98 to 86). No other stat changed,
  which looks like Hitpoints being the drained stat. Duradel's tip also says "their touch drains
  health as well as skills". The Wiki says "excluding Hitpoints", so we follow the Wiki.
- Recorded difference: 801 t5328 and 1000402 t21877, t21897 and t22964 show the line with no stat
  drained (t21897's Slayer update carries XP). The Wiki says every successful hit drains, so we
  follow the Wiki. Four samples don't show the rule behind it (a 0-4 roll, or Hitpoints sometimes
  picked).
- A drained level is saved like any other current level (`setCurrentLevel`). This wasn't probed
  with a logout and reload.
