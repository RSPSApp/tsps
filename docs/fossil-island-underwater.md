# Fossil Island underwater

The sea floor north of Fossil Island: Ceto and drift net fishing, Mernia's seaweed patches. Behaviour comes from the [OSRS Wiki](https://oldschool.runescape.wiki/w/Underwater) and the [rsprox capture database](https://rsprox.net/database) (recordings 312, 712, 715, 716).

- **Plugin:** `server/plugins/areas/FossilIslandUnderwater.plugin.js`, data in `server/plugins/areas/data/fossil-island-underwater.json`.
- **Drift nets:** `server/plugins/skills/hunter/DriftNets.Hunter.js` (Hunter README).

## Rowboats

| Boat | Options (captured) |
| --- | --- |
| Museum Camp | Row to the north of the island. / Row out to sea, north of the island. (once found) / Cancel. |
| North of the island | Row to the camp. / Row out to sea. / Cancel. |
| Small island | Row to the north of the island. / Row to the camp. / Dive into the sea. / Cancel. |

- Messages: "You row to the expedition camp...", "You row to the north of the island...", "You row out to sea...". The first trip out to sea adds "Now you have discovered this area, you'll be able to row here directly from the camp!".
- Destinations: camp 3724,3808; north 3733,3893; small island 3765,3899. The captures show 3769,3898 for rowing out to sea, but live OSRS lands on 3765,3899 (checked in-game).
- The screen fades out and the player moves 2 ticks later.
- **Left out:** the barge options ("Row to the barge.", "Row to the barge and travel to the Digsite."). The barge isn't in this map (see `BoneVoyage.Quest.js`).

## Diving

- **Dive** (or "Dive into the sea."): the fade (`fade_overlay`), then a move to 3732,10281 on plane 1. `fossil_underwater` (609) opens on the atmosphere overlay, with `underwater_shallow` (169) in its `water_overlay`, and `fossil_underwater_oxygen` (varbit 5811) is set to 1000.
- **Without diving gear,** the player says "Hmm, it would be easier if I had some method of breathing under water." first. Then comes "Dive without diving gear?" with:
  - "Yes, dive anyway."
  - "Yes, dive anyway, and don't ask this again.", which adds "Speak to Mairin if you ever want to re-enable the warning."
  - "No." This option wasn't captured.
