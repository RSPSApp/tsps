# NPC respawns

How long a killed NPC is gone before it is back at its spawn.

## Live (rsprox recordings)

A return is counted when the recording shows the whole of it: the NPC's death animation, its removal, and the same NPC
added again under the same index with `jump=true`, which is a spawn in view and not an NPC walked up to. The wait runs
from the removal to the return.

- **One wait per NPC id.** 356 NPCs have a wait seen at least 5 times in at least 2 main-game recordings: 146,148 of
  their 146,281 returns come after exactly that wait. The other 133 are mostly more than twice as long.
- **None of them is 25,** the wait every NPC without a value of its own had here. The most common are 29 (79 NPCs),
  14 (66), 49 (59), 24 (35) and 34 (34).
- **A tick under the round number.** Nearly all of them are one short of a multiple of five: a man's cycle is 25 ticks,
  of which he is gone 24. The Wiki's respawn time for a man is 25.
- **A league world takes a third of the cycle, rounded down:** `floor((wait + 1) / 3) - 1`. 79 of these NPCs also have a
  league wait that passes the same bar (Raging Echoes in revision 227, Demonic Pacts in 237 and 238), and all 79 fit
  it. So no NPC needs a league value of its own.

The ones killed most, with some that players meet early. "Ours" is the wait before these values were used. Every
row is in `npc-captured-respawns.json`, with its counts and its first recorded return.

| NPC | Id | Recorded wait | Ours | Returns after that wait | First of them | League |
| --- | --- | --- | --- | --- | --- | --- |
| Rat | 2854 (`rat`) | 2 | 25 | 200 of 200 in 32 | 224/1448 tick 339 |  |
| Kalphite Worker (Stronghold Slayer Cave) | 956 (`kalphite_worker_strongholdcave`) | 15 | 25 | 6,677 of 6,677 in 75 | 241/911554 tick 8752 |  |
| Hellhound (Stronghold Slayer Cave) | 105 (`hellhound_strongholdcave`) | 15 | 25 | 6,449 of 6,453 in 108 | 241/911550 tick 6475 | 4 (208 of 208, 237/4066 tick 25) |
| Bloodveld (Stronghold Slayer Cave) | 486 (`slayer_bloodveld_strongholdcave`) | 19 | 25 | 4,338 of 4,341 in 147 | 242/911961 tick 149 | 5 (420 of 420, 227/100 tick 686) |
| Basilisk | 417 (`slayer_basilisk`) | 14 | 25 | 4,213 of 4,216 in 72 | 241/911576 tick 2566 | 4 (15 of 15, 227/90 tick 4254) |
| Ice warrior | 2841 (`icewarrior`) | 29 | 25 | 4,086 of 4,086 in 70 | 241/911498 tick 2548 |  |
| Cockatrice | 419 (`slayer_cockatrice`) | 14 | 25 | 3,947 of 3,948 in 62 | 241/900105 tick 2825 |  |
| Wolf | 110 (`pack_wolf_whiter`) | 89 | 25 | 3,867 of 3,867 in 26 | 241/911540 tick 9599 |  |
| Minotaur (Stronghold of Security) | 2481 (`sos_war_minotaur`) | 14 | 25 | 3,702 of 3,702 in 16 | 240/911348 tick 853 | 4 (98 of 98, 227/1723 tick 9755) |
| Ogre | 2096 (`ogre2`) | 29 | 25 | 2,764 of 2,764 in 33 | 241/911571 tick 5737 |  |
| Dagannoth (Catacombs of Kourend) | 7259 (`kourend_dagannoth1`) | 29 | 25 | 2,537 of 2,538 in 34 | 230/352 tick 1429 |  |
| Hobgoblin | 3286 (`rimmington_hobgoblin_unarmed_1`) | 34 | 25 | 2,204 of 2,204 in 39 | 224/1434 tick 18905 |  |
| Fire giant (Catacombs of Kourend) | 7251 (`kourend_firegiant1`) | 29 | 25 | 1,826 of 1,826 in 62 | 231/3023 tick 7831 |  |
| Otherworldly being | 2843 (`otherworldly_being`) | 19 | 25 | 1,757 of 1,757 in 26 | 232/424 tick 17712 |  |
| Harpie Bug Swarm | 464 (`slayer_harpiebugswarm`) | 24 | 25 | 1,729 of 1,729 in 27 | 241/911517 tick 2144 |  |
| Greater demon (Catacombs of Kourend) | 7244 (`kourend_greater_demon1`) | 29 | 25 | 1,696 of 1,697 in 38 | 242/912028 tick 7896 |  |
| Ghoul | 289 (`ghoul`) | 34 | 25 | 1,611 of 1,611 in 31 | 230/362 tick 5796 |  |
| Pyrefiend | 433 (`slayer_pyrefiend_1`) | 14 | 25 | 1,542 of 1,542 in 70 | 241/900107 tick 6957 |  |
| Mountain troll | 936 (`death_troll_melee1`) | 49 | 25 | 1,521 of 1,521 in 62 | 241/911497 tick 814 |  |
| Al-Kharid warrior | 3292 (`al_kharid_warrior`) | 24 | 25 | 1,448 of 1,448 in 9 | 240/911353 tick 816 |  |
| Turoth | 429 (`slayer_turoth_child`) | 14 | 25 | 1,355 of 1,356 in 45 | 230/2952 tick 1291 |  |
| Maniacal monkey (hunting area) | 7118 (`mm2_maniacal_monkey_maze`) | 1 | 25 | 1,331 of 1,331 in 4 | 241/900138 tick 294 |  |
| Grizzly bear | 2838 (`brownbear`) | 49 | 25 | 1,253 of 1,253 in 15 | 224/1445 tick 419 |  |
| Giant bat | 2834 (`bat`) | 34 | 25 | 1,172 of 1,172 in 18 | 231/3062 tick 1302 |  |
| Lesser demon | 2007 (`lesser_demon3`) | 29 | 25 | 1,054 of 1,054 in 57 | 241/911514 tick 14155 |  |
| Moss giant | 2091 (`mossgiant2`) | 29 | 25 | 885 of 885 in 44 | 230/361 tick 5766 | 9 (220 of 220, 227/75 tick 16915) |
| Greater Nechryael (Catacombs of Kourend) | 7278 (`kourend_nechryael`) | 14 | 25 | 875 of 886 in 32 | 242/912054 tick 3634 | 4 (279 of 279, 237/1144 tick 8842) |
| Hill Giant | 2101 (`giant4`) | 29 | 25 | 718 of 718 in 30 | 232/426 tick 2433 | 9 (59 of 59, 227/91 tick 1445) |
| Cow | 2790 (`cow`) | 44 | 25 | 470 of 481 in 31 | 224/1445 tick 899 | 14 (28 of 28, 227/70 tick 2339) |
| Man | 3106 (`man`) | 24 | 25 | 81 of 84 in 28 | 229/2392 tick 802 | 7 (52 of 53, 227/69 tick 154) |
| Dungeon rat (Clock Tower) | 3607 (`clocktower_rat`) | 24 | 25 | 30 of 30 in 6 | 242/912009 tick 11462 |  |
| Melzar the Mad | 823 (`melzar_the_mad`) | 29 | 30 | 7 of 7 in 7 | 240/911378 tick 4102 |  |

