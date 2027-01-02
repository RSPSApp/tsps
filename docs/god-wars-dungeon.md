# God Wars Dungeon

The God Wars Dungeon and its four generals (General Graardor, Kree'arra, Commander Zilyana, K'ril Tsutsaroth), built from the OSRS Wiki, rsprox captures (https://rsprox.net/database) and the cache. Nex and the Ancient Prison are a plugin of their own (docs/nex.md); Zaros's essence is kept here with the others. It is one plugin, `server/plugins/bosses/GodWars.plugin.js`, with one unit per part in `server/plugins/bosses/godwars/` and its data in `godwars/data/godwars.json`.

## Layout

| File | What it owns |
| --- | --- |
| `Common.GodWars.js` | The data, the factions, essence, the generals' kill counts, small helpers. |
| `Rules.GodWars.js` | The pure access rules (boulder, entrance rope, boss doors). |
| `Dungeon.GodWars.js` | The dungeon as one multi-combat Area: the overlay, the way in and out, essence, aggression, resetting empty chambers. |
| `Wilderness.GodWars.js` | The Wilderness God Wars Dungeon's cavern as an Area of its own: the followers' aggression on top of the Wilderness's rules. |
| `Chambers.GodWars.js` | The boss doors, the private chambers and the altars. |
| `Crossings.GodWars.js` | The way into each stronghold. |
| `Combat.GodWars.js` | Attacks built from captured specs, the chamber's "attack on sight", the flying monsters' melee rule. |
| `Bandos/Armadyl/Saradomin/Zamorak.GodWars.js` | Each general's and bodyguards' attacks. |
| `CombatAchievements.GodWars.js` | The generals' Combat Achievements that the fight decides. |

## Essence

OSRS calls the kill count "Essence" in the dungeon, and so does tsps.

| What | How |
| --- | --- |
| Overlay | `godwars_overlay` (406) at overlay_atmosphere while in the dungeon or a private chamber. It draws the counters from their varbits itself. A tick after a player has left all of these and Nex's prison and chambers it closes, and only it: another feature's fade or overlay in the slot stays. |
| Counters | `godwars_counter_armadyl` 3973, `_bandos` 3975, `_saradomin` 3972, `_zamorak` 3976. |
| Earning | One per follower of a god killed; generals and bodyguards count (Wiki). Followers are id ranges in the data file. |
| Limit | 4,000 (Wiki). |
| Kept | On logout (Wiki). |
| Cleared | When the player leaves the dungeon. As captured, the counters drop to 0 on the way back down the entrance rope. |

## Aggression

Every monster in the dungeon attacks on sight, whatever the player's combat level, unless the player wears something of its god; one item per god is enough (Wiki). The generals and bodyguards ignore god items and attack anyone who comes into their chamber, and nobody outside it (`Common.outsideChamber`): in rsprox 234/801 and 234/3282 (Grid Master world 679) a player waits a tile outside each of the four doors, and no general turns to them. Ours: the door's own tile counts as inside.

A chamber is a scripted public arena, so `Combat.engage` gives its general and bodyguards the existing `combat:no-retreat` flag when the area claims them: a player crossing the room cannot outrun the ordinary aggression leash and leave the boss walking home. Followers are not flagged - they still attack on sight through `npcAggression`, but keep the normal leash. The chamber's own reset when it empties (`Dungeon.resetChamber`) and the private instance's arena rules are unchanged.

### The Wilderness dungeon

The followers of the Wilderness God Wars Dungeon attack by the same rule (`Common.followerAggression`): "Like the main God Wars Dungeon, all monsters in the dungeon are aggressive to any player unless they have equipped at least one item that is devoted to their god. The entire area counts as the Wilderness." ([Wiki](https://oldschool.runescape.wiki/w/Wilderness_God_Wars_Dungeon)). Its large cavern (3008-3071, 10112-10175, plane 0) is an area of its own that runs the Wilderness plugin's rules (`wilderness:rules`) for everything else. It is multi-way combat (Wiki; rsprox 1463 has the multi-way varbit 4605 on there), and the aviansies can't be hit in melee without a halberd or salamander, as in the main dungeon ("Flying monsters" below). It isn't part of the main dungeon: no essence, overlay or `godwars:kill`.

### Flying monsters

Kree'arra, his three bodyguards and the aviansies fly (`flying` in the data file; the Wiki's "flying" attribute, 94 in the cache's param 50). In melee only a halberd or a salamander reaches them, the swamp lizard included, in both dungeons (`Combat.deniesMelee`). That goes for a special attack that deals magic damage too, as the Voidwaker's ([Kree'arra](https://oldschool.runescape.wiki/w/Kree%27arra)). Armadyl's spiritual warriors, rangers and mages don't fly (attribute 89, spectral): each one's Wiki page says, under its changes of 25 June 2025, that they "can now be hit with all melee attacks".

The refusal is "The Aviansie is flying too high for you to attack using melee." (rsprox 227/910288, and the Wiki's [Aviansie](https://oldschool.runescape.wiki/w/Aviansie)). Kree'arra and his bodyguards have names of their own, so theirs has no "The". This page always gave "Kree'arra is flying ..." as captured, but not where; Dawn's shows it too ("Dawn is flying too high for you to attack using melee.", rsprox 1863 t11392). By April 2026 Dawn's line had become "It's flying too high to hit using melee." (rsprox 1143, revision 237); no recording found shows an aviansie's since.

The eldritch nightmare staff's special reaches a flying monster only with an autocast spell chosen, and is refused with the same line without one ([Eldritch Nightmare staff](https://oldschool.runescape.wiki/w/Eldritch_Nightmare_staff)). The special's method answers `reachesFlyers(player)`; the rules of the other flying monsters (Dawn, Vespula and her soldiers, the Fractured Archive's Guardian, the Armadylean guard) ask it too.

Not done: the Wiki says that a refused melee attack makes an aviansie attack the player.

### God items

Each god's `protectionItems` in the data file is the Wiki's protection table for it ([God Wars Dungeon](https://oldschool.runescape.wiki/w/God_Wars_Dungeon), "God equipment", read 28 October 2026), written as the cache's item names and compared without case. Zaros's list (`ancient`) is there too. The same list drives aggression, the altar's Prayer boost, `godwars:kill`'s `godItems` and anything else that calls `godItemCount`.

- **Variants:** a cache name that is a listed name plus a bracketed suffix counts as that item: `(or)`, `(l)`, `(u)`, `(uncharged)`, `(Deadman)`, `(g)`, `(t)`. The Wiki sends these pages to the base item's page, and those pages say the item counts (Craw's bow, Thammaron's sceptre, the Holy Scythe of Vitur, the halos, Monk's robe (t)). Versions with another name are listed by it: "Sara's blessed sword (full)" (12808) and "Toxic staff (uncharged)" (12902), which the Wiki keeps on their listed item's page without saying in words that they count; the four quartz ancient sceptres (the Zaros page's list) and Echo virtus (its own pages).
- **Ids:** the painted heraldic helm and kiteshield and the god rune scimitars are called "Rune heraldic helm", "Rune kiteshield" and "Rune scimitar" in the cache, the same names as the other crests' copies and the plain scimitar. These go in `protectionItemIds`: `poh_helmet_saradomin_rune` 8488, `poh_shield_saradomin_rune` 8738, `rune_scimitar_saradomin` 23332, and 8494, 8744 and 23334 for Zamorak. The god books without their pages are all called "Damaged book", and each counts for its god (Wiki, each book's page): 3839 Saradomin, 3841 Zamorak, 12607 Bandos, 12609 Armadyl, 12611 Zaros. The table names only the rune helm and kiteshield, so the steel and adamant painted copies are not listed.
- **No keywords:** the Wiki has no "anything with the god's name" rule, so names aren't matched by keyword. The name keywords used before missed the books, symbols, blessings and the god's other items. They also counted items the table leaves out: the Corrupted armadyl godsword and the Saradomin and Zamorak banners.

This needs a generic core hook: `Area.npcAggression(player, npc)` returns false (never), true (always, past the level and tolerance checks) or null (the usual rules).

## The way in

| Step | What happens | Source |
| --- | --- | --- |
| Boulder | Troll Stronghold (Dad defeated); 60 Strength or Agility. | Wiki |
| Little crack | Troll Stronghold (Dad defeated) and 60 Agility, no XP. From the op: +1 the screen fades out (`fade_overlay` 174, script 948 `[0, 255, 0, 0, 50]`) and the health overlay is hidden, +3 `godwars_human_crawling` (7041), +6 the teleport from (2899, 3713) to (2904, 3720), +7 the fade overlay closes. No message. The north crack (2904, 3719) mirrors it back to (2899, 3713); not captured. The refusal below 60 Agility is live's "You need an Agility level of 60 to do that." from other checks; not captured here. | rsprox captures 224/01461 t167-174, 234/00801 t374-381, 234/03279 t1944-1951 (league); Wiki |
| Hole | The first visit ties a rope (varbit `godwars_entrance_rope` 3966, kept for good). After that: "You climb down the rope.", the ladder animation (828), the move to (2882, 5311, 2) a tick later. | capture |
| Rope back up | Back to the surface by the hole. | |

## The Wilderness dungeon's Strength route

Boulder NPC 6621 at 3053,10165,3 needs 60 Strength, which can be boosted, and gives 5.5 XP going in (Wiki). Crevice 26767 at 3049,10165,3 behind it leads to 26769 at 3035,10158,0 (cache map). No capture moves the boulder or uses these two crevices, so these tiles are inferred: the boulder's landings 3052,10165,3 and 3055,10165,3, read off the corridor's collision, and the crevice landings 3034,10158,0 and 3050,10165,3, on each crevice's facing side, as the captured crevice at 3066,10142 lands. The Agility route is `gwdJuttingWall`.

## Strongholds

All need a level of 70 (Wiki). Strength, Ranged and Agility go by the real level, as they "cannot be boosted"; Hitpoints by the current one, which the Wiki's Ice bridge page says can be. Ticks count from arrival.

| Stronghold | Crossing | Captured |
| --- | --- | --- |
| Bandos | Big door (26461), with a hammer, an Imcando hammer, any warhammer or the elder maul (Wiki), worn or in the pack | Gong animation 7214, or the cache's own `godwars_hammer_gong_*` for each of the others (unrecorded). It has none for Statius's warhammers, which show 7214 (ours); at +3 sound 71 and a step west. From the west side the door just opens. |
| Armadyl | Pillar (26380), crossbow and mithril grapple | "You fire your grapple at the pillar..."; at +1 `dorgesh_xbow_swing` 6067, grapple spot 1036, sounds 2928 and 3503, the pillar's swing 6072; exact-moves at +4 (cycles 15-29) and +5 (0-21); "...and swing safely to the other side." Without a grapple: "You need a mithril grapple-tipped bolt with a rope to do that." One use in 25 breaks it (agility-shortcuts.md). |
| Saradomin | Two rocks (26561, 26562), a rope each | Tie-rope spends a rope and sets `godwars_saradomin_rope1/2` (3967/3968) for good. Climb-down: "You climb down the rope.", the move a tick later. The ropes back up are in loc-teleports. |
| Zamorak | Ice bridge (26518) | A swim (6993, sound 3862) at +3, out at +8: "Dripping, you climb out of the water." Going north also "The extreme evil of this area leaves your Prayer drained." and Prayer drops to 0. |

## Boss doors

The cache's door is a multiloc on varbit `godwars_entrance` (11708): 0 shows Open / Peek, 1 shows Open (normal) / Open (private) / Peek. OSRS sets it with the Hard Combat Achievements; here everyone gets it at login.

| Option | What happens | Source |
| --- | --- | --- |
| Open (normal) | 40 essence is spent, or 35, 30, 25 or 15 with the Hard, Elite, Master or Grandmaster Combat Achievements tier claimed and its points still held (Wiki, Combat Achievements; `combatTiers` in `godwars.json`): "The door devours the life-force of 40 followers of Bandos that you have slain." Short of essence, an ecumenical key melts into the door: "Your ecumenical key melts into the door." The door swings open for two ticks (26506 and 26507 in place of the door) and the player is moved inside. | key message, door locs and timing: capture; the essence line: OSRS text, no capture |
| Locked | "This door is locked by the power of Armadyl! You will need to collect the essence of at least 40 of his followers before the door will open." | capture (15 there, the Grandmaster tier's number; each player's own number here) |
| Ironman | While someone is in the shared chamber: "There appears to be someone fighting in there already. As an Ironman, you'd do better with your own room." | capture |
| Open (private) | The same essence or key, plus 150,000 coins (the Hard tier's price, for everyone below it too), 125,000 with Elite, 100,000 with Master and 75,000 with Grandmaster (Wiki). `godwars_fader_init` (343) fades the overlay; a tick later the chamber is rebuilt and the player is inside; varbit `godwars_instance` (11709) is 1 there. | capture |
| Peek | "You peek inside the door and see no adventurers in the room." With someone inside, the count (our wording). | capture |
| From inside | Open lets the player out. | |

### Private chambers

A `TemplatedInstanceArea` per player, a copy of the cache map around the chamber on every plane, unturned, as captured for Bandos (13x9 chunks from chunk 352, 663). The other three use a box of the same size around their chamber. The general and bodyguards spawn from `npc-spawns.json`'s rows in the chamber and come back 150 ticks after they die. Leaving by the door or the altar, teleporting, dying or logging out ends the chamber; logging out (or a server stop) leaves the player outside the door. A death leaves the grave outside the door, as in the shared chamber ([gravestones.md](gravestones.md#deaths-in-an-instance)).

### Shared chambers

The world's spawns. The generals and bodyguards respawn after 150 ticks (Wiki). Once nobody is left in a chamber, its general and bodyguards heal and their Defence is restored (Wiki: "If all players leave, his health and stats will be reset").

## Altars

| Option | What happens | Source |
| --- | --- | --- |
| Pray | In combat: "You cannot pray at the altar while in combat." (spam). Once every 10 minutes: "The gods blessed you recently. They will ignore your prayers for another N minutes." (game message; 938 ticks after a prayer it said "another minute", and a pray 1202 ticks after one succeeded, local 1000381 t5902/t6840/t7104). Otherwise `human_pray` (645), sound 2674, Prayer to the maximum plus one per item of the god worn, and "You recharge your Prayer." (spam). Varbit `godwars_altar_delay` (4099, steps of 100 ticks) goes 0 -> 10, sent by BuffTimers from `godwars:altar-prayed-at`. The Ancient Prison's altar sets the same varbit, so the five altars share one cooldown. | rsprox captures locals 1000381, 1000402 (Bandos), 1000361 (Saradomin), 1000343/1000349/1000367 (Nex), rev 227 (league worlds); Wiki |
| Teleport | Out of the chamber to one tile past the door's outer tile (`door.landing`: Bandos (2861, 5354, 2) at local 1000402 t26539, Saradomin (2910, 5265, 0) at local 1000361 t11609; Armadyl and Zamorak unrecorded, ours takes the same step), in combat too; a private chamber ends. Ticks from the cast: 0 `human_castteleport` (714), `teleport_casting` (111, height 92) and area sound 200 (range 5); +1 busy; +3 `minimap_state` 2, `fade_overlay` (174) opened with script 948 `[0, 0, 0, 0, 0]` (straight to black) and the health overlay hidden; +5 the landing with the animation reset; +6 minimap and busy back, the God Wars overlay (406) in the fade's place, "You are teleported to a place of relative safety." Live lands through a holding tile at +4 (3370, 5147, 2); ours moves once. The Nex altar is the same, to (2897, 5203, 0). | rsprox captures local 1000402 t26530 (Bandos), 1000343 t26715, 1000349 t2047, 1000367 t1482 (Nex), rev 227; Wiki |

## The fights

Animations, spot animations, projectiles and sounds are from the captures. Projectiles keep the captured launch cycle, arc (angle), start offset (progress) and heights; their flight grows per tile as measured (for example Steelwill 46 + 10 per tile, Grimspike 46 + 5). A projectile attack's hit lands as the projectile does, a melee hit on the attack's tick. Kill counts: "Your General Graardor kill count is: N." (captured) on varps `total_bandos_kills` 1504, `_armadyl_` 1503, `_saradomin_` 1505, `_zamorak_` 1506.

| NPC | Attacks |
| --- | --- |
| General Graardor | 2/3 melee (7018, sound 3871, 60); 1/3 a ground slam (7021, spot 1203, projectile 1202) on everyone in the chamber, 15-35, only in melee range (Wiki). |
| Sergeants | Strongstack melee (6154, sound 469); Steelwill magic (7071, spot 1216, projectile 1217, sound 3868); Grimspike ranged (7073, spot 1219, projectile 1220, sound 3841). |
| Kree'arra | One animation (6980, sound 3870) throwing a ranged tornado (1199, 69) or a magic blast (1200, 21, against Ranged defence) at everyone in the chamber; the captures show them equally often. Each wind attack can knock a victim a tile back, away from him: rsprox-801 shows a one-tile move east off the door wall, with the stunned animation (848), spotanim (80) and area sound 2727 (range 10, on the victim's tile) on the attack tick, independent of the damage dealt. Spotanim 80 counts about 38% of wind attacks across four captures (140/313 in 801, 225/743 in local 1000337, 492/1223 in 1000339, 197/462 in 1000492 — 1054/2741), so ours rolls 2 in 5 per victim as the attack starts, tries north/south first then east/west (the captured order in local 1000492), and in a corner both tiles away are blocked so the victim stays put while the animation, spotanim and sound still play. The victim is walked the tile on the attack tick with no placement (live's knock is a teleport, recorded at local 1000337 t5516 → walk click t5517 running that tick): a placement would cancel both sides' combat for a tick in this engine — the victim's attack on him and his own next attack (he would fall off his 3-tick interval), and clicks made on the knock tick or the next would be lost — so, as live, both attacks keep going through a knock and clicks take effect. While nobody in the chamber is targeting him he flies up and claws instead (6981, sound 3892, the cache's `godwars_armadyl_avatar_claw_attack`; max 25, Wiki infobox — the strategies page says 26; "magical melee" per the Wiki, so it rolls against Magic defence), walking into melee range first; the pick is re-evaluated while it is pending, so a player who starts targeting him after it is not clawed. The claw is recorded beside the player at local 1000337 t4544 and local 1000492 t1263, each with its hit on the same tick and sound 3892 (two samples, so the sound is likely rather than proven). |
| Flock | Skree magic (6955, spot 1194, projectile 1201, impact 1195); Geerin ranged (6956, projectile 1192); Kilisa melee (6957). Melee only reaches them with a halberd or salamander: see "Flying monsters" below. |
| Commander Zilyana | Melee range only; half melee (6967, sound 2503, 27), half a magic strike (6970, sound 3856, target spot 1221) for 10-20 (Wiki). |
| Her bodyguards | Starlight melee (6376, sound 3888); Growler magic (7037, spot 1182, projectile 1183); Bree ranged (7026, spot 1185, projectile 1190). |
| K'ril Tsutsaroth | 2/3 melee (6948, sound 3866, 46), 1/3 magic (6950, spot 1224, projectile 1225, 10-30), both only against players in melee range (Wiki, K'ril Tsutsaroth/Strategies: "his magic attack can only be used against players in melee range"; captures a3e3932 and 801 likewise show both at footprint distance 1). Against Protect from Melee, one melee attack in nine is "YARRRRRRR!": 35-49 through the prayer, half the Prayer points drained (Wiki; the drain line itself is recorded in a3e3932). |
| His demons | Tstanon melee (64, sound 397); Zakl'n ranged (7077, spot 1222, projectile 1223); Balfrug magic (4630, spot 1226, projectile 1227). |

`npc-combat-defs.json` had the human punch and block (422/424) for Kree'arra, Zilyana and K'ril and a generic death sound; they now have their own animations and captured death sounds (Graardor 3838, Kree'arra 3839, Zilyana 3860, K'ril 3864, the sergeants 471). Wingman Skree's attack is the cannon (6955), not Geerin's spear.

Where sounds were played at the same moment by two bodyguards in every capture (Armadyl's and Saradomin's ranged and magic guards attack together), which sound belongs to which is a guess.

## Combat Achievements

`CombatAchievements.GodWars.js` judges the 23 tasks of the four generals that aren't plain kill counts. The rules are the cache's descriptions and the Wiki's page of each task; what follows is what those leave open.

- **A fight** is one spawn of a general, from when it appears. An emptied shared chamber heals its general, and the next fight is a new one.
- **When.** "Finish off ..." completes as the killing hit lands, for whoever dealt it. That isn't recorded for a general; it comes from other monsters' tasks with the same wording (227/00552 t13831, 227/00083 t21236). "Kill ..." completes at the death, on the kill count line's tick and right after it, for the player with the kill, as in the recordings below. Ourg Freezer II's failure line is recorded too: "You have failed Ourg Freezer II: General Graardor attacked someone." (224/01461 t33).
- **Recorded**, all in Leagues V private chambers: Yarr No More, then Demonic Defence (227/910356 t16387), Demon Whisperer (227/910356 t19174, 227/910394 t7125), Ash Collector (227/910394 t8460), Feather Hunter (227/910372 t4646), Swoop No More (227/910372 t4948, 227/910525 t1082), Defence Matters (227/910414 t5139), Ourg Killer (227/910435 t27990) and Reminisce (227/910492 t5912).
- **Without leaving the room.** A private chamber ends when its player leaves, so the 15, 20, 30 and 50 kill tasks count that chamber's kills, whatever the total: Ourg Killer, Ash Collector and Feather Hunter came on its 15th, 20th and 30th (227/910435, 910394, 910372). Defence Matters is two in a row in one (227/910414: the second kill in a new chamber).
- **Without taking damage** is hits of 1 or more; a blocked hit or a 0 doesn't fail it.
- **Own damage only** (Wiki). Recoil, Vengeance, the Voidwaker's special and any thrall but a zombified one fail Reminisce. Anything but demonbane spells fails The Bane of Demons, and anything but a salamander fails The Worst Ranged Weapon, thralls included in both. The ancient godsword's sacrifice fails Reminisce too, which fits 227/910492: 23 kills with what looks like its hit of 25 gave no task, and the first without one did. A burn or a cannonball counts as neither weapon nor spell (Ours).
- **Not attacking.** An attack on Zilyana fails Moving Collateral; an attack on Kree'arra, or only targeting him, fails Collateral Damage. Barrages and chinchompas aimed at a bodyguard, recoil and Vengeance are fine, and so are thralls (Ours: the Wiki doesn't name them).
- **Ourg Freezer** counts a freeze landing with the killing hit. Ourg Freezer II fails for everyone in the chamber as soon as Graardor starts an attack on anyone.
- **Demonbane Weaponry II** takes the greater demon task's set: demonbane weapons and spells, holy water and the purging staff. Another spell cast with such a weapon in hand doesn't count. The scorching bow's special deals only burn damage, so a kill by it doesn't count either (Ours); its ordinary shots do.

Ours, with nothing to go by: a kill is judged as of the killing hit, so what lands on the player while the general falls doesn't fail it; a sergeant's damage from then until the next kill does start Defence Matters over; with several players in the shared chamber, The Worst Ranged Weapon looks only at the damage of the one who gets the kill.

## Testing

`::essence [amount] [god]` (administrators) sets one god's essence (bandos, armadyl, saradomin, zamorak or ancient), or every god's; with no amount it sets 40.

## Not done

- Kree'arra's battle cries ("Skreeeee!", "Kraaaw!"): recorded three times in rsprox-801 while others fought in the room, but neither the trigger nor the rate is known.
