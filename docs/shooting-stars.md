# Shooting Stars

Crashed stars land around the world. Players mine them layer by layer for stardust and trade the dust with Dusuri, by the Mining Guild (`server/plugins/skills/ShootingStars.plugin.js`, with its parts in `server/plugins/skills/shootingstars/` and its data in `server/plugins/skills/data/shooting-stars.json`).

The rules come from the OSRS Wiki (Shooting Stars, Crashed star, Celestial ring, Shooting Star Noticeboard). The texts, sounds, varbits, headbar and layer timing come from rsprox captures (https://rsprox.net/database): recordings 3142 (rev 232), 797, 796, 813 and 1850 (revs 227–234, event worlds), and a capture of Dusuri's first conversation and her shop.

Like OSRS, it is free-to-play, with half experience on free-to-play worlds, where Dusuri won't trade.

## Landing

- **When:** one star per world. A new star lands every 90 ± 15 minutes, and the first one 20–50 minutes after the server starts. A new star replaces one still standing.
- **Size:** 6–9, by the Wiki's crash chances: 6 = 25%, 7 = 30%, 8 = 25%, 9 = 20%.
- **Where:** the data contains 83 landing sites, including Darkmeyer. Ordinary rolls exclude Darkmeyer; when a roll repeats the previous landing site, it redirects to Darkmeyer instead. No site can repeat consecutively, and Darkmeyer cannot be the first landing after startup.
  - Stars land in members areas on free-to-play worlds too, as in OSRS.
  - Darkmeyer is the existing `Daeyalt essence mine entrance` site at (3635, 3340, 0), in Morytania. Forecasts use the redirected site, so a repeat correctly forecasts Morytania.
  - Source: [Shooting Stars landing sites](https://oldschool.runescape.wiki/w/Shooting_Stars#Landing_sites), citing Mod Ash on 12 December 2021.
- **The landing itself isn't captured.** The cache's `star_landing_star` loc (41019) carries the impact animation (`game_star_meteor_impact`), so it stands for 4 ticks before the crashed star replaces it.
- **The crashed star** is one 2×2 loc per size, `star_size_<n>_star` (41020, 41021, 41223–41229).
  - An invisible `star_headbar_npc` (10629) stands on its south-west tile.
  - That NPC's headbar 1 (50 wide) shows how much of the layer is left.

## Mining

- **Mine:** the player turns and swings on reaching the star. A tick later the swing repeats and the first roll interval starts. The second swing carries "You swing your pick at the star." (spam), with the pickaxe's `human_mining_<pickaxe>_pickaxe_noreachforward` swing (recording 3142: `human_mining_infernal_pickaxe_noreachforward`). Each attempt replays it.
  - **Level:** a layer needs Mining level size × 10. Under it, a message box says "You need a Mining level of N to mine this star."
  - **No pickaxe the player can use:** a message box, "You need a pickaxe to mine this star. You do not have a pickaxe which you have the Mining level to use.", before the level of the star is looked at. Both texts and their order are from the Wiki's [Transcript:Crashed Star](https://oldschool.runescape.wiki/w/Transcript:Crashed_Star).
  - **Pickaxe:** the Mining plugin answers which pickaxe to use (`mining:best-pickaxe`) and how long to the next attempt (`mining:roll-interval`): the pickaxe's interval, from the swing, with the dragon, infernal and crystal pickaxes' early rolls (recording 3142: attempts 3, 2, 2, 2 and 3 ticks apart with an infernal pickaxe).
- **Each attempt** (Wiki):
  1. The uncut gem table is rolled first: 1 in 256, or 1 in 64.2 wearing a charged amulet of glory or the eternal glory. It gives a sapphire, emerald, ruby or diamond, or nothing (weights 32/16/8/2, and 70 for nothing). No stardust and no experience come with it.
  2. Otherwise, stardust is rolled: 29% at level 1 up to 46% at 99, the same for every size. Invisible boosts count.
- **A success** gives 1 stardust and synth sound 3600. It gives 32 Mining xp, or 16 on free-to-play worlds (recording 3142, a members world: the stat packet says 32).
  - It emits `mining:success` with the star's base of 521,550. The Pets plugin rolls the rock golem from it, and the Mining plugin rolls clue geodes.
- **Layers:**
  - While anyone mines (or tried to this tick: the Wiki says the timer is checked before the level), the layer drops 1% every 7 ticks. The headbar loses a pixel every 14 ticks. In the captures, each layer lasts about 702 ticks.
  - At 100% the loc becomes the next size down, with area sound 4925. The old headbar comes down and a full one goes up. Everyone mining stops.
  - After size 1: "The star disintegrates into dust." (game message), the loc animation `game_star_meteor_despawn` (8865) and area sound 4923. The loc goes 2 ticks later.
  - A star nobody mines stays until the next one lands.
- **Discovery:** the first player to Mine a newly landed star finds it, whatever their level, and no mining starts on that click.
  - They get a message box, "Congratulations! You were the first person to find this star! Your star dust gain will be doubled for the next 300 dust you mine!", and jingle 287.
  - `star_bonus_dust` (15351) is set to 300. The client's buff bar shows it.
  - Each later success gives one extra stardust and counts it down. Every 50 there is a message: "Your star discovery bonus will grant you another N star dust before it runs out." At 0: "<col=ff3045>Your star discovery bonus has been used up."
  - The bonus is persisted and re-sent on login. Finding another star resets it to 300.
- **Prospect:** synth sound 2661 and a message box, "This is a size-7 star. A Mining level of at least 70 is required to mine this layer. It has been mined 50% of the way to the next layer." On a size-1 star it ends "…of the way to the core."
- **Varbits:** `star_mined` (11886) is set the first time a player mines or finds a star, and Dusuri's transcript asks about it.
  - Mine sets `star_last_mined_size` (15353) to the star's size and `star_time_since_landed` (15354) to the ticks since it landed, again on the swing. Prospect sends the time too (recordings 3142, 1850, 1105 and the event worlds).
  - Mine sends `star_last_mined_location` (15352) as 48 at the Legends' Guild mine and 4 at Varrock's east bank (recording 3142 t4974). The other sites send nothing yet. The review of #11952 lists codes for 24 of them: Corsair Cove's (58) comes from the maintainer's recording of a normal world, the rest from league and Grid Master worlds only. The site list's order is unrelated to this value.
  - [Normal world 387, revision 242](https://rsprox.com/recordings/67d97e4cc7f5421a801b74c527d4cf4e/) shows the size-7 click at t6101, sequence 7140 at t6102 and t6103, and a switch to coal at t6106–6108. The coal XP is not evidence for star rewards. In recording 3142 (revision 232, infernal pickaxe) the player only turns on the click (t4978, t4986) and the first swing comes with the line a tick later. The swing on arrival follows the newer recording for every pickaxe.
  - A busy journal pauses mining. Closing it restarts the swing silently. Other windows, prompts, message boxes, a level-up and the dragon pickaxe's special attack leave the mining going. A click on another object or NPC, an item used on one (once the use runs, "Nothing interesting happens." included; a use that is refused or cannot reach it leaves the mining going), an emote, movement, teleport, death, disconnect or loss of the required tool or level ends the action before the next layer update. Only active miners advance the shared clock. Another rock (67d97e4c t6106-6107), Prospect (recording 3142 t4980-4981) and a walk away (3142 t5001) send no animation reset; the same for an NPC or an item use is inferred. Which other acts end the mining is a server inference too.

## Dusuri

- **Who she is:** `star_trader` (10633) spawns at (3022, 3342). The client shows her as `star_trader_1op` (Talk-to) until `star_trader_met` (11887) is 1, then as `star_trader_2op`, which adds Trade.
- **Her dialogue** is her Wiki transcript in `npc-dialogues.json`:
  - She uses the introduction until the player has met her, then the standard dialogue.
  - The transcript's "Dusuri gains a 'Trade' right-click option" steps set `star_trader_met`. It is persisted and re-sent on login.
  - The plugin answers the transcript's conditions: whether the player has mined a star, whether they carry stardust, and whether it's a members world.
- **Her shop**, Dusuri's Star Shop, sells for stardust: Celestial ring (uncharged) 2,000, Star fragment 3,000, Bag full of gems 300, Soft clay pack 150. The stock is 50/50/100/1,000, as captured.
  - **Value message:** the live game's is "Celestial ring (uncharged): currently costs 2,000 stardust.". The shared shop code still prints "… currently costs 2,000 x stardust.".
  - **Buy-back price:** [80% of the purchase price](https://oldschool.runescape.wiki/w/Dusuri%27s_Star_Shop#Stock): 1,600 / 2,400 / 240 / 120 stardust. The rate comes from her shop's generated data (the Wiki's "Buys at" 80%), which the shared shop applies to the displayed refund, Value message and sale payment, as for the other reward-currency shops.
  - The shared shop accepts her stocked untradeable rewards, as any shop buying its stock back for its own currency does. Per-item metadata locks still prevent a sale, and other shops keep their existing sale policy.

## Star fragment

`plugins/skills/shootingstars/StarFragment.ShootingStars.js`, from the Wiki's
[Star fragment](https://oldschool.runescape.wiki/w/Star_fragment) and its
[transcript](https://oldschool.runescape.wiki/w/Transcript:Star_fragment).

- **Recolour:** a Star fragment used on any piece of the Prospector kit opens the transcript's two-item box:
  "Combining a Star fragment with a piece of Prospector equipment will recolour that piece gold. The Star fragment
  will be destroyed, and the process will not be reversable.", then "Proceed with the recolour?" with "Yes." and
  "No.".
  - **Yes** destroys the fragment and turns the piece into its golden variant, with the item box "You use a Star
    fragment to recolour a piece of your Prospector equipment gold.". The recolour cannot be reversed.
  - **No** changes nothing. A fragment used on a piece that is already golden also does nothing: the
    [Star fragment](https://oldschool.runescape.wiki/w/Star_fragment) page calls it "a one time use per prospector
    item" and lists only the plain pieces as inputs.
- **Ids:** each plain piece has two cache ids, the Motherlode Mine one and the Volcanic Mine reward-shop one
  (helmet 12013/29472, jacket 12014/29474, legs 12015/29476, boots 12016/29478). Both recolour to the same golden
  piece (25549, 25551, 25553, 25555). The golden pieces count for the outfit's XP bonus, as the outfit matches
  pieces by name with the `golden ` prefix removed.
- **Source:** no recording of the use exists; the Wiki transcript and creation table are the only sources. The
  transcription's "reversable" is kept as written.

## Celestial ring

- **Boost:** worn, charged or not (and the celestial signet), it gives an invisible +4 Mining boost to success rolls. That covers crashed stars, and rocks through the Mining plugin's `mining:level-boost` request.
- **Charging:**
  - **Charge** (or using stardust on the ring) asks how much stardust to add: one charge each, up to 10,000.
  - **Uncharge** gives all of it back.
  - **Check** says how many charges it has.
- **Extra ore:** charged, it gives a 1 in 10 extra ore for rocks up to adamantite (`mining:extra-ore`, in the Mining plugin). A charge is spent for every such ore, whether it procs or not. Crashed stars spend none.
- The ring's messages aren't captured; the wording is ours.

## Celestial signet

Wiki: https://oldschool.runescape.wiki/w/Celestial_signet (fetched for this change).

- **Same as the ring:** the signet takes stardust (Charge, or stardust used on it), Check and Uncharge, gives the +4 Mining boost, and a charged one gives the 1 in 10 extra ore and spends a charge per qualifying ore, then turns back into the uncharged signet at zero.
- **Crystal tools:** worn, charged or not, it gives the elven signet's 10% chance of not using a charge, now for the crystal axe and crystal pickaxe as well as the crystal harpoon (see `docs/fishing.md`).
- **Singing:** using a celestial ring (charged or not) or an elven signet on a singing bowl needs a celestial ring, an elven signet, 1,000 stardust and 100 crystal shards in the inventory and 70 Smithing and 70 Crafting (boostable). After 3 ticks it makes a celestial signet and gives 5,000 Smithing and 5,000 Crafting XP, as the Wiki's creation section lists.
- **Limits:** Conwenna and Reese singing it for 150 shards below level 70 isn't modelled. The Wiki doesn't say what happens to a charged ring's stardust, so a charged ring keeps its charges in the signet. The singing line and the refusal lines are ours.

## Clue geodes

Clue geodes come from the Mining plugin (`server/plugins/skills/mining/ClueGeodes.Mining.js`), so every rock and crashed star rolls them, using the Wiki's formula.

- **Formula:** 1 in ⌊⌊⌊base × 0.7⌋ / (100 + Mining)⌋ × tier⌋, where base is the rock's golem base.
- **Tiers:** beginner 0.2, easy 1.7, medium 2, hard 3.3, elite 10.
- **When:** each tier rolls only below the shared clue cap of that tier: one clue before X Marks the Spot, then two scrolls and boxes together, plus one for each scroll case used.
- **Messages:** "You find a clue geode!" is captured, and "You find a scroll box!" once the clue comes as a box; both are spam lines. The text for opening a geode isn't.

## Noticeboard

- The Shooting Star Noticeboard (41230) is at the Observatory.
- **Read** opens `star_noticeboard` (47). It shows the last five stars that landed on the world, oldest first, with who found each, and "Stars Personally Found: N".
- The times follow the Wiki's screenshot: "8 hour 41 minutes ago", "8 minutes ago". There is no capture.
- The world's list is kept in `server/data/saves/shooting-stars.json`.

## Config and commands

- `ShootingStars:intervalMinutes` (world.json `pluginConfig`, default 90): the minutes between stars. The ±15 minutes stay.
- `ShootingStars:announce` (default false): tells everyone online "A shooting star has landed in <region>." when one lands. Use it for small worlds; OSRS has no such message.
- `::star` (owner):
  - On its own, it shows the current star: site, size, layer % and finder.
  - `::star spawn [size] [here | site number]` lands one now. `here` lands it next to you.
