# Weapon data

How a weapon's combat tab, attack speed and animations are decided, and where each comes from.

## Weapon types

A weapon's type (`weaponInterface` in `server/data/definitions/item-gameplay.json`) picks its combat tab, attack styles and default animations. The modern combat tab (593) draws the styles itself from the type's **category** (varbit 357), one of the cache's weapon categories in dbtable 78 (`combat_interface_weapon_category`, rows `combat_interface_<name>`).

`yarn sync:weapon-types` (`server/scripts/sync-weapon-types.ts`) gives every weapon in the cache its type:

1. **The category** comes from the OSRS Wiki's combat style for the item (its bonuses infobox, read through the Wiki's data API): "Slash Sword" is `hacksword`, "2h Sword" `heavysword`, "Salamander" `flamer`, "Powered Staff" `staff_selfpowering`, and so on.
2. **A type whose category already matches is kept.**
3. **Otherwise the type comes from a weapon with the same name**, or the same name without a variant suffix ("(or)", "(p++)", "(nz)"...), in that category; otherwise from the category's types by name (a "longsword" is `LONGSWORD`, a "karil" crossbow `KARILS_CROSSBOW`), or its only type.
4. **Stance animations:** a weapon still on the human ones takes its source weapon's; failing that, a reskin takes the gait of the weapon wearing the same cache model (model, bonuses, requirements and attack speed all equal), and a weapon listed in `STANCE_SOURCES` takes the one named there. A weapon being *retyped* also falls back to its type's usual stance; a weapon that keeps its type does not, because that "usual" is a majority over a type whose members disagree — the warhammer type's comes from a single row, and the banner type's from two.
   `STANCE_SOURCES` is for the two-handed weapons no name or model match reaches, and is listed, never guessed: no category agrees as a whole, since most bare-handed two-handers are novelties or genuinely walk bare-handed (blowpipes). The Hill giant club takes the Granite maul's gait: the blunt **two**-handers (Granite maul, Tzhaar-ket-om) all share `slayer_granite_maul_ready/walk/run/defend` (1662/1663/1664/1666), while the warhammer family, which the cache wears in one hand (`wearPos2` -1), keeps the human gait.
5. **Rows the loader skipped:** a row named differently from the cache item is never read. Renamed items' rows ("Mith crossbow", "Iron dart(p)") get the cache's name back, keeping their data. Rows exported as "Null" before the item existed are replaced.

The script prints every change and every weapon it couldn't resolve, and is safe to rerun: a second run changes nothing. A cache update that adds weapons fails `tests/weapon-data.test.cjs` until it's rerun.

In the first run, 234 weapons got a type they didn't have and 112 had theirs corrected. Among them:
- the Twisted bow, every crossbow below rune, the Abyssal daggers, the hastas, the Crystal halberds and the ornament godswords;
- the Tridents and Sanguinesti staff are powered staffs, not staffs;
- the Staff of the dead and Staff of light are bladed staffs, Dinh's bulwark a bulwark;
- Arclight is a slash sword, not a two-handed sword;
- the Elder maul's type was in the cache's "egg" category (32); it's blunt (2).

