# Amoxliatl

Amoxliatl (https://oldschool.runescape.wiki/w/Amoxliatl), the post-quest boss beneath the Ruins of Tapoyauik, solo, built from rsprox captures (https://rsprox.net/database, recordings 1140, 1147 and 1695), the OSRS Wiki (Amoxliatl, Amoxliatl/Strategies) and the cache. It is one plugin, `server/plugins/bosses/Amoxliatl.plugin.js`, with one unit per part in `server/plugins/bosses/amoxliatl/` and its data in `plugins/bosses/data/amoxliatl.json`.

Recordings 1140 and 1147 are from Leagues VI worlds (rev 237). R1147 gives the way in and out and the kill. The ordinary post-quest encounter in R1140 supplies the special attack messages, shatter sequence and respawn interval. Recording 1695 (rev 226, a main world) shows the quest variant (`amoxliatl_quest`, 400 hitpoints); R1140 has the same quest fight (ticks 7540-7700) before its 40 post-quest kills (7839-12675), and then Echo kills (12960 on). [R1140](https://rsprox.net/download/1140) · [R1147](https://rsprox.net/download/1147) · [R1695](https://rsprox.net/download/1695)

The Heart of Darkness's fight is in her chamber too, started by the quest plugin (`amoxliatl:quest-fight`); see [The quest's fight](#the-quests-fight). Outside her chamber she makes only her plain attack (11530 and the magic hit), with none of the chamber's mechanics.

## Layout

| File | What it owns |
| --- | --- |
| `Common.Amoxliatl.js` | The data, the saved attributes, the captured fade, sounds and map animations. |
| `Chamber.Amoxliatl.js` | Her chamber: the instance, the door in, the ice blockages out, logging out inside, her (re)spawning. |
| `Fight.Amoxliatl.js` | A fight: her rising, the attack slot, standard attacks, spikes, icy pools, Icicle Crash, the HUD. |
| `UnstableIce.Amoxliatl.js` | Unstable Ice: the throws, the blocks, melee on them, shattering. |
| `Kills.Amoxliatl.js` | The kill: the pools going, the kill count and fight duration, the loot, her respawn. |
| `CombatAchievements.Amoxliatl.js` | Her kill count for Combat Achievements and the fight's own tasks. |
| `Commands.Amoxliatl.js` | Developer commands for testing. |

## The way in

Once The Heart of Darkness is done, the door west of the frost nagua (`vmq3_ruins_door_multi`, 55355 at 1601,9630) is "Door", Pass-through: the cache turns it with varbit 11117, the quest's stage. Before then it is the Frozen door and the quest handles it. As captured, from the click:

| Tick | What |
| --- | --- |
| 0 | Busy, the fade out (script 948), the HP HUD emptied |
| 1 | The minimap off |
| 2 | Map square 5446 (8x8 chunks, plane 0, unturned) copied into the instance; the player at 1376,4511 facing west; the three ice blockages (54282) added at 1377,4510-4512; the track The Guardian of Tapoyauik (807) |
| 4 | The minimap on, not busy, the fade back in; the multiway indicator on |
| 6 | The fade overlay closed |
| 7 | She rises at 1362,4510 facing east (11527), "Euat! You are not welcome here!" overhead and in the chatbox (`npc_say`), and the boss HUD comes up in her colours (3204, 11761, 21407) |

The blockages: Exit asks "Are you sure you want to exit?" (Yes./No.); Quick-exit doesn't. Out is the same fade, landing at 1602,9631. Leaving any way (the blockages, a teleport, death, logging out) ends the chamber; a player who logs out inside, or is saved there, logs back in outside the door.

A death in the chamber ends it like any other way out, and its grave (the Gravestones plugin) is outside the door, at 1602,9631 (Wiki: "a grave outside the instance").

## The fight

She attacks 4 ticks after rising, then every 8 ticks (both captures), following the player to melee distance: the Wiki's "drag" works because she walks after the player before she can attack again. The shared NPC status data gives both forms (13685 and 13686) 100% freeze resistance. [Wiki revision 15401516](https://oldschool.runescape.wiki/w/Special:PermanentLink/15401516)

### Standard attack

`amoxliatl_attack` (11530) and a magic hit of up to 22 on the same tick (captured: the player's block on that tick); Protect from Magic blocks it. The ice spikes (map animation 2942) are drawn on the floor around the player as captured, never on a tile with an icy pool or a standing ice block (R1140, 354 attacks: 0 of 12,775 spikes, with 110 block tiles in reach). Of the other floor tiles within 6 of the player: their own always (R1140 344 of 344, R1695 9 of 9, R1147 4 of 4; the Wiki's "on the player's current tile"), the 8 around it 87%, the next two rings 25%, the three after that 33%. Counted with `node scripts/rsprox-amoxliatl.mjs <transcript> --spikes`. Each is one 150-cycle animation (seq 11543): a short warning, then the spike rising through ticks 2-3. 3 ticks after the attack they hit a player who was still on one of their tiles the tick before: 6-16 (R1140: over 90 spike hits from 6 to 16, none with the pools' sound; R1147 ticks 352 and 360: 10 and 6). Every player who had stepped off by then took nothing (the other 11 attacks), the Wiki's "step back two tiles after she starts a standard attack".

3 ticks after the attack an icy pool (54279, a random rotation) forms on the tile the player stood on when she attacked (captured), with sound 9726 from the middle of the platform (always 1365,4511, both captures). Standing on a pool deals 6-10 a tick (Wiki; R1140's pool hits are all 6-10), each hit with sound 4464 (R1140). Pools stay until she dies: on the killing blow each one goes with a puff (map animation 2938, captured).

Her spikes and pools are her hits, not plain damage: through prayer and never missing, but from her. On live, with a shield worn, Thorns answered every one the next tick (R1140: 106 of 106 pool hits and 86 of 86 spike hits; it answered none while the shield was off). So Thorns and the shield reflect pact apply to them here (issue #6422).

### Specials

After every 2-4 standard attacks (Wiki) she uses a special: the first at random, then in turn (both captures: four standard attacks, a special, three, the other). With the player on the 3-wide path to her platform (x 1372 and east) she has no room for Unstable Ice and uses Icicle Crash (Wiki). Icicle Crash comes on her usual turn, 8 ticks after the standard attack before it, and Unstable Ice a tick later, at 9 (R1695 ticks 4863-4871 and 4896-4905). Her next attack comes 9 ticks after Icicle Crash and 7 after Unstable Ice, not her usual 8 (R1140: 38 of 38 and 40 of 40; R1695 ticks 4871-4880 and 4905-4912).

**Icicle Crash** clears active prayers before sending the game message "`<col=ff3045>Amoxliatl disables your prayers and launches an icicle attack!</col>`" (R1140 tick 7875). With no prayer active, it leaves prayer state alone and sends "`<col=ff3045>Amoxliatl launches an icicle attack!</col>`" (ticks 9718 and 9783). The message is followed by `amoxliatl_point` (11531) and an icicle (projectile 2936, cycles 50-150, heights 448 to 0 on the wire: 112 to 0 in the data, which `PacketSender.sendProjectile` multiplies by 4) homing on the player. 5 ticks later it lands (spot 2935, sound 9720) for up to 34 magic damage; Protect from Magic on by then negates it (Wiki).

**Unstable Ice** uses `amoxliatl_summon` (11533), "`<col=00e6e6>Amoxliatl forms some unstable ice blocks around you.`" (spam, R1140 tick 7909), and a throw (projectile 2936, cycles 50-90) at each block's tile with the impact drawn there on landing. 3 ticks later the blocks (13688, "Unstable ice") stand there (11536, sound 9713). The Wiki gives 1-4 blocks near the player and no layout. As thrown on live, they make one connected shape on a 2-tile grid, each block 2 tiles straight across from another: pairs, lines of 3, Ls, 2x2 squares, S-shapes (R1140: 45 of 46 throws; R1695: 1 of 1). The shape's nearest block is 1-3 tiles from the player (17, 19 and 10 throws). No block landed on the player, her, the path or a pool (130 blocks). R1140 threw 2, 3 and 4 blocks 14, 23 and 8 times, and 1 block once, by the platform's edge with no room for a second. Here the first block goes on a free tile within 3 of the player and each next one 2 tiles across from a block already placed, on a free tile; with no room left the throw is smaller. Counted with `node scripts/rsprox-amoxliatl.mjs <transcript> --ice`.

- Only melee hurts them (no thrall does), and a melee hit on one is a max hit that ignores the weapon's delay and leaves one of a tick (Wiki). They have 10 hitpoints (cache), so every hit breaks one: as captured, the hit shows 10, it bursts (11035, sound 9721), and a tick later it is gone with an icy pool on its tile.
- Ranged and magic on one are 0s from the roll (`onNpcImmune`).
- 2 ticks before blocks still standing would shatter she winds up (`11534`; R1140 ticks 7924, 8800 and 12433, every shatter it shows).
- Blocks still standing 14 ticks after forming burst (11035, sound 9721) and show one heal hitsplat of 16–25 per block. On that tick, icy pools fill the available platform tiles in the 3×3 square centred on each bursting block, following the Wiki, with one pool sound (9726) from the centre. The blocks disappear one tick after bursting. The Leagues VI recording R1140 shows a wider, platform-clipped diamond with a Manhattan radius of two. It added 28 pools at tick 7926 and 25 at tick 8802 after accounting for existing pools. [Wiki revision 15399415](https://oldschool.runescape.wiki/w/Special:PermanentLink/15399415)

### The kill

**Floor items.** What a kill leaves on the room's floor, tradeable or not, a scroll box too, lasts 18,000 ticks (rsprox 237/01140, a Leagues world), through the room's `groundItemDespawnDelay`. What the player drops by hand lasts the ordinary 300. The usual 200 or 300 ticks apply everywhere else, and a pile that is moved out of the room takes them there, its age starting again.

As captured: her death (11532) and the pools going on the killing blow; 2 ticks later (`deathTicks`) "Your Amoxliatl kill count is: N." (varp 4403), "Fight duration: m:ss.cc" (timed from her rising, so the capture's 0:24.00 kill was 40 ticks), and the loot on her middle tile. The HUD fades 4 ticks after that. While the player stays, she rises at (1362, 4510), facing east with animation 11527, 28 ticks after the kill count and 30 ticks after the death animation (Leagues VI R1140, corroboration only: kill-to-rise intervals 7945–7973 and 8058–8086, with her removed on the kill-count tick). The Wiki's infobox gives a respawn of 29 ticks without saying what it counts from; no main-world recording shows a post-quest kill (R1695 has only the quest fight, where she doesn't die), so the recorded 28 stays until one does. [Wiki revision 15401516](https://oldschool.runescape.wiki/w/Special:PermanentLink/15401516)

A player who leaves between her last hitpoint and the kill count has the count, the fight duration and the tasks all the same, as one who logs out or dies then, and she doesn't rise again. The loot of one who left alive lies outside the door, at 1602,9631; of one who logged out it waits for the next login ([npc-drops.md](npc-drops.md#leaving-a-private-room)). An Echo already down counts as the player leaves, and her equipment goes the same way as the loot; the time is the killing blow and the 2 ticks of her death, for one who stays too. A player who dies before her death has ended doesn't have the Echo, and when the server stops before then she is fought again: floor items aren't saved. That is ours: no recording shows it.

Loot (NpcDrops, the Wiki's table): two rolls on her table and one frozen tear roll per kill (Wiki), the tears one roll of 10 (2-4 at 6, 5-10 at 3, 10-20 at 1) rather than the three separate rolls the export lists.

### Combat Achievements

Counted by event (`combat-achievements/data/monsters.json`), so the kill count and the fight duration come before any task, as captured. The plugin judges:

| Task | Rule |
| --- | --- |
| Temotli Triumph | Every hit of the player's in the chamber with the glacial temotli. |
| Amoxliatl Speed-Trialist, Speed-Chaser | A fight duration under 100 and 50 ticks. |
| Nagua Negation | No damage taken in the fight. |
| Kemo Makti | 10 kills without leaving the chamber. |
| Totally Shattered | No unstable ice shattered in the fight. |
| Without Ralos' Light | No prayer points lost in the fight. |

## The scoreboard

The Ancient tablet by her door (`amoxliatl_scoreboard` 52693, shown as `amoxliatl_scoreboard_op`
54277 "Ancient tablet": Read once The Heart of Darkness is done) opens interface
`amoxliatl_scoreboard` (878): the reader's kill count, deaths and best time, then the world's
(Wiki, Ancient tablet (Amoxliatl); the labels and the "Amoxliatl Statistics" title are the
cache's). The personal kill count and best time are the kill messages' own; a death in her chamber
counts, the quest's fight doesn't. The world's numbers are kept in
`data/saves/amoxliatl-scoreboard.json`. No recording reads it, so the number and time formats
follow the Araxxor board's recording; a missing time is the cache's default "-". Deaths are heard
through onPlayerDefeated, which every death reaches (onPlayerDeath stops at Death's Office's first
grave).

## Data fixes

- `npc-combat-defs.json`: her death 11532 and no block or attack animation (the plugin plays her attacks), the blocks with none, so the human ones never play on them.
- `monsters-complete.json`: immune to poison and venom (Wiki).
- `PacketSender.sendTypedMessage(chatType, text, from)` with `api.core.ChatType` (`SPAM` 105, `NPC_SAY` 116): game messages on the chatbox's other channels, which `sendMessage` (type 0) can't reach.

## Estimates

- The spike spread models the captured tiles. Spike damage is the range R1140 shows (6-16); the Wiki gives none.
- How the block shape grows. Growing it through free tiles fits R1140's block counts and distances; R1140 tick 12177's shape is the one that isn't connected, and the tile that would join it is the player's own or off the floor.
- The capture's Exit prompt opened with the player a few tiles from the blockage; here the player walks up to it first.
- The multiway indicator comes on with the move in (tick 2), not with the fade back (tick 4).
- The respawn interval: 28 ticks from the kill count comes from Leagues VI R1140 alone (corroboration only); the Wiki's 29 has no stated starting point. A main-world post-quest kill would settle it.

## The quest's fight

As captured twice (R1695 ticks 4831-4934, R1140 ticks 7605-7693): the same fade into her chamber, the player at 1371,4511, her track (807) unlocked and played with the move in. The guardian (`amoxliatl_quest`, 13686) is there 2 ticks later as the fade comes back, with no rise and no line, and attacks 4 ticks after that; the fight is hers in every other way, with the quest's colours on the special messages.

She doesn't die. At 0 HP (`questEnd` in `Kills.Amoxliatl.js`) she becomes `amoxliatl_quest_inactive` (13687), plays 11531 with "Zema ami miki!" overhead and as `npc_say`, her pools go with a puff, and she throws one last icicle (2936, cycles 50-90, heights 112 to 25) at the player. 3 ticks later the player teleports (4018, spot 2754) as she plays her death (11532), sound 7928 and the HP HUD going a tick after; 6 ticks after the 0 HP the player is at 1615,3211, and a tick later the quest's "Amoxliatl banishes you from Tapoyauik." No loot, kill count or best time. As recorded, the quest moves on (varbit 72 to 74, `amoxliatl:quest-won`) and the player is held on the 0 HP tick, so a logout before the teleport keeps the win and is saved at 1615,3211. The quest's saved state remembers that the banishment's talk is still to come (`banishTalk`), and the next login plays it if its last line was not shown (ours: no recording logs out there). A player who dies after the 0 HP tick keeps the win, is not moved and gets no talk then; they respawn as usual and the talk comes at the next login (ours: no recording shows a death there).

## Not in yet

- Nothing under the normal fight: the Echo's own mechanics are built (see below, from R1140).

## Testing

From `server/` after `yarn build` and `yarn ensure-cache`, run `node --test tests/amoxliatl.test.cjs tests/echo-amoxliatl.test.cjs tests/amoxliatl-scoreboard.test.cjs tests/freeze-resistance.test.cjs`.

Developer commands: `::amoxliatl` (outside her door), `::amoxliatlhp <hitpoints>`, `::amoxliatlspecial <icicle|ice>` (her next attack). `::quest heart of darkness complete` opens the door.

# Leagues VI Echo

A Leagues VI character carrying the Varlamore echo orb is asked "Fight the Echo of Amoxliatl?" at
the door. Yes leads to a private chamber of her own, the same way in as the normal fight. The Echo
is the normal Amoxliatl, dressed by EchoBosses with the Wiki's Echo profile (650 hitpoints) and
live's Echo models ([echo-bosses.md](echo-bosses.md)). She fights as recorded:
[rsprox.net 1140](https://rsprox.net/download/1140) (rev 237.1), with 7 Echoes and 6 kills.
`EchoFight.Amoxliatl.js` runs her turns. The normal fight still runs her rising, the HP HUD and
her death. Every number is in `amoxliatl.json` (`echo`), with ids by gameval name.

## Her turns

She attacks on the fight's own clock: the first turn 4 ticks after she rises, then every 4. The
combat engine's attack turn does nothing for her. She follows the player to melee distance like
the normal boss.

| From her turn | What happens |
| --- | --- |
| +0 | The combo animation and two magic shots at the player |
| +1 | The black icicle, from her middle to the tile the player stood on at +0 |
| +3 | The first shot lands. The icicle lands with its spikes, and a pool forms on its tile |
| +4 | The second shot lands |

- **Magic shots:** Protect from Magic blocks them (160 of 160). Unprayed, they hit 0-30.
- **Icicle damage:** the icicle and its spikes hit whoever is on them as the tick before the
  landing ends.
  - Stepping off on the landing tick is too late: 19 of 19 were hit.
  - They hit through prayer, for 18-26.
- **Spike area:** the icicle's tile, and every floor tile 2-4 steps away, except the 8 tiles
  around it.
  - Those 8 tiles are safe: 149 of 149 players there took no spike damage. That matches the Wiki.
  - Each spike shows 2 client cycles later per step from the tile.
- **No hit:** the player hears the icicle shatter (sound 7965).

## The phase casts and the enrage

On her first turn at or below **520** hitpoints, the turn is a phase cast instead. She casts
again on her first turn at or below **250**.

- **The 520 threshold:**
  - Recorded casts came at 476-516 HP. Turns at 538 HP or more never cast.
  - The Wiki says 500, which doesn't fit casts at 516, 514 and 513.
  - The second threshold fits the Wiki's 250.
- **What a cast does:**
  - She says "Rani grows within me!" or, for the second, "Let the darkness consume you!".
  - Spikes cover every floor tile within 2 steps of the player: 13 tiles on open floor.
  - The next tick, prayers go off with "Amoxliatl disables your prayers.".
  - 3 ticks after the cast, the same hit as the icicle's lands on anyone still on those tiles.
    Pools form on them, except where one already is.
- **Her next turn** comes 5 ticks after a cast.

From the second cast she is enraged. Her turns come every 2 ticks: only the icicle, with no magic
shots.

## Pools

- **Damage:** a pool hurts a player on it from its second tick on, for 7-15 a tick (10 recorded).
  Nothing happens the tick after it forms.
- **Lifetime:** it goes after 100 ticks with a puff (4 recorded). The Wiki says "~40 or so
  seconds".
- **Her death:** every pool goes when she dies.

## Her hits

The icicle, the spikes and the pools are her hits, like her shots.

- On live, Thorns answers them as it answers her shots, the next tick:
  - every enraged icicle hit while the player wore a shield (5 of 5);
  - two pool ticks with nothing else landing (fight 6, ticks 13 and 14).
- With a weapon in place of the shield, nothing answered.
- So the same "an NPC hit the player" effects (Thorns, the shield reflect pact) apply to them
  here.
- The normal fight's spikes and pools are her hits too (see the normal fight above).

## Kills and respawns

- **Kill messages:**
  - The Echo service sends the Echo's kill count and its personal best, or "Duration".
  - Each Echo is timed from her rise, as live times her: 99 ticks from the rise to the kill count
    read 0:59.40.
  - The normal boss's "Fight duration: … Personal best: …" line follows, against the normal
    personal best (6 of 6).
  - The normal kill count isn't touched (varp 4403 unsent).
- **HUD:** it fades as after a normal kill.
- **Respawn:**
  - With the player still in the chamber, the next Echo rises 28 ticks after the kill count, as
    the normal boss does. The recorded Echoes rose 26-28 ticks after it.
  - Each rise is a new Echo encounter, so the orb must still be carried. Without it, none rises.
- **Rise lines:** she says "Euat! You are not welcome here!" when she first rises in a visit, and
  after that one of "We are not done yet!", "I am not so easily destroyed!" and "This is not yet
  over!". The normal boss now does the same, as R1140 shows for both.

## Not verified

- **Magic shot max hit:** 30 comes from 10 unprayed shots. The Wiki gives a max hit of 93, which
  doesn't fit.
- **Hit ranges:** the icicle's 18-26 and the pools' 7-15 are the recorded ranges. The 26 and 15
  were single hits.
- **Respawn timing:** why an Echo sometimes rose a tick or two earlier than 28.
- **Normal personal best:** whether an Echo kill faster than the normal personal best would
  replace it. No recorded kill was faster.
- **No normal personal best yet:** with none, the normal duration line is not sent. Nothing shows
  what live sends then.

Source: [Echo Amoxliatl](https://oldschool.runescape.wiki/w/Amoxliatl_(Echo)).
