# Motherlode Mine

Prospector Percy's mine under Falador (`server/plugins/areas/MotherlodeMine.plugin.js`, with its parts in `server/plugins/areas/motherlode/`). Behaviour is from the OSRS Wiki, and the mine's packets are from live captures. Where neither covers something, it follows OpenRune-Server's `motherlode-mine` module (ISC licence).

The plugin lives under `areas/` so that its "Ladder" handler runs before the generic one in `objects/Ladders.plugin.js` (plugins load in path order).

## How it works

- **Veins:** the map holds all 266 veins depleted (locs 26665-26668), and the server spawns the live veins (26661-26664) over them at startup.
  - Mining needs level 30 (not boostable) and gives 60 XP per pay-dirt. The roll for each pay-dirt is OpenRune's, made every pickaxe interval.
  - A vein's lifespan timer starts with its first pay-dirt: 38-45 ticks below (Wiki: 23-27 seconds; rev 241 [`d6cfc3ea`](https://rsprox.com/recordings/d6cfc3ea671d48f8b9c212de8c00dd2c/) records 44 ticks twice: t3461→t3505 and t3701→t3745), or 60-67 on the upper level (Wiki: 36-40 seconds).
  - When that lifespan expires, the respawn clock starts immediately — 175 ticks on the lower inner ring and 100 ticks on the lower outer ring and upper level across rev 241-243 captures (broadcast to scene viewers via `add_overlaytimer_loc` 5474 as `remaining + 1`: 176 vs 101) — while the vein stays live for one final pay-dirt (Wiki `Ore vein`; `d6cfc3ea` t3505→t3521, t3508→t3511, t3745→t3757, t3820→t3831). The next pay-dirt depletes the vein, stops everyone mining it on that tick, plays sound 2661, and sends `add_overlaytimer_loc` (5474) on the depleted loc with `remaining + 1` ticks. If nobody mines the vein before the respawn timer ends, it resets cleanly without depleting.
    - **Wiki differences (captures take precedence per `server/docs/agents/sources.md`):** the OSRS Wiki `Ore vein` page states 150 ticks for the lower inner ring and claims untouched lower-level veins remain expired indefinitely, whereas normal-world rev 241-243 captures consistently record 175 ticks on the lower inner ring (`5474` = 176) and clean resets on untouched lower veins (`3e1b1cf9` `(3729, 5677)` t5951→t6051 and `(3754, 5654)` t7729→t8146). Unobserved lower outer-ring veins without recorded `5474` events default to the 100-tick outer-ring timer, and all 61 upper-level veins (46 individually recorded with `101` on `rsprox.com`, 0 with `176`) use the 100-tick upper-level timer.
- **The ore** is rolled when the pay-dirt is mined, not when it's cleaned (Wiki). Pay-dirt with no roll (given by a command, or banked before #6804) is rolled when it's deposited.
  - Rolls go top-down: nugget, runite (85), adamantite (70), mithril (55), gold (40), else coal.
  - The elite Falador Diary adds 1% to runite's chance, 2% to adamantite's and 1% to mithril's (Wiki, Mod Ash on 27 January 2022: "roughly", "added to the existing percentage chance"). His shorter answer of 13 June 2022 is about 1 percentage point for each ore; the first is used because it gives a number per ore. No lower tier adds any. Pay-dirt rolled at the hopper counts it too.
  - The rates give a nugget 1 in 32 at every level, and coal 96.9% at level 30 down to 24.6% at 99, as the Wiki's chart shows.
  - Cleaning gives the Wiki's bonus XP: coal and gold 15, mithril 30, adamantite 45, runite 75.
- **Banking:** pay-dirt can't be banked (Wiki, Pay-dirt: "Pay-dirt cannot be deposited in the bank"). Every bank and deposit box path refuses it through `onCanBankItem` with the repo's unbankable-item line, "A magical force prevents you from banking this item!" (ours: no capture has the refusal). A Deposit-all sends it once, for the first pay-dirt slot. Pay-dirt banked before the veto stays in the bank and can be withdrawn; it can't go back in.
- **The machine:**
  - A hopper takes as much pay-dirt as the sack has room for. The sack holds 108, or 189 with the bigger sack, counting what's still being washed.
  - The pay-dirt floats down the channel and becomes ore in the sack 12 ticks after the deposit.
  - The upper hopper is fenced in by railings, so it's used across them from the walkway in front, (3755, 5676). An object route hook sends the player there instead of to a side of the hopper.
  - It only moves while at least one water wheel turns: "any pay-dirt that was making its way to the sack will stop in place" (Wiki). Pay-dirt deposited while both wheels are jammed still appears at the top of the channel and waits there.
  - The channel's water only shows while a wheel turns. When both are jammed it is removed, and it comes back after a repair.
