# Volcanic Mine

The team mining minigame inside Fossil Island's volcano. Behaviour comes from three solo games in rsprox 1858 (Leagues V, rev 227: one finished, one left early, one that collapsed) and Petrified Pete's dialogue and payment in 1854. The OSRS Wiki supplies the rest: the boulder stages and odds, the eruption, the shop and the requirements.

The recordings' XP is Leagues x16 and their shop points x8; both are divided out. Where neither source gives a formula, the value is calibrated to the recordings and marked `_calibrated` in `data/volcanic-mine.json`.

It covers the whole game, the hazards and Pete's item retrieval included.

## Layout

| File | What it owns |
| --- | --- |
| `VolcanicMine.plugin.js` | Registers the parts. |
| `volcanicmine/Common.VolcanicMine.js` | The data, the HUD (interface 611), chat helpers, hits, the best pickaxe. |
| `volcanicmine/Game.VolcanicMine.js` | One game a world: the instance, the lobby, the clock, the vents' gas, stability, the warning, eruption and collapse, leaving and rewards. |
| `volcanicmine/Entry.VolcanicMine.js` | Petrified Pete's Talk-to (every recorded branch), Pay, Retrieve and the Volcano Entrance. |
| `volcanicmine/Mine.VolcanicMine.js` | Stairs, the exit ladder, chambers and large rocks, vents, gas holes, and the vessel's water on the lava. |
| `volcanicmine/Boulder.VolcanicMine.js` | The boulder down the central channel: stages, chips, fragments and side finds, the vortex. |
| `volcanicmine/Hazards.VolcanicMine.js` | Lava beasts (their own ranged attack), earthquakes with stalactites, and meteors. |
| `volcanicmine/Retrieval.VolcanicMine.js` | Pete keeping a dead player's items, and Retrieve for 150 Numulite. |
| `volcanicmine/Nurmof.VolcanicMine.js` | Nurmof repairing the ore pack's broken dragon pickaxe for 2,500,000 coins. |
| `data/volcanic-mine.json` | Tiles, ids, varbits, timings, points and XP, messages, dialogue and odds, each noted by its source. |

The shop is Petrified Pete's Ore Shop (1457, generated data, opened by Shopkeepers on Pete's Trade). Its currency is Shopkeepers' "Volcanic Mine points" attribute, which the exit ladder pays into.

## A game (recorded)

- **Entering.**
  - Pay Pete 30 Numulites (or 3,000 for permanent access, per the Wiki). Mining 50 is required.
  - A free inventory slot is needed for the vessel; without one the paid visit is not spent. The Wiki's transcript of Pete lists an answer for a full inventory on the way in, but not its words. Ours: "You don't have enough inventory space."
  - Climb down: "Pete quickly hands you a heat-proof vessel filled with some water." and "The mine is currently dormant, and will awaken within the next 30 seconds."
  - The player is put in an instance of the mine (3776-3839 x 10112-10239, every plane) at (3808,10193,3), with music 507 and the HUD.
- **One game a world.** Whoever comes down in the 51-tick lobby joins it. Once "The volcano awakens!" Pete turns newcomers away ("…mid way through a mine out session…") until the game is over.
- **The clock.**
  - 1000 ticks: the time is sent every 6 ticks, the vents every 10, stability every 25.
  - At 50 left: "The volcano is going to erupt soon!", and stability drops to 5.
  - At 0 the volcano erupts and kills anyone still inside (Wiki).
