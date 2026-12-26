# Ancient area spells

The burst and barrage spells (Smoke, Shadow, Blood and Ice) hit up to nine targets in the
3x3 grid around the primary target: the target itself plus at most eight caught victims, even
where more opponents share the nine tiles. The area only spreads in a multicombat area, and the
zone the primary target stands in decides; a large monster is caught when any of its tiles is in
the 3x3. Rush and blitz spells are single-target. The freeze rules that follow an Ice spell's
hit are in [freezes.md](freezes.md).

## Every opponent rolls for itself

[Ice Barrage](https://oldschool.runescape.wiki/w/Ice_Barrage) and
[Blood Barrage](https://oldschool.runescape.wiki/w/Blood_Barrage): "The spell's accuracy rolls
for each opponent individually against their magic defence, unlike chinchompas." A
[Black chinchompa](https://oldschool.runescape.wiki/w/Black_chinchompa) is the contrast: "if the
primary target is hit, all secondary targets are hit automatically; if the primary target is
missed, all secondary targets are missed automatically."

So a splash on the clicked target does not cancel the spell on anyone else: every other victim
in the 3x3 rolls its own accuracy and damage. A live capture shows it: an Ice Burst that splashed
on the clicked ankou still hit the two beside it, for 8 and 19. Each accurate victim then takes the spell's own
effects for itself: an Ice spell's freeze, a Smoke spell's poison, a Shadow spell's Attack drain
and a Blood spell's heal, each against that victim's resistance and immunity.

## Blood heal

A Blood spell heals a quarter of the damage it rolled against each target it hits, before the
target's remaining health caps that roll. The
[Blood spells](https://oldschool.runescape.wiki/w/Blood_spells) page bases the heal on the "damage
the spell would have done", and [Blood Barrage](https://oldschool.runescape.wiki/w/Blood_Barrage)
says a target with little health left, or immune to the spell's damage, still gives the full heal.
So a Blood Barrage that rolls 29 against a target with 3 Hitpoints left deals 3 and heals 7. The
damage dealt, and the XP paid for it, stay capped.

- Each target's quarter rounds down on its own, as it did before. Mod Ash says "The 1/4 calculation
  rounds down first" ([bloodbark-armour.md](bloodbark-armour.md)). No source says whether a burst or
  barrage rounds once over all its targets instead.
- `PendingHit` caps each roll to the target's health when it is rolled.
  `CombatSpell.wouldHaveDealt` reads the roll before that cap (`HitDamage.getUncappedDamage`).
  `onHitCalc` passes the roll to the spell's effect and to the `magic:hit-effects` listeners as
  `damage`.
- A hook that changes the roll before the cap (`combat:hit-rolled`, `combat:hit-finalize`) changes
  the heal with it.
- Content zeroes a hit on a target immune to the spell's damage when the hit lands
  (`onNpcHitModify`). Examples are the Desert Treasure II totems, and Surok's warriors in While Guthix
  Sleeps until they are weakened. The cast has already taken the heal from the roll by then, so such
  a target heals the caster, as the Wiki says.
- A monster that is immune as the hit is rolled (`onNpcImmune`, `NPC.setTakesNoDamage`) has its
  hitsplats capped to 0 (`HitDamage.capTo`), which keeps the roll, so the heal is the same.
- A monster under attack immunity (`TimerKey.ATTACK_IMMUNITY`) can't be attacked at all
  (`TARGET_IS_IMMUNE`), so no cast reaches it and it gives no heal.
- The bloodbark armour's top-up and the blood ancient sceptre's overheal scale the same roll
  ([bloodbark-armour.md](bloodbark-armour.md)).
- Monsters immune to life leech, which the Blood spells page lists: Zebak, Sotetseg, Elidinis' and
  Tumeken's Wardens and the Desert Treasure II wights (Persten's Wighted Leech is one, by the Wiki's
  Wight page). The [Life leech](https://oldschool.runescape.wiki/w/Life_leech) page adds the totems of the
  Nightmare and Phosani's Nightmare, and Lowerniel Drakan in "the finale of The Blood Moon Rises", which we take as
  his last fight (npc 16204). Ours: nor do they heal in his second and third fights (16210, 16209), where a recording shows no
  proc of the amulet of blood fury ([blood-fury.md](blood-fury.md#monsters-it-doesnt-heal-from)).
  They all take the damage, but the cast heals nothing, bloodbark's and the Ancient sceptre's extra included, and "You drain some of your opponent's health." isn't sent for them: the page ties that
  line to "activation of the life leech effect". `SpellExemptNpcs.plugin.js` holds the lists: an amulet of blood fury
  shares only part of them ([blood-fury.md](blood-fury.md#monsters-it-doesnt-heal-from)). The Wardens'
  core and the Wardens of the Deadman breaches aren't on the Wiki's list, so they still heal.
- Between players, the heal is taken at the roll, before the protection prayer's cut at the hit. No
  source covers this.

## Status effects and death

- The effects go on at the cast, on targets alive to be attacked. A burst or barrage skips a victim
  with no Hitpoints left.
- Smoke spells don't poison a target immune to poison: a poison-immune monster, or a player under an
  antipoison. An antipoison cures their poison.
- None of the effects outlives its target. A player's respawn clears the freeze, its immunity, the
  poison and the drain, and the freeze timer overlay goes back to 0. A monster respawns as a new NPC.
- The caster's range and logout rules for a freeze are in [freezes.md](freezes.md#pvp-range).
- `server/tests/ancient-magicks-status-death.test.cjs` covers the Blood heal and these cases.

## Presentation

A victim the spell lands on plays the spell's impact graphic and impact sound at its own tile,
as the primary target does; an Ice Barrage encases each target it catches. A victim the spell
misses splashes like any other missed spell: the splash graphic (85, height 124) and the spellfail
area sound (227, range 10) at its own tile.

Every Ancient combat spell sends its landing on the cast tick, delayed to the landing: each
victim's impact (or splash) graphic, its block animation (even on a victim the hit then kills) and
its impact (or spellfail) area sound, each delayed by 46 + 10 client cycles a tile, measured as the
hit delay is (to a burst's or barrage's primary target's south-west tile, to the nearest tile otherwise): 56 at
1 tile, 146 at 10. The Wiki's [Hit delay](https://oldschool.runescape.wiki/w/Hit_delay) page names only
barrages as the exception; the recorded bursts (see Evidence) are followed over it. A burst or barrage's caught victims land with the primary target, on the primary
target's tick, whatever their own distance.

Each spell's impact graphic and travel projectile. Every projectile is launched at cycle 51, lands
with the impact, starts at height 172 on the wire (43 in the engine, which sends heights x4) and uses
angle 16 and progress 64; a rush or blitz flies from
the caster, a burst or barrage falls on the primary target: it starts on that target's south-west
tile and ends `size >> 1` tiles north-east of it (0 on a 1x1, 1 on a 2x2 or 3x3, 2 on a 4x4 or 5x5),
in all 102 Ice Bursts on Inferno monsters in public recording 234/3273. A caster aboard a boat sees
it fall on a sea creature in the main world, as a rush flies there.

| Spell | Impact graphic | Travel projectile |
| --- | --- | --- |
| Smoke Rush / Burst / Blitz / Barrage | 385 / 389 / 387 / 391, at height 124 | 384 / 388 / 386 / 390, ending at height 124 (31 in the engine) |
| Shadow Rush / Burst / Blitz / Barrage | 379 / 382 / 381 / 383 | 378 / none / 380 / none, ending at 0 |
| Blood Rush / Burst / Blitz / Barrage | 373 / 376 / 375 / 377 | none / none / 374 / none, ending at 0 |
| Ice Rush / Burst / Blitz / Barrage | 361 / 363 / 367 / 369 | 360 / 366 / none / 368, ending at 0 |

Ice Blitz has no travel projectile; it shows 366 on the caster (height 124) instead.

These rules come from live captures (our captures at revision 243 and public rsprox.net
recordings): every one of the sixteen spells cast on an ankou a tile away, hit and splash, with an
Ice Burst that splashed on its target and still hit both caught victims and a Smoke and a Blood
Burst that hit two victims and splashed on the third; 1,297
barrage casts, whose delay fits 1,295 and whose Ice Barrages all (313) send the projectile; all 45
caught victims whose own distance would give another tick land on the primary target's; and two
Ice Barrages on five monsters, one landing on all five and one missing all five.

## Casting speed

The combat spells of all three books cast every 5 ticks: a burst or barrage
([Ice Barrage](https://oldschool.runescape.wiki/w/Ice_Barrage) and
[Ice Burst](https://oldschool.runescape.wiki/w/Ice_Burst) infoboxes), a standard spell
([Fire Surge](https://oldschool.runescape.wiki/w/Fire_Surge)) and an Arceuus spell
([Ghostly Grasp](https://oldschool.runescape.wiki/w/Ghostly_Grasp),
[Skeletal Grasp](https://oldschool.runescape.wiki/w/Skeletal_Grasp),
[Undead Grasp](https://oldschool.runescape.wiki/w/Undead_Grasp),
[Inferior Demonbane](https://oldschool.runescape.wiki/w/Inferior_Demonbane),
[Superior Demonbane](https://oldschool.runescape.wiki/w/Superior_Demonbane) and
[Dark Demonbane](https://oldschool.runescape.wiki/w/Dark_Demonbane) infoboxes: "Casting speed 5
ticks"; the Grasp spells and Demonbane spells overview pages give none). The combat cycle reads the
spell's own speed, never the equipped staff's melee speed, so a staff whose melee speed is 4 ticks
(Kodai wand, ancient staff, ancient sceptre, master wand) does not shorten the first cast of a
session. A staff that is deliberately faster keeps its own speed: Zuriel's staff (bh) casts
standard and Ancient spells in 4. An NPC caster keeps its own definition's speed unless the
content names the spell as its previous cast; a boss's magic attack speed is its own, not its
spell's.

## Evidence

- [Ancient Magicks](https://oldschool.runescape.wiki/w/Ancient_Magicks) and the four barrage pages
  for the 3x3 area and the per-opponent roll.
- PvM guidance that relies on the per-target roll: Ice Barrage against jellies "may freeze
  only some" of them ([The Fractured Archive/Strategies](https://oldschool.runescape.wiki/w/The_Fractured_Archive/Strategies)).
- [Confliction gauntlets](https://oldschool.runescape.wiki/w/Confliction_gauntlets): its double
  accuracy roll applies "only ... against the primary target of the spell; secondary targets will
  roll accuracy once as normal."
- Live captures (revision 243 and public rsprox.net recordings): 1,297 Ice, Blood and Shadow Barrage casts for the cast-tick timing
  and the travel projectile; one capture of all sixteen spells on ankous, hit and splash; and one
  Ice Barrage that landed on five victims and one that missed all five, each victim with its own
  impact or splash graphic and sound.

- Ice Bursts on large monsters are timed to the south-west tile, in three recordings and with every cast where
  that differs from the nearest tile: rsprox.net 3273 (revision 234, a Grid Master event world, the Inferno),
  17 casts on monsters of size 2 to 4 (tick 1897: 86 cycles, 4 tiles to a Jal-ImKot's south-west tile, where the nearest gives 56); rsprox.com
  `4356f05d60654a6da6a829269c3b77e4` (revision 243, normal world 342), ticks 2317, 2322 and 2327 on a Nechryarch (2x2,
  66 cycles, not 56, the hits 3 ticks later, not 2); and `6b833ac5b1b2445d84ece8d8e5d3e9f5` (revision 241, normal world 344),
  ticks 6511 to 6531, five casts on a Pest Control Brawler (2x2, 136, not 126).

## Left out

- Rush and blitz timing beyond 1 tile follows 46 + 10 a tile to the nearest tile; the review of
  PR #7928 tabulated recorded Ice Rush (48 casts), Blood Blitz (138) and Ice Blitz (432) casts that
  fit it. The Smoke spells and the Shadow and Blood bursts beyond 1 tile have too few recorded
  casts to check; those bursts follow the Ice Burst.
- NPC casters keep presenting at the impact.
- Shadow Barrage's impact carried height 124 on the Abyssal Sire (4 casts) and none on the ankous;
  the rule behind that is not known, so it plays at 0.
- The one splashed Blood Blitz in the capture sent its spellfail sound as the caster's own sound,
  not as an area sound; one sample, so every splash keeps the area sound.
- Which victims a cast keeps when more than nine opponents share the 3x3.