- **The struts:**
  - A broken strut is repaired with a hammer, or with an Imcando hammer or its off-hand version, carried or wielded (`items/Hammers.js`; Wiki, Imcando hammer and Imcando hammer (off-hand)). Each tick there's a 12% chance of a repair at Smithing 1, up to 27% at 99, for 1.5 times the current Smithing level in XP, so a boost counts (Wiki, Strut, revision 15329807).
  - While a wheel is jammed, Percy calls out one of his transcript's overhead lines every 6 ticks, from the lines for one wheel or for both.
- **The sack** gives the nuggets first, then each ore into the free inventory slots. Varbit 5558 is its count, which the HUD and the sack loc (26688, empty or full) both read.
- **Leaving:** mining a vein, clearing a rockfall and hammering a strut end when any teleport begins, with a teleport of one tile (a cave-in's push too) and at 0 Hitpoints (`State.MotherlodeMine.js`, `takenAway`; ours). They also end, with the line a click gives, once the pickaxe or the hammer is gone (ours).
- **Rockfalls** (26679/26680) are mined away for 10 XP (Wiki). They come back down later and hit whoever stands on the tile for 1-4 (Wiki), moving them off it.
- **Prospector Percy's unlocks** run through his Wiki transcript. The plugin answers its "If the player..." conditions (`api.onNpcDialogueCondition`) and makes each purchase on its "You pay Percy N nuggets." step:
  - the upper level, 100 nuggets and 57 Mining;
  - the bigger sack, 200 nuggets;
  - the upper hopper, 50 nuggets.

  The Wiki's transcript has no lines for two branches, so `npc-dialogues.json` fills them from Percy's own lines:
  - **Buying the bigger sack:** "You pay Percy 200 nuggets.", then back to the question, like his other purchases.
  - **When only the bigger sack is bought:** "Let me have a think...", his lines for the two upgrades left, then the same menu.
- **The upper level** is a bridge on the same plane. Varbit 2086 says which level the player is on, and the ladders (19044 at the foot, 19045 at the top) are multilocs on it.
  - The map stores the bridge's locs a plane up. The server sends their changes on plane 0 (as captured), and the client's `SceneBuilder` maps them onto the bridge, so its veins and rockfalls change in place.
- **The crates** (loc 357, "Crate") round the machine hold a hammer at (3752, 5674), (3756, 5668) and (3752, 5664), and a bronze pickaxe at (3758, 5671), (3755, 5665) and (3753, 5659) (Wiki: Crate (old)). Searching one gives its item unless the player already carries one.
- **The nugget shop** stock and prices are the Wiki's: the prospector outfit, coal bag, gem bag, soft clay pack and bag full of gems.

## Ways in and out

| Loc | Where | Goes to |
| --- | --- | --- |
| Cave 26654 "Enter" | Dwarven Mine (3059, 9764) | **(3728, 5692)** |
| Tunnel 26655 "Exit" | (3728, 5693) | (3060, 9766) |
| Cave 30374 "Enter" | Mining Guild (3055, 9743) | (3718, 5678) |
| Tunnel 30375 "Exit" | (3717, 5678) | Mining Guild (3054, 9744), needs 60 Mining |
| Ladder 19044 / 19045 | (3755, 5673) / (3755, 5674) | (3755, 5675) up / (3755, 5672) down |
| Dark tunnel 10047, eastern | (3760, 5670) ↔ (3764, 5671) | (3765, 5671) / (3759, 5670), needs 54 Agility and the medium Falador Diary's reward claimed |
| Dark tunnel 10047, southern | (3744, 5642) ↔ (3745, 5645) | (3745, 5646) / (3744, 5641), needs 54 Agility |

The dark tunnels are `skills/data/agility-shortcuts.json` entries, one per tunnel (`at`); this plugin no longer handles them (its own handler ran first and let anyone with 54 Agility through, #6420). The Wiki (Dark tunnel (Motherlode Mine)) says the northern one by the bank needs the easy and medium Falador Diary, with "the reward for the medium diary must be accepted", and the southern one needs no diary. The refusal "You need to complete the medium Falador Diary to use this shortcut." is ours: no capture or Wiki page has it.

Bold is captured; the rest are OpenRune's.

## From the captures

### Going in, mining, depositing and collecting

- **The cave:** the crawl animation 2796 and sound 2454 (2 loops, delay 4), then the move the next tick. The tick after that, the HUD (interface 382) opens in the toplevel's `overlay_hud` (164:8).
- **A vein:**
  - Mining plays the pickaxe's wall animation (6758 with a dragon pickaxe) and starts with "You swing your pick at the rock.".
  - Each pay-dirt gives "You manage to mine some pay-dirt." and sound 3600.
  - Both lines are spam, which the player can filter: all 19 swings and 108 pay-dirts read in four normal-world recordings, rev 241-243 ([`d6cfc3ea`](https://rsprox.com/recordings/d6cfc3ea671d48f8b9c212de8c00dd2c/?from=3457&to=3461#t3457) t3457 and t3461, `b064973b`, `50e638d4`, `3e1b1cf9`).
  - The pay-dirt that fills the inventory opens a message box, "Your inventory is too full to hold any more pay-dirt.", with sound 2277, and ends the mining animation, all on its own tick (5 of 5: [`d6cfc3ea`](https://rsprox.com/recordings/d6cfc3ea671d48f8b9c212de8c00dd2c/?from=3866&to=3868#t3867) t3867, [`b064973b`](https://rsprox.com/recordings/b064973bcce444ad812df41099769b7e/?from=2051&to=2053#t2052) t2052, [`50e638d4`](https://rsprox.com/recordings/50e638d4327f4a82bda4bb9308d9ef19/?from=1758&to=1760#t1759) t1759, [`3e1b1cf9`](https://rsprox.com/recordings/3e1b1cf9b3ea405c996e730b19cb059a/?from=5903&to=5905#t5904) t5904 and [t6412](https://rsprox.com/recordings/3e1b1cf9b3ea405c996e730b19cb059a/?from=6411&to=6413#t6412)). Its XP comes after the box, so a level-up waits for the box to close.
  - Across normal-world rev 241-243 captures ([`d6cfc3ea`](https://rsprox.com/recordings/d6cfc3ea671d48f8b9c212de8c00dd2c/) World 622 `2026-10-25`, [`3e1b1cf9`](https://rsprox.com/recordings/3e1b1cf9b3ea405c996e730b19cb059a/) World 357 `2026-11-03`, [`50e638d4`](https://rsprox.com/recordings/50e638d4327f4a82bda4bb9308d9ef19/) World 306 `2026-11-04`, [`2ffabf3c`](https://rsprox.com/recordings/2ffabf3c62dd482587cd002761c781e9/) World 325 `2026-11-10`, [`abf56d3f`](https://rsprox.com/recordings/abf56d3f02d646c6abc0fc8c7504eaf8/) World 307 `2026-12-18`, [`b064973b`](https://rsprox.com/recordings/b064973bcce444ad812df41099769b7e/) World 393 `2026-12-19`, plus rev 242 `912181` for `(3764, 5660)`), lower inner-ring veins hit expiry 44 ticks after their first pay-dirt (`d6cfc3ea` `t3461→t3505` on `(3729, 5669)`, `t3701→t3745` on `(3732, 5665)`), sending `runclientscript` 5474 (`add_overlaytimer_loc`, `[coord, loc, 0, 1, ticks, 16765184, 0]`) to scene viewers (observed up to 24 tiles away for `5474` in `d6cfc3ea` `t3508`/`t4239`, and up to 29 tiles away for rockfall collapses at `t5304`) with `176` on all 36 recorded lower inner-ring veins and `101` on recorded lower outer-ring veins (40 on `rsprox.com`) and 46 individually recorded upper-level veins (0 `176` on any outer or upper vein; all 61 cache upper-level veins use `101`). When the next pay-dirt is mined (`d6cfc3ea` `t3521`, `t3511`, `t3757`, `t3831`; `b064973b` `t2283`), live resets the miner's animation (`seq -1`), sends the depleted loc (`26665-26668`), plays `sound_area` 2661 (delay 10, range 1), and sends `5474` on the depleted loc with `remaining + 1` ticks (`160`, `98`, `164`, `165`, `99`), explaining the `159-176` / `94-101` depletion timers seen in earlier captures. Respawn `loc_add` arrives 175 ticks after expiry on the lower inner ring (`d6cfc3ea` `t3505→t3680`, `t3575→t3750`, `t3745→t3920`; `912181` `t14091→t14266`) and 100 ticks after expiry on the lower outer ring (`3e1b1cf9` `t5951→t6051`, `t6561→t6661`) and upper level (`d6cfc3ea` `t3508→t3608`).
- **The hopper:**
  - Deposit plays animation 832 and sound 2496.
  - A pay-dirt NPC (6564) appears at (3748, 5671) the next tick and moves one tile south each tick. Each move is an NPC teleport that keeps it in view (local recording mlm-loop: added tick 554, 11 moves at ticks 556-566 down to (3748, 5660), removed at 567), sent without the jump flag (rsprox prints `teleport`, never `telejump`), so the client floats it from tile to tile. The server moves it with `NPC.teleportInView`: a plain move drops an NPC from view for the tick, which hid it the whole way down (#6420), and a telejump would snap it.
  - With both wheels jammed it still appears the next tick, then stays idle at (3748, 5671).
  - 12 ticks after the deposit, varbit 5558 rose by the deposit, with "Some ore is ready to be collected from the sack." and sound 2739 (delay 30). When that batch filled the sack (5558 81 → 108, local 1002196), the line was "Some ore is ready to be collected from the sack. The sack is now full." (10 recordings).
    - The Wiki (Motherlode Mine) quotes "Some ore is ready to be collected from the sack. It's getting full." for this moment, but no recording has it. The server uses the recorded line, because captures are the first-hand source for exact messages (`server/docs/agents/sources.md`). The Wiki's "getting full" may be mixed up with the full-sack hopper refusal below.
  - Every hopper line is the pay-dirt objectbox (193, zoom 400), from local recordings 1000521, 1001618-1002202 (revisions 227-242). In 657 captured deposits:
    - No pay-dirt: "You don't have any pay-dirt to put in the hopper." (1000521).
    - The player's last batch still in the machine: "You've already got some pay-dirt in the machine.<br>You can put more in once the last batch comes out." Nothing is deposited and no animation plays (37 attempts, 31 with both wheels jammed, e.g. 1002095 ticks 16873-16952).
    - The sack full: "The sack is getting full. You should empty it before<br>putting any more pay-dirt into the machine." Nothing is deposited (1002196).
    - Both wheels jammed: the pay-dirt still goes in, with the animation and sound, then "The machine will need to be repaired before your pay-<br>dirt can be cleaned." (158 of 159 deposits on two jammed wheels; 1002095 tick 16863). With one wheel jammed, the deposit says nothing.
    - Room for only part of the pay-dirt: what fits goes in, the rest stays in the inventory, and no line is shown (1000521 tick 232: sack 98, 10 of 11 deposited).
- **The upper level's ladder** before Percy is paid: Percy speaks from where he stands, "Ye wants to go up there, eh? Gimme 100 golden nuggets first. Then ye can go up as many times as ye pleases - I won't charge ye again." ([`3e1b1cf9`](https://rsprox.com/recordings/3e1b1cf9b3ea405c996e730b19cb059a/?from=5669&to=5671#t5670) t5670, rev 242; [`88ddc26a`](https://rsprox.com/recordings/88ddc26aafbe449bb2542ea4d31cbfe8/?from=9038&to=9040#t9039) t9039, rev 241).
- **The sack:**
  - A search with a full inventory opens a message box, "You don't have space to collect any ore.", with no sound ([`236d4c27`](https://rsprox.com/recordings/236d4c27653e4032adaf7adf2f71e6a5/?from=5989&to=5991#t5990) t5990 and [`a8eb6d76`](https://rsprox.com/recordings/a8eb6d7663f545469af0d2609e8a32c1/?from=8235&to=8237#t8236) t8236, rev 243).
  - Search took the 7 nuggets, then 26 ores into the free slots.
  - Varbit 5558 was updated twice (172 → 165 → 139).
  - Interface 193 (objectbox) showed pay-dirt with "You collect your ore from the sack." even though ore was left. It is built by script 2868, with the item at zoom 400. This is the new core `ItemStatementDialogue`.
  - When the search empties the sack the objectbox says "You collect your ore from the sack.<br>The sack is now empty." (187 of 586 searches, 59 recordings).
- **A rockfall:** it was gone 2 ticks after the swing. It came down again 78 ticks later as two falling rocks (projectile 645, from heights 1000 and 900, landing after 30 cycles), a tile splash (`map_anim` `castlewars_catapult_splash` 305, delay 30; confirmed in rev 241 `d6cfc3ea` t3518, t3880, t5304) and sound 360 (delay 30, range 2), with the rockfall loc added on the next tick.
- **The channel:**
  - Water overlays (10459) and small foams (2018) are spawned by the server. They are all re-sent every 3 ticks while a wheel turns, and a single jammed wheel leaves them as they are.
  - The tick after the second wheel jams, every overlay and foam is removed (`loc_del`), with Percy's "That water ain't flowing!". Nothing is re-sent while both are jammed.
  - After a repair the full set comes back on the next re-send, 2 ticks later in both captured repairs.

### A strut breaking and being repaired

- **Breaking:** the strut becomes 26670 (shape 10, rotation 0) and the wheel 26672 (rotation 2), the same as the map's locs. The waterfall foam beside it (2016) is removed.
- **Repairing:**
  - The hammer animation 3971 and sound 1786 (delay 10) play every 4 ticks, from two ticks after the player arrives ([`06f19e11`](https://rsprox.com/recordings/06f19e11ff784c11a4c0d7e9ad24e71d/?from=7526&to=7532#t7528) t7526, t7528 and t7532).
  - With the off-hand Imcando hammer worn beside a pickaxe the animation is 8947, at the same times ([`8b2796bb`](https://rsprox.com/recordings/8b2796bbe2c94e4bb5f6819a0a3e44a9/?from=136&to=148#t142): there at t140, swings at t142 and t146, fixed at t148).
  - The animation ends on the tick the strut is fixed ([`07961119`](https://rsprox.com/recordings/07961119e6b14c6d89421ad7aea7de2a/?from=2111&to=2114#t2114) t2114).
  - The strut was fixed 6 ticks after the first swing.
  - The fixed strut 26669 (rotation 0), the wheel 26671 (rotation 0) and the foam 2016 (rotation 1) were sent, with Smithing XP.
- **Where:** the northern strut is at (3742, 5669), its wheel at (3743, 5668) and its foam at (3743, 5671). The southern strut's foam is at (3743, 5665).

- **Percy:** while a wheel is jammed he says a random line every 6 ticks, on a cycle that a break doesn't restart (a break at tick 165 was followed by a line at 166, one at 1444 by 1446).
  - One wheel: "We got us a jammed wheel!", "Ye'd better fix that wheel!", "Git yer hammer an' fix that wheel!".
  - Both: "That water ain't flowing!", "Both them wheels be jammed!", "Git yer hammer an' fix them wheels!". The next line after the second break already comes from these.
  - He stops once both are repaired.

### The crates

- **A find:** on arrival, the item goes into the inventory and an item box (193) opens with the item and "You've found a hammer. How handy." (or "a bronze pickaxe"). There is no animation or sound.
- **Already carrying one:** the game message "You search the crate but find nothing.", the same as any other old crate.
- **Captured:** hammers from (3752, 5674) and (3752, 5664), and bronze pickaxes from (3753, 5659) and (3755, 5665). (3756, 5668) was searched only while carrying a hammer.

## Guessed rather than captured

- **Two of the crates:** that (3756, 5668) holds a hammer and (3758, 5671) a bronze pickaxe follows the Wiki map's pin colours, which match the four captured crates.
- **A crate with a full inventory** says "You don't have enough inventory space.", and a worn bronze pickaxe doesn't count as having one. Neither was captured.

- **The Imcando hammer's animation** (8947) for the main version, for either version in the pack, and with a plain hammer in the pack as well. Every repairer whose gear a recording shows wears the off-hand version.
- **How often a strut breaks:** 2-4 rounds of 97 ticks after its repair (OpenRune).
- **The pay-dirt roll** (OpenRune's 60/256 at level 1 to 105/256 at 99, every pickaxe interval) and the rockfall's respawn (78-100 ticks).
- **The messages for:**
  - no pickaxe or level;
  - a full sack;
  - a vein clicked with a full inventory (the same box as above, as Mining's other rocks do);
  - "You already have enough pay-dirt to fill the sack.";
  - depositing with no room;
  - an empty sack, or one still washing;
  - the hammer;
  - the Mining Guild.

  These are OpenRune's, or this plugin's own.
- **Getting out** through the tunnels, the Mining Guild cave and the ladder: their tiles and timings are OpenRune's. The dark tunnels' animation (844), message and timing are the Agility shortcut builder's; no capture has them.

## Not built yet

- The coal bag and gem bag work (docs/storage-items.md), but the sack's ore and gems don't go into them.
- Mercy's other dialogue.

## Bots

The `motherlode_mine` script (plan `motherlode_mine_solo`) works the lower level's near veins, feeds the hopper, mends a wheel once none turns (it takes a
hammer from a crate when it has none) and empties the sack into the bank when another bagful no longer fits. What it knows of the mine is
`Facts.MotherlodeMine.js`, read as `sdk.data.server.bossFight("Motherlode Mine")`.