- **Chambers.**
  - Take a large rock (two ticks after the click, like Block; it's back in 24 ticks) and block a chamber: +50.
  - Mine the blocked one clear: +50 and 25 Mining XP. The swing comes the tick after the click, the first roll a tick later, then one every pickaxe interval; a missed roll replays the swing, and the clear stops it with sound 3600 (recording 1858).
  - These points stop at 300 a player (Wiki).
- **Vents.** Inspecting one gives the recorded box with the gas % and shows it on everyone's HUD (+50, once until the gas next shifts). A vent belongs to the chamber with the nearest x.
- **Gas drift and stability** (calibrated).
  - A blocked chamber's gas rises 1-2 every 10 ticks; an open one's falls 1-2. It all re-randomises at 5 minutes.
  - Stability: +20 a step with all three vents within 40-60%, nothing within 25-75%, falling beyond that.
  - At 0: "The mine has become too unstable! It's collapsing in!", and death 5 ticks later.
- **Gas holes.** "Ouch! Hot hot!", over to the recorded far tile, and a 3-6 hit.
- **Water.**
  - TSPS permits 36 successful throws with the base vessel and 72 after Pete's persistent 10,000-point upgrade, following the [Heat-proof vessel Wiki page](https://oldschool.runescape.wiki/w/Heat-proof_vessel). The [Volcanic Mine Wiki page](https://oldschool.runescape.wiki/w/Volcanic_Mine) instead says 35 base and 70 upgraded. These sources conflict; recordings have 36 alone (227/1858) and with 2 players (910571), and 70 with 3 players and the upgrade (910587).
  - As the volcano awakens, a vessel loses 1.6% of its throws, rounded down, for each other player inside: 34 with 5 players, 30 with 13; upgraded, 70 with 3 and 51 with 20. The game sends the number of players itself (varbit 5937, `fossil_mine_numberplayers`). With the number at the awakening, all 29 recorded games whose water can be counted fit exactly (227/1858, 910571, 910574, 910587; 1 to 20 players), and players leaving later change nothing. Only a loss of 1.588% to 1.602% fits them all, so 1.6% is the round figure (ours). Past 20 players it is the same rule carried on (ours).
  - The count is said whenever a multiple of five is left, with "one more throw" at one. The last throw takes the vessel. A throw hardens the lava in front (+1 point); it isn't allowed where the boulder still has to go: from its place to the small one's stop, as wide as the boulder on each stretch, and on over the tiny one's way to the end (rsprox 227/1858, tick 708). Before the start all of it is refused. Beside it and behind it water hardens as anywhere, which is how the giant and large boulders are reached (227/1858). In the western channel two recorded throws near the medium boulder are still refused (227/910571 at y 10169, 227/910587 at y 10170): its calibrated stop is 10166, the recorded one 10171.
  - The existing generic shop presents its heat-proof vessel row as the upgrade and consumes the delivered vessel into the unlock. Its Buy action and inventory-space check are TSPS policy, not confirmed retail behavior; the Large water container is the collection-log entry.
  - The crust lasts 74 + 65 + 10 ticks, then is lava again. Hardened lava can be walked on.
- **The boulder.**
  - Under 10 players one boulder is in the central channel; 10+ adds a second in the western
    channel, and 20+ a third in the eastern (Volcanic Mine#Boulder). The Boulder (Volcanic Mine)
    page instead says 10+ spawns one in both the east and west channels; this follows the first
    page. The extra channels' origins are that page's map pins minus the central pin-to-origin
    offset: the first three are recorded in 1858 (3,3; 3,3; 2,1), the medium and small are
    calibrated (1,6; 0,14; e.g. west stage 1 at 3788,10124 and the west small at 3791,10182). The
    attached-stage lava spread and the tiny boulder's vortex float are recorded for the central
    channel only, so the extra channels pay the vortex points when their Small is mined out.
  - Five stages of 40 HP a player (the small one 60).
  - The swing the tick after the click, then a chip with sound 3600 every pickaxe interval (3 ticks with a dragon pickaxe, sometimes 2; recording 1858): +1 point and 5 XP. A fragment by the Wiki's per-stage chance, with the ore by Mining level. A fragment's side find is calcite, pyrophosphite, Numulite or a fossil. Ours: when the fragment took the last slot, the find lies at the miner's feet, with "Your inventory is full, so it has been placed on the ground.".
  - When it reaches the vortex, everyone gets +100.
- **Leaving.**
  - The exit ladder: the HUD reset, Pete's "I'll give you a bit of minin' trainin'…", out at (3816,3808,0).
  - Mining XP of points × level ÷ 24.2 (calibrated), and the points go to Pete's shop.
  - Logging out or dying pays nothing. The vessel, rocks and fragments never leave the mine.

## Hazards and retrieval (recorded)

- **Lava beasts** on the mine floor.
  - 65 HP. A lava bomb (projectile 1403) every 6 ticks, its hit 5 ticks later (Wiki max 18).
  - Fighting one pays a point a 10 damage, and +3 for the kill.
  - The next comes 0-20 ticks after one dies, one per 5 players.
- **Earthquakes.**
  - "A sudden earthquake strikes the cavern!" at a 5-tick step, more often at low stability.
  - A stalactite falls on each player's tile 2-15 ticks later; still there a tick after, 13-25.
- **Meteors.** A throw from nearby lava, and the blast 8 ticks later within 4 tiles of the player. Anyone in its 3x3 takes 15-17.
- **A death in the mine.**
  - The mine's items are gone; Pete keeps everything else, with nothing left in a grave.
  - "Petrified Pete has retrieved some of your items…"
  - Retrieve: "You need 150 x Numulite to retrieve your items." or "Death charges you 150 x Numulite." The fee comes from the pack first, then from what he holds.
  - Dying in the mine again replaces the lot (Wiki).

## Nurmof's pickaxe repair (Wiki)

Talking to Nurmof (Dwarven Mine) with a broken dragon pickaxe (27695) in the pack plays Transcript:Nurmof's "with a dragon pickaxe (broken) in inventory" conversation. With 2,500,000 coins in the inventory, "Yes, let's do it." or "That's rather expensive..." then "Okay then, let's do it." takes the coins. "Nurmof hands you the repaired dragon pickaxe." then puts a dragon pickaxe (11920) in the broken one's slot. With fewer coins he says the transcript's not-enough line and nothing changes. Without the broken pickaxe he gives his usual greeting.

The Wiki writes "Okay then, let's do it." as the same as "Yes, let's do it.". The generic same-as-above jump doesn't reach that option in the menu around it, so `Nurmof.VolcanicMine.js` plays the Yes branch for it. Ours: no sound and no Nurmof leaving the room for the "hidden room" boxes. rsprox has no recording: OBJ 27695 and the messages "repaired dragon pickaxe" and "broken pickaxe" came back empty. Tests: `server/tests/broken-drop-repairs.test.cjs`.

## Not yet

- The ore pack unlock from the shop.

## Tests

`server/tests/volcanic-mine.test.cjs` uses real instances of the mine and covers:
- the entrance's gates and the lobby (a full inventory: `minigame-full-pack.test.cjs`); payment; the start and refusals; stairs;
- chambers and rocks; vents and drift;
- stability calibrated against G1's rise and G2's hold;
- the warning, eruption and collapse;
- gas holes;
- water: crust timing, and lava blocking, walkable when hardened, blocking again when melted;
- the boulder: chips, fragments, the next stage's float, and lava still blocking after a break;
- the exit's reward, and logout;
- an abandoned lobby ending, vents paying once, clicks not stacking, and no exit during a collapse;
- the hazards: a beast's HP, attack and points, earthquake and meteor hits, nothing in the lobby;
- retrieval: refusal, the fee from the pack or Pete's lot, meta kept, a second death replacing the lot, nothing outside the mine.

## The bot

`volcanic_mine` (`server/plugins/bots/bot-scripts/minigames/VolcanicMine.BotScripts.js`) plays the mine alone: it pays Petrified Pete for one trip, waits out the lobby, blocks or clears the two eastern chambers (B and C) as their gas asks, throws water over the lava to the south, mines the boulder from beside it from stop to stop, and is up the ladder before the eruption or a collapse. It prays against the lava beasts, steps from under stalactites and keeps enough water for the way home. It reads a chamber's vent when it comes near one (over at most two tiles of lava: going out of its way for them ran it out of water), and until then reckons the gas from which chambers it has seen blocked. It plans its own way over floor and lava, never through the boulder's way ahead, where water is refused.

One player cannot hold all three chambers, so an unlucky game ends early: in 30 headless games it was out alive in all, with 559 to 2,182 points (1,495 on average), and left one early because the mine was unstable.

- Plans: `volcanic_mine_solo` (new bot, you or another player), `default-volcanic_mine` (the kit: dragon pickaxe, prospector, sharks, prayer potions, Numulite).
- Where everything is: `sdk.data.server.bossFight("Volcanic Mine")` (`Facts.VolcanicMine.js`). Test: `server/tests/volcanic-mine-bot.test.cjs`.
