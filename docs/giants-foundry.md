# Giants' Foundry

Kovac's sword-smithing minigame in the cave under the Giants' Plateau. Sleeping Giants unlocks it. Behaviour follows the OSRS Wiki for XP, reputation and rates; ids, messages, animations, sounds, varbits and tick timing come from live rsprox captures and the rev 241 cache. It is one plugin, `server/plugins/minigames/GiantsFoundry.plugin.js`, which delegates to one unit per station in `server/plugins/minigames/giantsfoundry/`.

The original four recordings with foundry play were made on Leagues V worlds (rev 227): 96, 100, 101 and 565. Main-game revision 241 captures 1001431 and 1001434 also record temperature work (private captures, cited by id). Recording 96 also holds a full Sleeping Giants playthrough. Their rules may differ from the main game, so the numbers the Wiki gives (XP, reputation, rates) win over them.

## Layout

| File | What it owns |
| --- | --- |
| `Shared.GiantsFoundry.js` | Ids, varbits, the player's varbit-backed state, helpers, and the per-tick hooks the stations use. |
| `State.GiantsFoundry.js` | Persistence and the login sync of every foundry varbit. |
| `Area.GiantsFoundry.js` | The cave as an Area: the room's machinery, per-tick work, storing the preform on leaving. |
| `Preform.GiantsFoundry.js` | Wearing the preform, the HUD, the preform storage. |
| `Kovac.GiantsFoundry.js` | Commissions; Talk-to's commission conditions and `[sword style]` blanks. |
| `Mould.GiantsFoundry.js` | The mould jig and its setup interface (718); the mould score. |
| `Crucible.GiantsFoundry.js` | Filling (Fill menu, item-on), Check, Empty, Pour; the metal score. |
| `Tools.GiantsFoundry.js` | Trip hammer, grindstone and polishing wheel: machine ticks, damage, sweet spots, overworking, the Smiths' uniform. |
| `Temperature.GiantsFoundry.js` | Lava pool, waterfall and passive cooling. |
| `RewardShop.GiantsFoundry.js` | Kovac's reward shop (753) from cache enum 4379: buying items and moulds. |
| `Rewards.GiantsFoundry.js` | The ore pack, Kovac's grog, and selling items back to Kovac. |
| `Commands.GiantsFoundry.js` | `::foundryrep <amount>` (developer): sets Foundry Reputation. |
| `data/giants-foundry.json` | Crucible metals (tier, smelting level) and what smithed equipment is worth. |

**Changes outside the plugin:**
- **Kovac** is `kovac_multi` (11560) in `npc-spawns.json`, at the captured tile (3369, 11486) facing north-west. The cache resolves it from varbit 13902: 11470 (Talk-to only) until the quest reads 30, then 11472 with Hand-in, Commission and Shop.
- **The surface Hill Giant** (11467, Kovac in disguise, "Strike") is no longer a world spawn: he is the player's own (owner-only) copy while their quest is unstarted, and he is gone once the intro walks him into the foundry with the player (the cutscene step), never restored for a started quest. `npc-spawn-sync.json` records the skip so a sync run does not put him back.
- **`npc-dialogues.json`**: "Transcript:Kovac"'s plain "I'm not sure what something does." option is now conditioned on having no commission (id `Gf7nCm`). The live menu with a commission shows only the ", can you help me?" form (recording 565).
- **Sleeping Giants** makes its tutorial sword on this plugin's crucible, jig, tools and HUD.
  - It hands out the Flat Broad commission through `giants-foundry:start-commission` (`{ player, words, tutorial }`); a tutorial preform's stages are trip hammer, grindstone, polishing wheel.
  - It lets the player use the foundry from that point (`giants-foundry:access`), and follows the sword through `giants-foundry:step`: `metal-added`, `crucible-full`, `mould-set`, `poured`, `preform-taken`, `hammered`, `ground`, `polished`, `finished`.
  - It takes the finished sword with `giants-foundry:discard-preform`.
  - It no longer places its own tutorial crucible, jig, storage, chest and crate. Those blocked live paths, such as the corridor to the waterfall.
  - The one loc it does place is the chest on the Bank chest's tile (3375, 11493, rotation 1), in the player's own workshop. Through the introduction it is `giants_foundry_chest_cutscene` (44613, no options); from "We fix tools..." it is `giants_foundry_chest_quest`, "Big chest" (43866). Use opens the bank, Collect the collection box, and Inspect plays the transcript's big-chest lines. Live sends these as loc changes in the quest instance (live stage 10 and 15, rsprox captures 1001431 ticks 2445 and 2552; 1001436 and 1001438). From the commission on, the player is in the shared foundry with its Bank chest (44630). It uses the room's own supply crate (multiloc 44779 on tutorial varbit 13903), with the captured contents: 8 bronze bars, 6 iron bars, 2 bronze battleaxes, 2 iron longswords, and a bronze and an iron platebody, which make 28 bars' worth.
  - It no longer spawns its own foundry Kovac (11468).
  - Its stages map to live OSRS's varbit values (13902: 15 repairing, 20 repaired, 25 making the sword, 30 complete), as does the tutorial varbit (13903, 10-65).
