# The Nightmare and Phosani's Nightmare

The Nightmare (https://oldschool.runescape.wiki/w/The_Nightmare) and Phosani's Nightmare (https://oldschool.runescape.wiki/w/Phosani%27s_Nightmare), built from rsprox captures (https://rsprox.net/database), the OSRS Wiki and the cache. One plugin, `server/plugins/bosses/Nightmare.plugin.js`, with one unit per part in `server/plugins/bosses/nightmare/` and its data in `plugins/bosses/data/nightmare.json`.

The captures are all from Leagues V/VI and Grid Master worlds (revisions 227-237). They are trusted for packets, animations, graphics, sounds, messages and timing; damage, accuracy and drops come from the Wiki. Recordings used: 552, 553, 554, 555, 559, 563, 564, 1148, 1757, 1764, 1875, 3284, 3346, 3350, 3389.

## Layout

| File | What it owns |
| --- | --- |
| `Common.Nightmare.js` | The data, saved attributes, fades, sounds, projectiles, styled hits and typeless damage. |
| `Dream.Nightmare.js` | The dreams (instances): Disturb and the Pool of Nightmares, the trip in and out, logging out, dying. |
| `Fight.Nightmare.js` | A fight: countdown, waking, phases, her shield, the totems' blast, her blast form, the HUD, her death, kill counts. |
| `Attacks.Nightmare.js` | Her magic, ranged and melee attacks and the prayer rules. |
| `Specials.Nightmare.js` | Which special when, her curse, the spores' drowsiness. |
| `Claws.Nightmare.js` | Grasping Claws, single and Phosani's chained runs. |
| `Husks.Nightmare.js` | Husks and the trance. |
| `Flowers.Nightmare.js` | Corpse Flowers. |
| `Parasites.Nightmare.js` | Parasites, weakening them, and what they do once out. |
| `Spores.Nightmare.js` | Spores. |
| `Surge.Nightmare.js` | Surge. |
| `Totems.Nightmare.js` | The four totems, their charge, the HUD's totem overlay and their blast. |
| `Sleepwalkers.Nightmare.js` | Sleepwalkers and her blast between phases; Phosani's desperation sleepwalkers. |
| `Loot.Nightmare.js` | Who gets loot and where it lands. |
| `Sanctuary.Nightmare.js` | The Pool of Nightmares, Sister Senga's introduction, Shura's and Senga's Collect. |
| `Retrieval.Nightmare.js` | Shura and Sister Senga keeping what a death leaves behind. |
| `CombatAchievements.Nightmare.js` | Combat Achievements: kill counts, best times and every task the fight decides. |
| `Commands.Nightmare.js` | Developer commands. |

Two small generic changes outside the plugin: `api.registerNpcCombatOption(option, npcIds)` makes a menu option other than "Attack" start a fight on those NPCs (the totems' "Charge"; spells can then be cast on them too), and NpcDrops' `"npc-drops:roll-table"` takes `npcId` to roll that NPC's own table (every eligible player in a group gets a roll). `data/definitions/npc-combat-defs.json` gives every form of both bosses, the totems, husks, parasites and sleepwalkers their captured animations (none for her and the totems; the minions' deaths), so the engine's human block animation never plays on them.

## The way in

| Step | What happens | Source |
| --- | --- | --- |
| Before Shura | Disturb or Inspect before talking to Shura: "Hey! Don't just go poking her without knowing what you're up against. Come talk to me first.", running on into her introduction, which sets `nightmare_intro` (10136, varp 2647 bit 0). | capture (1148 2905-2938) |
| Inspect (op 3) | "There are no adventurers in the dream. The fight has not yet started." in a box; with a fight on, "There is 1 adventurer in the dream. The fight has started and the Nightmare has taken some damage." | capture (3284 1383, 554 14571) |
| The sleeping Nightmare (9460), Disturb | "You are about to begin an encounter with the Nightmare. Dying during this encounter will not be considered a safe death. Are you sure you wish to begin?", then "Are you sure you wish to begin?" Yes. / Yes, and don't ask again. / No. | capture |
| Pulled in | "The Nightmare pulls you into her dream as you approach her." (no continue), sleep animation 8584, sound 4311, `fade_overlay` [0, 200, 0, 0, 50]; minimap off a tick later; on the third tick the move to (3873, 9948, 3) in the dream with wake animation 8583; a tick later the multiway indicator, minimap on, sound 4306, fade in [0, 0, 0, 255, 50], and the box again with a continue. Varbit `nightmare_first_entry` (10137) turns Shura into her Collect variant. | capture |
| The dream | 8x8 chunks from chunk (480, 1240), planes 0-3, unturned (the capture's `rebuild_region` sends 12x12; ours holds every plane-2 and -3 chunk). | capture |
| The Nightmare's dream | Shared: the first player starts it and anyone may join until she wakes, then it is closed until the fight ends (Wiki). | Wiki |
| Countdown | "The Nightmare will awaken in 30 seconds!" two ticks after the fade-in, then 20, 10, 5 (49, 32, 16 and 7 ticks before she wakes; Phosani's 10 and 5 the same way). | capture (3346 346-397, 3350 22-40) |
| The Pool of Nightmares | Multiloc 29710 shows Drink-from while varbit `nightmare_challenge_enabled` (10237) is 1, set at login: open to all since August 2022 (Wiki). The first drink plays Sister Senga's introduction as captured (setting varbits 12419 and 10240); later ones the Phosani warning, "The Nightmare pulls you into Phosani's dream as you drink from the pool.", and a 10-second countdown. Phosani's dream is the player's own. | capture |
| Energy Barrier | Pass-through (or Escape during the fight): "Are you sure you want to leave?", then "You pull yourself out of the dream." with the portal overlay (634, scripts 2893/2894) and the move to (3808, 9756, 1) (Phosani's: by the Pool). | capture |

Logging out in a dream puts the player back in the sanctuary. A death in one wakes them by the Pool of Nightmares (Wiki, August 2025); their items, untradeables (rsprox 237/1148 lists a fire cape and a rune pouch), a looting bag's contents and a charged bracelet of ethereum included, stay with Shura (Sister Senga for Phosani's: "Sister Senga has retrieved some of your items. You can collect them from her in the Sisterhood Sanctuary.") for a flat 60,000 coins (Wiki). Collect, or "Do you have any of my items?" in their transcripts, opens the [shared retrieval service](gravestones.md#item-retrieval-services) (if1 25/26 Shura's, 27/28 Senga's, cache enum 1753), whose button asks, then pays ("Death charges you 60,000 x Coins. You have nothing left in Death's Coffer." in 1148 5368), then takes what fits.

## The fight

| Moment | What happens | Source |
| --- | --- | --- |
| She wakes | "The Nightmare has awoken!", animation 8611, the barriers turn to their fight variant (37731), and The Bane of Ashihama (663) starts and unlocks. The dream is silent before she wakes and again once she is slain (the dream area's `getMusicTrack`). Six ticks later the boss HUD with her shield (colours 132/623/853); two later her phase form, and she attacks. | capture |
| Shield | 2,000, +200 a player past five, at most 19,600; Phosani's 400. Hits show as hitsplat 18 and on headbar 13 (140 wide). | Wiki; capture |
| Shield fails | "As the Nightmare's shield fails, the totems in the area are activated.", her weak form, totems ready (Charge), the HUD on her 2,400 hitpoints (3,200 Phosani's) in the usual colours, the totem overlay (413) in the HUD's side slot, sound 4320. Hits on her: "Your attacks have no effect on the Nightmare." | capture |
| Defence drain | Her Defence can be lowered only to 120, and drained stats restore at 20 a minute; both are set on the sleeping body at spawn and ride through every form. | Wiki |
| Totems | 300 each (+30 a player past five, at most 2,640; Phosani's 200); magic charges twice as fast, a ghostly thrall's hits too. A Leagues Guardian's and Minion's hits count as thralls' do, on her and here, by their own style. Hitsplat 22, headbar 36 (100 wide), script 3315 per change. "That totem is already charged."; "The south east totem is fully charged." with sound 4254, the first of the blast's own three, for each of the first three, at The Nightmare, alone or in a team, as at Phosani's (285 and 181 single totems and 154 blasts, 620 sounds, in twelve recordings, all on Leagues and Grid Master worlds). Both totem lines are filterable (type 105) | Wiki; capture |
| Blast | "All four totems are fully charged.", each fires 1768 at her (30-92), impact 1769; three ticks later a third of her hitpoints (800; Phosani's 1,066/1,067, her last leaving 1), the totems sleep, the overlay fades (script 3323). | capture |
| Blast form | She leaves (8607) a tick later, two after that comes back at the centre in her blast form (8610). Two ticks on: "The Nightmare begins to charge up a devastating attack." and sleepwalkers by the totems (8 captured tiles) walking to her from their fourth tick (95 of 95), Phosani's last four from their seventh (39 of 39; rsprox.net [553](https://rsprox.net/download/553), [554](https://rsprox.net/download/554) and [1764](https://rsprox.net/download/1764), revision 227, Leagues V; [3284](https://rsprox.net/download/3284), revision 234, [3346](https://rsprox.net/download/3346) and [3389](https://rsprox.net/download/3389), revision 235, Grid Master; [1148](https://rsprox.net/download/1148) and [1156](https://rsprox.net/download/1156), revision 237, Leagues VI). She blasts once the last is gone, 7-16 ticks after they rise: three ticks after the hit that kills it (4 of 4 waves killed before they set off, for example [559](https://rsprox.net/download/559) 21818, revision 227, Leagues V; 108 of 140 others, two in the other 32), or after it is absorbed. One hit on the tick it reaches her isn't absorbed (26 of 26, for example 553 3106 and 3346 1256). One killed before it sets off falls on the tick of the hit (108 of 108 in twelve recordings), one that walks two ticks after it (322 of 322); The Nightmare's own 9 of 9 and 64 of 64 in 1757 and 1875. The impact (1782) lands four later and hurts two after that; nine ticks after her animation, "The Nightmare restores her shield." and her next form. | capture |
| Blast damage | 5 with none absorbed, 5 + 144 x absorbed / spawned otherwise (a lone sleepwalker reaching her kills). The Nightmare sends one per player (up to 24), Phosani's 2, 3, 4. | Wiki; capture |
| Her end | Six ticks after the last blast her death animation (8612) and dying form; nine after that her kill count, "Team size: Solo Fight duration: m:ss (new personal best)" ("2 players" and up for a team, 1875 15070; the duration runs from her first form to her death animation, 3350), each player's loot on their own tile (3389, 3346), and her body. | capture |
| The next fight | Disturb on either body: the player's animation 1634, "The Nightmare begins to wake..." a tick later, the 10-second "reawaken" count a tick after that; the body keeps its dead form until "The Nightmare has reawoken!" | capture (3346 714-733, 1875 15098, 3350 307-326) |
| Phosani's end | "The Nightmare survives the blast!", then after the sleepwalkers "The Nightmare lashes out to survive.": 150 hitpoints, her claws over and over, a sleepwalker every 8 ticks (15 each; 1148 7173-7197, 559 19679), walking from its seventh (29 of 29, the same recordings). The petals (1782) show two ticks after one is absorbed and it hurts two after that (9 of 9 in 1148 and 1156, for example 1156 29581, 29583, 29585), neither once she is dying (553 3325). Those still out as she dies fall too, with her or a tick later if they stand and two or three later if they walk (58 of 58 in twelve recordings, for example 3389 2228, 2422, 2613), and are gone three ticks after. | capture; Wiki |

## Her attacks

| Attack | What happens | Source |
| --- | --- | --- |
| Magic | 8595, projectile 1764 three ticks later: a coordinate packet from her centre tile to the tile the player ends the shot tick on (1,306 of 1,479 captured shots where they had not moved; the other 173 moved during it and the target is the new tile), end 30 + that distance, angle 14, progress 96, heights 86.5/31 (346/124 on the wire; the oldest captures print 86, a floor), impact 1765 on the player at the end the shot takes, the hit on the fourth tick. | capture |
| Ranged | 8596, projectile 1766 three ticks later (end 20 + the same distance, heights 86.5/31), the hit on the fourth. | capture |
| Melee | 8594, the hit two ticks later on anyone under her or beside her on the side she faces; always hits. Chosen for 8% of her attacks with the target in reach (34% in Phosani's last phase; 1148/1156/1764). | capture; Wiki |
| Max hits | 50 melee, 33 magic and ranged; Phosani's 73 and 80. | Wiki |
| Prayer | The protection is read with her shot, not with the hit: with the right one on when the projectile appears (three ticks after her animation, the tick before the hit) her hit is a zero, while a prayer switched on with the hit is worth nothing - in the captures, 79% and 86% of the 834 magic and 819 ranged hits protected by then were zeros and none dealt more than 10, against 26 of 49 and 22 of 49 hit-tick switches dealing more than 10, the same as no prayer at all. The Nightmare's land at 20% through the right protection and 120% into the wrong one; Phosani's are stopped by the right one, and in her third phase the protection that would stop her attack goes off on her animation (any other stays on; 1148 6837-7138, 1156 29250). | Wiki; capture |
| Target | The player with the highest of their five defence bonuses, then Defence level. | Wiki |

## Specials

The Nightmare's (77 captured fights): husks and flowers, then curse and parasites, then spores and surge, strictly alternating; a phase's first special after 1-6 standard attacks, then 7-9 of her turns from one to the next, one of them usually her claws (79%). Phosani's: 1-5 standard attacks between specials, about a third of them claws. Her forms run one cycle from a random start, 9416 -> 11153 -> 9418 -> 9417, and each uses its set in a fixed order from a random start: 9416 parasite, flowers, surge; 9417 spores, husks, curse; 9418 parasite, flowers, curse; 11153 surge, husks, spores (every capture).

| Special | What happens | Source |
| --- | --- | --- |
| Grasping Claws | 8598 and some 40 portals (map animation 1767) at once; four ticks later an area sound (4238) on each and one at her centre (Phosani's: one sound to the player) and up to 50 to anyone on one or under her (31-43 captured); Phosani's 50-65, gathered around the player. Players her husks hold get none under them. | capture; Wiki |
| Phosani's claw runs | 9102 (delay 12), then 9103 every 5 ticks, five sets of portals with her flowers and six with her spores, 9104 five ticks after the last. With her flowers (9 ticks after the segment) and spores (6 after), and all through her desperation phase. | capture |
| Husks | 8605; two ticks later projectile 1781 at the player; two after that the trance message, the player held, a magic and a ranged husk beside them. They rise straight beside the player, never diagonally. The magic one first attacks three ticks after rising, the ranged five, then every 4 (Phosani's every 6). The last one dead: "As the last husk dies, you feel yourself become free of the Nightmare's trance." | capture |
| Corpse Flowers | She leaves, is back at the centre two ticks later, segments (8601) three after that. From then: flowers planted on 1, "The Nightmare splits the area into segments!" and their growth on 3, ready on 4, opening on 8, active 9-29. Flies (1783) from each berry line bordering the player every tick, up to 20, healing her twice; hits from that side heal her. Withering replaces each flower with the cache's invisible loc (29733) on the same tile, shape and rotation - all 39 at once (1757 4092) - rather than removing it, so clients stop drawing them. | capture; Wiki |
| Curse | 8599 with the screen glow (script 3128), two ticks later "The Nightmare has cursed you, shuffling your prayers!" (script 3129); five ticks after her fifth action, specials included (35 ticks after her animation), or as the totems' blast lands, "You feel the effects of the Nightmare's curse wear off." In every capture the prayer clicked is the one that turns on, so the shuffle is what each protection stops: Magic stops missiles, Missiles melee, Melee magic, in both fights (Phosani's cursed hits: magic into Melee and ranged into Magic did 0, 206 of 206). The prayerbook keeps the clicked prayer and the overhead shows the shuffled one: every curse start and every curse end re-sends the player's appearance block (116 of 116 each), so Protect from Magic clicked shows Protect from Missiles above the head. Only the three protections are shuffled: a Smite, Redemption or Retribution overhead stays as it is. | capture |
| Parasites | 8606; projectile 1770 two ticks later; three after that "The Nightmare has impregnated you with a deadly parasite!" and varbit `parasite` (10151) on. Twenty ticks later it bursts (twenty-one if weakened) with the player's animation 8557: 40-52 fully grown, 4-9 if a Sanfew serum or Relicym's balm weakened it ("The parasite within you has been weakened."). Out, it first acts three ticks later (six in Phosani's), then heals her shield 31-50 every 4 ticks, or drains the least charged totem, or attacks the player (ranged first). | capture; Wiki |
| Spores | 8600; one of four captured layouts planted a tick later, the spam message and growth a tick after, armed on the fifth. From tick six, a spore bursts (8632) for a player who ended the previous tick within a tile; the burst tile becomes 29733 (1757 4642) like the flowers. The player is drowsy for 25 ticks: no running, yawns at +2, +8, +14 and +20, attacks a tick slower (Phosani's two slower and 5 + prayer/20 a yawn, an estimate). Run is refused through the 25th tick. From the next tick, a drowsy player also passes the infection to a teammate who ended the previous tick within a tile of them (local 1000229/1000345/1000607; see Spore re-infection). | captures below; Wiki |
| Surge | She leaves, two ticks later telejumps to one of twelve lanes' start (three each way across the arena, captured) facing ten tiles along the lane she will cross - 81 of 94 captured surges carry that face coord and every one matches the surge direction - and four after that crosses it in one tick, the exact-move angle along the lane: up to 60 in her path (about 85 Phosani's), and only those hit get "The Nightmare surges across the room, damaging you as she does!" as a spam line (564 299). Her next attack is five ticks after. | capture; Wiki |

### Spore re-infection

A second burst restarts the 25 ticks and the yawn schedule, replacing any yawn due on that
tick. Several nearby spores can burst together with one infection. The thirtieth-tick burst
also checks the player's previous tile. Charging the totems leaves spores active until they
burst at the blast form, or four ticks after the final charge in the shared fight. Drowsiness
ends silently at the blast or death. A re-infection has its own line, "The Nightmare's spores have
reinfected you, making you feel drowsy!" (1764 11483).

Spread between players is captured in local 1000229, 1000345 and 1000607 (rev 227, Leagues V; re-transcribed with other players visible — the default transcript setting hides everyone but the recorder, which is why the solo *yawn* search missed it). The rule: from the tick after a player is infected, they pass it to anyone not drowsy who ended the previous tick within one tile of them — "The Nightmare's infection has been passed on to you, making you feel drowsy!" to the teammate and "You have passed on the Nightmare's infection!" to the player passing it on. A spore's own burst still re-infects a drowsy player; spread never does. The Wiki's [Nightmare Strategies](https://oldschool.runescape.wiki/w/The_Nightmare/Strategies) page says only that infection "can spread to other players". Whether spread continues after the spores are gone, and whether a passed-on infection passes again, is not recorded; ours stops when the spore special ends (tick 30), without which two teammates standing together would re-infect each other indefinitely. The blast-form burst still gives no new infection, by spread or directly.

| Behaviour | RSProx recording and ticks |
| --- | --- |
| First infection, re-infection, yawns and expiry | [227/1764](https://rsprox.net/download/1764), 11468–11508 |
| Two spores burst in one tick, with one infection message to the recorded player | [227/1875](https://rsprox.net/download/1875), 15004 |
| Tick-30 proximity | [227/554](https://rsprox.net/download/554), 16239, and [237/1148](https://rsprox.net/download/1148), 5178 |
| Phosani's totem charge and blast, and shared final blast | [237/1148](https://rsprox.net/download/1148), 6472–6478, and [227/1764](https://rsprox.net/download/1764), 10175–10179 |
| Drowsiness at death | [227/1875](https://rsprox.net/download/1875), 22372 |

The spore recordings are from Leagues or Grid Master worlds. The [Nightmare strategy
Wiki revision](https://oldschool.runescape.wiki/w/Special:PermanentLink/15398325) describes
drowsiness but does not specify re-infection timing.

## Loot

Everyone in the dream who hurt both her shield and a totem gets a roll of her table; big bones go to whoever did the most, plain bones only with a unique (Wiki). Phosani's always drops big bones. Each player's loot lands on their own tile (3389: three kills, three tiles).

The reward goes to everyone in the dream when she dies, with the damage they had done then (Wiki, 14 April 2021: drops "factor in the total contribution that is present when the boss dies"), although it comes as her death ends. A player who leaves the dream during her death (a teleport, a death) still gets their roll, kill count, personal best, Combat Achievements and collection log count, once. A dream can't be entered again once the fight has begun, so the loot of someone no longer in it lands where they now stand, as theirs, where they can pick it up: by the Pool of Nightmares after a death, wherever a teleport took them, or on a new login; someone who has left the world finds it where they logged out. Neither the Wiki nor any recording says what live does here. Logging out waits for the reward, whichever way it comes (the button, a lost connection, a kick, a server update), as for any kill's rewards ([logging out](./logout.md)). The button is refused until then, so that player can take their loot in the dream before they go; one held there on the way out by a lost connection, a kick or a server update gets their loot at the dream's exit, where they are saved, to pick up on their next login. Someone who has left the world all the same, because that hold ran out, gets their kill count and best time in their save, their loot where they logged out and a pet insured (or everything on their new login, if they are back by then); Combat Achievements and the collection log count are not given then. If the last player leaves during her death, the kill is paid as the dream ends. No recording shows anyone leaving during her death.

## Scoreboards

Two "Scoreboard" locs in the sanctuary, both Read into interface `nightmare_scoreboard` (530):
`nightmare_scoreboard` (37949) before the lair for The Nightmare, and
`nightmare_challenge_scoreboard` (29708) by Sister Senga for Phosani's. rsprox 231/00392 reads
Phosani's: the title "Phosani's Nightmare Statistics", then the player's kill count, deaths and best
time and the world's (ms2-ms12, "24,494,091" and "7:51.00" forms). Times follow the reader's
Enable precise timing setting (`option_precise_timing`): that recording has it on and shows
m:ss.cc; rsprox 234/03284 has it off and shows the best time as "3:45", as the kill messages print
it. The Nightmare's board keeps the cache title, "The Nightmare Statistics". Kills and best times
are the kill messages' own, a death counts when it wakes the player by the Pool, and the world's
numbers are kept in `data/saves/nightmare-scoreboard.json` (written once per kill). A team kill
counts once for each player credited.

## Combat Achievements

All 24 tasks of the two bosses can be earned. The rules are the cache's descriptions; what they leave open:

| Task | Rule | Source |
| --- | --- | --- |
| Speed tasks | The time in the kill message, under the limit. "(Solo)" and "(5-Scale)" are the team she woke to: one, or exactly five. Someone still on their way in as she wakes is in it. | captures (1875 19669: four players in 2:22, no 5-Scale task; 555 686: five in 2:37, all three); Wiki (Strategies: she scales to "the amount of players present when the fight starts") |
| Sleep Tight | The same team of one, and the first task of the kill. | capture (1148 4426, 1757 4872) |
| Perfect Nightmare | One player's mistake loses it for the whole team, those who then leave included: a rift or standing under her as they open, a corpse flower, her surge, an uncured parasite bursting out, being infected by her spores, or her own attack at a player not praying against it, whatever it hits for. Her magic and ranged are judged as the shot leaves her, the tick before it lands. Husks may hit off prayer. | cache; captures (552, 553, 555; husks 553 1776-1778 with the kill at 2382; spores 554 16507) |
| Perfect Phosani's Nightmare | The same mistakes, by its one player, or a sleepwalker reaching her. Her spores lose it as they infect, not at the first slowed attack as the task words it. Husks and weakened parasites may hurt. | cache; captures (rift 553 2672, 554 15053; off prayer 554 15721, 1156 28767; spores 554 16507) |
| A Long Trip | No prayer point lost by anyone from the tick she wakes until she dies. A thrall's cost is free. | cache; captures (553 76-85, 552 22183); Wiki (thralls) |
| Terrible Parent | Alone, with at most 100 put back on her shield by parasites. | cache |
| Explosion! | The same player's hits kill two husks on one tick; it completes there, not at the kill. Phosani's husks don't count. | capture (1875 14640); Wiki |
| Can't Wake Up | Five kills of Phosani's in one dream; leaving it in any way starts the count over. | cache |

Perfect Nightmare and A Long Trip tell everyone in the dream who lost them, once a fight: "You have failed A Long Trip: Name was the first to lose a prayer point." (the tick after the point goes), "You have failed Perfect Nightmare: Name got hit by a magic attack off prayer." (or "ranged"; "got hit by a rift.", "got hit by standing under the Nightmare."), as captured. Perfect Phosani's Nightmare tells its player in the second person, once a fight ("You got infected.", "You got hit by a rift."): 554 has a ranged attack off prayer at 15721 and no second line as spores infect at 15859.

Three more of Phosani's say why they were lost, once a fight: "You have failed Crush Hour: You didn't kill a Husk in one hit." (553 2812; "a Parasite" 554 15017 and 15706, 1156 28825) on the hit's tick, a thrall's hit too (Wiki; none found on rsprox.net or rsprox.com, so whether live says the line for it isn't known), "You have failed I Would Simply React: Phosani's Nightmare disabled your prayer." (553 3132, 554 16153 and 17041, 1156 29251) the tick after her animation, and "You have failed Dreamland Express: A sleepwalker reached Phosani's Nightmare during her desperation phase." (1156 29583) two ticks after she takes it in, as the petals fall; if she dies before that it isn't lost and nothing is said (Wiki; 553 3325-3326).

The captures are Leagues V and VI worlds.

## Not captured, so ours

- Both perfect tasks' failure lines for a corpse flower, her surge and an uncured parasite, Perfect Nightmare's for her spores, and Perfect Phosani's for standing under her. A sleepwalker reaching Phosani's loses it with no line, as does Crush Hour with a husk or parasite alive as she dies. The other tasks send none.
- Perfect Nightmare's line for The Nightmare's melee off prayer, as it lands, is Phosani's (1156 28765-28767); no recording has hers. No recording has a Phosani's attack off prayer that hits for nothing; it loses Perfect Phosani's Nightmare, as The Nightmare's does (555 417).
- A parasite's own shots don't lose Perfect Nightmare, as husks' don't.
- Perfect Nightmare and A Long Trip stop being watched as her death begins.
- Only what a parasite's heal really put back counts for Terrible Parent, not what went over her full shield.

- The Nightmare's scoreboard was never read in a recording; it follows Phosani's layout under the
  cache title.
- rsprox 234/03284 shows "-" in Phosani's three world rows (an event world, it seems); the Wiki's
  figures and 231/00392 have the world's numbers.
- Whether the world kill count counts a team kill once or once per player: once per player here.
- Inspect's wording with players in the dream before she wakes, and in a fight before she has taken damage.
- Phosani's third-phase protection disable while cursed turns off the protection that stops the style under the curse.
- How many husks, parasites and sleepwalkers come with more players (one target per five players; one sleepwalker per player).
- Claws' exact tile pattern: about one tile in each 3x3 block, as many as captured; Phosani's are thick within two tiles of each player.
- Parasite and husk max hits for Phosani's use the normal ones.
- Whether spore spread continues after the spores are gone, and whether a passed-on infection passes on again: no recording shows either (above, Spore re-infection). Ours stops at the special's end (tick 30) and can hop once per tick while it runs.
- A single player who sets off several spores in one tick is infected once. In 227/1875 at 15004 the second spore was six tiles from the recorded player, so the capture does not establish how several spores triggered by one player are grouped.
- The shared Nightmare uses the tick-30 proximity rule seen in Phosani's dream. There was no recorded shared-fight case with the player close enough.
- The blast-form burst gives no new infection. The one nearby case in 237/1148 at 6478 had a player who was already drowsy.
- Phosani's yawns drain 5 plus one per 20 current prayer: it fits the captures allowing for ordinary prayer drain, but the formula is an estimate.
- The hitpoints-orb Cure action uses a carried Relicym's balm before Sanfew serum for an active parasite; only a committed dose weakens it. Relicym's disease treatment is not modelled. Lunar potion-sharing effects on parasites and the exact no-remedy wording are not established here.
- The pet's drop rate doesn't fall with team size.

## Bots

`boss_fighter` plays her with a team (`nightmare-team`, five players by default): its facts are `Facts.Nightmare.js` (`sdk.data.server.bossFight("The Nightmare")`), its turns
`Dream.BotScripts.js`. With the expert kit five players win all ten seeded fights, each in five to six minutes; three win most. A team with the average kit runs out of food in about half
of its fights, and one player alone does in the second phase, so the plan offers the expert kit only. The bots' setup has both ropes on Darkmeyer's wall, the walk from the nearest bank.
They do not play Phosani's Nightmare.

## Developer commands

`::nightmare` (to the sanctuary), `::nmskip` (she wakes now), `::nmshield` (her shield fails), `::nmtotems` (the totems charge), `::nmspecial <claws|husks|flowers|curse|parasite|spores|surge>`.
