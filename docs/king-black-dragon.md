# King Black Dragon

## The way into the lair

The lair is reached through a small poison spider room under the Lava Maze, as the Wiki describes
it ([King Black Dragon Lair](https://oldschool.runescape.wiki/w/King_Black_Dragon_Lair): "The ladder
leads to an area with poison spiders, and a lever which will teleport the player to the King Black
Dragon's lair"; [Lava Maze Dungeon](https://oldschool.runescape.wiki/w/Lava_Maze_Dungeon)):

| Loc | Where | Option | Lands on |
| --- | --- | --- | --- |
| `wildymirrorladdertop1` (18987) | Lava Maze, 3017,3849 | Climb-down | 3069,10255 (spider room) |
| `wildymirrorladder1` (18988) | spider room, 3069,10256 | Climb-up | 3016,3849 (Lava Maze) |
| `dragonkinginlever` (1816) | spider room, 3067,10253 | Pull | 2271,4680 (lair) |
| `dragonkingoutlever` (1817) | lair, 2271,4680 | Pull | 3067,10254 (beside the spider room's lever) |

The landing tiles are the ones the [Shortest Path](https://github.com/Skretzo/shortest-path) plugin's
transports record for these locs (`server/plugins/agent/data/transports.json`). The ladders climb as
every ladder does (`ladders:climbDown`/`ladders:climbUp`).

The entrance lever is captured: `rsprox_transcripts/242/900155.txt` ticks 1103-1114 record the ladder,
the lever's pull, its down loc, the cast and the landing in the lair with the diary credit, and two
spam lines: "You pull the lever..." on the pull (tick 1109) and "... and teleport into the Dragon's
lair." on landing (tick 1114), five ticks apart as in the Wilderness levers' captured pull. Both levers
go through `lever:teleport` given the pulled lever and their lines, which plays that captured pull
([wilderness-levers.md](wilderness-levers.md)): the pull, the lever's click and its down loc a tick
later, the cast a tick after that and the landing three ticks after the cast. Videos of the route
([1](https://www.youtube.com/watch?v=qyq6mFpM91Q), [2](https://youtu.be/JwsEadc4Pzc?t=86)) show the same
pull. The KBD levers have the Wilderness levers' up model (2108), so their down loc is `ikov_leverdown`
(2077). The lair lever (`dragonkingoutlever`, 1817) is captured in normal-world rev 243 recording
[`4e067f43`](https://rsprox.com/recordings/4e067f435fb347878b852d8f71da2924/) (2026-12-16, ticks
1455–1460): `"You pull the lever..."` (spam) on the pull (tick 1455, sequence 2140), `ikov_leverdown`
and synth 2400 a tick later (1456), cast (714, spotanim 111 height 92, synth 200) at 1457, and
`"... and teleport out of the Dragon's lair."` (spam) on landing at `(3067, 10254, 0)` (tick 1460).
As with every Wilderness lever, a teleblocked player cannot pull the spider room's lever (Wiki);
the teleport's own checks refuse it.

The easy Wilderness Diary's "Enter the King Black Dragon's lair." is credited when the spider room's
lever lands the player in either the public or a private lair (`4e067f43` tick 1441), not on the
ladder.

Not implemented: the spider room lever's Commune option (how many players are in the lair, Wiki).

## The fight

In melee range he bites a third of the time and breathes the rest (a third fiery, a third one of the specials; Wiki, Mod Ash); out of it he always breathes, half fiery and half a special, the three specials equally often. Only his toxic breath poisons, starting at 8 (`POISON_SEVERITY` in the plugin); the shared poisonous-definition roll is turned off for his hits, so his bite and his other breaths do not poison.

## Floor items

The public lair has 19 coin piles (sixteen of 1 coin, and one each of 2, 3 and 7), a gold ring and an uncut sapphire on its floor, and
each comes back after it is taken. `rsprox_transcripts/242/900155.txt` tick 1114 adds all 21 on arrival; the tiles, items and amounts
are those, the respawn times are not recorded there. They are spawns in `server/data/definitions/ground-items.json`. The Wiki gives
their position on the world map, which draws the lair beside the Lava Maze Dungeon (3100-3124, 10252-10274); the importer turns that
into the lair's own tiles (`PROJECTED_MAP_IDS` in `server/scripts/import-osrs-ground-spawns.mjs`).

## Private lair

Right-clicking **Private** (option 5) on `dragonkinginlever` (1816) rents an isolated multi-combat
King Black Dragon lair for 50,000 coins (`server/plugins/bosses/kingblackdragon/Instance.KingBlackDragon.js`).
Recorded in normal-world rev 243 capture
[`4e067f43`](https://rsprox.com/recordings/4e067f435fb347878b852d8f71da2924/) (2026-12-16, ticks
1358, 1433–1441, 1449, 1455–1460):

- **Prompt:** opens `chatbox_multi_init` with title `"Enter a private King Black Dragon lair?"` and
  options `"Pay 50,000 coins."` / `"Cancel."` (ticks 1358, 1433).
- **Payment:** takes available coins from inventory first and any remainder from the bank (guarded by
  `bank-pin:guard` before checking bank coins), sending spam line(s)
  `"Payment has been taken from your inventory: <n> x Coins"` and/or
  `"Payment has been taken from your bank: <n> x Coins"` (tick 1435: 1 coin from inventory and
  49,999 from bank). No capture records live's message for insufficient coins, so none is sent.
- **Entry:** pulls the lever with the same 5-tick animation/down-loc/cast sequence (ticks 1436–1441)
  without `"You pull the lever..."` or `"... and teleport into the Dragon's lair."`, landing at
  `(2271, 4680, 0)` inside an owned `PrivateArea` (`2240..2303`, `4672..4735`, plane 0), showing
  the lost-items warning as both a red game message
  (`<col=ef1020>Any items you leave in here will be lost.</col>`) and a red message box
  (`<col=7f0000>Any items you leave in here will be lost.</col>`), first without a continue button
  and then clickable two ticks later, and crediting the easy Wilderness Diary task (ticks 1441,
  1449).
- **Floor items:** the public lair's 21, on the same tiles, as the player's own (tick 1441: `ownership=self`, `despawn=16959`).
  They have a lifetime, as a dropped stack has and a spawn has not, so a taken one does not come back (inferred: nobody takes
  one in the recording). They go with the lair.
- **Encounter and cleanup:** spawns a normal King Black Dragon (`239`) at `(2269, 4697, 0)` with a
  16-tick respawn (Wiki `King Black Dragon` infobox `|respawn = 16`, honoring `npc:respawn-ticks`).
  Per the Wiki (`King Black Dragon`), boss drops last 30 minutes (3,000 ticks) while items dropped
  by the player last the ordinary 3 minutes (300 ticks); all remaining floor items inside are
  destroyed when the player leaves. Leaving via `dragonkingoutlever`, teleporting out
  (`teleport:landed`), dying, logging out, or server shutdown destroys the instance and cancels any
  pending respawn. A player who dies inside receives their gravestone — or, for Ultimate Ironmen
  (Wiki: `Ultimate Ironman Mode`) and worlds with gravestones disabled, their floor death pile via
  `gravestones:grave-location` — beside the spider room lever at `(3067, 10254, 0)` (Wiki:
  `Instance`, King Black Dragon row); a player who logs out inside or mid-pull recovers at
  `(3067, 10254, 0)` on next login. If a pull is cut short before entering (logout, death, server
  shutdown, teleport, or external move), the 50,000-coin fee is refunded before save. Coins a
  logout or shutdown cannot put back (a full inventory with an Ultimate Ironman or a full bank coin
  stack) are kept in the save and paid at the next login: inventory, then bank, then the floor
  under the player.

Ours (not shown in `4e067f43`): the 2-tick delay before the clickable lost-items message box (live's
8-tick gap in `4e067f43` spans the client's `rebuild_region_v2` load), the refusal silence when short
of 50,000 coins, the cut-short pull refund, and the instant teleport-out cleanup.

## The Echo King Black Dragon

A league character carrying the echo orb is asked at the spider room's lever, the lair's own
entrance; "No." pulls it as without the orb. "Yes." pulls it too, with the same teleport, and the
private lair is made when the teleport lands (should that fail, the player is put back beside the
lever). If another player's pull has the lever down when "Yes." is answered, nothing happens, as for
a click on its down loc; the player can pull it again once it is back up. Its Echo branch spawns the normal King Black Dragon in an isolated private lair, with the
same `KingBlackDragonCombatMethod`. EchoBosses gives that
instance the Wiki Echo profile (840 HP, Attack/Strength/Defence 300, Magic 252, four-tick attacks)
and the cache's Echo model, name and level (its leagues_echo_bosses row). Normal definitions are not
modified ([echo-bosses.md](echo-bosses.md)).

The [Wiki fight description](https://oldschool.runescape.wiki/w/King_Black_Dragon_(Echo)#Mechanics)
and [Echo black dragon](https://oldschool.runescape.wiki/w/Black_dragon_(Echo)) guide the shared
Raging Echoes and Demonic Pacts controller in `plugins/bosses/kingblackdragon/Echo.KingBlackDragon.js`.
The King never melees. It breathes every four ticks, then every three once enraged.

| Breath | Target | Effect |
| --- | --- | --- |
| Standard | Player | Normal dragonfire protection, damage tables and messages |
| Corrupting | Player | Pink dragonfire switches prayers off on impact |
| Explosive | Launch tile | An X across 3x3 tiles deals 12-18 damage, expanding to 5x5 in enrage |
| Shocking | Launch tile | A five-tile cross drains 7 from each skill including Hitpoints per tick for 3 ticks, rising to 12 ticks in enrage |
| Icy | Launch tile | An ice block appears on the tile. A player still there freezes for 10 ticks |
| Toxic | Launch tile | The centre and four nearby droplets leave venom pools. Enrage covers the Wiki's ten tiles with nine droplets plus the centre |

At half health four level-227 black dragons with 190 HP appear. Their south-west tiles are
(2283,4705), (2262,4704), (2262,4688) and (2284,4688) on plane zero. The private lair keeps
the map coordinates even if the player lures the King away. While any brood member lives, the King
takes 0 from new attacks and from direct damage such as burns, recoil and thralls. An attack
already in the air when they rise still lands: the [fight video](https://www.youtube.com/watch?v=vzsl6vDgRM8)
shows a 45 on the King with the brood already up. Explosions and shocks can still hit
the brood for 15-20 within a 3x3 around each affected tile. The last death triggers enrage.
The brood's estimated 13-tile breath range lets all four dragons reach the middle from their
corners. Beyond that range or without a clear shot they move. With the player under it or within
halberd range, 2 tiles, a dragon stops using dragonfire and walks up to melee (Wiki), which is
how players stack them. Its melee hits up to 21, as an ordinary black dragon's with the same
Attack, Strength and Defence does; the Wiki gives no number for the Echo ones. The King's range
remains eight tiles.
Shots keep their launch deadline and use the phase at impact for their area, duration and spread.

**Timing and placement.** Counting launch as tick one, the breath lands on tick four (90 client cycles)
or tick three in enrage (60 cycles). Toxic droplets land two ticks after the first impact in either
phase. The Wiki allows up to four tiles of spread. The current approximation samples distinct
open tiles in the tighter 5x5 square seen around the impact. Each pool lasts 150 ticks from its
own landing, refreshes on another landing and clears on defeat or exit. The Wiki describes two
eruptions in enrage. The controller models their combined coverage as one simultaneous spread.
Flight times, pool lifetime and corner coordinates are inferred from gameplay observations.

**Standing damage.** The [Thousand-dragon ward](https://oldschool.runescape.wiki/w/Thousand-dragon_ward)
prevents venom status while the venom attack still deals damage. [Player accounts](https://www.reddit.com/r/2007scape/comments/1h7wdu7/echo_kbd_sucks_for_melee/)
also identify the floor as dangerous with the ward equipped. The amount is inferred from
[Araxxor's recorded pool hits](araxxor.md). An occupied tile deals 4-5 damage with venom
hitsplat 5 once per tick, even if another splash refreshes it. Venom protection applies separately.
For shock, the Wiki's all-stat drain is interpreted to include 7 Hitpoints through the hit queue.
The video shows avoidance, so neither damage value is measured from it.

The King is the attacker for the explosion, each occupied shock pulse and each occupied pool
tick. These are fixed hits that bypass protection prayers. The usual combat hooks handle
Thorns, shield reflect and recoil. Skill drains and venom status apply separately,
and these hits skip the shared poison roll that NPC 239's other hits make. This pact
interaction is inferred from the attacks belonging to the King, without an Echo hit recording.

**Visual matches.** The [fight video](https://www.youtube.com/watch?v=vzsl6vDgRM8) is a visual reference.
The supplied frames and the `osrs-243_2026-12-09` cache gamevals suggest
dragon fire 393, toxic 394, ice 395, lightning 396 and corrupting 1471 with impact 1473.
The cross uses lightning_tile_blue 2429 each tick. Its four frames take 6 + 6 + 6 + 4 client
cycles (440 ms), leaving 160 ms before the next pulse on a regular tick. Both renderers only
extend repeated graphics for tick jitter when their duration spans at least a server tick.
Ice uses barrage 369 and the blast uses 131.
Toxic uses Araxxor droplet 2924, splash 2923 and acid pool object 54148. No Echo fight packet capture
confirms the matches or timing. Equal breath weights, the exact freeze duration and damage ranges,
and the brood's dragonfire protection table remain approximations.

Each kill drops normal loot and emits one Echo completion for equipment and progression.
The player keeps the same room and ground loot. Each returning King requires a fresh orb
check and gets a new encounter timer, full health and a clean arena. If an attack already in
the air kills the King while its brood lives, the living dragons leave with it. No normal kill credit
or achievement callback is added here.

The [Echo fight description](https://oldschool.runescape.wiki/w/King_Black_Dragon_(Echo))
does not give a respawn interval. As an estimate, the Echo uses the private King's 16-tick
base delay and the same `npc:respawn-ticks` hook. The [league adjustment](npc-respawns.md)
makes this four ticks after despawn in Raging Echoes and Demonic Pacts. Leaving, death,
logout and shutdown cancel the timer and clear the fight. Disconnected players recover
beside the spider room's lever.

Source: [Echo King Black Dragon](https://oldschool.runescape.wiki/w/King_Black_Dragon_(Echo)).
