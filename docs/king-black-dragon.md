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

Its fight is `plugins/bosses/kingblackdragon/Echo.KingBlackDragon.js` (Wiki: King Black Dragon (Echo), Black dragon (Echo)).
It never melees and breathes every 4 ticks (3 when enraged), one of six breaths chosen at random (equal odds: ours):
standard dragonfire (the normal 65/50 breath tables, antifire tiers and messages are kept; the Wiki gives no Echo cap),
explosive dragonfire (a shot at the player's tile that lands 4 ticks later as an X-shaped 3x3 blast of 12-18), shocking
breath (a cross on the tile for 3 ticks that drains 7 from every stat each tick spent in it), icy breath (freezes 10
ticks if the player is still on the tile), toxic breath (envenoms on contact and splashes droplets up to 4 tiles away that
envenom while stood on, 15 ticks) and corrupting dragonfire (switches the prayers off). At half hitpoints four Echo black
dragons (190 hitpoints, level 227, dragonfire and melee) rise near the corners (ours: 6 tiles off its spawn) and the dragon
takes no damage until they are dead; its explosive and shocking breaths hurt them for 15-20 in a 3x3. When the last dies it
enrages: attack speed 3, the blast 5x5, the shock 12 ticks, toxic breath twice (10 droplets). Ours: the odds, the flight
times (explosive 4, shock 2, ice 2, toxic 3), the droplets' 15 ticks, the corrupting breath's shot, every graphic (the breath
projectiles' ids drawn on the ground) and the dragons' breath. No recording shows the Echo.

Its normal loot drops as from a normal kill; completion emits one Echo event for the
Echo equipment roll and progression.
No normal KC/achievement callback is added here. The lair does not respawn another
boss in the same encounter. Leaving, death, logout and shutdown destroy the private
actors and clear pending damage. Disconnected players recover beside the spider room's lever.

Source: [Echo King Black Dragon](https://oldschool.runescape.wiki/w/King_Black_Dragon_(Echo)).
