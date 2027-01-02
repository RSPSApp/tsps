# Gemstone Crab

A timed world boss in the Tlati Rainforest (`server/plugins/bosses/GemstoneCrab.plugin.js`). Behaviour is from the OSRS Wiki. The cave crawl, animations, graphics, HUD, burrow timings and the crab tiles are from two live captures. The rest of the design follows OpenRune-Server's `gemstone-crab` module (ISC licence).

## How it works

- **The cycle:** the crab (npc 14779, 5×5) rises at one of three mines and stays about ten minutes. It then burrows and leaves its shell (npc 14780, "Mine") for 90 seconds. It rises at a different mine 29 ticks after burrowing, so the shell is still there when the next crab is up.
- **Its bar is its time left**, its lifetime in ticks when it rises and one less each tick. Players' hits show their damage but never lower it.
  - Captured: the HUD showed 75 of 1086 left, then 74 a tick later.
  - Its overhead bar is headbar 20, 120 wide, with fill 9 = 1 + floor(75 × 119 / 1086); every bar read at the end of two more fights fits that too.
  - **At the end** the bar and the HUD show 9, then 5 for four ticks and 0 for four, and then it burrows ([rev 243 `0140ef66bb58423ea93b44a7535be2a7@2699`](https://rsprox.com/recordings/0140ef66bb58423ea93b44a7535be2a7/?from=2697&to=2709#t2699), and the same in nine more burrows of revisions 242 and 243). Hits land and pay as before throughout. In revision 241 it burrowed as it reached 0.
- **No hit is cut to it.** A hit is worth its whole roll in experience to the last tick (Wiki: "no experience is lost from overkill damage"). In [rev 243 `d11b068d9a934c94a4bed969462eb4f9@2402`](https://rsprox.com/recordings/d11b068d9a934c94a4bed969462eb4f9/?from=2402&to=2410#t2402) a 37 lands with 4 ticks left, and an 18 thrown with 3 left pays 63 Strength and 21 Hitpoints XP. So it has 300 hitpoints that nothing lowers.
- **Ruby bolts (e)** count those 300 hitpoints: 60 damage, 66 with a Zaryte crossbow (Wiki). Monster Examine shows them too (ours: its reply for the crab is not recorded).
- **From the burrow's tick on nothing hits it.** Hits already in the air don't land either: every burrow read in rev 243 `0140ef66bb58423ea93b44a7535be2a7` (ticks 2708 and 3659) and `d11b068d9a934c94a4bed969462eb4f9` (1422 and 2406) shows none after its last tick, though an arrow shot at 2707 had paid its experience. The later splats of a special (dragon claws, the Ancient godsword) go with it too.
- **Players under it** when its shell's blocker comes down, 2 ticks into the burrow, are moved beside it with "The burrowing crab forces you out of its way." (Wiki). A player who logs in where the shell lies, or under the crab as it burrows, is moved the same way, without the message (ours).
- **Logging out** once it has burrowed loses the right to mine the shell (Wiki).
- **Rewards:** the 16 players who dealt it the most damage may mine the shell once each, for three uncut gems.
  - Each roll is uncut dragonstone 1 in 500, otherwise by weight out of 32: opal 9, jade 9, red topaz 6, sapphire 3, emerald 2, ruby 2, diamond 1.
- **Its attacks:** max hit 1, crush, every 7 ticks. It focuses on one side (north, east, south or west), and every player on that side, beside or under its 5×5, can be hit (Wiki: "the quadrant it is focusing its attacks on"). It changes side as it changes target. The centre tile is safe.
- **Thralls** can be summoned near it but cannot hurt it (Wiki: "Thralls are unable to attack the Gemstone Crab"; its infobox lists thrall immunity), so a thrall's swing at the crab lands no hit and earns no shell share.
- **Multi-combat:** each mine's area is multi-combat (`world.json`), so many players can fight it at once (Wiki: it "can be fought in large groups").
- **Combat XP** against it is 87.5% of normal (3.5 per damage instead of 4): its infobox's -12.5%, from `npc-combat-xp-bonuses.json` ([combat-xp-bonus.md](combat-xp-bonus.md)).
- **Messages** (Wiki), sent to the players at the crab's mine (OpenRune sends them to the whole world; neither the Wiki nor our capture says which):
  - "The gemstone crab burrows away, leaving a piece of its shell behind.";
  - "The top three crab crushers were A, B, & C!";
  - to each player who may mine: "You gained enough understanding of the crab to mine from its remains.";
  - to others who try: "Your understanding of the gemstone crab is not great enough to mine its shell.".

## The three mines

| Mine | Crab (south-west tile) | Cave (57631) | Crawl lands at | Area (HUD) |
| --- | --- | --- | --- | --- |
| 1 | **1271, 3171** | 1278, 3167 | **1277, 3168** | 1258-1284, 3158-3184 |
| 2 | **1351, 3110** | 1350, 3123 | **1352, 3122** | 1338-1364, 3096-3124 |
| 3 | **1238, 3041** | 1245, 3035 | **1246, 3038** | 1224-1250, 3029-3055 |

Bold values are captured; the HUD area rectangles are OpenRune's. OpenRune had mine 3's crab at (1237, 3042) and all three mine landings one tile off (Mine 2's `(1352, 3122)` confirmed on normal worlds in [rev 243 `e6a7fb89742846ab9310683e0a033f3b@1392`](https://rsprox.com/recordings/e6a7fb89742846ab9310683e0a033f3b/?from=1380&to=1420#t1392) and [rev 241 `598f5cc8f41148bda65c723b8fa1995b@2116`](https://rsprox.com/recordings/598f5cc8f41148bda65c723b8fa1995b/?from=2108&to=2145#t2116)). A "Gemstone crab director" (npc 14781) stands at (1251, 3034).

## From the captures

### Crawling to mine 3

- **Cave "Crawl-through"** (loc 57631):
  1. **Tick 0:** the player faces the cave and plays animation 11580. Sound 2454 plays (3 loops, delay 4), and the screen fades out (script 948, `[0, 255, 0, 0, 50]`). The HUD is hidden.
  2. **Tick 1:** `minimap_state` (6719) is set to 2 and `busy` (12393) to 1.
  3. **Tick 2:** the player is moved to the landing, facing north.
  4. **Tick 3:** fade in (`[0, 0, 0, 255, 50]`), then the minimap and `busy` are reset. The fade closes two ticks later (rsprox.com 598f5cc8f41148bda65c723b8fa1995b t2117-2119, b92586b8b3b74a819fc14849ddac0acd t5236-5238).
- **The crab's animations:** idle 12480, spawn 12481, burrow 12482, attack 12483, shell disintegrate 12484, shell idle 12485. It has no block animation: while being hit it played only its attack.
- **The boss HUD** is sent by the `BossHud` plugin ([boss-hud.md](boss-hud.md)). It is interface 303 `hpbar_hud`, opened at login into the toplevel's `hpbar_hud` pane (161/164 child 2, 165 child 10).
  - varp 1683 `hpbar_hud_npc` = the npc id;
  - varbit 6099 `hpbar_hud_hp` = time left;
  - varbit 6100 `hpbar_hud_basehp` = lifetime;
  - varbit 12401 `hpbar_hud_boss` = 1;
  - client script 2376 `hp_hud_open`, given 19 of its components;
  - the fade scripts 2887 (in) and 2889 (out) take 14 of its components and a transparency (255 and 0). Leaving the mine fades the HUD out and hides `hpbar_hud:hp` (303:5) 2 ticks later. Showing it fades it back in (2887 from 254) after 2376: a finished fade-out leaves the bar's parts at transparency 255, 2376 doesn't reset them, and 2887 (via 2888) returns at once when told to start from the transparency they already have;
  - the bar's colours (`303:14`, `:15` and `:16` set to `25600`, `576` and `800`, sent by `BossHud.plugin.js`).

### The crab burrowing at mine 2 and rising at mine 1

Ticks are counted from the burrow animation.

| Tick | What happens |
| --- | --- |
| 0 | The crab plays 12482 and graphic 3454 (`vfx_crab_boss_death`). Its headbar and the HUD's hp go to 0. |
| 1-3 | The HUD's script 2887 runs once each tick. |
| 2 | The messages: "The gemstone crab burrows away, …" and the top three. Loc 32740 (shape 10, rotation 0), an invisible blocker, appears on the crab's south-west tile. |
| 4 | The crab is gone and the shell (14780) is there, with graphic 3452 (`crab_boss_remains_idle_spot`). The top damage dealers get "<col=005f00>You gained enough understanding of the crab to mine from its remains." |
| 8 | The HUD's script 2889 (its fade-out) runs. |
| 29 | The next crab rises at mine 1 (1271, 3171) with 12481 and graphic 3454. Its lifetime was 1073 ticks. |

- The shell's blocker stays until the shell goes.
- At burrow + 4 ticks, eligible players also receive `varp 4825` (`total_gemstone_crab_kills`, incremented by 1 and synced on login; confirmed in [rev 243 `e6a7fb89742846ab9310683e0a033f3b@1386`](https://rsprox.com/recordings/e6a7fb89742846ab9310683e0a033f3b/?from=1380&to=1420#t1386) and [rev 241 `598f5cc8f41148bda65c723b8fa1995b@2113`](https://rsprox.com/recordings/598f5cc8f41148bda65c723b8fa1995b/?from=2108&to=2145#t2113)). A "Gemstone crab director" also spawns at the burrow (Ru Merald at each mine, Directions below); his talk is built.
- Crawling into mine 1's cave landed at (1277, 3168), mine 2's at (1352, 3122), and mine 3's at (1246, 3038).

## Guessed rather than captured

- **The lifetime bounds:** random `902-1100` ticks. Live normal-world `hpbar_hud_basehp` captures observed `902` (`243/921619@8247`, burrowing 902 ticks later at `@9149`), `903` ([rev 242 `bb9afae5127f40459476c57b3b2572cf@2135`](https://rsprox.com/recordings/bb9afae5127f40459476c57b3b2572cf/?from=2128&to=2142#t2135)), `913` ([rev 243 `e6a7fb89742846ab9310683e0a033f3b@1419`](https://rsprox.com/recordings/e6a7fb89742846ab9310683e0a033f3b/?from=1380&to=1420#t1419)), `1028` ([rev 241 `598f5cc8f41148bda65c723b8fa1995b@3105`](https://rsprox.com/recordings/598f5cc8f41148bda65c723b8fa1995b/?from=3103&to=3107#t3105)), `1073`, `1086`, `1098` ([rev 243 `e6a7fb89742846ab9310683e0a033f3b@9349`](https://rsprox.com/recordings/e6a7fb89742846ab9310683e0a033f3b/?from=9347&to=9352#t9349), burrowing 1098 ticks later at `@10447`), `1099` (`243/923185@13904`), and `1100` (`241/900135@3329`); the exact server min/max formula is not confirmed.
- **Every mine's HUD area** is OpenRune's.
- **The sides:** each side is a wedge from the crab's centre, with the diagonals on both of their sides (OpenRune's reading of the Wiki's "quadrant"). Each player hit gets their own 0-1 roll.
- **The multi-combat areas** are the HUD areas, so they're OpenRune's too.
- **Timings:** the shell crumbling over its last 4 ticks, its idle graphic replayed every 14 ticks, the HUD clearing 11 ticks after the burrow, and target switching every 3-6 attacks. All from OpenRune, except the HUD clearing, which is a guess.
- **Where players under it go:** the nearest open tile round its 5×5, by a plain move. No recording on rsprox.net or rsprox.com shows one moved. It isn't on the burrow's own tick: a player running under it then ran on ([rev 242 `b92586b8b3b74a819fc14849ddac0acd@6189`](https://rsprox.com/recordings/b92586b8b3b74a819fc14849ddac0acd/?from=6188&to=6194#t6189)).
- **Its hit chance:** 0 or 1 at random, without an accuracy roll.
- **The shell's other messages:**
  - "You swing your pick at the crab shell.";
  - "You mine an uncut opal from the crab shell.";
  - "You have already taken your share of this crab's shell.";
  - the inventory and pickaxe refusals;
  - "The crab shell has already crumbled away.".
- **The cave's message** when the crab is already at that mine: "The gemstone crab is already nearby.".

## Not built yet

- Nothing here: the "director" at each mine is Ru Merald (npc 14781), whose Directions talk
  answers where the crab is from the player's mine (`GemstoneCrab.plugin.js`, `ruMeraldCondition`).