## Ours

`NPCDeathTask.remove` takes the NPC out of the world on tick T and `NPCRespawnTask` adds it on T + wait, so our wait is
the recorded one. `NpcDefinitionLoader` takes it from:

1. `respawn` in `npc-combat-defs.json` (hand-set; 0 disables it);
2. the NPC's row in `npc-captured-respawns.json`;
3. 25.

`npc:respawn-ticks` then lets a plugin change it: the league rule above is `respawnNpc` in
`plugins/modes/league/Passives.LeagueMode.js`, for every NPC with a respawn.

`npc-captured-respawns.json` is written by `scripts/rsprox-npc-respawns.mjs` and not edited by hand:

    node scripts/rsprox-npc-respawns.mjs <folder with <revision>/<recording>.txt transcripts>

An NPC gets a row when one wait has at least 5 returns in at least 2 recordings and makes up at least 80% of its
returns. League, Deadman, tournament, beta and other special worlds are left out. `--league --out <file>` measures
league worlds, to compare. Two runs over the same transcripts write the same file.

## Not covered

- 363 NPCs were seen returning on a main world without passing the bar: too few returns, one recording, or waits that
  differ (a woman, 3111: 24 in 6 of 8). They keep their hand-set wait or 25.
- The league wait of a common rat has only two returns behind it (1 and 8 ticks); by the rule it is 1 here.
- Hand-set waits from the Wiki may be a tick long, as Melzar's 30 was. They stay until a recording has the NPC.
- Bosses and quest NPCs brought back by their own plugin keep that plugin's time.
