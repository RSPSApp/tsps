# Block sounds

A 0 on a player makes a sound, and live picks it by what the struck player wears. Before this, every 0 played 511.

## Who hears it

| Listener | Sound | Delay |
| --- | --- | --- |
| The struck player | one of the set's sounds, privately | 20 |
| The player who dealt the 0 | one of the set's sounds, privately | 0 |
| Anyone else | nothing | |

- One sound for each 0 shown, also beside damage in the same hit. A two-hit special that lands two 0s makes two.
- The same for a 0 from an npc, which nobody but the struck player hears.
- Nothing without a hitsplat (a splash), and nothing for a poison or venom splat.

## Attacks with an impact sound of their own

Some npc attacks land with their own sound, and then the struck player hears neither a block sound nor a hurt voice for that hit.
Live plays **one a tick**, in place of the sound of the first hit that lands, whoever dealt it; the tick's other hits keep their
usual block sound or hurt voice (two rocks: 243/970784 tick 7415; two spines: 227/00551 tick 4803; two snails' acid: 227/910356
tick 748). So a mage's 0 landing just before a spine's 11 makes no block sound, and the 11 has its hurt voice (227/00083 tick 5940).

| Attack | Sound | Recorded | Ours |
| --- | --- | --- | --- |
| Aberrant, abhorrent and deviant spectres | 273 `goo_hit` | 242/920226 ticks 2457 and 2461, 231/03023 tick 6837 | `impact-sounds.json` |
| Rocks of thrower trolls, ice troll females, the Ice Troll King and the thrower of the troll drink crate | 860 `stone_impact` | 243/923509 tick 5429, 227/01858 tick 9295, 243/970784 tick 7627, 235/00948 tick 9256 | `impact-sounds.json` |
| Temple Trekking's giant snails | 1184 `acid_burn` | 227/01875 tick 11549, 227/910356 tick 735 | `impact-sounds.json` |
| The Tok-Xil's spines | 1184 `acid_burn` | 227/00551 ticks 269 and 882 | its own plugin puts it on the hit as `impactSound` |
| The Whisperer's ranged and magic attacks | 7316, 7343 | 229/911000 ticks 76 and 271, 226/01703 tick 15883 | its own plugin plays it and marks the hit `silentImpact` |

They explain nearly every recorded 0 without a block sound: of 11,455 single 0s with known worn items and none, 11,392 have one of
these sounds or the Whisperer's tentacles' 7301 in the same tick. The repugnant spectre has no recording, so it isn't in the file.

## Which sound

`server/plugins/combat/data/block-sounds.json`, read by `server/plugins/combat/BlockSounds.PlayerHitSounds.js`:

1. **The shield decides.** Defenders, spirit shields, books and other things held that aren't shields leave it to the body armour,
   as an empty hand does.
2. **Then the body armour**, and with none, 511.
3. Within each: the item's recorded row, then the first rule whose name pattern matches, then 511.

Head, legs, hands, feet and weapon make no difference. This explains all 988,212 recorded single 0s with a
block sound whose worn items are known (557 recordings in an older format weren't read).

| Sounds | Cache name | Recorded on |
| --- | --- | --- |
| 511 | `human_block` | nothing worn, robes, blessed d'hide |
| 2811-2815 | `leather_hit` | leather, studded, d'hide, Verac's, Moons armour, Xerician, Lunar torso |
| 2841-2845 | `blade2` | Bandos, Armadyl, Torva, Masori |
| 2766-2770 | `sword_hit2` | crystal body, void, black platebody |
| 2831-2835 | `swordclash3` | rune platebody, obsidian, fighter torso |
| 2826-2830 / 2796-2800 | `swordclash3_mail` / `dragon_mail` | rune / dragon chainbody |
| 2816-2820 | `steel2_mail` | mithril chainbody, Shayzien body (5) |
| 2772, 2777-2780 | `steel` | mithril platebody, Proselyte, Varrock armour 4 |
| 2751-2755 | `blade4` | elemental shield, Runefest shield |
| 2756-2760 | `wood_armour3` | wooden, snakeskin and d'hide shields, splitbark body |
| 2746-2750 | `swordclash6` | rune kiteshield, Armadyl and Bandos kiteshields, rune heraldic shields, mirror shield, V's shield |
| 2958-2962 | `dragon_shield` | anti-dragon, dragonfire and dragon square shields |
| 2963-2967 | `granite_shield` | granite shield, Malediction ward, Elidinis' ward, Toktz-ket-xil |
| 1980 | `wood_armour3` (one sound) | Neitiznot shield |

The data file has the rest, each with its number of hits and recordings, and up to two of those recordings with a tick.

## What the rules stand on

No item param, enum or DB row ties an item to its sounds. The cache's `synth` DB table does sort the shield sounds by material
(`synth_shields`: bronze, iron, steel, black, mithril, adamantite, rune, dragon, stone, wood), and every material recorded
on a shield agrees with it. So a metal's square shields, kiteshields and heraldic shields use its folder, and the god kiteshields use rune's. **Steel** is the only one of them without
a recording.

The same table's body armour folders do **not** match the recordings (a recorded adamant platebody plays the mithril folder's
sounds), so they aren't used: a body without a recording plays 511, trimmed versions included, since the black platebody and
its gold-trimmed version differ. Rules for bodies cover only Barrows pieces in every state of wear and the Gauntlet's bodies.

An evenly random pick from the set is ours: the recorded counts are close to even, but the weights aren't known. That the
attacker hears the struck player's set is an inference too: other players' armour isn't in the recordings, but attackers hear
sets their own armour never makes.
