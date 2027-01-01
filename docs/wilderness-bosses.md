# Wilderness bosses

The 2023 Wilderness boss rework: Callisto, Vet'ion and Venenatis in multi-combat lairs joined by the Escape Caves, their weaker variants Artio, Calvar'ion and Spindel in singles-plus lairs, one shared entry fee, and loot split between the players who fought. Scorpia beneath the Scorpion Pit is here too. Built from the [OSRS Wiki](https://oldschool.runescape.wiki/w/Wilderness_bosses) and live rsprox captures (<https://rsprox.net/database>).

**Capture caveat (Leagues V, revisions 234–235):** the bosses' own animations, graphics, projectiles, lines, transformations and timings carry over, but damage and loot numbers are skewed by relics, so those come from the Wiki. The movement sample below specifically has revision 235.1 Grid Master headers. Recordings used: Callisto 3293, 3294, 3332, 3334, 3335; Artio 829, 3286, 3295, 3297, 3300-3302; Vet'ion 3411; Calvar'ion 3403-3409; Venenatis 3376, 3377, 3383; Spindel 3362-3382; the entrances, exits and Escape Caves 829, 3293, 3336-3338. There is no capture of Scorpia's fight or her cave.

The spider attack cycle relies on Venenatis 3376 and 3377 and Spindel 3364 and 3372, revision 235 Grid Master runs with one player fighting each boss.

The plugin is `server/plugins/bosses/WildernessBosses.plugin.js`, with its units in `server/plugins/bosses/wildernessbosses/` and its cave data in `server/plugins/bosses/data/wilderness-bosses.json`.

| File | What it owns |
| --- | --- |
| `Common.WildernessBosses.js` | Cave data, attribute keys and varbits, tick helpers, the Wilderness rules lookup. |
| `Caves.WildernessBosses.js` | Entrances, the fee, Peek, Check-Fee, exits, the six lair areas. |
| `EscapeCaves.WildernessBosses.js` | The Escape Caves' area and their air (the decay). |
| `Hud.WildernessBosses.js` | The boss health bar in the lairs. |
| `Loot.WildernessBosses.js` | Kill counts, the fee discount, and the loot split. |
| `Bears.WildernessBosses.js`, `Traps.WildernessBosses.js` | Callisto and Artio, and their bear traps. |
| `Vetion.WildernessBosses.js` | Vet'ion and Calvar'ion, their hellhounds and second form. |
| `Spiders.WildernessBosses.js` | Venenatis and Spindel, their spiderlings and webs. |
| `Scorpia.WildernessBosses.js` | Scorpia's cave, her guardians and her prayer drain. |
| `Commands.WildernessBosses.js` | `::wildboss <boss>` (to a lair's entrance), `::wildbosshp <percent>` (the nearby boss to that much life). |

## The caves

| Lair | Boss | Combat | Level | Entrance (loc) | Arrival | Exit (loc) | Out to |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Callisto's Den | Callisto 6609 | multi | 40 | Cave Entrance 47140 (3291, 3849) | (3358-3360, 10334-10336, 0) | Cave 47122 (3358, 10315) | Escape Caves |
| Hunter's End | Artio 11992 | singles-plus | 21 | Cave Entrance 47141 (3115, 3676) | (1758-1760, 11550-11552, 0) | Cave 47122 (1758, 11531) | (3115-3117, 3675) |
| Vet'ion's Rest | Vet'ion 6611 | multi | 35 | Crevice 46995 (3221, 3787), "Jump-Down" | (3295, 10203, 1) | Cave 46925 (3294, 10190, 1) | Escape Caves |
| Skeletal Tomb | Calvar'ion 11993 | singles-plus | 21 | Memorial 46996 (3180, 3683) | (1886-1888, 11545-11547, 1) | Cave 46925 (1886, 11534, 1) | (3179-3181, 3682-3683) |
| Silk Chasm | Venenatis 6610 | multi | 35 | Cave Entrance 47077 (3321, 3794) | (3423-3424, 10212-10213, 2) | Cave 47000 (3422, 10183, 2) | Escape Caves |
| Web Chasm | Spindel 11998 | singles-plus | 29 | Cave Entrance 47078 (3183, 3744) | (1630-1632, 11555-11557, 2) | Cave 47000 (1630, 11527, 2) | (3182, 3744-3746) |

- **Wilderness levels:** cache script 384 gives each lair's map square a fixed level and the Escape Caves 33 + (y % 64 - 6) * 7 / 50. The plugin answers `Wilderness.levelAt` for those squares from its data (`Wilderness.setLevelSource`). Each lair and the Escape Caves are PvP zones in `world.json`; the multi lairs and the Escape Caves are multi-combat; the singles lairs show the singles-plus icon (varbit 5961) as captured.
- **Areas:** each lair is an `Area`, and so are the Escape Caves. An actor holds one area, so they run the Wilderness plugin's own rules first (overlay, PvP, the level teleport limit), asked for through `"wilderness:rules"`. A player moved in from the surface keeps the Wilderness area while it still contains them, so the entrances put them in the lair's area themselves.
- **Entering**, as captured: the player faces the entrance and crawls (`godwars_human_crawling`); a tick later they land (`human_falling_end`) on a random tile of the arrival box. "A Dangerous Game" (track 684) plays in every lair and the Escape Caves (`UNMAPPED_AREAS` in `server/scripts/import-music-areas.mjs`, as the Wiki's music maps miss them).
- **The gate:** the Wiki locks each lair behind the medium Wilderness Diary or a Slayer boss task of that boss (a bear or spider task doesn't count). `world.json` `pluginConfig` `"WildernessBosses:requireDiary": false` turns it off. The refusal message is ours.
- **Teleports:** for 3 ticks after entering a lair the player can't teleport out, unless the hard Wilderness Diary is done (Wiki). The message is ours.
- **Logging out** in a multi lair puts the player at one of the Escape Caves' arrival points when they log back in, as leaving by any means does (Wiki).

### The fee

As captured (recording 829), with the fee unpaid:

1. A box with coins (item 1004): "You need to pay a 50,000 coin fee to enter.<br>This can be taken from your inventory, bank, or both."
2. "Pay 50,000 coins to enter?": "Yes.", "Yes, and don't ask again.", "No."
3. On paying: "<col=ef1020>You enter the cave and 50,000 coins is taken from your inventory to pay the entry fee." and varbit 14693 (`wbr_entrance_fee_paid`) 1, then the crawl. The bank's and both's messages follow the inventory's wording (not captured).

- The fee is taken only from a player still on the way in: one moved elsewhere or dying while the box or the question is up stays and pays nothing, and "don't ask again" isn't stored. One moved after paying, before the landing, stays there too; the fee stays paid for the next entry.
- The fee is shared by all six lairs and the Escape Caves. It stays paid until the player dies to another player without having left the Wilderness since their last visit to a lair or the caves; the killer then gets what they paid as loot (Wiki). A death more than 30 seconds after the last fight with a player is no player's kill, so the fee stays paid ([items kept on death](items-kept-on-death.md#long-after-the-last-fight)).
- **Discount:** each kill where the player did the most damage takes 10,000 off the next fee, up to 50,000: "Your entry fee discount has increased. It is now 10,000 / 50,000 coins." and at the top "... You now have the maximum discount." (captured). Varbit 14694 (`wbr_entrance_discount`) holds it in tens of thousands. Paying uses the discount up.
- **World setting:** `pluginConfig` `"WildernessBosses:entryFee"` sets the base fee (default: wilderness-bosses.json's 50,000). The boxes, the payment, Check-Fee and the loot a player killer gets follow it, and the discount stops at the fee when the fee is under 50,000. At `0` every entry is the silent free entry a full discount gives, no discount is earned, a player killer gets nothing, and Check-Fee says "There is no entry fee for these caves." (ours).
- **Check-Fee**, as captured when paid: "The base entry fee for these caves is 50,000 coins,<br>which you have paid. Killing wilderness bosses will<br>reduce the fee by 10,000. You have a 50,000 discount<br>towards your next fee." The unpaid and no-discount wordings are ours.
- **Peek:** with fewer than 20 kills of that boss: "You don't know this cave well enough to glean any useful information. You feel that you'll be more successful once you've killed whatever is inside, 20 times." (no kills) or "... killed the boss inside, N more times."; then "You peek into the darkness and everything seems quiet. The cave is empty." or "You peek into the darkness and can make out some movement. There is activity inside." (all captured).

### The Escape Caves

- **Ways in** (each a "Cave" 47175 on the surface, a long crawl, `human_longcrawl`, and a tick later in): (3260, 3832) to (3337, 10286); (3282, 3774) to (3358-3360, 10246); (3284, 3807) to (3360, 10273); (3320, 3830) to (3381-3382, 10286-10287). They take the fee too.
- **Ways out:** Cave 47147 (3358, 10244) to (3282-3284, 3773); Cave 47148 (3336, 10287) to (3260-3262, 3831) and (3382, 10287) to (3320-3322, 3829), crawling; Exit 47149 (3361, 10273) to (3284-3286, 3806), climbing (`human_climbing_loop`).
- **From a multi lair** the player arrives at one of the three Escape Caves points at random: (3360-3362, 10296-10297), (3341-3342, 10254-10255) or (3376-3377, 10256-10257). Blocked tiles are skipped when choosing the landing tile. Leaving the same lair within 10 seconds of the player before lands in the same area (Wiki).
- **The air** (varbit 14692 `wbr_decay_state`), only for players who came in from the surface: every 10 ticks in the caves the state goes up one; from 6 each step drains 1 Prayer point and 2% run energy, and the visit's first drain says "<col=ef1020>You feel a chill down your spine as the air in the cave weakens you, the air seems to be getting thicker over time." The state carries between visits, and through a logout in the caves. Leaving a lair into the caves resets it to 0; so does coming in from the surface 10 minutes or more after the last visit (captured: 10 minutes reset it, 1 minute did not; the exact threshold isn't known).

### The health bar

Through the BossHud plugin ([boss-hud.md](boss-hud.md)). As captured: everyone in a lair sees the boss's bar from the tick after they arrive; it follows its hitpoints and form (varp 1683 changes with Vet'ion's form); eight ticks after the dead boss is removed the values clear, and the next boss shows it again as it spawns.

## Kills and loot

As the Wiki gives it for the three main bosses (the singles lairs follow the same rules):

- Up to 10 players get drops, the top damagers. Each rolls the boss's table, with quantities scaled to their share of the damage, at least 25% of the solo amount; an Ironman under 7% of the damage gets 5%.
- Uniques are decided per kill: one roll of the unique section, given to one of those players chosen by share. The pet is rolled for each of them, kept as likely as their share.
- The top damager gets big bones and the fee discount; the others bones.
- Captured message order, four ticks into the death: "Your Artio kill count is: <col=ff0000>N</col>.", the discount, then the drops, announced to everyone in the lair: "<col=005f00>Name received a drop: 12,000 x Coins</col> <col=106f10>(Artio)</col>" (bones without the boss's name). A Slayer key or enchantment is its owner's alone ([slayer.md](slayer.md)).
- **Kill counts:** everyone rewarded gets the kill. Callisto's, Venenatis's and Vet'ion's counts are Combat Achievements' (`"combat-achievements:kill"`, so it tells the count before any task it finishes, and Peek reads it); the singles bosses keep their own, sent in varps 3761-3763 (`total_artio_kills`...), and each of their kills also counts for the main boss's Combat Achievements, as the Wiki says.
- NpcDrops hands such a kill over through `"npc-drops:claim"`; each share is rolled with `"npc-drops:roll-table"` (now with an `entryFilter`), announced as the player's own `"npc-drops:roll"` (collection log, saves, Ironman) and placed with `"npc-drops:place"`.

## Callisto and Artio

| | Callisto (6609) | Artio (11992) |
| --- | --- | --- |
| Melee (Wiki) | 35-55, halved by Protect from Melee | 15-35, a third through Protect from Melee (recorded) |
| Ranged (Wiki) | up to 31, blocked by Protect from Missiles | up to 17 |
| Roar graphic | 2352 `fx_callisto_enrage` | 2353 `fx_callisto_enrage_small` |

- **Cadence** (captured, hundreds of attacks): melee 6 ticks to the next attack, ranged 5, the orb 8; the first attack 7 ticks after the spawn (`npc_callisto_spawn01`). The Wiki's attack speeds (4 and 5) don't match the captures.
- **Melee** (`npc_callisto_attack_melee01`) on a target next to the bear, diagonals included; the same blow lands on anyone next to the target (Wiki).
- **Artio through Protect from Melee:** every one of 331 recorded hits was 4-10 ([234/829](https://rsprox.net/download/829), [3286](https://rsprox.net/download/3286), [3294](https://rsprox.net/download/3294), [3295](https://rsprox.net/download/3295)). Without the prayer the same player in the same gear took 13-30. Those are 15-35 less the 15% described under "Recorded damage" below; a third of 13-30 is 4-10, a half would be 6-15. The Wiki's Artio page only says the prayer protects partially, and its Strategies page says about 50%. The mode does not explain it: Calvar'ion's lightning is cut by a plain half in the same mode, for a player with the same relics and masteries. The gear differs there (Virtus and another max cape instead of Torva and an infernal one), and none of it is known to change a protection prayer. Callisto was never recorded with the prayer on, so his half is the Wiki's.
- **Ranged** (`attack_ranged01`, cast graphic 2349): at everyone in the lair when it can't reach. Each crescent rolls the server's NPC accuracy (Callisto Ranged 200 with +100, Artio 120 with +60, Wiki and the cache) against the player's Ranged defence; a miss is a 0. Artio's crescents dealt damage about one time in six in the recordings (the formula gives about one in eight). The melee swing has a minimum hit and never dealt 0 in the recordings, with or without Protect from Melee, so it rolls no accuracy; the orb and the traps don't either. Through Protect from Missiles all 323 recorded crescents of both bears were 0. A 10 on the landing tick of one ([234/3289](https://rsprox.net/download/3289) tick 47) is a second hit beside the crescent's 0, from the trap stepped on a tick earlier. Projectile 2350, cycles 30 to 30 + 6 per tile (from the bear's middle, plus one), heights 0 to 40, angle 10, progress 50; impact 2351 and sound 6968 delayed to its arrival.
- **Knockback orb** (`attack_magic01`): every 8-12 attacks (captured: 8-12 attacks, 50-70 ticks apart). Projectile 133 (`windblast_travel`), cycles 60 to 60 + 12 per tile, heights 40/40. It lands floor(end / 30) ticks later; unless Protect from Magic is on, everyone within a tile of the target is thrown 3 tiles away from the bear (a move with `human_troll_flyback_withsound`, sounds 6934 and 6960), and 3 ticks later takes 5, plus 15 for each tile a wall stopped them short; a trap that stops them deals the 5 and springs on them (Wiki, Artio's page).
- **Roars** at 66% and 33% (`npc_callisto_enraged01` with the roar graphic), the tick after the hit that crossed. The roar shakes off a freeze, and the next attack is 6 ticks later.
- **Traps:** from the first roar, five every 6 ticks on random open tiles up to 12 from the bear's middle: graphic 2343 with sound 6908 (range 15), the trap loc 47146 a tick later, gone 30 ticks after. Stepping on one: "<col=ef1020>The bear trap immobilizes you.</col>", `trap_bear01_activate` and sound 6891; held 3 ticks; 10-14 damage the tick after as the trap goes, or together with the orb's 5 (3 ticks after the throw) for a player the orb threw onto it. The recorded hits were 9-12 without Protect from Melee (32 traps: ten 9s, three 10s, eight 11s, eleven 12s) and 5 or 6 with it (12, all Artio's), which is 10-14 and half of that with the 15% below undone; the prayer halves the roll before the 15%. A 12 is a 13 or a 14; a 15 would show as 13, which was not seen, and a roll that reached 15 would go 32 traps without one about once in 340. The Wiki says up to 15, which 14 is within. Protect from Missiles changes nothing. In [234/829](https://rsprox.net/download/829) the same player took half from traps and a third from Artio's swing, so the third belongs to the swing. When the bear dies every trap springs (sound 6920) and goes a tick later.
- **Freezing:** both can be frozen (size alone resists nothing, docs/freezes.md); the first freeze always lands when the bear isn't frozen and the caster's magic accuracy is positive (Wiki).
- **Death:** `npc_callisto_death01`, sound 301, loot and removal 4 ticks later, back 11 ticks after that.

## Vet'ion and Calvar'ion

### Same-tick hound transition regression (2026-12-09)

The hound threshold counts damage already resolved into the boss's hit queue, so simultaneous group hits cannot collectively cross half health without scheduling the summon. Only due, resolved damage is counted; future projectiles cannot trigger the transition early. A fight already below half health with no prior summon recovers on its next hit, retaining the captured three-tick delay and 90% damage reduction. Hounds waiting in the world add queue count toward immunity too. Reset/spawn identities retire previous encounter callbacks; reset also cancels NPC-owned timers, including callbacks created before a live code update.

While his hounds live, or as he rises, a hit is a 0 from the roll and pays no damage XP (`onNpcImmune`; 3411, 3408 and 3409), a thrall's included (Wiki: "complete damage immunity"). A shot in flight as the hounds come, or made before the last one falls, lands a 0 (3409 ticks 208 -> 210, 3411 ticks 106 -> 108).

`server/tests/vetion-hound-transition.test.cjs` drives the real hit queue for both bosses and forms, including simultaneous/separate impacts, pending and registered hounds, death/deregistration and stale attacks/rebirth after a reset. Spawn count, loot, XP and the existing captured timings are unchanged.


| | Vet'ion (6611, second form 6612) | Calvar'ion (11993, second form 11994) |
| --- | --- | --- |
| Shield bash, first form | 25-35 | 13-20 |
| Shield bash, second form | 29-45 | 15-26 |
| Lightning, melee swing | 20-40 on the bolt's tile, 0-21 next to it | 17-34 on the bolt's tile, 0-16 next to it |
| Lightning, magic swing | the same | 14-21 and 0-12 |
| Hellhounds | 6613, then Greater 6614 | 12107, then Greater 12108 |

**Recorded damage.** The recordings are all from Grid Master, where the player's combat masteries take 15% off damage taken ([Wiki](https://oldschool.runescape.wiki/w/Grid_Master/Combat_Masteries)). A hit of `d` shows as `d - floor(0.15 x d)`, so it is the cut that is rounded down, not the damage. Hits of a known size show it: the orb's 5, 20, 35 and 50 came as 5 (58 times), 17 (5), 30 (3) and 43 (6), and the web's 3 as 3 (54); rounding the damage down would give 4, 17, 29, 42 and 2. In the same way Artio's 15-35 shows as 13-30 and Callisto's 35-55 as 30-47. The numbers above have that undone.

- Calvar'ion's bash, first form: 53 hits showed 12-17, so 13-20. The Wiki's "up to 26" names no form; it fits the second.
- Calvar'ion's bash, second form: thin. Six hits showed 13-22 (15-25). The top is the Wiki's 26; the bottom is the lowest hit seen.
- Vet'ion's bash, first form: thin. Eight hits showed 22-30, so 25-35; the Wiki also says up to 35.
- Vet'ion's bash, second form: thin. Thirteen hits showed 25-39, so 29-45. The Wiki's maximum is 44, which would show as 38; one hit was a 39 ([235/3411](https://rsprox.net/download/3411)).
- Calvar'ion's melee swing: 118 hits on the bolt's tile showed 15-29. Eight were lower: 12 and 13 on a player standing still, which is not explained, and six of 2-13 on a moving one, who may have been a tile off. 106 next to it showed 0-14. The 29s are above the Wiki's maximum of 26.
- Calvar'ion's magic swing: thin on the bolt's tile. Eight hits on a player standing still showed 12-18; of thirteen on a moving one, ten were in that range, one was a 7 and two were 19 and 22. 44 next to the bolt showed 0-11.
- Calvar'ion's second form: thin, but its hits next to a bolt fit the first form's numbers, not a quarter more, so both forms use the same.
- Vet'ion's lightning: thin. In the first form two hits on the bolt's tile showed 33 and 34 (39 and 40) and those next to it 0-18 (0-21). In the second, three on the tile showed 24-31 (28-36) and those next to it 0-17 (0-20), so both forms use the first form's top. The bottom of 20 is ours: half the top, as for Calvar'ion's melee swing. There are too few to tell his swings apart.

**Protection prayers.** The Wiki says they are ineffective against Calvar'ion's lightning. One recording, [235/3403](https://rsprox.net/download/3403), shows Protect from Melee halving that of his melee swing: seven hits on the bolt's tile were 7-14 instead of 15-29, and fourteen next to it 0-8 instead of 0-14. The magic swing's was not cut by Protect from Melee, nor the melee swing's by Protect from Magic, nor the bash by Protect from Melee. Protect from Magic against the magic swing was not recorded and does nothing, as the Wiki says. Neither was any prayer against Vet'ion's lightning or the bolts of the rebirth, which stay unprotected.

- **Lightning**, every attack he isn't bashing: a magic (`npc_vetion_attack_magic_01/02`, cast graphic 2344/2345) or a melee swing (`attack_melee_01/02`, graphic 2348), said aloud (19 captured lines; capitals in the second form). One bolt on or next to each player in the lair (up to 7) and 4 more within 8 tiles, shown at once (2346, orange 2347 in the second form); 3 ticks later each strikes its 3x3. Two bolts over a player are two hits, as recorded for both bosses. The rebirth's ring uses the melee swing's numbers for Calvar'ion (ours).
- **Shield bash** (`defend_parry_01/02`, 8 captured lines, about one attack in six next to a player): shadows (1446) on one side two deep (widening by a tile each row), a corner's two-deep L, or one deep all round him; 3 ticks later dust (2184) and the hit on those standing in them or under him (Wiki: "or standing underneath him"; his own tiles get no shadow or dust, as captured), with "The shield bash staggers you, slowing your next attack!" and 8 ticks before they may attack.
- **Hellhounds** at half health: 3 ticks after the hit that crossed, `defend_shield_01/02` and one of six lines, and two hounds within 6 tiles. He takes no damage while they live, and a tenth before they come. When the last dies he says one of four lines.
- **Rebirth** at 0 in his first form, as captured: a tick on he becomes his rising form (12002 / 11995); the next tick "Now... DO IT AGAIN!!!" and twelve orange bolts in a ring 3 tiles from his middle (standing under him is safe); then `npc_vetion_enrage_01` with 2345; 5 ticks after the death he is his second form at full health, his Attack, Strength, Defence, Magic and Ranged restored (the first form's reductions reset), attacking every 5 ticks instead of 6. Not killed within five minutes (500 ticks) in his second form he reverts to his first at the hitpoints he has (Wiki); a hellhound call already made stays made, so one reverted after his hounds died is not fought again.
- **His coffin** (Vet'ion (3293, 10210, 1), Calvar'ion (1885, 11554, 1)): 43108 while he lives, 46910 from his rebirth, 46911 when he dies.
- **Death:** `npc_vetion_death_02` with one of five lines, loot and removal 6 ticks later; back 15 (Vet'ion) or 14 (Calvar'ion) ticks after that. First attack 5 ticks after the spawn (`npc_vetion_spawn_01`).

## Venenatis and Spindel

| | Venenatis (6610) | Spindel (11998) |
| --- | --- | --- |
| Melee / ranged / magic (Wiki) | 21 / 35 / 30 | 14 / 31 / 24 |
| Spiderlings | 12000 | 12001 |

- **Attack cycle.** Every attack takes a slot in a 16-attack cycle. Next to the player she bites (`npc_venenatis_melee_01`). At a distance, slots 0–7 use ranged spits (`ranged_01`, projectile 2356) and slots 8–15 use magic webs (`magic_01`, projectile 2358). Both projectiles fly from two tiles in from her south-west corner, from cycle 25 to 25 + 2 per tile, at height 150, angle 14, progress 48. Their impacts are 2357 (height 30) and 2359 (height 90), delayed to their arrival. Eleven consecutive call intervals in [235/3377](https://rsprox.net/download/3377), ticks 291–1047, each contain 16 attacks between calls, counting the call at the end of the interval. Bites are counted, including 15 bites and one magic attack between ticks 839 and 908.
- **Movement.** Both spiders move on slots 3, 7, 11 and 15, counting from the first attack after spawn or an abandoned-fight reset, including bites. The boss attacks and starts a diagonal-first run on the same tick, taking two steps per tick and one on the last tick of an odd-length run. After a run of `d` tiles (1–13 observed), the attack delay is `floor(d / 2) + 2` ticks. The ordinary delay is 4 ticks. In TSPS, if pursuit already moved the boss on her attack tick, the relocation starts the following tick to keep the two-step limit. The Grid Master sample is [235/3376](https://rsprox.net/download/3376), [235/3377](https://rsprox.net/download/3377) (both bosses), [235/3364](https://rsprox.net/download/3364), [235/3366](https://rsprox.net/download/3366) and [235/3372](https://rsprox.net/download/3372). It has 152 unambiguous attack-tick run starts, 127 of 127 timed gaps matching the formula and 92 of 92 move intervals spanning four attacks. Counting Spindel's one-tile turn on the attack at R3377 tick 2696 as a fresh move adds one to each count. That turn immediately follows an off-attack run. At tick 2929 Spindel attacked and stayed in place, then attacked 6 ticks later. The gaps crossing visibility breaks and the off-attack runs are outside this movement rule.
- **Spiderlings.** Each boss calls two more on the same tick as the first attack of each cycle. In [235/3376](https://rsprox.net/download/3376), 88 of 100 opening calls came on a bite and 12 on a ranged spit. [235/3377](https://rsprox.net/download/3377) has 13 observed pairs created with an attack, and 16 live spiderlings at Venenatis's death at tick 1090. Tick 236 shows the pair from tick 78 returning to view with the same creation cycle. The [Venenatis Wiki page](https://oldschool.runescape.wiki/w/Special:PermanentLink/15410450) puts the call at the start of the fight. The [Strategies page](https://oldschool.runescape.wiki/w/Special:PermanentLink/15371271) puts it on the first ranged attack. While spiderlings live they add to her damage, prayer or not (below). Spindel never has more than ten ([Jagex, 2 February 2023](https://oldschool.runescape.wiki/w/Update:Wilderness_Boss_Rework_Tweaks_%26_More)). A spiderling's resolved bite drains a Prayer point and sends “You feel yourself drained by the spiderling.” on the filterable spam channel. R3376 has 329 lines and R3377 has 204 (175 in the Venenatis interval and 29 later), all spam. In R3376, 327 of the 329 lines coincide with a spiderling bite animation. The cause of bites without the line is still open.
- **Sticky web.** On the eleventh attack (slot 10), the boss also throws projectile 2360 at the player's tile (cycles 0–120, heights 150 to 0, angle 30), with impact 2361. R3377 shows 12 slot-10 webs from ticks 338–1086, five on bites. The earlier web at tick 261 follows a gap in visibility. After 4 ticks the web spreads around the target and lasts 39 ticks. Venenatis's twelve webs in R3377 have 69 pieces: a 7×7 of 47084 with 47086 corners, and a rim of five 47085 edges along each side. Spindel's in R3362, R3364, R3366, R3367, R3368, R3370, R3372, R3377 and R3381 have 37: a 5×5 and three edges a side. Pieces on closed tiles are left out. Only the square drains, corners included. Over ten recordings, 134 of 140 ticks standing on a centre or corner piece drained, and none of the 87 standing on an edge did, on any side (the Wiki's Strategies pages call the area 7×5). The other six are every seventh tick of one web in [235/3381](https://rsprox.net/download/3381); why is unknown. The drain takes whoever began the tick on the web: the first is the tick after it lands, stepping on is free, and stepping off costs one more. Each drain is 3 hitpoints, 3 Prayer and 10% run energy. “You feel yourself drained by the webs!” is sent on the filterable spam channel with the first drain and again every 4 ticks (R3362 ticks 275, 279, 283 to 311). R3377 has nine lines (eight in the Venenatis interval and one later), [235/3364](https://rsprox.net/download/3364) four and [235/3372](https://rsprox.net/download/3372) six, all spam.
- **Damage from spiderlings.** Each living spiderling raises the top of a second roll by 2, up to 30. The roll is added to her blow, and protection prayers stop only the blow. Jagex describes the mechanic: spiderlings scale "an additional damage component on top of her base damage" ([Wilderness Boss Rework](https://oldschool.runescape.wiki/w/Update:Wilderness_Boss_Rework)), and her "damage through Prayer" is capped at 30 and then rolled ([2 February 2023](https://oldschool.runescape.wiki/w/Update:Wilderness_Boss_Rework_Tweaks_%26_More)). The 2 comes from the hits taken through the right prayer from Venenatis in R3376 and R3377 (a spiderling's own bite, 3 at most, can land on the same tick):

  | Spiderlings alive | Attacks | Highest hit | Top of the roll |
  | ---: | ---: | ---: | ---: |
  | 0 | 9 | 0 | 0 |
  | 2 | 326 | 4 | 4 |
  | 4 | 12 | 7 | 8 |
  | 6 | 11 | 11 | 12 |
  | 16 | 3 | 22 | 30 |

  Without the right prayer she hit 33 with melee, 36 with magic and 38 with ranged at 12 alive, above her own 21, 30 and 35. Spindel's 12 attacks through prayer with two alive all hit 0, so using the same numbers for her is ours; the Wiki calls her mechanics identical. Her bites, spits and magic shots roll the server's NPC accuracy for their style, her levels and attack bonus (all +0, Wiki) against the player's levels and gear, as an ordinary NPC attack does; a miss is a 0 and takes no spiderling share. The web's drain does not roll: its 3 damage is a second hit on the same tick as a shot, and is left out of the numbers here.

  With the worn gear and levels of the recordings in the server's formula, Spindel dealt damage on 0.13 of her magic shots (formula 0.12), 0.19 of her ranged (0.19) and 0.14 of her bites (0.14). Venenatis with two spiderlings alive:

  | Attack | Dealt damage | Share only with a hit | Share on every attack |
  |---|---:|---:|---:|
  | Bite, right prayer on | 0.05 | 0.07 | 0.80 |
  | Ranged, right prayer on | 0.11 | 0.11 | 0.80 |
  | Ranged, no prayer | 0.15 | 0.15 | 0.83 |

  So the share comes with a blow that hits. With four or more alive, in one recording, she dealt damage on 0.70 of her attacks where the formula gives 0.50 and a share on every attack 0.96. Why is not known, so using the plain formula at those numbers is ours.
- **Hitting spiderlings.** A player's hit on one is accurate and their maximum ([Wiki](https://oldschool.runescape.wiki/w/Venenatis)). In the 13 recordings where players hit them, every first hit on a spiderling was a 5, its full hitpoints. A maximum below 5 is not raised: no recording shows one.
- **Not implemented.** The Wiki says player and thrall damage is slightly reduced while spiderlings live, without a number, and the recordings (Grid Master, boosted damage) do not give one. With two alive the top of a player's hits on Venenatis is the same as with none ([235/3376](https://rsprox.net/download/3376)). With sixteen alive there are 13 hits ([235/3377](https://rsprox.net/download/3377) ticks 1069-1090, same gear): no cut or a cut of about a tenth fits them best, a third fits poorly and a half doesn't fit. No recording has a player hitting her with four to fifteen alive.
- **Spindel.** R3364 shows pairs at ticks 20 and 86 and slot-10 webs at 64 and 124. R3372 shows pairs at ticks 13 and 87 and slot-10 webs at 56 and 127. Both use the same combat cycle. For a later R3372 fight, creation cycles put both companions at tick 1477. The second enters view at 1499. The later Spindel interval in R3377 shows an opening bite and pair at tick 2188, and three slot-10 webs at ticks 2740, 2806 and 2872.
- **Estimates.** Each pair uses two distinct open tiles within six tiles of the boss's centre, outside her footprint. The observed placements have a wider spread. The exact spawn rule is unknown. For a run, the boss samples a different south-west tile in a spawn-relative box (x −6 to +7, y −7 to +8), checks the whole 4×4 footprint and follows an open diagonal-first path. Venenatis ended at x 3415–3428, y 10195–10210, and Spindel at x 1623–1635, y 11539–11554. The retail destination rule is unknown. If sampling finds no valid route, the boss stays and uses the ordinary 4-tick delay. Surviving spiderlings begin dying about five ticks after the boss's death animation and use their usual four-tick death duration. In R3376 the most common delay was five ticks (138 of 200), with other delays observed. In R3377 the sixteen surviving spiderlings began their death animations six to eight ticks after the boss.
- **Death:** `npc_venenatis_death_01`, loot and removal 5 ticks later, back 10 ticks after that. First attack 7 ticks after the spawn (`npc_venenatis_spawn_01`).

## Scorpia

From the Wiki only: there is no capture of her fight or her cave.

- **Her cave:** each Cavern 26762 (`wilderness_scorpion_entrance`) on the pit floor leads to the Crevice 26763 (`wilderness_scorpion_exit`) nearest it in the cave, with a long crawl. The pairs and arrival tiles come from the cache's placements: (3231, 3936) and (3233, 10331), (3231, 3951) and (3232, 10352), (3241, 3949) and (3243, 10352). The cave is a PvP, multi-combat zone like the pit.
- **Her melee** is the engine's, from her definition; she and her offspring poison through theirs. With Protect from Melee on, each of her blows drains 2 Prayer, hit or miss.
- **Guardians:** the first attack on her once she is at 99 or less calls two Scorpia's guardians (6617) beside her. Each heals her 8 every 3 ticks (a curse, projectile 109) while within 3 tiles; one that hasn't healed for 25 ticks despawns; killed ones don't come back that fight.

## Voidwaker pieces

From the Wiki only: no rsprox recording has a piece inspected or two pieces used together.

- **Inspect** sends the piece's line to the chat (Wiki: "When inspected, a message in the chatbox states"):
  - Voidwaker hilt: "A sturdy hilt. It's part of what looks to be a powerful weapon. Perhaps someone in Ferox Enclave would know what it is?"
  - Voidwaker blade: "A sharp blade. It looks to be the deadliest part of a powerful weapon. Perhaps someone in Ferox Enclave would know what it is?"
  - Voidwaker gem: "A magical gem. It looks like it could be fitted into a powerful weapon. Perhaps someone in Ferox Enclave would know what it is?"
- **One piece on another** (Wiki, Voidwaker): "You don't think you have the skills to reassemble this weapon yourself." Nothing is used up.
- Ours: each line goes as one game message. The Wiki doesn't say whether it is split or shown in an object box; every Inspect-only item recorded so far (docs/item-inspects.md) shows the object box (193) as well as the chat line, so live may do that here too.

## Engine changes

- `Wilderness.setLevelSource(name, (x, y) => level | null)`: a plugin gives the level of its own tiles (replaced by name on reload); `levelAt` asks the sources before the levelled strips.
- `"wilderness:rules"` (Wilderness plugin): its area rules, for an area of its own on PvP ground.
- `"npc-drops:claim"`, `"npc-drops:place"` and `entryFilter`/`npc` on `"npc-drops:roll-table"` (NpcDrops).
- NPC flags: `"combat:no-regen"` keeps an NPC from healing 10% a tick after 20 seconds unattacked (Vet'ion's immune phases would otherwise undo the fight).
- Single combat: an always-multi NPC (a boss's hellhound or spiderling) no longer ties up whoever it fights, so a player a hound is biting may still attack its master in a singles lair, and nobody else may. Nor do its hits on their way to them (a chaotic death spawn's shot).
- Client: a plane-1 tile drawn from plane 0 (tile flag 8) is click-tested only where it is drawn. Callisto's Den and Hunter's End have an invisible (0xff00ff) layer above the floor that caught every click a tile off.
- The old core `Vetion`, `Venenatis` and `VetionHellhound` classes and their combat methods were never used and are gone; so is the old Callisto plugin. The Chaos Elemental, Chaos Fanatic, Crazy archaeologist and King Black Dragon plugins now take core classes from `api.core` (their fights are unchanged).

## Not done, or not verified

- The unpaid-fee and no-discount Check-Fee wording, the bank fee messages, the gate and teleport-lock messages, and a fee with a full discount (entered free, silently).
- Spiderlings raising her damage and cutting the player's and thralls' (Wiki gives no numbers); the second rising NPC (11996) captured beside him, a visual only.
- **An abandoned fight starts over:** a lair boss that has had no target and not been hit for 100 ticks gets its hitpoints and first form back, its hounds, spiderlings, traps and webs go, and its damage record clears (our timing; OSRS's isn't known).
- Scorpia's fight and cave are uncaptured.
- Madam Sikaro (NPC 11991) stands in the Ferox Enclave Dungeon and assembles the three unnoted Voidwaker parts for 500,000 coins. Her dialogue is in npc-dialogues.json under "Madam Sikaro"; the confirmation step consumes one hilt, blade, gem and the fee, then gives one Voidwaker.
  Her spawn at (3175, 10040, 0), facing west, follows rsprox captures; the adjacent west tile is reachable. Using a Voidwaker or another item on her starts the corresponding transcript variant. Choosing No shuffles the inventory, as her transcript says. The invalidated-confirmation refusal is ours because the transcript has no line for losing the parts or fee after the prompt.
