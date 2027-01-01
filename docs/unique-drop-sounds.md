# The sound of a unique drop

Nex and the bosses released since the Phantom Muspah play `sotn_muspah_unique_loot_02` (6765) to the player whose loot holds one of their uniques. The Wiki's sound effects page has it as "a sound effect that plays for receiving unique drops from bosses released since Phantom Muspah", and the file is on the pages of most of the bosses below. Nex is older than that, and her page doesn't have it: hers is from the recordings. The other older bosses recorded with a unique are silent (rsprox 787, 801, 820, 829, 3282, 3359 and 3376, Grid Master worlds: the God Wars generals, Vorkath, the Corporeal Beast, Zulrah, Artio, Venenatis).

The list is `server/plugins/bosses/data/unique-drop-sounds.json` (each boss's cache name, its uniques and the delay in client cycles); `server/plugins/bosses/UniqueDropSounds.plugin.js` plays it. One sound, however many uniques the loot holds.

## When it plays

| Loot | Event |
| --- | --- |
| Loot that lands on the ground | `npc-drops:placed`, unless the loot was `lost` with a player who died with the boss |
| Loot a boss hands over itself (Araxxor's harvest, the Royal Titans' claim) | `npc-drops:report` |
| A share a boss lays down outside the drop table's own roll (a helper at the public Scurrius, each player at the Hueycoatl and at Nex) | `unique-drops:given` { `player`, `npcId`, `drops` } |

Three have their own: Yama's two sounds ([yama.md](yama.md)), the Lunar Chest, whose sound takes the place of the chest's ([moons-of-peril.md](moons-of-peril.md)), and a sea monster's bounty (`skills/sailing/porttasks/Bounty.PortTasks.js`).

## What is recorded

579 rsprox recordings were read tick by tick, among them every one that rsprox.net's search has with the sound (62). It isn't only for loot: 62 of its uses in the first 562 are a dossier being opened, and 10 a bounty at sea. For kills with their kill count line, the ones with the sound against the ones without:

| Boss | With | Without | The loot with the sound |
| --- | --- | --- | --- |
| Nex | 6 | 32 | Torva platebody and platelegs, Nihil horn, Zaryte vambraces, Ancient hilt (rsprox 806 ticks 1921 and 3462, 807 ticks 462, 1197, 4217 and 5951, Grid Master worlds); Nihil shards and another player's Torva are silent |
| Phantom Muspah | 63 | 98 | Frozen cache, Ancient icon, Venator shard, Charged ice; Ancient essence is silent |
| Duke Sucellus | 16 | 57 | the shared set below |
| The Leviathan | 61 | 249 | the shared set below |
| Vardorvis | 35 | 111 | the shared set below |
| The Whisperer | 8 | 9 | the shared set below |
| Scurrius | 64 | 254 | Scurrius' spine |
| Amoxliatl | 15 | 26 | Pendant of ates, Glacial temotli |
| The Hueycoatl | 6 | 3 | Hueycoatl hide (rsprox 837 tick 965, 3274 tick 7044, 3399 ticks 1109, 1429 and 1786, 3400 tick 288, Grid Master worlds) |

- The shared set: the vestige and the gold ring that stands for a step towards it, Chromium ingot, Virtus, the Executioner's axe pieces, Awakener's orb, Ancient blood ornament kit, the tablet and the quartz.
- Araxxor: an Araxyte fang and the Jar of venom, delay 30, as the corpse is harvested (rsprox 1156 tick 3115, Leagues VI; 788 tick 1613, Grid Master; 550 tick 21729 and 1768 tick 18472, Leagues V).
- Royal Titans: at the claim, delay 30 (rsprox 3402 ticks 911, 2180 and 2340; the Mystic vigour and Deadeye scrolls 3398 ticks 466 and 726; Grid Master worlds).
- Elder custodian stalker: each of seven Antler guards has it (rsprox 4190, Leagues VI, ticks 1572, 2635, 3372, 3401, 6129, 7634 and 7747); its 780 other kills there are silent, the Broken antler and the Alchemist's signet among them.
- Brutus: Mooleta and the Bottomless milk bucket, on normal worlds.
- Lunar Chest: 6765 in place of the chest's 2655 with Blue moon tassets (rsprox 1104, tick 26839); 2655 with ordinary loot (ticks 24762 and 27157).
- Yama: 10224, delay 30, with a piece of Oathplate armour or the Soulflame horn (5 of 5); 6765 with the dossier. The shards were only recorded together with a dossier (rsprox 799 tick 5178, Grid Master); that they have it alone is the Wiki's.
- Silent though newer than the Muspah: Doom of Mokhaiotl's uniques at the claim (rsprox 3340, ticks 4189 and 4711), the Fortis Colosseum's (3285 tick 13196, 1150 tick 24641, 1156 tick 11409) and the Tormented Demons' (1756 ticks 5384 and 5437).
- Recorded in Leagues, not built: an echo orb of the player's own, from older bosses too (rsprox 1158 ticks 2246 and 9699, 1144 tick 5302, Leagues VI; 1754 tick 5374, 86 tick 22228, Leagues V), and the echo bosses' own items (1161 ticks 9094 and 15090, 1150 tick 6852, 1754 tick 7894, 89 ticks 8415 and 15740).

## Ours

- From the Wiki alone, whose pages for these monsters have the sound: the Shellbane gryphon's Belle's folly, the frost dragons' Dragon metal sheet and Draconic visage.
- From the boss's other uniques, with no recording of their own: Nex's Torva full helm, Brutus' Cow slippers, the Hueycoatl's wand and tome, the Shellbane gryphon's Jar of feathers (as Araxxor's jar), the mature custodian stalker's and the Ancient Custodian's Antler guard (as the elder's).
- A Lunar Chest opened again (a claim the inventory had no room for) plays 2655.
- Yama's loot with both kinds of unique plays 10224 only.
- Pets, the Maggot King and the Mad Angel are left out: no source has the sound for them.

Brutus is a free-to-play boss, so the plugin runs on free worlds too.

`server/tests/unique-drop-sounds.test.cjs` checks a unique and an ordinary drop of each boss, `server/tests/unique-drop-sounds-f2p.test.cjs` Brutus on a free world.
