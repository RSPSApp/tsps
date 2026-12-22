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

Of the recorded ticks with a single 0 and no other hit, about 1,327,600 have exactly one block sound and 17,600 have none. Two thirds
of the silent ones are in recordings where most 0s are silent; why isn't known, so ours always plays one.

## Which sound

`server/plugins/combat/data/block-sounds.json`, read by `server/plugins/combat/BlockSounds.PlayerHitSounds.js`:

1. **The shield decides.** Defenders, spirit shields, books and other things held that aren't shields leave it to the body armour,
   as an empty hand does.
2. **Then the body armour**, and with none, 511.
3. Within each: the item's recorded row, then the first rule whose name pattern matches, then 511.

Head, legs, hands, feet and weapon make no difference. This explains all 1,148,740 recorded single 0s whose worn items are known.

| Sounds | Cache name | Recorded on |
| --- | --- | --- |
| 511 | `human_block` | nothing worn, robes, blessed d'hide |
| 2811-2815 | `leather_hit` | leather, studded, d'hide, Verac's, Moons armour, Xerician |
| 2841-2845 | `blade2` | Bandos, Armadyl, Torva, Masori |
| 2766-2770 | `sword_hit2` | crystal body, void, black platebody |
| 2831-2835 | `swordclash3` | rune platebody, obsidian, fighter torso |
| 2826-2830 / 2796-2800 | `swordclash3_mail` / `dragon_mail` | rune / dragon chainbody |
| 2756-2760 | `wood_armour3` | wooden, snakeskin and d'hide shields, splitbark body |
| 2746-2750 | `swordclash6` | rune kiteshield, mirror shield, V's shield |
| 2958-2962 | `dragon_shield` | anti-dragon, dragonfire and dragon square shields |
| 2963-2967 | `granite_shield` | granite shield, Malediction ward, Elidinis' ward, Toktz-ket-xil |

The data file has the rest, each with its number of hits and recordings, and up to two of those recordings with a tick.

## What the rules stand on

No item param, enum or DB row ties an item to its sounds. The cache's `synth` DB table does sort the shield sounds by material
(`synth_shields`: bronze, iron, steel, black, mithril, adamantite, rune, dragon, stone, wood), and every material recorded
on a shield agrees with it. So a metal's square shields and kiteshields use its folder. **Steel** is the only one of them without
a recording.

The same table's body armour folders do **not** match the recordings (a recorded adamant platebody plays the mithril folder's
sounds), so they aren't used: a body without a recording plays 511, trimmed versions included, since the black platebody and
its gold-trimmed version differ. Rules for bodies cover only Barrows pieces in every state of wear and the Gauntlet's bodies.

An evenly random pick from the set is ours: the recorded counts are close to even, but the weights aren't known. That the
attacker hears the struck player's set is an inference too: other players' armour isn't in the recordings, but attackers hear
sets their own armour never makes.
