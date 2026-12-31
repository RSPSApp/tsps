# The sound of a unique drop

The bosses released since the Phantom Muspah play `sotn_muspah_unique_loot_02` (6765) to the player whose loot holds one of their uniques. The Wiki's sound effects page has it as "a sound effect that plays for receiving unique drops from bosses released since Phantom Muspah", and the file is on the pages of most of the bosses below. Older bosses have none.

The list is `server/plugins/bosses/data/unique-drop-sounds.json` (each boss's cache name, its uniques and the delay in client cycles); `server/plugins/bosses/UniqueDropSounds.plugin.js` plays it. One sound, however many uniques the loot holds.

## When it plays

| Loot | Event |
| --- | --- |
| Loot that lands on the ground | `npc-drops:placed`, with the piles that landed: nothing for loot lost with a player who died with the boss |
| Loot a boss hands over itself (Araxxor's harvest, the Royal Titans' claim) | `npc-drops:report` |
| A share a boss lays down outside the drop table's own roll (a helper at the public Scurrius, each player at the Hueycoatl) | `unique-drops:given` { `player`, `npcId`, `drops` } |

Three have their own: Yama's two sounds ([yama.md](yama.md)), the Lunar Chest, whose sound takes the place of the chest's ([moons-of-peril.md](moons-of-peril.md)), and a sea monster's bounty (`skills/sailing/porttasks/Bounty.PortTasks.js`).

## What is recorded

562 rsprox recordings read in full, tick by tick: 405 ticks with the sound, in 46 of them. For kills with their kill count line, the ones with the sound against the ones without:

| Boss | With | Without | The loot with the sound |
| --- | --- | --- | --- |
| Phantom Muspah | 40 | 44 | Frozen cache, Ancient icon, Venator shard, Charged ice; Ancient essence is silent |
| Duke Sucellus | 16 | 57 | the shared set below |
| The Leviathan | 61 | 249 | the shared set below |
| Vardorvis | 35 | 111 | the shared set below |
| The Whisperer | 8 | 9 | the shared set below |
| Scurrius | 18 | 81 | Scurrius' spine |
| Amoxliatl | 15 | 26 | Pendant of ates, Glacial temotli |
| The Hueycoatl | 1 | | Hueycoatl hide (rsprox 837, tick 965, Grid Master) |

- The shared set: the vestige and the gold ring that stands for a step towards it, Chromium ingot, Virtus, the Executioner's axe pieces, Awakener's orb, Ancient blood ornament kit, the tablet and the quartz.
- Araxxor: an Araxyte fang, delay 30, as the corpse is harvested (rsprox 1156, tick 3115).
- Royal Titans: at the claim, delay 30 (rsprox 3402, ticks 911, 2180 and 2340).
- Brutus: Mooleta and the Bottomless milk bucket, on normal worlds.
- Lunar Chest: 6765 in place of the chest's 2655 with Blue moon tassets (rsprox 1104, tick 26839); 2655 with ordinary loot (ticks 24762 and 27157).
- Yama: 10224, delay 30, with a piece of Oathplate armour or the Soulflame horn (5 of 5); 6765 with the dossier or the shards.
- Silent: Doom of Mokhaiotl's uniques at the claim (rsprox 3340, ticks 4189 and 4711).

## Ours

- From the Wiki alone, whose pages for these monsters have the sound: the Shellbane gryphon's Belle's folly, the frost dragons' Dragon metal sheet and Draconic visage.
- From the boss's other uniques, with no recording of their own: Brutus' Cow slippers, the Royal Titans' two prayer scrolls, the Hueycoatl's wand and tome.
- A Lunar Chest opened again (a claim the inventory had no room for) plays 2655.
- Yama's loot with both kinds of unique plays 10224 only.
- Pets, the Shellbane gryphon's Jar of feathers, the Maggot King and the Mad Angel are left out: no source has the sound for them.

`server/tests/unique-drop-sounds.test.cjs` checks a unique and an ordinary drop of each boss.
