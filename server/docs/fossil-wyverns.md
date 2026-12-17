# Fossil Island wyverns

`plugins/bosses/FossilWyverns.plugin.js` gives the Wyvern Cave's Spitting (7794), Taloned (7793), Long-tailed
(7792) and Ancient (7795) wyverns their three attacks. Each species has one NPC id in this cache (gamevals
`wyvern_spitting`, `wyvern_taloned`, `wyvern_long_tailed`, `ancient_wyvern`). The icy breath is shared
with the skeletal wyverns in `plugins/bosses/wyvern/IcyBreath.Wyvern.js`.

| Wyvern | Melee (slash) | Ranged | Icy breath, unprotected |
| --- | --- | --- | --- |
| Spitting | 9 | the spit, prayable: four splats of 0-2 (max 8); only out of melee range | 50 (infobox "50+") |
| Taloned | 12 | 10 typeless, any distance | 55 |
| Long-tailed | 13 | 10 typeless; only out of melee range | 50 (infobox lists none) |
| Ancient | 16 | 10 typeless, any distance | 44 |

Every breath: Protect from Magic without a shield caps it at 20. An elemental shield, mind shield,
dragonfire shield, dragonfire ward or ancient wyvern shield caps it at 10. The anti-dragon shield
and antifire do nothing. The typeless ranged attack rolls accuracy (it can miss) and goes through
protection prayers.

The freeze lasts 6.6 s (11 ticks) and stops the player moving and attacking. With an ancient wyvern
shield it never happens; with another breath shield it is 1 in 7. Without a shield, with or without
Protect from Magic, the wyvern's Magic accuracy roll against the player's Magic defence roll decides.
It lands a tick after the breath, before the damage, with "You've been frozen!", and drops the
player's target. An attack while frozen gets "You're frozen and can't move!" (an auto-retaliation
is dropped silently). Only the breath's freeze does this; an ice spell's freeze still lets the
player attack. The shield and prayer send a spam line on the breath's tick: "Your shield absorbs
most of the wyvern's icy breath!" or "Your prayer resists some of the wyvern's icy breath!".

## Live behaviour (rsprox)

Recordings of these fights exist. Per reviewer's reading of rsprox 3038 and 3040 (rev 231, main game;
`WyvernCave.plugin.js` already cited both), 1843 and 1857 (rev 227, Leagues V) and locals 1000221,
1000230 and 1000342 (not on rsprox.net). This machine has no rsprox transcriber, so nothing below was
decoded here. All on the attack tick:

| Attack | On the wyvern | Projectile | Example |
| --- | --- | --- | --- |
| Breath, three smaller wyverns | seq 7657, spotanim 501, height 240, delay 1 | none | 3038 ticks 11, 637, 1132 |
| Breath, Ancient | seq 7657, spotanim 1392, height 320, delay 1 | none | 1843, 1857 |
| Typeless ranged | seq 7657 | 500, start 51, end 66-71 at the usual range, angle 0, heights 240 -> 124 as rsprox prints rev 231 (60 -> 31 here); Ancient (rev 227) 80 -> 31 | 3038 tick 643 |
| Spit | seq 7653, spotanim 1393, delay 1 | 1394, angle 0, start 120, end 135-150 at the usual range, heights 0 | 3038 tick 17 |

- The breath's impact 502 goes on the target on the attack tick, 61-81 cycles late.
- A landed spit is four equal splats on one tick: 2, 2, 2, 2 at 3038 ticks 1243 and 1273, and 1, 1, 1, 1 at 1309.
  Every other spit in 3038 and 3040 is a single 0. A spit ending at 135-145 lands 4 ticks after the attack, at 150, 5.
- Synth 586 at launch; 170 at once for the breath, at the impact for the other two.
- Freeze: 3038 breath at tick 637, "You've been frozen!" and the target dropped at 638, attack clicks
  at 643-648 answered "You're frozen and can't move!" (likewise at 1132-1133). Bare breaths of 31 (3040
  tick 22101) and 42 (1843 tick 12498) did not freeze. With Protect from Magic 88 of 431 froze (1843,
  1857, local 1000342), with a shield 18 of 101 (locals 1000221, 1000230).
- The melee sequences (7658 Spitting, 7651 Taloned, 7654 Long-tailed, the Ancient one of the three) match.

rsprox.net searches run for this page (`POST /api/search`, recording id (revision, matches)):