- **The generic stand-in shop is gone.** Shop 1443 in `shops.json` and its "Foundry Reputation" point currency in `Shopkeepers` (with its `reward-shops.json` entry) are removed; interface 753 replaces them. Reputation saved under `shop-currency:Foundry Reputation` moves to the foundry's own at login.
- **`QuestRuntime`**: a quest's `varpValue` now also maps the stage it sends in a varbit, so a quest can keep its own stage numbers and show live values.

## Cache

The client draws everything from varbits; the server keeps them right.

**Varps**
- 3429-3433: the varbits below.
- 3435: shop selection.
- 3436: Foundry Reputation.

**Varbits**

| Varbit | Name | Values |
| --- | --- | --- |
| 13902 | `sleeping_giants` | quest stage, 30 = complete |
| 13903 | `sleeping_giants_tutorial` | 0-65 in fives |
| 13907, 13908 | commission words | enum 4372: 1 Narrow, 2 Light, 3 Flat, 4 Broad, 5 Heavy, 6 Spiked |
| 13909 | mould tab | 0 forte, 1 blade, 2 tip |
| 13910-13912 | selected forte / blade / tip | index into enums 4373 / 4374 / 4375 |
| 13913 | alloy difficulty | the poured metal's score |
| 13914 | jig state (multiloc 44777) | 0 empty, 1 set, 2 poured, 3 cooled |
| 13916-13930 | bought moulds | one per mould |
| 13931-13936 | metal counts | bronze to rune |
| 13937 | crucible state (multiloc 44776) | 0 empty, 1 partial, 2 full |
| 13938, 13939, 13950 | preform difficulty, quality, start quality | |
| 13940-13945 | stage seeds 1-6 | 0 hammer, 1 grind, 2 polish |
| 13947 | preform stored (multiloc 44778) | |
| 13948, 13949 | temperature, completion | 0-1000 |
| 13957 | collection log completed | |

**Interfaces and scripts**
- HUD 754, mould setup 718, reward shop 753.
- 6119: difficulty → stage count.
  - below 20: 3 stages
  - 20-59: 4
  - 60-89: 5
  - 90-119: 6
  - 120 and up: 7
- 6121: each tool's heat zone. It is centred on 832 (hammer), 499 (grind) and 166 (polish), with width `333 - difficulty * 167 / 130`.
- 6122 `giants_foundry_hud_set_sweetspot`: 1 gold, 2 green, 0 clears.

**Enums and structs**
- Mould parts: enums 4373-4375 point to structs.
  - Param 1621 is the name and 1622 the level.
  - Params 1625 / 1626 / 1627 are signed stats on the Broad−Narrow, Heavy−Light and Spiked−Flat axes.
- Shop list: enum 4379 points to structs.
  - Param 1636 is the item, 1637 the mould and 1638 the cost.

**Room locs** (`dump:loc`)