- **Swimming:** while underwater the player's stance and movement are `human_real_swimming_ready` (3418) and `human_real_swimming` (3415).
- **Dropping:** an item can be dropped on the sea floor. Rec 3299 (rev 234, a Grid Master world) drops an unidentified medium fossil at tick 21378 (it lies on 3766,10246, a tile north of the player), and it is still there at tick 21589. The Wiki (Ava's device) lists the sea floor among the places where nothing can be dropped.
- **Anchor rope:** Climb plays `100_pirate_bubbles_spotanim` and moves the player to 3764,3899 after 2 ticks, with no fade. Rev 227–231 recordings (rec 715) landed on 3769,3898 under the old islet layout; rec 3299 (rev 234) shows the current layout's 3764,3899.

## Oxygen (Wiki)

- **Drain:** 1% every 3 ticks.
- **Kept full by:** a fishbowl helmet with a diving apparatus, or the [Medallion of the Deep](medallion-of-the-deep.md).
- **Past the wreck,** in Underwater Agility and Thieving, the medallion only makes the loss 80% smaller (20 May 2026): 0.2% every 3 ticks, and 0.4% for a nibble. Ours: that the nibbles count too, and where the area begins: at the tiles that can't be swum to from the landing without passing an obstacle. All 54 chests and clams lie there. The landing's own side doesn't, and neither does the [drift net cavern](#drift-net-area): the Wiki names the medallion for [drift net fishing](https://oldschool.runescape.wiki/w/Drift_net_fishing?oldid=15424323).
- **At 0%:** the player drowns, taking no damage. They lose 10-20 of the mermaid's tears they carry and wake on the small island. The drowning message is ours; nothing captured it.
- **Pufferfish:** Puff, underwater, uses one up: `human_inhale_pufferfish` (7701), "You depuff the pufferfish, restoring some of your puff." and 15% oxygen (rsprox 234/03299 t18111: 480 to 630). Live also lets the depuffed fish (NPC 7781) swim off from the player's tile; that isn't done. Out of the water it does nothing here (no capture). With a fishbowl helmet on, "You ineffectually squash the poor puffer fish against your helmet.", and with only the Medallion of the Deep, "That didn't help."; the fish is kept ([Wiki](https://oldschool.runescape.wiki/w/Pufferfish?oldid=15364307)).
- **Not done yet:** air bubbles refilling oxygen, catching pufferfish on the sea floor and charging the merfolk trident with them, and the "Your hands are full." swim prompt.

## Underwater Agility and Thieving

`plugins/areas/fossilislandunderwater/Tears.FossilIslandUnderwater.js` and `Training.FossilIslandUnderwater.js`, data in the same JSON (`tears`, `training`). From the rsprox captures 231/00712-00715 (the main game, Thieving 99) and 234/03273 and 03299 (Grid Master event worlds, whose searches all succeed, so only their timings are used), and the [Wiki](https://oldschool.runescape.wiki/w/Underwater_Agility_and_Thieving).

- **The open chest or clam:** one of the 54 sea-floor chests and clams (the cache's closed locs 30972 and 30970, `tears.spots`) is open at a time, for the diving player alone: the open loc (30971, 30969) is the player's own object over the cache's. It stays open 100 ticks; about 3 ticks after it closes another opens, chosen at random (the captures open the same one twice in a row too, and show gaps of 1 to 3 ticks: 231/00715 t307-308, 231/00714 t98-101; 3 is used). Nobody else is seen in the area in any capture, so each player has their own. Which one opens first on a dive, and when, isn't captured: one opens as the player arrives.
- **The hint arrow** stands on the open loc's west side (height 128), sent again every 3 ticks with `current_hint_arrow` (varbit 14192) going to 0 and back to 6, as captured.
- **Found:** the first search on a dive gives no tears. It answers "You have successfully found an open chest; the mermaids will reward you from now on." (or clam) and Mairin's "Thanks, you should be able to get some tears from the next chest!" (all six captures), and that opening then only gives "You'll have to wait for the next chest or clam to open." (231/00715 t155-165; the Wiki's "the very first clam or chest will not reward any tears").
- **A chest or clam shuts** (`fossil_loc_clam_shut`, 7673) the tick before it closes (231/00713 t81-82, 231/00714 t97-98). The open animation (7674) isn't played: at each new opening live plays it on 4 to 12 other chests and clams nearby (231/00713 t83-84, 231/00714 t99-100, 231/00715 t102, 205, 308).
- **Search:** `human_swim_steal` (7707) at once, the outcome a tick later; each click is one search. A success is `human_swim_steal_success` (7709), sound 73, a glistening tear and a mermaid's tear, and 4.5 Agility and Thieving XP. The first search of each opening always succeeds (7 of 7 captured); later ones roll the Wiki's chart, 12.1% at Thieving 1 to 16.0% at 99 (low 30, high 40; captured 23 of 115 at 99). A success can be followed by another search the next tick. A miss is `human_swim_steal_fail` (7708) a tick after the steal, then `human_swim_steal_fail_end` (7710) and the nibble, "You jerk back as something nibbles your hand." (spam), a tick later, the next search no sooner than the tick after (231/00715 t292-297). 37 of the 92 captured were "...and lose some breath.", 2% oxygen. On anything not open: "You'll have to wait for the next chest or clam to open." Without room, "You don't have enough inventory space." is ours (no full-inventory search was captured).
- **Mairin's Training** (her fourth op; the rows answer only while 287 is open): if1-if4 (varps 261-264) get the whole XP a tear gives, then `fossil_underwater_training` (287) opens. Its rows (287:3 Agility, 287:5 Thieving, 287:7 both) take Exchange-1, -5, -X ("How many glistening tears do you wish to exchange? (N)") and -All. A tear gives level squared times 0.027 Agility or 0.099 Thieving XP, or 0.018 and 0.066 for both, cut to a tenth, and the exchange pays the tears times that, rounded down: every captured exchange fits (234/03299: 251 tears at Agility 83 for 46,686; 220 at 85 for 42,900; 458 at 87 for 93,569; 310 at 90 for 67,797; 231/00715: one at 99 for 264 Agility or 970 Thieving, 3 split for 529 and 1,940; 234/03273: 83 split at 62/80 for 5,735 and 35,059). The varps are sent again after an exchange.
- **Wiki, not captured:** at most 700 tears go in one exchange, and Mairin confiscates the rest of an Exchange-All ("Mairin confiscared a further N tears; she did not approve of how many you had.").
- **Not done yet:** the numulites and unidentified fossils a search can find (Wiki; the captures' rates are boosted event worlds'), and Mairin's talk that sets the activity up.
- **The galleon's wall obstacles** (Navigate, `plugins/skills/data/agility-shortcuts.json` with the sea-floor obstacles): the outer hull (30766, 3785,10258) and the interior wall (30767, 3789,10254) each sit on the north edge of their own tile. From that tile the player swims one tile north (an exact move of 30 cycles, `loc_merge` end 30 over z 0..1); from the tile north of it, two tiles south past the wall (60 cycles, `loc_merge` end 60 over z 1..-1), with `human_swim_cavewall` on the hull and `human_swim_shipwall` inside (rsprox captures 227/1000336 t5830-5835 and t5883-5891, 1000338, 1000730; Leagues V). Walking up, the face comes the tick after arriving and the swim a tick later. Each crossing gives the Wiki's 4.5 Agility XP for hull obstacles. Ours: the second interior wall (30767 at 3818,10273, rotation 3) has no capture and mirrors the first.

## Merfolk trident

`plugins/areas/fossilislandunderwater/MerfolkTrident.FossilIslandUnderwater.js`. From the rsprox capture 231/00715 (the main game) and the [Wiki](https://oldschool.runescape.wiki/w/Merfolk_trident).

- **Charges** are the player's, not the item's: varbit `fossil_merfolk_trident_charges` (5951), kept in the saved attribute `fossil-island:merfolk-trident-charges` and sent again at login. Up to 10 (Wiki).
- **Pufferfish on the trident** puts in as many fish as fit, at once and with no message (t4879 0->1 from one fish, t5010 1->3 from two, t5207 3->10 from seven of more). At 10, the messagebox "Your trident is full." (t5213). Captured underwater; Ours: it works anywhere.
- **Check** (inventory or worn): "Your trident has: N charges." (t4815 at 0, t5087 at 3, worn t5370 at 10). Ours: "1 charge" in the singular, as Channel's line is.
- **Channel** (inventory or worn), underwater: 15% oxygen back (150 of 1,000, capped: t5372 960->1000), the charge varbit down by one, `human_inhale_pufferfish` (7701), then "You channel the power of your trident, restoring some of your puff." and "You have N charges left." ("1 charge left.", t5612). At 0: "Your trident has run out of charges." (t5615-5616; it came a tick after the click there, here it is the same tick). With the fishbowl helmet on: "You don't need to do that with your helmet on." and nothing else (t4816, at 0 charges). Ours: on land Channel does nothing, as Puff does, and the helmet line covers the Medallion of the Deep too, past the wreck as well (a pufferfish can't be puffed with it on anywhere).
- **Wield underwater** (t5302-5316): the messagebox "<col=ff0000>WARNING!<br>If you have this item equipped you can not swim. Deeper water will kill you.", then "Select an option": "Play it safe." leaves it unworn, the second option wields it. On land it is wielded at once. **Recorded difference:** the Wiki quotes the second option as "I'll steer clear of deeper water but wield this anyway", which is used; the capture reads "deep water" (t5313).
- **Not done yet:** the swim being blocked with the trident wielded (deeper water killing the player, the seaweed door refusing it), and `human_real_swimming_into_ready` (3416) on wielding it.

## Drift net area

- **Ceto** plays her [Wiki transcript](https://oldschool.runescape.wiki/w/Transcript:Ceto) from `npc-dialogues.json`. That covers Talk-to, her Pay option, and the tunnel's Enter and Pay, each its own section. `Ceto.Hunter.js` answers the transcript's conditions (levels, access, numulites) and runs its actions: 200 numulites for the day, 20,000 on "Thanks - no more entry fees for you!", and entering the instance.
- **The tunnel** is a multiloc (30958) on `fossil_driftnet_unlimitedaccess` (varbit 242). Its Pay option goes once access is permanent.
- **Annette** (`Annette.Hunter.js`) plays her transcript and opens "Annette's Nets" (`fossil_driftnet_store` 309 with `fossil_driftnet_sidestore` 307). The cache scripts draw the stored count from varbit 243 and set the ops: Withdraw-1/5/X/All and Banknote-All, Store-1/5/X/All. She holds up to 2,000 nets, noted or not.
- **Not done yet:** the harvest interface `fossil_driftnet` (607). Its Take all, Bank all and Discard all buttons and confirmations are client-side, but no capture shows how the fish are sent to it, so harvesting still uses a chat menu.
- Each player gets their own instance, as the Wiki describes. The player lands inside by the plant door (3737,10299), and the plant door leads back out beside the tunnel (3729,10294). Neither tile is captured.