| Query | Recordings |
| --- | --- |
| NPC 7792 | 1857 (227, 78), 1843 (227, 43), 3038 (231, 40), 3040 (231, 6), 1853 (227, 3), 91 (227, 1) |
| NPC 7793 | 3038 (231, 73), 3040 (231, 19), 1843 (227, 6), 91 (227, 6), 1853 (227, 4) |
| NPC 7794 | 3040 (231, 339), 3038 (231, 77), 1843 (227, 9), 1853 (227, 6), 1857 (227, 1) |
| NPC 7795 | 1857 (227, 404), 1843 (227, 327), 3040 (231, 7), 1853 (227, 7) |
| message "You've been frozen!" | 1857, 948 (235), 1843, 3038, 91 |
| message "You're frozen and can't move!" | 1857, 1843, 3038, 91 |
| message "Your shield absorbs most of the wyvern's icy breath!" | none public (locals 1000221, 1000230) |
| message "Your prayer resists some of the wyvern's icy breath!" | 1857, 1843 |
| message "You're chilled to the bone by the wyvern's icy breath!" | 3040, 1843 |
| spotanim (type 9) 1392 and NPC 7794 | 1857, 1843, 1853: only Leagues recordings, which hold Ancient wyverns |
| spotanim 1393 and NPC 7794 | 3040, 3038 |
| spotanim 1394 / 501 and NPC 7794 | 3040, 3038, 1843 |
| spotanim 500 / 502, synth (type 11) 586, each with NPC 7794 | 3040, 3038, 1857, 1843, 1853 |

Sources besides: the OSRS Wiki pages Spitting_Wyvern, Taloned_Wyvern, Long-tailed_Wyvern, Ancient_Wyvern,
Fossil_Island_Wyverns/Strategies, Skeletal_Wyvern/Strategies (Mod Ash's 1 in 7), Dragonfire and
Ancient_wyvern_shield.

## Guesses

- **Attack choice odds.** Block animations hide some attack animations in the recordings, so no odds
  were derived from them.
  - In melee range, Spitting and Long-tailed melee 75% of the time and breathe 25%.
  - In melee range, Taloned and Ancient melee 50%, use the typeless attack 25% and breathe 25%.
    The Wiki says the typeless attack is "less likely" there.
  - Out of melee range, every wyvern splits its turns 50/50 between the ranged attack and the breath.
- **The no-shield freeze formula.** The Wiki says Magic defence decides it; the formula is not
  published, so the Magic accuracy roll stands in.
- **Timing base.** The latest completed review (PR #7515, [comment](https://github.com/RSPSApp/tsps/pull/7515#issuecomment-7511867979)) re-read the recordings: all three attacks grow by 5 cycles per tile. Typeless end and breath impact use 51 + 5 per tile; spit uses 120 + 5 per tile, from the wyvern's centre tile. The breath base 51 matches Taloned but is 10 cycles above the reported Spitting examples (gap 3: 61; gap 6: 76); it remains qualified. The hit tick is +2 for those examples either way. Splats come floor(end / 30) ticks after the attack, which gives the captured 4 and 5 for the spit.
- **The two unlisted breath maxima.** Spitting and Long-tailed use 50; no recording or Wiki value settles them.
- **Reach.** 6 tiles, the ordinary ranged reach. Some recorded attacks are further out, but the players
  were often moving.
- **"You're chilled to the bone by the wyvern's icy breath!"** Sent on the two bare breaths of 31 and 42
  above, but not on the eight bare breaths of 1-20 in 3038. Not sent here, since the rule is unknown
  (one reading: only above the 20 the prayer would allow).

## Remaining review fixes (8 December 2026)

The [completed review at 65fd4f5a9](https://github.com/RSPSApp/tsps/pull/7515#issuecomment-7511867979) supplies the five-cycle slope and angle 0 for all 28 recorded spits. Only attacks with a combat method are refused during the breath freeze; methodless cannon and secondary-target policy checks stay allowed and silent. The delayed freeze also ignores an untargetable player or one awaiting placement, matching pending-hit eligibility.

`tests/fossil-wyverns-combat.test.cjs` adds real-map breath timings at Taloned gaps 1–6 and Ancient gaps 1–4, a cannon built and loaded through the setup tasks which fires and damages a skeletal wyvern while its owner remains frozen, actual normal teleports begun between windup and impact for both wyvern plugins, and placement during windup. The cannon scene uses open map ground to isolate firing from cave placement/pathing. No new client or server session was run; prior author/reviewer proof for unchanged combat is reused. The attack odds, two unlisted breath maxima, six-tile reach, no-shield freeze formula, chilled message and cave-spawn reachability limits above remain open.