New types for categories tsps had none for: `BLADED_STAFF`, `BULWARK`, `GUN`, `MULTI_MELEE` (Infernal tecpatl), `SLASH_FLAIL` (Hallowed flail) and `EXTENDING_CHAINMACE` (Obligator, from the Wiki's "Extending Chain Mace") and `TRIBRID` (Nature's reprisal, the cache's `tribrid` category 31: Melee, Ranged (Rapid), Magic (Defensive); the combat method follows the chosen style, `plugins/items/NaturesReprisal.plugin.js`). `yarn dump:item-combat-styles` filled their styles from the cache.

**Left without a type** (listed in the test):
- **Broken axes, the Teasing stick and Arrav's axe:** no Wiki combat style.

## Attack speed

From the most specific source to the least:
1. a profile registered for the item in `WeaponProfile.ts`;
2. **the cache's attack speed for the item** (item param 14);
3. the weapon type's profile;
4. the type's default.

So weapons whose speed differs from their type's are right without a per-item entry: the Scythe of Vitur is 5 (its type, scythe, is 4), the plain Scythe 7.

One per-item entry overrides the cache, as an approved exception to AGENTS rule 13: the Guthix, Saradomin and Zamorak mjolnirs (6760, 6762, 6764) attack at the Wiki's 6 ticks, where the cache says 5.

## Two-handed weapons

A weapon is two-handed when the cache also wears it in the shield slot (its second wear position is 5), so wielding it takes off a shield or defender. `item-gameplay.json`'s `doubleHanded` isn't read: the old export left newer weapons and variants one-handed (the Soulreaper axe, a Noxious halberd, Elder maul (or)) and had the Keris partisans two-handed.

## Attack range

How far a ranged weapon reaches, from the most specific source to the least:
1. a profile registered for the item in `WeaponProfile.ts` (only the pre-2019 crystal bows, which have no range in the cache, and the Gauntlet's bows);
2. **the cache's attack range for the item** (item param 13);
3. the weapon type's profile;
4. 6 tiles.

The weapon's Longrange style (the style its type's profile names) adds 2 tiles, and nothing reaches past 10 ([Attack range](https://oldschool.runescape.wiki/w/Attack_range)). Param 13, capped at 10, agrees with every row of that page's table that was checked against it (all but the uncharged Tonalztics of Ralos, 6 on the Wiki), so a weapon needs no per-item entry. The table had been typed in by weapon type, which got these wrong:

| Weapon | Wiki and cache param 13 (Longrange) | Was |
| --- | --- | --- |
| Longbows | 10 (10) | 9 (10) |
| Webweaver bow | 9 (10) | 7 (9) |
| Karil's, Armadyl, Zaryte and Hunters' crossbows | 8 (10) | 7 (9) |
| Light and heavy ballista | 9 (10) | 7 (9) |
| Toktz-xil-ul | 7 (9) | 5 (6) |
| Morrigan's javelins ([Wiki](https://oldschool.runescape.wiki/w/Morrigan%27s_javelin): 5; Longrange by the page's +2 rule) | 5 (7) | 5 (6) |
| Comp ogre bow ([Wiki](https://oldschool.runescape.wiki/w/Comp_ogre_bow)) | 5 (7) | 10, as a composite bow |
| Crossbow (the plain one) | 10 (10) | 7 (9) |
| Phoenix crossbow | 5 (7) | 7 (9) |
| Dorgeshuun crossbow | 6 (8) | 7 (9) |
| Seercull | 8 (10) | 7 (9) |
| Cursed goblin bow, Eclipse atlatl | 6 (8) | 7 (9) |
| Hunter's spear | 5 (7) | the dart's 3 (5) |

The composite bows carry 12 in the cache; the 10-tile limit makes them 10, as the Wiki lists them.

Melee reach is unchanged for melee weapons: halberds 2, everything else 1. Powered staves set their own range in their plugins: the Bone staff now adds the Longrange 2 as the others do (8, 10 on Longrange).

## Attack animations

From the most specific source to the least:
1. a profile registered for the item;
2. **the item's own `attackAnim`** in `item-gameplay.json`;
3. the weapon type's profile;
4. the attack style's animation.

- **Per attack type:** `attackAnim` is one animation for every style, or one per attack type: the Soulreaper axe has `{"slash": 10171, "crush": 10172}` (`ancient_axe_slash` / `ancient_axe_crush`).
- **Tzhaar-ket-om:** the plain maul (6528) and its ornamented copy (23235) carry `"attackAnim": 2661` (`dragon_pickaxe_anim`, the maul swing). Their `WARHAMMER` type keeps the Wiki's Pound/Pummel/Block styles, but its own 401 (`human_blunt_pound`) is a one-handed hammer swing. The plain maul used that 2661 when it was on `MAUL` before the weapon types were synced, and the (t) copy follows it; RSProx 1102 (revision 237, Leagues VI) attacks with 2661 at ticks 19930 and 20038.
- **Dragon hunter lance and hastae** (#12000): they share the `SPEAR` type with the two-handed spears, but swing one-handed. The lance (22978) has its own set in the cache, `human_dhunter_lance_attack` / `_slash` / `_crush` (8288 / 8289 / 8290). The Zamorakian hasta uses `human_dspear_stab` (381), `human_scythe_sweep` (440) and `human_stafforb_pummel` (419). rsprox.net 2761 (revision 229, a normal world, tick 2924) shows the lance attacking with 8288 and sound 2562. No public recording of its slash or crush, or of a hasta attacking, was found; those ids are the ones RuneLite plugins note from the live game ([PvP Performance Tracker](https://github.com/Matsyir/pvp-performance-tracker/blob/master/src/main/java/matsyir/pvpperformancetracker/models/AnimationData.java), [Attack Timer](https://github.com/ngraves95/attacktimer/blob/master/src/main/java/com/attacktimer/AnimationData.java), [Combat Logger](https://github.com/SuperNerdEric/combat-logger/blob/master/src/main/java/com/combatlogger/util/AnimationIds.java)). Ours: the metal, gilded and dragon hastae follow the Zamorakian one.
- **Against NPCs:** the cache has separate animations for some ranged attacks on NPCs, named `..._pvn`. A style's `npcAnimation`, or a profile's `npcAttackAnimation`, is used when the target is an NPC; the plain one when it's a player. The captures (all on NPCs) show the `_pvn` ones. There's no capture of these attacks on players, so the plain ones stay there.
- **Twin weapons swing both weapons** (#6812): rsprox captures show `barrow_torag_crush` (2068) on every attack with Torag's hammers (rsprox.net 2600 and 2601, revision 229), Sulphur blades (local 1001301 in the Slash style, 1001302 in Block; revision 237) and the Glacial temotli (local 1001302, in Pound). Every style recorded agrees, so it's used for all of them; Chop and Lunge with the blades, Pummel and Block with the temotli, weren't recorded. Their `item-gameplay.json` rows carry `"attackAnim": 2068`; their types' single-weapon swings (390/386 for the slash sword, 401 for the warhammer) showed one blade. The blades and the temotli block with `human_sword_def` (388) in the same recordings, the hammers with `human_unarmedblock` (424). The cache's `sulphur_blade_slash` (10990) is never sent there. The Infernal tecpatl isn't changed here. The Earthbound tecpatl has no capture and keeps its type's stab-sword swings.
- **Dual macuahuitl** (28997, and 29850 in Last Man Standing): rsprox captures 3929 and 3932 (revision 236, about 1,500 swings, mostly on Sarachnis) show `pmoon_macuahuitl_crush` (10989) with `synth_sound 7930` on every swing, and `human_unarmedblock` (424) as its block. Both rows carry `"attackAnim": 10989` for every style, in place of the mace type's 401/400. The recordings don't say which style was used, but 10989 is the cache's only macuahuitl swing. The sequence has no frame sounds, so `DualMacuahuitl.SpecialAttack.js` registers 7930 as the weapon's attack sound. A Bloodrager proc shows `special_dual_macuahuitl_spotanim` (2792) in slot 1 on the swing that procs, and the next swing comes 3 ticks later instead of 4.
- **Dragon cane** (12373): rsprox capture 1854 shows a player attacking twice with `human_axe_chop` (393), not the polestaff type's 401. The row carries `"attackAnim": 393` for every style; the capture doesn't say which style was used. No capture shows another polestaff attacking, so the type keeps 401.
- **Partisans and salamanders block with their own family** (#794): `human_dspear_block` (383) for the Keris partisans (captures 1757, 1788, 1845, 1852, 1864) and `human_sword_def` (388) for the salamanders (1607 red, 105513 swamp lizard), all without a shield, in place of the bare-handed 424. The Keris partisan of amascut and the orange, black and Tecu salamanders have no capture of a block and follow their family.
- **Barrows blocks** (#795): players block with `human_spear_block` (430) holding Guthan's warspear (rsprox.net 1774 tick 6810, 2233 tick 30) and `human_unarmedblock` (424) holding Dharok's greataxe (rsprox.net 1885 tick 19989, 1852 tick 772, 1140 tick 8752). With a degraded Verac's flail it is `barrow_guthan_defend` (2063): 58 blocks across 10 player sightings, all in Leagues V recordings (revision 227) that aren't on rsprox.net, e.g. `20241222T192107-b7dcf2e.bin` tick 863 and `20241218T231553-a3e3932.bin` tick 266. Verac himself blocks with 2063 too (`npc-captured-animations.json`). The degraded flails and warspears had 424, and every greataxe the granite maul's 1666. No capture blocks with the undegraded flail, the three 50 versions, the greataxe 25 or the copies 25516 and 27189, so those follow the rest of their weapon.
- **Bone mace** (28792): a local rsprox capture (`20261220T070125`, revision 243, a normal world, a Scurrius fight) shows `barrow_guthan_crush` (2062) on all 32 swings, in Pound, Pummel, Spike and Block. Its row carries `"attackAnim": 2062`, in place of the mace type's 401. The swing sounds are `flail_crush` (1323), and `flail_stab` (1324) on Spike, registered in `Combat.RatBoneWeapons.js` as the weapon's `attackSoundByType` (a profile's swing sounds by the style's attack type), in place of 2508 and 2509.

Every weapon's resolved animation, and every type's style animations, were reviewed against the
Wiki's combat styles and the cache's sequence names in [audits/weapons.md](audits/weapons.md).
It records the types still without a capture.

## Attack sounds

The sound of a player's own swing, shot or throw. From the most specific source to the least:

1. a profile registered for the item, in `WeaponProfile.ts` or by its plugin (`attackSoundByType` by the style's attack type, `attackSound`, or `fireSound` for a shot);
2. the weapon type's profile (every ranged type has its `fireSound` there, except salamanders, whose plugin has it, and Nature's reprisal, which has the shortbows');
3. a melee style's `sound` in `item-combat-styles.json`, a name in `Sound.ts`; `null` is a silent swing.

A family's sounds are named after it in the game's own list: daggers, stab swords and claws use the `stabsword` sounds, scimitars and longswords the `hacksword` ones.

Against another player the sound is an area sound on the attacker's tile, so a recording of a fight between players also holds the other players' weapons.

The recordings of revisions 227 (Leagues V), 234 and 235 (Grid Master) and 237 (Leagues VI) are league worlds, except 237/04096. The other rsprox.net ones are normal worlds. The rsprox.com ones: 00f9e47ab3884a55b2c1fd82c66653b4 and b7b3657bbf3c43c19bae0da5c48f3ae7 are normal worlds; the player fights, e08077a543814b2bb45aa8cee6ad104b, c16ac862f61549bda93b1ec202095cef and 387b0757f46c45e29ae209dbb689dc90, are from Deadman worlds.

| Weapons | Sound | Evidence |
| --- | --- | --- |
| Daggers, stab swords, rapiers, Osmumten's fang, claws | Stab 2549 `stabsword_stab`, Slash 2548 `stabsword_slash` | rsprox 237/04056, 237/01104 (dragon dagger), 226/01694 (fang), 237/01150 (leaf-bladed sword); Wiki: Osmumten's fang, Ghrazi rapier, Rune claws |
| Scimitars, longswords and other slash swords | Slash 2500 `hacksword_slash`, Stab 2501 `hacksword_stab` | rsprox 232/03151, 237/01102 (Red topaz machete); Wiki: Emberlight, Voidwaker |
| Sickles, Slash | 2526 `sickle_slash` | rsprox.com, rev 242, 00f9e47ab3884a55b2c1fd82c66653b4@4034-4044 (blessed Silver sickle) |
| Prop sword | 2500 | rsprox 226/01695, 237/01106 (item 29911, two styles) |
| Axes | Slash 2498 `baxe_slash`, Crush 2497 `baxe_crush` | rsprox 237/01157 (Slash), 232/03227 (Crush); Wiki: Dragon axe |
| Pickaxes | Stab 2498, Crush 2497 | rsprox 234/00820, 227/01788, 226/01703 |
| Soulreaper axe | Slash 1321 `dharok_axe_slash`, Crush 1316 `dharok_axe_crush` | rsprox 227/01754, 227/00553 |
| Halberds | Stab 2562 `staff_stab`, Slash 2524 `scythe_slash` | Wiki: Noxious halberd; rsprox 227/00550, 237/01104 (Slash) |
| Scythes | Slash 2524, Crush 2522 `scythe_double` | Wiki: Scythe; rsprox 234/00820 (Scythe of Vitur) |
| Bare hands, and held items that are no weapon | 2566 `unarmed_punch` on Punch and Kick | rsprox 226/01702 (both), 232/03204 (Holy handegg); rsprox.com, rev 243, b7b3657bbf3c43c19bae0da5c48f3ae7@3887-3899 (Kick); Wiki: Crystal grail |
| Spears and hastae | Stab 2562, Slash 2556 `staff_crush`, Crush 2555 `newstaff` | rsprox 231/00715 (Merfolk trident, all four styles), 237/01141, 237/01102 (Stab), 227/00090 (three pounds) |
| Banners of the banner type | none on Stab and Slash, Crush 2566 | rsprox 229/02599 (Lunge, Swipe, Pound), 229/02761 (16 Lunges), 229/02604 |
| Hand fan | 2524, every style | rsprox 232/03200 |
| Staves and sceptres on a melee style, Dramen staff | 2555 `newstaff` | rsprox 234/03275, 237/01098, 227/00073 (Dramen staff), 235/03329 (Ancient sceptre), 229/02346 (Twinflame staff) |
| Wands on a melee style | 2566 `unarmed_punch` | rsprox.com, rev 241, c16ac862f61549bda93b1ec202095cef@2610 (Kodai wand, one swing); the other wands follow it |
| Ivandis and Blisterwood flails | 1713 `m2_rod_of_command` | rsprox 226/01637, 227/00102, 237/01140 |
| Godswords | Slash 3847, Crush 3846 `godwars_godsword_crush` | Wiki: every godsword |
| Granite maul | 2714 `granite_maul` | Wiki: Granite maul; rsprox 232/03142 |
| Elder maul, Barrelchest anchor, Colossal blade | 3454 `brain_anchor_attack` | rsprox 224/01542, 233/00476 (Elder maul); Wiki: the other two |
| Abyssal bludgeon, bone club | 1309 `bone_club` | Wiki: both |
| Torag's hammers, Glacial temotli | 1332 `torag_crush` | rsprox 229/02600; 237/01140 |
| Blackjacks, Crystal and Corrupted sceptres | 2512 `blackjack_crush` | rsprox 227/01757 (Willow blackjack), 234/03285, 237/01158 (the sceptres) |
| Flowers, Trollweiss, Golden tench | 2518 `flower_attack` | Wiki: each |
| Skis | 1115 `forget_glass_chink` | Wiki: Skis |
| Brine sabre | Slash 3551, Stab 3552 | Wiki: Brine sabre |
| Sulphur blades, Slash | 8895 `varl_sulphar_blades_06` | rsprox 237/01140 |
| Thunder khopesh, Slash; Sunlight spear, Stab; the dogsword, Slash (Leagues) | 2526 `sickle_slash`; 10043; 3847 | rsprox 234/03276; 234/03299; 234/00829 |
| Shortbows | 2693 `arrowlaunch2` | rsprox 227/00075, 227/00083, 227/00086, 237/01156: plain, maple, yew, magic and bone; 237/04096: Webweaver bow |
| Willow shortbow, longbows, composite bows, Twisted bow, Scorching bow | 2700 `longbow` | rsprox 227/00075, 237/01156 (willow), 227/01756 (Twisted and Scorching bow), 227/00572 (Scorching bow); Wiki: Magic comp bow, Scorching bow |
| Crystal bows, Bow of Faerdhinen, the Gauntlet's bows | 1352 `crystal_bow2` | rsprox 226/01703 (Bow of Faerdhinen), 234/03285, 234/03276 (the Gauntlet's); Wiki: Crystal bow, Bow of Faerdhinen |
| Crossbows; Dorgeshuun crossbow | 2695 `crossbow`; 1081 `DTTD_bone_crossbow` | Wiki: Armadyl crossbow; rsprox 227/00089 (rune); 227/00075 (Dorgeshuun) |
| Light and Heavy ballista; Silvthrill ballista | 2699 `javelin`; 11985 | Wiki: each; rsprox 239/04288 (29 shots) |
| Morrigan's javelins, their special too; Eclipse atlatl | 2699 `javelin` | rsprox.com, rev 241: e08077a543814b2bb45aa8cee6ad104b@10306 (special), @10311 (throw); c16ac862f61549bda93b1ec202095cef@2391, @2394 (atlatl) |
| Darts and blowpipes; knives, Blisterwood stake | 2696 `dart`; 2707 `throwingknife` | rsprox 227/00090, 227/00550 (rune knives); 239/04288 (Blisterwood stake, 245 throws) |
| Thrownaxes, Toktz-xil-ul, chinchompas | 2706 `throwingaxe` | rsprox 227/01863 (rune thrownaxe), 227/01768 (Toktz-xil-ul), 227/01755, 237/01156 (chinchompas) |
| Tonalztics of Ralos | uncharged 7940; charged 2706, then 7945 as it reaches the target, 40 cycles later and 2 more for each tile | rsprox 224/01433; 237/01161 (55 throws at 1 to 7 tiles) |

The cache's `shortbow` (2702) is in none of rsprox.net's recordings that were searched (562); no weapon uses it.

**Without a source**, so left as they were: the Smash of a two-handed sword (2503), the stab of a sickle (2501; the cache also has an
unused `sickle_stab`, 2527) and the Dragon knife's special (2696). The cache also names sounds for a bone dagger, a Keris, a bone spear and
the Tzhaar-ket-om that no recording has; those weapons have their family's.
The charged glaive's flight is unchanged too: live throws it out and back (237/01161, projectile 2729 twice), ours one way.

## Held stances and special-attack animations

The idle stance (`standAnim`/`walkAnim`/`runAnim`) of every weapon in `item-gameplay.json`,
and the animation each special attack plays, were audited against the real game's player
appearance packets in [audits/weapon-animations.md](audits/weapon-animations.md). That audit
also lists the 127 weapons no recording could confirm and the specials whose plugin is
still unverified.

### From rsprox captures

The weapon view of the capture index (attacks with each weapon equipped, special attack off). Ids are the rev 241 cache's for the names.

| Weapon | Captured | Was | Recordings |
| --- | --- | --- | --- |
| Scythe of Vitur (all versions) | `scythe_of_vitur_attack` 8056; block `human_scythe_block` 435; stand `scythe_of_vitur_ready` 8057 | the scythe type's 414 / 382 / 2066 | 36 of 38 (Leagues worlds) |
| Osmumten's fang | `human_osmumtens_fang` 9471 | the sword type's | 32 of 34 |
| Venator bow | `human_weapon_bow_venator01_shoot` 9858 | the bow's 426 | 11 of 11 |
| Blisterwood flail | `ivandis_flail_attack` 8010 | the staff's | 21 of 21 |
| Wolfbane | `stab_wolbanedagger` 6095 | the sword's | 4 of 4 |
| Soulreaper axe | `ancient_axe_crush` 10172 (slash styles: `ancient_axe_slash` 10171) | the battleaxe's | 9 of 11 |
| Zombie axe | slash `godwars_godsword_zamorak_player` 7004; crush `battleaxe_crush` 3852 | scalar 7004 overrode Smash | slash 22 of 26; Smash rec 3227 (rev 232) |
| Sunlight spear | `league_5_spear_shield_stab` 11931 (slash: `_slash` 11932) | the sword's | 3 of 3 |
| Hallowed flail | `human_weapons_hallowed_flail01_attack01` 14244, sound 1713 | none (no type) | 2 of 2 |
| Infernal tecpatl | `human_infernal_tecpatl_attack` 13763, sound 11456 | none (no type) | 1 (Leagues world) |
| Daggers (type) | `human_sword_stab` 386 | `human_blunt_spike` 400 for every style | adamant and rune dagger, 4 |
| Crossbows (type, on NPCs) | `xbows_human_fire_and_reload_pvn` 7552 | 4230 | rune, dragon and sunlight crossbow, 15 |
| Ballistas (type, on NPCs) | `ballista_attack_pvn` 7555 | 7218 | heavy ballista, 2 |
| Chinchompas (type) | `human_chinchompa_attack_pvn` 7618 on NPCs; `human_chinchompa_attack` 2779 on players | 288 / 282 / 281: `unicorn_walk`, `spider_death`, `spider_block` | 4 |
| Axes (type) | `human_axe_hack` 395 for chop, hack and block | `human_blunt_pound` 401 for every style | dragon axe, 4 of 6 |

Recording [3227](https://rsprox.net/download/3227), revision 232: the same player equips
`zombie_axe` at tick 3552 (equipment update), selects Chop at 3679, and attacks
with 7004 at 3688; after `com_mode` changes 1 -> 2 at 3763, the attack at 3765 uses
`battleaxe_crush` 3852. The subsequent Block attacks return to 7004. The item now stores
per-attack-type animations, as the Soulreaper axe already does; no battleaxe-wide style
or accuracy changes are needed. Cache revision 242 confirms both sequence names.

The captures also confirm, unchanged: the Abyssal whip, the two-handed swords' slash, the Elder maul, the Dragon dagger, Arkan blade, Thunder khopesh and Emberlight's slash, the Noxious halberd, the shortbows' and longbows' 426, and the Toxic blowpipe.

**Inferred rather than captured:**
- **Scimitars' Lunge:** 386 (`human_sword_stab`), seen in game (#461). It had been the slash, 390; the captures never had a scimitar on Lunge.
- **Daggers' slash style:** 390 (`human_sword_slash`, as the stab-sword types' slash). Only their stab was in the captures.
- **Stance sets from the cache's animation names:**
  - Soulreaper axe: `ancient_axe_idle` / `_walk` / `_run`;
  - Venator bow: `human_weapon_bow_venator01_*`;
  - Blisterwood flail: `ivandis_flail_*`;
  - Sunlight spear: `league_5_spear_shield_*`;
  - Hallowed flail: `human_weapons_hallowed_flail01_*`;
  - Dinh's bulwarks: `human_dinhs_bulwark_*`;
  - Colossal blade: `human_weapon_giant01_ready` / `_walk` / `_run` (9460/9461/9459), added among the Giants' Foundry animations it was released with. It had been on the two-handed swords' stance (#461). Its attacks stay the two-handed sword's: the giant set has no attack or block of its own.

  Turn and side-step animations without their own name use the walk.
- **Dinh's bulwark's Pummel:** `human_dinhs_bulwark_crush` 7507 (Pummel is a crush attack; `_bash` is its special).

## Cosmetic forms

A weapon with an ornament kit, a dye or a paint is its plain weapon with another look (Wiki: Ornament kit). `plugins/items/CosmeticWeapons.plugin.js` makes every weapon in `plugins/items/data/ornament-kits.json` stand in for its plain one (`ItemAliases`), so it has the same special attack, cost, ranged weapon and weapon profile. An id with an entry of its own keeps it. Add a new form to the JSON, not to the specials. The Deadman forms from the Armageddon weapon scroll (Armadyl godsword, voidwaker, volatile Nightmare staff and dark bow (Deadman)) are separate ids the scroll is taken to Nigel for, not an ornament kit used on the weapon; their weapons' specials list them in their own `itemIds`, and `DeadmanCosmetics.plugin.js` also registers their aliases and switches them at Nigel once unlocked. The Annihilation weapon scroll switches the Toxic staff (Deadman, charged 33036 and uncharged 33035), crystal armour pieces (active and inactive, every Elven colour and the base, Hefin included) and the Bow of Faerdhinen (c) (33021); the Armageddon cape fabric switches the four imbued god capes, which count as god capes for Charge and the battle mages. Crystal pieces return to the default Meilyr/Hefin form when switched back. Unprotected PvP deaths normalise Deadman cosmetics to their plain forms: a weapon's normal form drops for the killer (the Volatile Nightmare staff splits into the Nightmare staff and Volatile orb as its plain form does), a crystal piece or bow becomes its plain form and goes to the victim's grave as the plain piece does, and the capes break as `broken-items.json`. Deadman weapons are `ItemAliases` of their plain weapons, so the charged Toxic staff (Deadman) casts Magic Dart and counts as a Zamorak item in the God Wars Dungeon.

Item data (`item-gameplay.json`) is still per id: `tests/cosmetic-weapon-specials.test.cjs` compares every worn form with its plain item and names the differences the game itself has.

Some forms have an animation of their own, because an animation can draw the held weapon itself (`replaceheldright`):

- the ornamented godswords' specials: 7645, 7643, 7641 and 7639, one above the plain sword's (cache `ags/bgs/sgs/zgs_special_ornate_player`; Wiki, Armadyl godsword (or), Changes);
- the Blazing blowpipe's shot: 10656 (cache `snakeboss_blowpipe_attack_ornament`; a live recording has a player shooting with it).

Not done: the Rune crossbow (or) and the Heavy ballista (or) have animations in the cache too (`human_xbows_league03_attack`, `ballista02_attack` and `ballista02_special_attack`). No recording was found of a player using them, so both still play the plain weapon's.

## Arrow launch graphics

The bow shows the arrow being drawn: the ammunition's `<ammo>_arrow_launch` spotanim (live OSRS with the twisted bow: `dragon_arrow_launch`, slot 1, height 96; the projectile `ii_dragon_arrow_normal_projanim` follows at cycle 41). Dragon arrows used `double_dragon_arrow_launch` (1111) for every bow, which drew two arrows: they now use `dragon_arrow_launch` (1116). The dark bow, which fires two, uses each arrow's `double_<ammo>_arrow_launch` (1104-1112) through its profile's `doubleStartGraphic`.

Every player's launch graphic goes in slot 1 (arrows, darts, knives, thrownaxes), so it shows along with a spell's impact in slot 0, and a special's own launch takes its place there, as does the Eclipse atlatl special's graphic. The Tonalztics of Ralos' and rosewood blowpipe's special graphics aren't recorded and are still in slot 0. Three are recorded in slot 0: the ogre bow's (243), the training arrows' (806) and the venator bow's (2289).

## Not covered yet

- **Bladed staffs (Jab, Swipe, Fend):** no capture. They keep the staff animations they had (401 / 406).
- **Staffs, wands and sceptres** attack with spells, and spells use their cast animations. The captures' main rows for them are the player blocking. The Warped sceptre's `pog_warped_sceptre_attack` (10501) is captured but not used: its attacks are spells.
- The Warped sceptre spell uses `VFX_WARPED_SCEPTRE_CAST` (10500), with cast/projectile/impact spotanims 2567/2569/2568 and charge-count varbit `CHARGES_WARPED_SCEPTRE_QUANTITY` (16155), from the client gameval definitions. Its 4-tick speed, 7-tile range (9 on Longrange), 62 Magic requirement, and base max-hit formula are from the [OSRS Wiki item page](https://oldschool.runescape.wiki/w/Warped_sceptre), not another RSPS.
- **Weak captures, left alone:** banners (`human_banner_spike`, 3 recordings, one style), the Twinflame staff.
- **Weapons outside the captures' coverage** keep their type's animations. 69 weapons have attacks in 3 or more recordings; the rest need a capture or the Wiki.

## Remaining ranged and magic checks (PR #797)

- [Dark bow](https://oldschool.runescape.wiki/w/Dark_bow?action=raw) and
  [its BH variant](https://oldschool.runescape.wiki/w/Dark_bow_(bh)?action=raw): both arrows
  roll independently and use the bow profile's separate hit delays. Ordinary Descent rolls
  zero to its boosted maximum, then clamps to the guaranteed minimum and 48 dragon-arrow
  cap; BH rolls minimum to maximum, with minima 7/10. Seeking dragon arrows use Descent of
  Dragons and their successful ordinary hits have a minimum of 3. Painted, LMS, BH,
  corrupted and Deadman bows share ammunition and special registration. The dark bow's
  ordinary range is 10 tiles. The BH bow now refuses attacks outside approved contexts.
  Castle Wars, the Fight Pit and the actual combat ring inside a player-owned house
  answer a shared custom-event query using their own area/room data. Daimon's Crater,
  Clan Wars, Soul Wars and Clan Hall rings have no implementation to approve them yet;
  unrestricted wilderness, lobby, ordinary POH tiles and unrelated PvP areas stay blocked.
- [Hit delay](https://oldschool.runescape.wiki/w/Hit_delay?action=raw): Snapshot now creates
  two single-arrow hits a tick apart. Chainhit uses captured projectile 258, launch delay 41,
  heights 40→36, angle 0 and progress 11. Initial flight is `max(10, 5*(distance+1))`
  client cycles; each bounce starts at the previous arrival and takes `10+3*distance`,
  using the Chebyshev gap between occupied footprints. RSProx recordings
  [1851](https://rsprox.net/download/1851), [1856](https://rsprox.net/download/1856) and
  [1863](https://rsprox.net/download/1863) (revision 227, Leagues V) show a four-target
  timeline 41→61→77→99→118 and overlapping 3×3 bosses bouncing in 10 cycles. They also
  show animation 1068, launch graphic 257 at height 96 and sound 2528 per hit. Only one
  thrownaxe is consumed for the entire chain. Its five-target cap includes the primary
  (50% maximum energy), and unused opponents are picked randomly, as the Rune thrownaxe
  page's cited Mod Ash answers specify. Damage still uses the existing primary hit-delay
  rule; the door-support targets in the Leagues capture do not establish a general new
  primary impact-delay rule.
- [Ammunition](https://oldschool.runescape.wiki/w/Ammunition?action=raw): ballista javelins
  already use the common 20% break, floor-drop and Ava's recovery path; the regression now
  actually selects BALLISTA. Salamander tar is consumed in **all three** styles, with the
  matching tar required for Scorch and Blaze as well as Flare. Flare and Blaze have no hit
  delay, as the Wiki Hit delay page specifies.
- [Chinchompa](https://oldschool.runescape.wiki/w/Chinchompa_(weapon)?action=raw): accuracy
  uses heavy ranged defence. The NPC loader now preserves the dump's light/standard/heavy
  bonuses and rolls cache each category separately; weapon profiles select the category.
- [Morrigan's throwing axe](https://oldschool.runescape.wiki/w/Morrigan%27s_throwing_axe):
  Hamstring uses the existing movement drain modifier to multiply actual drain by six for
  one minute; repeated hits refresh a single expiry instead of stacking drain tasks.
- [Toxic blowpipe](https://oldschool.runescape.wiki/w/Toxic_blowpipe?action=raw): Toxic
  Siphon remembers its damage roll before the target-HP cap, so a killing 40 roll against a
  4 HP target heals 20. Ordinary venom still requires an accurate positive hit.
- [Staff of the Dead](https://oldschool.runescape.wiki/w/Staff_of_the_Dead): the main text
  and its cited Mod Ash answer give **1/7** rune saving. The comparison table still says
  1/8; the cited direct answer takes precedence. Offensive spells only; Kodai remains 15%.
- Power of Death IDs were checked with cache revision 241 `dump:seq` and `dump:spotanim`
  and its gamevals: dead 7083/1228, light 7967/1516, balance 3652/1733, **charged toxic
  1720/1228** (1719 is explicitly the uncharged animation).
- [Ancient sceptre](https://oldschool.runescape.wiki/w/Ancient_sceptre?action=raw): plain
  and locked sceptres now apply the 10% improved ancient effects through the existing
  `magic:hit-effects` event: poison severity 11/22, shadow drain 11%/16.5%, blood healing
  27.5%, ice freeze 8/17/26/35 ticks. These values are listed in that page's Passive
  effect table; [Smoke spells](https://oldschool.runescape.wiki/w/Smoke_spells?action=raw)
  supplies the unchanged 1/8 poison chance. The plugin modifies the base spell's effect
  multiplier rather than cancelling/replacing its callback. Its NPC-only Shadow
  supplement runs through `magic:hit-effects-applied` after the base callback and all
  quest vetoes. [Ice spells](https://oldschool.runescape.wiki/w/Ice_spells?action=raw)
  gives base durations of 8/16/24/32 ticks and rounds the 10% enhancement down. These
  now use `freezeTicks` directly, preserving exact durations and the existing immunity.
  Its cache supplies +10% magic damage. Tests also
  verify Kodai's +15%, every normal wand's 4-tick melee profile, and the actual
  [3rd Age bow](https://oldschool.runescape.wiki/w/3rd_Age_bow) data (the Wiki redirects
  “3rd age longbow” to that bow).
- The four quartz sceptres ([Blood](https://oldschool.runescape.wiki/w/Blood_ancient_sceptre?action=raw),
  Ice, Smoke and Shadow ancient sceptre, cache `ancient_sceptre_<quartz>` and their `_trouver`
  (l) copies) keep the same 10% passive ("Like its predecessor..."), and every sceptre in
  `Autocasting.ancientSceptres()` autocasts Ancient Magicks from the Ancient staff's list.
  The blood ancient sceptre lets Blood spells overheal "up to 10% over the player's base
  Hitpoints"; the Wiki's 99 → 108 example fixes the cap at floor(max × 1.1). The heal runs
  on from the caster's Hitpoints before the base heal, and a higher brew boost is kept.
  The [Ice sceptre](https://oldschool.runescape.wiki/w/Ice_ancient_sceptre?action=raw) adds 10%
  to the additive magic accuracy percentage for Ice spells against a target a freeze would take
  hold on now (no freeze or freeze immunity running, and freezable by `CombatFactory.freezeTicks`'
  own rules: resistance below 100% and no `"combat:unfreezable"` flag). Known but not modelled yet: the
  [Smoke sceptre](https://oldschool.runescape.wiki/w/Smoke_ancient_sceptre?action=raw)'s 20%
  healing reduction for 6 seconds (10 ticks) on poisoned targets hit by Smoke spells (tsps has no
  healing-reduction effect). The
  [Shadow sceptre](https://oldschool.runescape.wiki/w/Shadow_ancient_sceptre?action=raw)'s Shadow spells
  also lower Strength and Defence, each unless it is already lowered, by the Attack drain's own 11%
  (rush, burst) or 16.5% (blitz, barrage) (Wiki: Shadow spells, revision 15008756).
- [Zuriel's staff (bh)](https://oldschool.runescape.wiki/w/Zuriel%27s_staff_(bh)?action=raw)
  (`ZurielsStaff.plugin.js`, activated cache id 27920 only): standard and Ancient Magicks
  offensive spells cast in 4 ticks, hand casts included (the page has no autocast-only rule,
  unlike the harmonised Nightmare staff); Arceuus spells are left at their own speed. Ancient spells: Ice +10%
  accuracy (added to the additive magic accuracy percentage, which the page doesn't settle),
  Blood heal ×1.5, Smoke poison ×2 (10/20 → 20/40) and Shadow Attack drain ×2, through
  `magic:hit-effects`' effect multiplier. Ice freezes are unchanged. The Bounty Hunter
  activation (5M coins), Uncharge and the allowed-areas rule are not modelled.
- [Black salamander](https://oldschool.runescape.wiki/w/Black_salamander?action=raw)
  explicitly defines Bonus as the hidden salamander bonus (92), with equipment magic
  damage applied afterwards. The existing shared formula already does this; a regression
  verifies that +15% gear takes the level-99 Blaze base of 24 to 27. Gear is not added to
  the hidden Bonus term. Actual OSRS [rsprox recording 1607](https://rsprox.net/download/1607)
  (13 October 2024, revision 225) establishes the visuals: red salamander 10147, combat-style
  varp 43 set to 2 at tick 506, then Blaze at ticks 508/513 sends attacker spotanim **952**
  in slot **1**, height **104**, delay 0, sequence reset **65535**, and sound **740**.
  Target hits arrive at 509/514 with no projectile, map animation or target spotanim.
  Adding projectile and impact effects would contradict this capture. Scorch uses the same
  attacker flame with animation 5247/sound 738; Flare uses the flame with reset 65535/sound
  736. Tar 10144 decrements for every captured attack: 1000 to 996 across four Scorches, 995
  after Flare, then 994/993 after two Blazes. Raw recording logs contain account information
  and are intentionally excluded from the repository.
- The wand of the praesul is a RuneScape 3 item; neither the OSRS Wiki wand list nor this
  cache has one. No unrelated item or invented identifier was added.

## Reported holding stances (#2382)

The Nightmare staff family uses cache sequence `human_nightmare_staff_ready` (4504).
Crimson kisten uses its cache-named `human_weapons_crimson_kisten_ready01/walk_f/run_f/def`
(14251/14252/14254/14257). Fang and its wearable variants use ready animation 809: official
[RSProx1779](https://rsprox.net/download/1779), tick 3674 and repeated later appearance updates,
equips Fang (or), item 27246, in identKit slot 3 (29294 minus 2048) and sends
BAS 809/823/819/820/821/822/824. The SDK exposes these appearance fields even when the default
text transcript filters omit them.

These are canonical `item-gameplay.json` stances. `sync-weapon-types` preserves non-default
stances through `hasHumanStance`, so rerunning it does not replace these sets with category
majorities. Wearable variants are checked against the active cache in `weapon-data` tests.

## Hallowfell cleave

[Hallowfell](https://oldschool.runescape.wiki/w/Hallowfell) uses its cached two-handed sword
styles, six-tick speed and ordinary melee reach. `Hallowfell.plugin.js` adds up to two other
unique enemies whose footprints touch the five adjacent tiles around the attacker's current
facing. A large primary receives one hit; a large secondary is selected once. The primary's
multicombat zone determines whether the attack spreads, and every secondary must pass the
shared attack, ownership, private-area and multicombat checks. Cleaves can reach over fences
without requiring a separate walking route, as the Wiki describes.

Every hit rolls its own accuracy. Each secondary rolls up to half its own target-specific
maximum, rounded down, using `PendingHit`'s integer maximum splitting before flat armour, HP
caps and combat XP. It is not half the primary's damage. A primary miss does not cancel the
secondary rolls. Demonic Pacts still changes the primary's ordinary two-handed reach; the
secondary arc stays adjacent to the player.

`server/tests/area-attacks-target-zone.test.cjs` exercises the real cache, complete plugin
resolver registry and native hit queue. Its supplied actors, forced accuracy and maximum-roll
checkpoints cover geometry, independent misses, damage/XP, protection, flat armour and the
Leagues range hook. No rendered game client or retail Hallowfell capture was used; the
mechanics follow the Wiki and [cleaving guide](https://oldschool.runescape.wiki/w/Hallowfell/Cleaving_guide).