| Loc | Id | Tile |
| --- | --- | --- |
| trip hammer | 44619 | (3363, 11496) |
| grindstone | 44620 | (3361, 11491) |
| polishing wheel | 44621 | (3362, 11484) |
| lava pool | 44631 | (3372, 11497) |
| waterfall | 44632 | (3357, 11488) |
| bank chest | 44630 | (3375, 11493) |
| crucible multiloc | 44776 | (3373, 11488) |
| mould jig multiloc | 44777 | (3370, 11488) |
| preform storage multiloc | 44778 | (3369, 11501) |
| quest crate multiloc | 44779 | (3370, 11483) |

## Captured behaviour

**The room**
- Everyone inside hears area sounds 5602 at (3364, 11485) and 5600 at (3363, 11492) every second tick.
- Every fifth tick, sound 5603 plays at (3367, 11497) and `giants_foundry_hammer01` (9446) plays on the trip hammer and its belt system (44763).
- The loc animations that appear around each station are all this one loop.

**Login** re-sends every foundry varbit and varp 3436, wherever the player logs in. The state persists: a stored preform keeps its temperature between sessions. A preform still worn at login goes into the storage, as at a logout: a server stop saves players without one (ours).

**Preform storage** (recording 101)
- Store-preform:
  - plays `human_furnace` (899);
  - says "<col=229628>You place the preform in the handy storage area. It should stay nice and warm there.";
  - removes the worn preform and sets 13947 to 1;
  - resets the combat tab header and closes the HUD.
- Store-preform with no preform held or stored says "There is nothing in the storage area to take." ([97b98755 tick 202](https://rsprox.com/recordings/97b9875551744e49873b4978cf98be9b/?from=197&to=212#t202), with varbit 13947 at 0).
- Take-preform does the reverse, with "You take the preform from the handy storage area. It will start to get cold now."

**Commissions** (all four recordings)
- Commission (op4) sets 13907/13908 on the click's tick, then Kovac says "Make <col=ef1020>Light Spiked</col> sword.".
- The first word is Broad, Narrow, Heavy or Light; the second is Heavy, Light, Flat or Spiked; they never share an axis. That gives twelve pairs, eleven of them seen.
- With a commission, Commission answers "Kovac give commission already. Go make me … sword." (Wiki transcript).

**Mould setup** (all four recordings)
- The jig's Setup:
  - opens 718 in the main modal after `toplevel_mainmodal_open [-1, -3]`;
  - sets OP1 events on side_menu (0-63) and content (0-544).
- A side_menu click is tab `sub / 9`; a content click is part `sub / 17 + 1`. Each is answered with its varbit on the same tick.
- The list is in enum order (script 6096 does not sort it).
- Picks are checked as script 6100 does: the mould is bought (script 6099's varbit, for the five highest struct ids of each kind) and the player's Smithing level is at least param 1622.
- Set: mould_state 0→1, and 718 closes. Without a commission, a message box says "You need a commission before you can set up the mould." (recording 96).
- Score (script 6105):
  - Each part scores, for each commission word, the size of its stat on that word's end of the axis.
  - Example (recording 565): Spiker! + Choppa! + Serrated Tip for Light Spiked score 22 + 22 + 16 + 4 = 64. With the alloy's 20, that gives the captured start quality 84.

**The crucible** (recordings 96 and 565)
- Fill opens the make-x menu "What metal would you like to add?" with the six bars; its quantity cap is the space left.
- A bar the player doesn't hold gets an item box: "You have no Bronze bars to add to the crucible.".
- Item-on asks "How many would you like to add?" with 1, 5, X and All (one item: no question).
- Then the player pulls the lever (4909, synth 2725). Three ticks later:
  - the metal count and crucible state change;
  - an item box says "You add 6 Iron bars to the crucible." or, for equipment, "You add 7 Bronze platelegss to the crucible,<br>worth 14 Bronze bars.". Live adds an "s" to the item name even when it already ends in one.
- Check (recording 105403, revision 241) reports all six counts in a message box and the chat: "The crucible currently contains 26 / 28 metals: 14 x Bronze, 12 x Iron, 0 x Steel, 0 x Mithril, 0 x Adamant, 0 x Rune.".
- An item that is no metal gets "You cannot add this item to the crucible.", even when the crucible is full, and metal for a full crucible "The crucible is full. You can't add any more metal to it." (recording 105403, ticks 3620 and 3632).
- One bar reads "You add 1 Bronze bar to the crucible." (recording 105403).
- When the metal would overflow, it asks first ("No./Yes."): "Adding this item will overflow the crucible. You will lose 12 bars worth of Steel. Are you sure you want to add it?".
- After the box:
  - if the crucible is full, a message box says "The crucible is now full of molten metal, it is ready to be poured into the mould jig.";
  - otherwise the game message "You need to add 10 more metal bars worth of material to pour the crucible into the mould jig.".
- Pour:
  - The player pushes (810, synth 5605) and the crucible plays 9447.
  - The next tick sets alloy difficulty (13913) to the metal score.
  - Six ticks after the push, the jig goes 1→2, the counts clear and the crucible empties.
  - Without a set-up jig, the player says "I'll need to set the mould up before pouring metal into it."
- Metal score (Wiki):
  - Vₙ = 10·tier·amount/28 for the two most common metals, ties going to the better metal.
  - Score = ⌊(⌊10V₁⌋ + ⌊10V₂⌋ + ⌊V₁V₂⌋)/10⌋.
  - 14 bronze + 14 iron score 20, as captured.

**Picking up the preform** (recording 565)
- The jig goes 1→2 on pouring and 2→3 two ticks later.
- Without ice gloves the poured metal is still molten: Pick-up says "The preform is still molten! You need to cool it down." (quest transcript).
- With a bucket of water in the inventory, Pick-up throws it over the metal and takes the preform on the same click: "You throw the water over the preform.", sequence 2450, jig 3 then 0 on one tick (recordings 105403 tick 3941 and 105410 tick 5013). Using the bucket on the jig cools it too, and Pick-up then takes the preform.
- The worn preform stands, turns, walks and runs with sequences 7518, 823, 7520 and 7519 (recordings 96, 101, 565, 105403).
- On pickup:
  - "Your Ice gloves cool the preform as you reach for it." on the spam channel (recordings 96, 100, 101, 565);
  - preform difficulty, quality and start quality are set;
  - seeds 1-6 are set, temperature becomes about 990, and alloy difficulty and the selected parts clear;
  - the jig returns to 0;
  - the preform is worn in the weapon slot, synth 1051 plays, and the combat tab header becomes "Preform" ("Category: Unarmed");
  - HUD 754 opens in the overlay slot.

**Working the preform** (all four recordings)

- Using a machine without a preform worn shows "You need a giant sword preform equipped to use this tool." (recordings 105405 and 105410).

| Machine | Every | Completion | Temperature | Sound | Animation |
| --- | --- | --- | --- | --- | --- |
| Trip hammer | the room's hammer (5th tick) | +20 | −25 | 5601 | `human_preform_lift_start02`, then `_loop02` every tick |
| Grindstone | 2nd tick | +10 | +15 | 5604 | `human_preform_lift_start`, then `_loop` |
| Polishing wheel | 2nd tick | +10 | −17 | 5608 | the same |

- The trip hammer works on the room's own hammer cycle, not five ticks from the click, so the
  progress and XP land on the tick the hammer comes down (recording 101: hits on ticks 94, 99,
  104, 109, 114, 209, 214, 354, 359, 364, all the same tick of the cycle, whichever tick the
  player started on). The grindstone and polishing wheel count from the click instead: recording
  101 has them on even ticks in one stretch and odd ticks in the next.

- The stage is script 6120's: completion × stages / 1000.
- A machine tick damages the preform when the stage needs another tool, or when the temperature is outside the tool's 6121 zone. A damaging tick:
  - makes no progress, but its temperature step still applies;
  - costs 5 quality and plays synth 2724, with no message.
  - The Wiki's quality section says 10 and its rewards section says 5; every capture shows 5.
- Sweet spot (rsprox.com recordings, revision 241: A = `a8ee79f581054a2ea9b9326e10e70dcf`, B = `e08077a543814b2bb45aa8cee6ad104b`):
  - It opens on a machine tick (script 6122 [1]).
  - Clicking the machine inside it sends [2] at once. The bonus waits for the machine's next tick, and the machine keeps its beat: a trip hammer clicked on tick 47 pays on 50, between hits on 45 and 55 (A); a polishing wheel clicked on 1061 pays on 1061, between 1059 and 1063 (A).
  - That tick gives 50 extra completion and double XP (A: 9 for a hammer hit, 6.6 for a wheel's; the tick after is ordinary), plays synth 2192 in place of the tool's own sound and sends [0].
  - The line is "Your quick reactions allow you to find the perfect position to work the preform!". When quality was lost it wins back 5, and the line is "Your quick reactions allow you to repair some of the quality of your preform!" (A tick 1061, B tick 5632).
  - The tool and heat still have to be right, or the tick damages the preform as usual (Wiki); the
    sweet spot's line and sound still come first (rsprox.net 101, tick 5860).
  - A second click before that tick overworks the preform and loses the sweet spot (Wiki: "will cause the next action to be skipped").
  - Walking off or using another machine after the click loses the sweet spot (no recording).
  - Unclicked, it clears after 9 ticks.
  - Count per sword (Wiki): three for 6-7 sections, otherwise two. Each goes in its own stage, a little way into it.
  - Not copied: walking off and back while the border is gold. B ticks 5274-5282 is the only recording: the border stays, turns green as work restarts and clears on the first tick with no bonus. Ours clears it on leaving.
- Clicking the machine again outside a sweet spot: the machine's next tick does nothing, heat included, and says "Your attempt to overwork the preform causes you to miss the action altogether." then, not on the click (A ticks 137, 143, 265, 270, 275; B 5128, 5208). Several clicks before one tick give one line.
- XP per machine tick (Wiki): 4.5 trip hammer, 3.2 grindstone, 3.3 polishing wheel.
- Smiths' uniform (Wiki): each piece gives a 20% chance of 5% more progress on the trip hammer and 10% more on the others. That is the 21 and 11 in the recordings where the player wore it.
  The full set gives 100% ("with the whole outfit giving a 100% chance"). The chance is `smithsUniformChance` in `Common.Smithing.js`, shared with the anvil's 4-tick chance.
- At 1000 the player says "Looks like the sword is finished. I should take it to Kovac.".

**Temperature**
- Dunk-preform and Quench-preform dip every tick. The steps grow through 27, 30, 33, 37, 41, 45, 49, 53, 57, 62, 67, 72, 77, 83, 89 and 95. Both recorded sixteenth dips are at the lava pool. [227/96, ticks 12028–12049](https://rsprox.net/download/96) · [227/101, ticks 5045–5066](https://rsprox.net/download/101)
  - Lava plays `human_pickupfloor` with synth 1019.
  - Waterfall plays `human_pickuptable` with synth 1006.
- Heat-preform and Cool-preform play the sequence and synth on the first dip with a step of zero. Cool-preform's second dip subtracts 7. [227/96, ticks 15333–15339, 15802–15813, 16629–16633 and 20449–20457](https://rsprox.net/download/96)
- Clicking the same Heat/Cool option again resets the ramp to 7 after the run has begun; a re-click before the first dip retains the zero dip (1001434:92, 217, 219, 223, 965, 1012; 1001431:4471–4472). This matches the Wiki strategy guide's Temperature management advice. Dunk/Quench reset to 27, retaining main's behavior; no recording shows a fast run continuing after a re-click. Clicking after a run stops starts at its first step.
- A worn preform loses a degree every second tick, also while it is heated or worked. A lava dip can raise the temperature to 1000.

**Hand-in** (recording 101)
- Kovac: "Hmm... sword look good. Hand over.". On continuing:
  - "Kovac deposits 46,020 coins into your bank as payment.";
  - Ours: what the bank has no room for goes into the inventory (where an Ultimate Ironman is paid, Wiki), and what does not fit there lies at the player's feet: "You don't have enough inventory space, so the rest of your payment has been placed on the ground.", or "your payment" when none of it found room;
  - varp 3436 rises;
  - the preform and commission varbits clear and the preform leaves the weapon slot;
  - jingle 293 plays and the HUD closes. The finished-sword jingle lasts 5,000 ms ([normal world 662, tick 3299](https://rsprox.com/recordings/a8ee79f581054a2ea9b9326e10e70dcf/?from=3298&to=3300#t3299)). The earlier payment at tick 1155 has no jingle on that tick. What controls that difference is unknown.
  - a message box shows "Sword completed in: 52m 10s at quality: 188<br>Best completed in: 5m 8s at quality: 199<br>You're awarded: 23010 Smithing XP and 46,020 coins.<br>Total swords made in the Giants Foundry: 31".
- Then the game message "Total swords made in the Giants Foundry: 31" and "Receive another commission?" (Yes./No.).
- Rewards (Wiki):
  - XP = (⌊q²/73⌋ + ⌊1.5q⌋ + 1) × 30; quality 188 gives 23,010, as captured.
  - Coins = 2 × XP.
  - Foundry Reputation = quality. Leagues V multiplied it by 8 in the capture.
  - Half the run energy comes back.
  - A ruined sword gives 30 XP and 60 coins.
- The collection log's "Giants' Foundry" count is the number of swords made.

**Reward shop** (recording 96 and normal world 662, revision 241)

Direct Shop sets busy one tick after opening and clears it on close (a8ee79f581054a2ea9b9326e10e70dcf, ticks 1172-1174 and 1188-1189, and abe1d53a86db4e51a35670b2036b509b, ticks 4732-4737). In the latter recording the last Talk-to Continue opens the shop at tick 4875 with busy already set. Both routes use the Bank PIN guard and check presence and busy ownership before resuming. The saved filter survives reopening until another dropdown choice (a8ee79f581054a2ea9b9326e10e70dcf, ticks 1173-1178). Selection starts clear.

List, dropdown and Buy actions belong to the current shop mount. The Foundry also rejects queued 231:5 Continues from a displaced final Kovac offer observed on its room tick. Shared dispatch can still apply an old `interface_close` to a replacement window or a generic 229:4 Continue to a replacement statement. These interruption checks are local safeguards.

- Shop (op5), and Talk-to's "I'd like to buy something.":
  - opens 753 after `toplevel_mainmodal_open`;
  - sets OP1-OP4 on the list (0-312) and OP1 on the filter dropdown (0-12);
  - runs `reward_shop_init` (6082) before setting the flags.
- A list entry is 13 components.
  - Op1 on sub `s` selects entry `s / 13 + 1` (varp 3435).
  - On items, op2-op4 buy 1, 5 or 10.
  - The stock is enum 4379's structs: param 1636 item, 1637 mould, 1638 cost.
- Buy buys the selected entry. At ticks 1184-1187 of a8ee79f581054a2ea9b9326e10e70dcf, child 26 selects entry 3 and one Smithing catalyst costs 15 of 53 points.
  - The shop checks that the entire order fits and requests a save after delivery and payment. It treats malformed balances as unavailable and refuses malformed library unlock flags without correcting them. These are server safeguards.
  - An item: varp 3436 drops, "Kovac hands you your reward." and synth 2114. Purchases log in the collection log.
  - A mould: its unlock varbit is set and the selection clears, then varp 3436 drops, "Kovac hands you a mould, which you add to the library of moulds you already have stored here." and synth 2114.
  - Short of reputation: "You do not have enough Foundry Reputation to buy that.".
- A filter option is dropdown component 1 + 2i. It sets 13915 to i and clears the selection (script 6085).

**Rewards**
- Ore pack (Open):
  - "You open the pack and find 30 ores.";
  - 30 noted ores, each rolled with the Wiki's rates: coal 81.64%, iron 10.11%, mithril 6.45%, adamantite 1.52%, runite 0.28%;
  - "You will need another free inventory space to open the pack." when there is no room (recording 96).
- Kovac's grog (Wiki; the lines and sound from recording 1659, tick 139):
  - heals 1, Smithing +4, Attack, Ranged and Magic −2;
  - "You drink Kovac's grog." and "It tastes like giants' feet.", both as spam lines, with sound 2401;
  - leaves a beer glass.
- Using items on Kovac (Wiki transcript):
  - He buys back the uniform, the double ammo mould, the catalyst and the ore pack for 80%: "Ore pack: Kovac will give you 160 Foundry Reputation for this." then Accept/Decline.
  - He refuses the colossal blade and the grog with their lines.
  - Anything else gets "You keep that.".

**Stage seeds** (54 captured preforms)
- Stage 0 is always the trip hammer.
- Each later stage is one of the two tools that differ from the stage before it, chosen at random.
- Unused seeds are 0.

## Not captured

- The reward shop when the inventory is full, and the double ammo mould without Dwarf Cannon (the Wiki says it needs the quest): placeholder messages.
- The grog's Ironman line when used on Kovac is not played.

- The crucible's Empty past Sleeping Giants' refusal: it asks before destroying the metal (Wiki: emptying loses it).
- Pouring while a preform is still to be handed in (the Wiki says it can't be done): a placeholder message.
- The level check for adding a metal (the Wiki says it needs the smelting level, boostable): a placeholder message.
- Using a bucket of water on the poured mould (the captures only used Pick-up with it held): it cools the jig with the same line and animation, without taking the preform.
- The lava pool and waterfall without a preform, outside Sleeping Giants: nothing is said.
- Heat-preform follows 0, 7, 8, 9, 11, 13, 15, 17, 19, 21, 24, 27, 30, 33, 37, 41, 45, 49, 53, 57, 62, 67, 72, 77, 83, 89 (1001434:3039–3064). Cool records the same magnitudes through 41 (1001434:3157–3172) and through 37 (1001431:4159–4173, 4255–4269).
- Stopping the lava run at 1000 is inferred: the player walks away on the next tick in both captured examples (227/101, ticks 5797–5798; 227/565, ticks 2126–2127).
- Heat/Cool continue to 95 by inference from the matching fast ramp. Repeating 95 remains an estimate; no slow run reaches it.
- Estimate for Dunk-preform and Quench-preform after the sixteenth dip. The step repeats at 95 until the run ends.
- The temperature at pickup is 1000 minus a degree per tick since the pour (captured: 980-998).

- "Check" on a set-up jig: it reopens the setup.

- The refusal when the preform is unequipped anywhere but the storage: it is refused silently, and so is wielding
  anything over it.
- Store-preform with no preform worn, and Take-preform with nothing stored: placeholder messages.

## Rewards outside the minigame

- Smithing catalyst (`Smelting.Smithing.js`, Superheat Item): for a bar that uses coal, one catalyst per bar halves the coal and doubles the Smithing XP. When there aren't enough catalysts or coal for that, the bar is smelted as normal. At the [Blast Furnace](./blast-furnace.md#smithing-catalyst), it doubles XP without further coal savings.
- Double ammo mould: `Cannonballs.Smithing.js`.
- Smiths' uniform at an anvil (`Anvil.Smithing.js`): each item takes 4 ticks instead of 5 at the same chance.
- Colossal blade (`ColossalBlade.EquipmentEffects.js`): the melee max hit is raised by 2 × the target's size, at most 10.
- Belle's folly (tarnished), from the Shellbane Gryphon: used on the polishing wheel after Sleeping Giants with 70 Smithing, it becomes Belle's folly with 500 Smithing XP. This is a Smithing repair (`Repairs.Smithing.js`, `data/smithing.json`), see [Smithing](./smithing.md#broken-zombie-helmet-and-belles-folly-repairs). The wheel's own handler still takes every other use.

## Follow-ups

- Combat achievements, diaries and the minigame's league tasks.
