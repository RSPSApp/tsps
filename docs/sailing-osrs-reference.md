# Sailing: OSRS reference

What live OSRS actually sends for Sailing, recorded so the tsps implementation can match it. It complements [the Sailing design](sailing.md): that page says what tsps does and why; this one records the observed facts it is built from.

## Sources

- **Live captures** (rsprox, 2026-09-30): boarding the raft, skiff and sloop at The Pandemonium; Junior Jim's Recover-boat and Customise-boat; opening the raft's cargo hold. Names below are rsprox's symbolic names.
- **OSRS Wiki**: [Boat](https://oldschool.runescape.wiki/w/Boat), [Raft](https://oldschool.runescape.wiki/w/Raft), [Shipwright](https://oldschool.runescape.wiki/w/Shipwright).
- **The cache**: tsps runs revision 237 (2026-03-25). The captures are from a newer live revision, so **check every id against the cache before using it**. For example, 29506, 29517 and 29527 are the raft, skiff and sloop's second sail piece live, but fairy rings in revision 237.

Coordinates are written as rsprox does, `level_squareX_squareY_localX_localY` (map square 64 tiles; tile = square × 64 + local). "Deck tile (x, y)" means a tile relative to the boat's template zone.

## Boat types

| | Raft | Skiff | Sloop |
| --- | --- | --- | --- |
| Boat type id (varbit 19137) | 0 | 1 | 2 |
| World entity config | 1 | 2 | 3 |
| World entity size (x × z) | 8 × 8 | 8 × 8 | 8 × 16 |
| Sidepanel boat type (varp 5117) | 8110 | 8111 | 8112 |
| Sidepanel facility slots (937:25 end) | 16 | 40 | 64 |
| HP-bar NPC on deck | `boat_hp_npc_tiny` 15186 | `boat_hp_npc_small` 15187 | `boat_hp_npc_medium` 15188 |
| Player placed on (deck tile, level) | (3, 4), 1 | (4, 4), 1 | (3, 8), 1 |
| Spawn at The Pandemonium | (3074, 2987) | (3075, 2987) | (3075, 2987) |

- Every boat spawns with fine offset 64, 64 and angle 1024 (north).
- **The cache's world entity types:**
  - basePlane is 1 for all three;
  - base offsets are raft (−64, −64), skiff (0, −64) and sloop (−64, 0);
  - bounds are raft 128×384, skiff 256×640, and sloop 384×1280 starting at y −256.

  A boat's centre in its deck frame is size × 64 + base offset: raft (448, 448), skiff (512, 448), sloop (448, 1024). Its hull is the bounds rectangle.
- **Walkable deck tiles:** the template's level-1 collision gives them. The raft has x 3, y 2-4. The skiff has x 3-4, y 2-5. The sloop has x 2-4, y 5-10, with a solid stern below.
- The wiki's per-boat facts (level, cost, size, crew, hotspots) are on the [Boat](https://oldschool.runescape.wiki/w/Boat) page.

### Deck templates

Every deck is copied from map square (60, 100), laid out as a grid:

- **The column is the hull material**, 8 tiles per tier: local x = 8 × tier (wooden 0, oak 1, teak 2, mahogany 3, camphor 4, ironwood 5, rosewood 6).
- **The row is the boat type**: raft y = 56, skiff y = 48, sloop y = 32 (two zones, 32 and 40).

| Seen | Template zone(s) |
| --- | --- |
| Raft, wooden hull | (0_60_100_0_56) |
| Skiff, teak hull | (0_60_100_16_48) |
| Skiff, camphor hull | (0_60_100_32_48) |
| Sloop, camphor hull | (0_60_100_32_32), (0_60_100_32_40) |

Upgrading a hull rebuilds the boat from the new column: the capture shows the world entity deleted, re-added and rebuilt from the camphor template.

### Raft deck

Deck tile (x, y), all on level 1, rotation 0:

| Loc | Id | Tile | Shape | Notes |
| --- | --- | --- | --- | --- |
| Helm | 59554 (`sailing_boat_steering_kandarin_1x3_wood`) | (3, 4) | 10 | Navigate / Stop-navigating / Escape |
| Sail | 59530 (`sailing_boat_sail_kandarin_1x3_wood`) | (3, 3) | 10 | |
| Linen sail | 29506 live (`sailing_boat_sail_kandarin_1x3_linen`) | (3, 5) | 10 | a fairy ring in revision 237: not placed |
| Cargo hold | 60245 (`sailing_boat_cargo_hold_regular_raft`) | (3, 2) | 10 | |
| Invisible | 32545 | (2, 2), (2, 3), (4, 2), (2, 5), (4, 5) | 22 | |
| Gulls sound | 58569 | (4, 3) | 22 | |
| Water loop sound | 58526 | (2, 4) | 22 | |
| Crashing waves sound | 58568 | (4, 4) | 22 | |

The HP-bar NPC stands on deck tile (3, 3), level 1.

### Skiff and sloop decks (as captured, upgraded boats)

Deck tile relative to each template zone, level 1 unless noted. Part ids depend on the part's tier.

- **Skiff** (keel steel, trim camphor, helm oak, sail teak):
  - level 0: keel 59518 (2, 1), trim 59628 (1, 1);
  - helm 59579 (4, 6); sail 59539 (4, 4); canvas sail 29517 live (4, 5);
  - salvaging hook 60493 (3, 2, rotation 1); inoculation station 59704 (3, 1); cargo hold 60259 (4, 1);
  - sound and invisible locs around the edges.
- **Sloop** (keel adamant, trim camphor, helm mahogany, sail camphor), from zone (60_100_32_32):
  - level 0: keel 59527 (1, 3), trim 59646 (1, 2), and hull gunports 60696, 60700, 60698 and 60702;
  - helm 59607 (3, 11); sail 59548 (4, 10); canvas sail 29527 live (4, 11);
  - salvaging station 59701 (4, 6, rotation 1); salvaging hooks 60505 (2, 5) and 60506 (4, 5, rotation 3); inoculation station 59706 (2, 4); cargo hold 60273 (4, 4).
- **In the shipyard** (Customise-boat), empty facility hotspots show placeholders 59664-59667 (skiff).

### Stats

| | Raft (wooden) | Skiff (teak) | Skiff (camphor) | Sloop (camphor) |
| --- | --- | --- | --- | --- |
| Max HP (19177) | 20 | 120 | 180 | 260 |
| Base speed (19250) | 192 | 256 | 320 | 320 |
| Speed cap (19251) | 320 | 384 | 384 | 448 |
| Speed boost duration (19256) | 20 | 24 | 24 | 30 |
| Acceleration (19257) | 64 | 64 | 64 | 128 |
| Defence (varp 5147) | 1 | 30 | 50 | 55 |
| Armour (varp 5148) | 0 | 300 | 300 | 600 |

- **Speeds are fine units (1/128 tile) per tick.** 192 is 1.5 tiles, 256 is 2 and 320 is 2.5, matching the wiki's base speed for wooden, teak and camphor hulls.
- **Per-style defence**, varps 5159-5165 (stab, slash, crush, magic, heavy, standard and light ranged): raft 24, 11, 6, 9, 4, 13, 26; skiff (camphor) 103, 76, 54, 66, 34, 68, 111.
- **Resistances** (19248 storm, 19249 rapids, 19252 fetid water, 19253 crystal-flecked, 19254 tangled kelp, 19255 icy seas): 1 or 2 on the skiff and sloop, none on the raft.
- Current HP (19181) is separate from max: the captured raft was at 13 of 20.

## Boarding

The gangplank's Board (op 1) opens the boat selection interface when you own several boats; with one boat it boards straight away. After choosing, in order:

1. Fade out: interface 174 on the atmosphere overlay, script 948 `[0, 255, 0, 0, 15]`; minimap state 2.
2. Message (type spam): **"You board your boat."**
3. Varbits:
   - `sailing_boat_spawned` 19121 = boat slot (from 1);
   - `sailing_previous_boat_data_slot` 19130 = slot;
   - `sailing_previous_boat_type_id` 19143 = boat type;
   - `sailing_boarded_boat` 19136 = 1;
   - `sailing_boarded_boat_type` 19137 = boat type;
   - `sailing_boarded_boat_world` 19122 = world;
   - the boat's name, packed into 19149 and 19150;
   - `sailing_player_is_on_player_boat` 19104 = 1;
   - `sailing_sidepanel_player_role` 19233 = 10 (captain);
   - `sailing_last_personal_boat_boarded` 18554 = slot;
   - `sailing_preloaded_anims` 19118 = 1.
4. Sidepanel values: varp 5117 (boat type), move mode 19175 = 4 (moored), players on board 19235 = 1, helm status 19176 = 1, max and current HP, facility tiers and hotspots, repair kits (raft 10), and the stats above.
5. `WORLDENTITY_INFO` adds the boat. The player teleports onto the deck (level 1). `REBUILD_WORLDENTITY` builds the deck from the template, then the HP-bar NPC and the deck locs are added.
6. Sound 10754. Script 8776 `[name, 1, "", 1]`, script 915 `[0]`, and the sidepanel (937) opens on the combat tab.
7. Sidepanel events:
   - 937:1 slots 0-12, op 1;
   - 937:25 slots 0 to the boat's facility slots, ops 1-4;
   - 937:26 same slots, target NPC;
   - 937:20 same slots, op 1;
   - 937:29 slots 0-11, op 1;
   - 937:10 slots 0-1, target player;
   - 937:38 slots 0-3, op 1.
8. The sails play their "down" animation: raft 13367, plus 13875 on the linen sail.
9. Fade in: script 948 `[0, 0, 0, 255, 15]`, minimap state 0. The next tick the fade closes (`if_closesub` 174), here and after every trip below (rsprox 3455 t102-105, rev 235; rsprox.com d26d02cf88f94aa1a61b1f17e6565043 t1380-1383, rev 243, normal world). Left open it keeps an area's darkness and smoke off the screen.

**Disembarking** (captured at the shipyard's gangplank):
- the player teleports back ashore;
- varbits 19136, 19137, 19122 and 19104 go to 0;
- the helm plays its inactive animation (13345 on the skiff);
- script 8778 `["", 1, "", 1]` runs;
- players on board 19235 goes to 0.

## Side panel (interface 937)

rsprox captures, revs 235-238 (tabs: recordings 908, 920, 934, 948, 1030, 3451, 3455, 3461; sail
row: about 11,000 clicks in 280 recordings, e.g. 856, 857, 901, 938, 940; sail cloth: 856, 938,
1037, 3499, 3837).

- **Tabs.** Facilities 937:33, Stats 937:34 and Crew 937:35 set `sailing_sidepanel_tabs` 19152 to
  0, 1 and 2 on the click tick; the client draws the rest. Boarding sets it back to 0 (with the
  boarded varbits); a shipyard visit sets it to 1, with `sailing_sidepanel_shipyard_mode`.
- **Sail row (937:25 slots 0-2).** Each step sets the move mode 19175 and the sail button 19174 on
  the click tick, with one sound:

  | Step | Button | Sound |
  | --- | --- | --- |
  | Rest (0 or 4) to half: Set sails | slot 2 | 10832 |
  | Half to full: Raise speed | slot 2 | 10836 |
  | Full to half: Lower speed | slot 1 | 10834 |
  | Half to stopped: Un-set sails | slot 1 | 10835 |
  | Full to stopped: Un-set sails | slot 0 | 10833 |
  | Rest to reversing: Reverse | slot 1 | none |
  | Reversing to stopped: Stop boat | slot 2 | none |
  | Full, slot 2 again | | game message "The boat is already going as fast as it can." |
  | Reversing, slot 1 again | | game message "The boat is already reversing." |

- **Straight to full sail** from rest plays 11089: the sail cloth's Set (op 2), the first
  heading after taking the helm, and a crewmate setting sail. The sail cloth's Un-set (op 5)
  from full plays 10833. Without anyone navigating, the cloth answers "You or a crewmate must be
  navigating at the helm to adjust the sails."
- Every captured sail-row click was made at the helm; what live does for a click away from it
  is not captured.

## Per-boat varbits

The server describes every owned boat to the client at login (live login capture) and whenever one changes. Each boat slot has a block of varbits, 38 ids apart: slot 1 starts at 19258, slot 2 at 19296, up to slot 5 at 19410.

| Offset | Varbit (slot 1) | Value |
| --- | --- | --- |
| +0 | 19258 `owned` | 1 |
| +1 | 19259 `type` | raft 0, skiff 1, sloop 2 |
| +2 | 19260 `port` | the dock's port id (0 = Port Sarim, 1 = The Pandemonium); 255 bottled, 254 capsized, 253 lost at sea (cache script 8997) |
| +3 | 19261 `bottle_previous_port` | 255 |
| +4 | 19262 `facilities_unaltered` | 1 |
| +5, +6, +7 | 19263-19265 `name_1`-`name_3` | the name's three words |
| +8 to +11 | 19266-19269 keel, hull, sail, steering | part tiers (0 on a raft) |
| +15 + n | 19273 + n `hotspot_n` | the facility at hotspot n (raft hotspot 0 = 15) |
| +26 | 19284 `trim` | trim tier |

- **HP:** stored HP is 19458 + slot and stored max HP is 19463 + slot.
- **Also at login:**
  - varbit 18166 stays 0. Cache scripts 607/633 read it through 8950(23), and at 1 they lock Sailing: the skills tab fades it and the customisation answers every Build with "You cannot build that at the moment." (script 8807 via 9022). Its name isn't known;
  - `sailing_intro` (18314): 50 once the intro (The Pandemonium) is done. Script 9022 needs it at 50+ (on a members world) before the customisation allows any Build;
  - the last dock, standard dock and mooring point (19145-19147);
  - where the boat was spawned: slot, fine x/z, angle (19121, 19141, 19142, 19129);
  - `last_personal_boat_boarded` (18554) and `previous_boat_data_slot` (19130);
  - the cargo hold warning (19123).

**Boat names** are three words (cache scripts 9085 and 9088):
- Word *n* (1-based, 0 = none) is entry *n* − 1 of the string list in db row 8545, 8546 or 8547 (table 187, column 1). The words are joined with spaces.
- With no words, the name is "Boat" (row 8547's column 0).
- Row 8545's list is empty in revision 237. The raft in the capture, words 0, 32, 57, is "Extreme Pride".

## Boat selection (interface 934)

One interface serves the gangplank and Junior Jim. Varbit 18553 sets the mode, and varp 5005 is the current dock's db row (8588 = The Pandemonium):

| Mode (18553) | Opened by |
| --- | --- |
| 2 | Customise-boat |
| 3 | Board (gangplank), when you own more than one boat |
| 5 | Recover-boat |

**Opening:**
1. The server sends the bank (95) and every cargo hold (963-967).
2. Script 2524 `[-1, -3]`, then 934 opens as the main modal.
3. Script 8621 initialises it.
4. 934:5 gets slots 1-5, with pause button and op 1.
5. `busy` is set to 1.

**Choosing:** a choice is a pause-button resume on 934:5 whose slot is the boat's slot + 1. The mode and dock vars go back to 0 and -1, script 2158 (`chatdefault_restoreinput`) gives the chatbox its input back, and the interface closes. Without 2158 you can't type in chat afterwards.

**Texts in its scripts** (shown by the client for boats you can't choose):
- "You can't choose that boat at the moment."
- "That boat is already at the nearby dock. There's no need to recover it."
- "That boat is already docked at …"
- "That boat does not have anything stored in its cargo hold."

## Buying a boat (Junior Jim's Buy-boat)

Buy-boat opens the data-driven shop "omnishop", not a special interface:
- **Interfaces:** 819 as the main modal and 806 as the side modal.
- **Scripts:** 7140 `[8548, -1, -1]` and 7246 `[8548]`.
- **Shop varps:** `omnishop_selected_id` (3869) is -1 and `omnishop_lastshop` (3874) is 8548.
- **Shop definition:** db row 8548 (`sailing_boat_shop`, table 39): "Boat Emporium", entries 8549-8551 and the button text "Buy".
- **Events:**
  - list 819:38 slots 0-36, ops 1-6 and 10;
  - side items 806:0;
  - info 806:1;
  - buy, examine and request-info triggers 819:4, 819:3 and 819:5 (script triggers);
  - dropdown 819:41.

Captured buying a raft from Shipwright Sam at Port Sarim (rev 241, 2026-10-18) and opening the shop at Catherby (rsprox capture 3792, rev 235):

- **Stock** (table 40): each entry's obj is the boat's deed (`sailing_deed_raft` 31993, skiff 31994, sloop 31995), its cost is coins (currency row 2467: 1,000, 15,000 and 200,000), `omnishop_stock_max_purchase` is 1, and `omnishop_stock_description_dynamic` names the boat's row in table 166 (8110-8112).
- **Selecting** (list op1): only varp 3869 = the entry. The client then sends the request-info trigger with [8548, entry], and the server answers `omnishop_main_info_update` (9772) [8548, -1, entry, text, 1, 0, 1]. The text comes from the boat's row (level_required, size_desc, player_capacity, crew_capacity, facility_amount), with "Comes with a pre-built basic cargo hold." after the skiff and sloop, but not the raft:
  - "Sailing level: 1<br>Size: Tiny (1x3)<br>Player capacity: 2<br>Crew capacity: 0<br>Facility slots: 1"
  - "Sailing level: 15<br>Size: Small (2x5)<br>Player capacity: 5<br>Crew capacity: 2<br>Facility slots: 7<br><br>Comes with a pre-built basic cargo hold."
  - "Sailing level: 50<br>Size: Medium (3x10)<br>Player capacity: 10<br>Crew capacity: 5<br>Facility slots: 13<br><br>Comes with a pre-built basic cargo hold."
- **Buying** (button_1; the client sends the buy trigger [8548, entry, 1] as well): on the same tick, the coins leave the inventory, the next free slot's varbits are sent (owned 1, a random two-word name, bottle_previous_port 255, stored hp and max hp 20 for a raft), and synth sound 2114 plays. Both modals then close, and the objectbox (193) shows the deed with "Your brand new boat has been delivered to Port Sarim." Continue closes it.
- Live asked for the bank PIN first (keypad titled "Boat Emporium"); tsps has no bank PINs.
- **Not captured:** the refusals. tsps says "You need a Sailing level of 15 to buy a skiff." and "You don't have a free boat slot." Slots by Sailing level come from the Wiki (1 at level 1, then 15, 50, 78 and 91).

## Ports and docking

From a capture of docking at Port Sarim's buoy and disembarking at its gangplank. The ports are the cache's, in `server/plugins/skills/sailing/data/sailing-ports.json`.

**Ports** are db table 194: port id (column 0), name (1), the name in a sentence ("the Pandemonium", 2), the Sailing level to dock there (4), and a requirement for some (5, not used yet). There are 62 rows in revision 243. Ids 32 and up are islands ("mooring points"), whose gangplanks are scenery rather than jetty planks.

**Every port has a docking buoy and a gangplank**, placed by the cache map:
- the buoy is loc **59769 + port id**, "Buoy" with op "Dock";
- the gangplank is loc **59835 + port id**, a multiloc on varbit 19104 (Board / Disembark; ports also have Board-previous and Board-friend).
- The Graveyard (61, revision 243) is outside both runs: its buoy is loc 63924 (`sailing_docking_buoy_the_graveyard`) and its mooring point 63925 (`sailing_mooring_the_graveyard`).

Red Rock and Last Light have neither, so they're left out.

**The landing** is the one walkable tile beside the gangplank, on the jetty. Both captured ports land one tile west of their plank: Port Sarim (3050, 3193) and the Pandemonium (3069, 2987). Every other port has exactly one walkable neighbour, which matches the plank's rotation (3 west, 0 north, 1 east, 2 south) except at Entrana. Islands, where every neighbour is walkable, use the rotation, except the 18 mooring points with a captured disembark (rsprox, rev 235-238): live puts the player 1-4 tiles inland there (the Tear of the Soul (2321, 2774), Anglers' Retreat (2469, 2719), Brittle Isle (1955, 4058) and so on; only Last Light lands beside its plank). No recording covers the others. Drumstick Isle and Ynysdail, where the rotation's tile is the sea and a rock, use the nearest land to the mooring point that isn't shut in: (2149, 3531) and (2223, 3467). The second is also where Ynysdail's small key is dug up, by the clue "dig where you dock". The Graveyard uses the start of the Wiki's path. The rest keep the rotation's tile.

**The mooring** is where a boat is placed when it isn't where it was left: a new one, or one a shipwright recovered or a tablet summoned. Live has its own spot and facing for each dock, always the middle of a tile facing north, south, east or west. The skiff's and the sloop's are mostly the same and the raft's a tile nearer the plank. The table is server side (the cache's dock table has no positions), so ours is `sailing-ports.json`, from three sources:
- **Recorded**, 18 docks: Port Sarim, the Pandemonium, Catherby, Port Piscarilius, the Summer Shore, the Ruins of Unkah, Port Roberts, Rellekka, Port Tyras, Deepfin Point, Prifddinas, Lunar Isle, Rainbow's End, Laguna Aurorae, Musa Point, Land's End, the Void Knights' Outpost and Port Khazard. The recordings and ticks are in `server/tests/sailing-moorings.test.cjs`. Most show a boat boarded after a recovery, a summoning or a login. The sloops at Unkah, Port Tyras and Rellekka were put there by Teleport to Boat, which at Lunar Isle uses another spot (2160, 3881, facing south) than a summoning. Prifddinas has only other players' boats, all on one spot in three recordings. A size that isn't recorded at one of these docks uses a recorded size's spot there (ours), except the raft and skiff at the Void Knights' Outpost and the raft and sloop at Port Khazard, which keep the rule's below.
- **The rule used before the recordings**, where the whole hull floats: out from the plank on the sea side, 4 tiles for a raft and 5 for a skiff or sloop, side-on (angle 1024 for an east-west plank, 512 for a north-south one). Ours.
- **The nearest spot that floats**, where that rule put any of the hull on land or a quay (25 docks): the closest tile to the plank or mooring point with water under the whole hull, a way to the buoy and at least 8 tiles of open water ahead. Ours.

**Dock** (op 1 on a port's buoy, from the boat):
- the boat's per-boat `port` varbit becomes the port's id;
- `sailing_boarded_boat_last_dock` (19145) and `sailing_boarded_boat_last_standard_dock` (19146) become the port's id; at a mooring point, 19145 and `sailing_boarded_boat_last_mooring_point` (19147) do instead (rsprox 944, 936, 3837, 960, 1029), and all three are sent at login;
- "You dock the boat at Port Sarim. You will return here if you have to abandon your boat for any reason.", and sound 1794.

The player stays aboard and the boat stays where it is. At sea, the `port` varbit keeps the port the boat last docked at (it was 1, the Pandemonium, until the Dock).

**Disembark** at a port's gangplank, from the boat, here about 9 tiles away:
1. fade out;
2. next tick: "You disembark at Port Sarim." (spam filter), the boarded and sidepanel varbits cleared, the player moved to the landing, and sound 10754;
3. the tick after: fade in, and the tick after that the fade closes. Once (948 t16317) it waited for the castaway's last line, which here is gone before the player is ashore.

The boat stays where it was docked.

**Red Rock's quest** is asked before its level. With The Red Reef not started and Sailing level 1 (the port needs 52), Dock and Disembark say "You need to progress through The Red Reef quest to dock here." and "... to disembark here." in a message box on the click's tick or the next, Disembark after lowering the sails (rsprox 2010069 t1452 and t1384). A quest adds such a rule with "sailing:can-land" and `requirement` (`Gangplank.Sailing.js`). Don't take the order for every port's: the Sailing beta gave both reasons in one box at The Summer Shore, the level first ("You need a Sailing level of 45 to safely dock here.You need to progress through the Troubled Tortugans quest to safely dock here.", rsprox 381 t10618-10619).

## Boarding somebody else's boat

From rsprox captures 697 and 698 (the Sailing beta, where Board asked "What kind of boat would you like to board?" with "Board my own boat." and "Board somebody else's boat."; the release cache has Board-friend as the gangplank's third op instead, and script 8624 adds "Board friend's boat" to the boat list at 934:8 in Board mode once script 9022 passes).

- The choice is answered with `runclientscript` 109 "Enter name:"; the client replies `resume_p_namedialog`.
- Refusals, on the reply's tick or the next:
  - "That player is offline, or has privacy mode enabled." as a game message (type 4), no box;
  - "The player is not on their own boat, so you cannot join them.", "There's no space for you on that boat." and "That player does not have a boat for you to board right now." as a message box (229), each also a game message (type 115).
- Success: the fade (174 on 164:1, minimap state 2) on the reply's tick, and the boat's varps, camera target and world entity on the next. No game message.
- 698 opens with "You find yourself back on shore." (type 0) at login, after a session on another player's boat.
- 698 ends with the guest hopping worlds, which is what sends a player to Limbo (Wiki).

## Recovery (every shipwright)

Recover-boat, or Talk-to and "I'd like to recover a boat.", at any of the 16 dock shipwrights (rsprox
captures of seven of them, revisions 235-238: 907, 948, 966, 982, 989, 1007, 1016, 1039, 1241,
3455, 3457, 3792, 3980, 4240; Wiki: Shipwright, Port wizard, Transcript:Shipwright Sornik,
Transcript:Junior Jim).

- **Bank PIN:** with a PIN not yet entered this session, the keypad opens first, titled "Boat Recovery".
- **The fee** (Wiki, Shipwright): the type's base fee (raft 250, skiff 3,750, sloop 50,000; a
  quarter of its price) plus 5% of it per hull tier above wooden, plus half of it again for a
  capsized boat, rounded down. Captured: raft wooden 250, raft ironwood 312, skiff oak 3,937,
  skiff teak 4,125, skiff camphor 4,500, skiff rosewood 4,875, sloop camphor 60,000, and a
  capsized wooden skiff 5,625. The coins carried go first, with no
  message, and the bank pays the rest, on the tick the wizard appears: "Payment has been taken from
  your bank." (976043), or "Some of the payment has been taken from your bank." when some were
  carried (976455, 976487: 7,000 of 55,000). With enough carried the bank isn't touched (975843).
- **A tick after the choice**, one of:
  - a boat with anything in its hold: the shipwright warns that it will be lost, then a menu
    "Recover your boat for N coins? Some cargo will be lost." with "Yes, recover it without
    cargo." and "No, I'd like to keep my cargo." (the No branch's lines are the transcript's);
  - else, while `boat_retrieve_cost_warning_dismissed` (18139) is 0: "Recover your boat for N
    coins?" with "Yes, pay N coins.", "Yes, pay N coins and don't ask again." (sets 18139, sent
    at login from then on) and "No, don't pay.";
  - else the wizard comes at once. N has thousands separators ("4,125").
- **A Port Wizard does the work.** Perrie, Peter or Petra (15378-15380; Paulie, 15381, never
  appears) spawns next to the player a tick after the answer, on the tick the coins go. From
  that tick S: teleport-in animation 715, spot animation 1299, sound 201 at S; one of "Another
  recovery? This won't take long...", "Need a recovery? One moment please..." or "Recovery is
  it? Right, give me a moment..." overhead at S+2; cast animation 725, spot animation 3546
  (delay 10), sound 10900 (delay 35) at S+3; the shipwright's line at S+5; teleport-out
  animation 714, spot animation 111, sound 200 (delay 18) at S+6; gone at S+9.
- **The shipwright's line:** "All done! The boat is now docked here at <port>." and "Thanks!"
  for a boat from another port. A lost one adds "However, I'm afraid that because it was lost
  at sea (it had capsized), the port wizard won't have been able to recover any fish, salvage,
  crates or bounty parts from your cargo hold.", and the player says "Ah, I see. Thanks
  anyway." Junior Jim says "..., but there's bad news, mate. Because the boat was lost at sea
  (had capsized), ...".
- **The port varbit** (`sailing_boat_N_port`): 253 lost at sea, 254 capsized, then the dock's id.
- Some rev 235 recordings have older wording: "the port wizard wasn't able to recover anything
  from the cargo hold.", "If the port wizard recovers the boat, the cargo will be lost." and
  "Any cargo will be lost." in the menu. Revisions 237-238 and the Wiki have the wording above.
- Junior Jim is 14972 (multinpc 14975). He moves around (3058-3059, 2978-2980).

## Customisation (shipyard)

**Getting there:**
- Junior Jim's Customise-boat opens the boat selection (mode 2).
- Choosing a boat moves you to the shipyard, a normal map area in map square (32, 42), after a fade. You arrive at (2084, 2730).
- Your boat is shown at (2091, 2724), with fine offset (64, 0) and angle 1536 (east).
- The shipyard varbits are set: mode 19173 = 1, boat angle 19519 = 1536, fine-x offset 19520 = 1. The sidepanel describes the boat.
- The Shipyard Portal (59722) "Exit" returns you to (3058, 2980) at The Pandemonium. Its own gangplank (59719) boards the boat.

**Boat schematics (59718) "Modify":**
1. Varp 5190 is set to the boat type's row (8110-8112), and varbit 19525 to the boat's slot + 1.
2. Script 2524 `[-1, -3]`, then interface **939** opens as the main modal. Script 8809 initialises it.
3. 939:17 gets slots 0-50 with op 1 and script triggers (`IF_SCRIPT_TRIGGER`, bit 23). The official client needs that event: without it, Build shows its spinner and never sends the trigger (see Build).
4. Each option's preview is the part's **loc**. Script 8825 takes the loc id from the option's db row (script 9075, default 59660), its animation (9077) and its angle (9076), and passes the loc id to opcode 1214 (`cc_setmodel_loc`, model type 8). The client draws that loc's centrepiece model (shape 10) and never treats the id as a model id.
   - The angles come from table 188: the part's angles row (column 4 of its hull/keel/… row) holds `[boat size, offsetX, offsetY, xan, yan, zan, zoom]` tuples, and 9076 picks the one for the boat type's size (table 166 column 0). The skiff's hull is (-10, 0, 130, 1950, 0, 5000).
   - 9076 reads those tuples one value at a time: a packed db field's low 4 bits select one tuple element (1-based; 0 is the whole tuple).

**Build:** script 8834 shows the loading spinner (939:23, script 7137), then calls `if_triggeroplocal` on 939:17 with the option row as one int argument.
- Only script 8811 (939's init and refresh) hides the spinner again, so the server closes or refreshes 939 after every Build.
- The official client (RuneLite) sends the trigger (`IF_SCRIPT_TRIGGER`) only if the option has the script-trigger event. With op 1 alone, the spinner stayed up and nothing reached the server. The tsps browser client sends the trigger without checking the event.
- The live packet carried `A6 81 01 00`: a zigzag varint of row **8275**, the skiff's camphor hull.
- The server:
  1. takes the materials from the inventory;
  2. sets the part, with no refund of the old one;
  3. closes 939, clears varp 5190 and varbit 19525, and opens the message box (229) "With the help of some workers, you swap out the hull of your boat." with **no** "Click here to continue", then fades out;
  4. next tick, rebuilds the boat from its new template column and plays sounds 2104 and 2103 (delay 15);
  5. 4 ticks after the build, fades back in, gives the Construction XP and reopens the message box, now with "Click here to continue". The fade overlay closes with that box, and not before the second tick.
- The message names the part: "the hull of", "the keel of" and "the trim of your boat", but "the helm on", "the mast and sails on", "the flag on" and "the brazier on your boat" (rsprox 908, 934, 937, 3461).
- A new hull or keel leaves the boat undamaged, also a keel that adds no hitpoints; new sails don't (rsprox.com, normal worlds: 7fcb1387b9424ebf9195eef3778122fa, rev 242, t6066, 70 of 80 to 95 of 95; e648697243264f219a2878e7c2640553, rev 242, t17764, 85 to 95 of 95; c397a48a0a214ac1be3a218ffbbd5bb1, rev 243, t541, still 90 of 110). The Wiki dates it to 3 December 2025; the rev 235 recordings above are older and keep the damage (934: 104 of 135 to 149 of 180). The new maximum shows a tick after the build and the hitpoints a tick later (243/920886 t9436-t9438 and seven more builds, rev 241 to 243; rev 235 sent both together). Ours: a lower tier heals too.
- An unpainted trim follows the hull: the hull swap moves the per-boat trim varbit with it. Lower tiers can be built too (downgrades).
- Every build gives XP, upgrade or downgrade: the stat packets after the 4-tick fade carry exactly the Wiki's value (sloop hull tier 4 1,380, keel 1,211, sails 139, helm 960; rsprox 937).

**Cosmetic parts** (one option each, no tiers), rsprox 908, 937, 3461:
- **Trims** (table 166 column 30, table 186): seven "No trim" rows (one per hull tier) and then the paints. The trim varbit (`sailing_boat_N_trim`, block +26; sidepanel 19172) is the option's position in that list: shark 7 and salvor's 10, as captured. A paint is used up (1 on a skiff, 2 on a sloop) and gives 10 or 20 Construction XP (Wiki: Trims). The raft has no trims. Choosing "No trim" takes the paint off (ours: no XP).
- **Flags** (column 29, table 184): oak logs ×4 and a rope are used, the fabric roll is needed and kept (Wiki: Flags). 34 XP. `sailing_boat_N_flag` (block +13; sidepanel 19169) is the row's column 13 (1-3); swamp cruiser's set 0 → 2.
- **Eternal brazier** (column 31, table 185): Sailing 78, Construction 72, 1,373 XP (capture and Wiki). Sets `sailing_boat_N_brazier` (block +14; sidepanel 19170) to 1 and `sailing_sidepanel_boat_icyseas_resistant` (19255), from its stats row's column 32.
- Each row's loc column is `[coord, id, rotation, shape]`; the coord is a tile of the type's base template, so its deck tile is the coord less the template's corner.
- **Sail patterns** (column 27, table 230; newer than the captures, so from the rev 243 cache and the Wiki's Sail patterns page): ten rows a boat type, in the order Plain, Black, Yellow, Purple, Green, Blue, Pink, Red, Fremennik, Ghostly. `sailing_boat_N_sail_pattern` (13313-13317, one per slot, outside the boat's block) is the option's position in that list, which script 9498 reads and 9067 looks up; there is no sidepanel varbit for it. Sailing 41 and Construction 27, for 10 dye, one Fremennik sail fabric (35029) or one ghostly sail fabric (35031), all used up; Plain needs level 1 and nothing. 10 Construction XP, or 1 for Plain (Wiki). The row's loc takes the plain cloth's place on the deck whatever the sails are made of, and has the same name, options and animations. Ours, for want of a recording: the build's message ("the sail pattern on your boat", after the tab's name), and that a pattern stays through a swap of the mast and sails.

### The cache's sailing tables

Everything a part is lives in db tables. tsps reads them at runtime (`CacheDefinitions.getDbRow` / `getDbTableRows`).

| Table | What | Columns used |
| --- | --- | --- |
| 166 | Boat types (rows 8110-8112, also the sidepanel boat type) | 18 recovery fee (raft 250, skiff 3,750, sloop 50,000); option lists by tier: 24 keels, 25 hulls, 26 sails, 28 helms; 27 sail patterns, 29 flags, 30 trims, 31 eternal brazier; 32 facility hotspots (rev 241; 27 was added then) |
| 178 | Hulls (raft "bases" 8264-8270, skiff 8271-8277, sloop 8278-8284) | 0 name, 7 Sailing, 8 Construction, 12 materials (item, count pairs), 13 stats row |
| 177 | Keels | 3 loc [coord, id, rotation, shape], 6 Sailing, 7 Construction, 11 materials, 12 stats row |
| 179 | Masts and sails | 15 loc [id, coord, rotation, shape], 6 Sailing, 7 Construction, 11 materials, 16 stats row |
| 181 | Helms | 6 loc [coord, id, rotation, shape], 9 Sailing, 10 Construction, 14 materials, 15 stats row |
| 164 | Part stats | 0 HP, 10 armour, 21 storm resistance, 22 rapids resistance, 24 base speed, 25 speed cap, 26 extra acceleration, 27 boost duration, 29 fetid water immunity (the inoculation station's row 8260), 30 crystal-flecked immunity, 31 tangled kelp immunity (adamant helms and better), 32 icy seas immunity (the eternal brazier) |
| 230 | Sail patterns | 0 name, 6 Sailing, 7 Construction, 11 materials, 12 loc [id, coord, rotation, shape, seq] |
| 184 | Flags | 0 name, 5 loc, 6 Sailing, 7 Construction, 11 materials, 13 flag number |
| 185 | Eternal brazier (one per size) | 0 name, 6 loc, 7 Sailing, 8 Construction, 12 materials, 13 stats row |
| 186 | Trims (cosmetic painted trims) | 0 name, 2 loc, 5 Sailing, 6 Construction, 10 materials (the paint) |
| 176 | Facilities (97 rows; some per boat size, such as each size's cargo holds and hooks) | 0 name, 6 loc (the first is placed), 8 preview angles row, 12 Sailing, 13 Construction, 17 materials, 22 category |
| 175 | What a facility hotspot allows | 2 facility rows, in order |
| 188 | Customisation preview angles | 0 `[boat size, offsetX, offsetY, xan, yan, zan, zoom]` tuples |
| 187 | Boat name words (rows 8545-8547) | |

**How a boat's stats come together:**
- HP = hull + keel.
- Armour = the keel's.
- Speed and speed cap = the hull's.
- Boost duration and storm resistance = the sails'. Acceleration = 64 + the sails' extra.
- Rapids resistance and tangled kelp immunity = the helm's.
- Crystal-flecked immunity = the keel's, icy seas immunity = the eternal brazier's, and fetid water immunity = a built inoculation station's.

These reproduce every captured boat.

**Construction XP isn't in the tables.** It comes from the wiki (sailing-parts.json: parts by tier, the cosmetic parts, facilities by name), and the camphor skiff hull's 881 matches the capture.

## Facilities (shipyard)

From a capture of building and removing a range on a sloop in the shipyard.

**Hotspots** are table 166 column 31, one `[coord, a, b, hotspot row]` tuple each:
- The hotspot id is the tuple's index. The raft has 1 hotspot, the skiff 7 and the sloop 13; the sloop's 11 and 12 are its cannon spots.
- The coord is a template tile on the base-tier template. Its deck tile is the coord minus the boat's base template chunk × 8, the same frame as the other deck locs. Sloop hotspot 2 is deck (4, 9), level 1.
- The hotspot row (table 175) lists the facility rows it allows.
- `a` looks like the side: 1 west, 3 east, 0 on the centre line.
- Facing depends on the facility too. On the centre line everything faces 0 (cargo holds, the inoculation station). A salvaging hook on a west hotspot faces 1, out over the side. The range on east hotspot 2 ended at 1, facing in: OSRS sent it at 3 (`a`) and then twice at 1. So facilities that work over the side face `a` and the rest face `a` + 2. Placeholders face 1 on both sides.
- The facilities that work over the side are taken to be those with column 23 set (cannons, salvaging hooks, trawling nets, chum stations, wind and gale catchers). That's inferred from the hook and the range.
- `b` is unknown.

**What a hotspot holds** is one varbit value: the facility's **1-based position in the hotspot's list**, or 0 for empty. That fits every login value (raft cargo hold 15; skiff mithril hook 4, inoculation station 1, cargo hold 1; sloop salvaging station 6, adamant hooks 5, cargo hold 1) and the built range (1).
- Per boat: hotspots 0-10 at block offset +15 + n; hotspots 11 and 12 at 20207 + 4 × slot and the id after (cache script 8805).
- On the sidepanel: 19156 + n for 0-10, and 20185 and 20186 for 11 and 12 (script 8729).
- Building or removing sets `facilities_unaltered` (block +4) to 0, and it stays 0.

**Schematics:** some facilities and the top-tier parts show as "Unknown" in the customisation interface until their schematic is found (cache script 9078; varbit 1 or more = found). Salvaging stations 19544, gale catcher 19545, eternal braziers 19546, dragon hooks 19547, rosewood cargo holds 19548, dragon cannon 19549, top-tier hulls 19550, sails 19551, helms 19552, keels 19553, ballistic attractor 20227. Tsps sends them all as found at login, since finding schematics doesn't exist yet.

**Empty hotspots** show a "Facility hotspot" loc with op 1 **Build**, but only in the shipyard; at sea an empty hotspot shows nothing. Solid facilities (clip type ≠ 0, such as the range, cargo holds, inoculation station and cannons) block their deck tile; hooks and placeholders don't. The placeholder ids are: raft 59661 (inferred, not captured), skiff 59664 + n, sloop 59671 + n for 0-10, plus 60720 and 60721. Built facilities have op 5 **Modify**.

**Boarding in the shipyard:** the boat's own gangplank (59719, a multiloc on varbit 19104: 59721 Board, 59720 Disembark) teleports you straight onto the deck, level 1, at the boarding tile. There's no fade and no message; the boarded varbits and the sidepanel are set as at a dock. Disembark puts you back at (2086, 2724).

**Build on a hotspot:**
1. Sets varbit 19524 (`sailing_boat_customisation_hotspot_id`) to the hotspot, varp 5190 to the boat type row, varbit 19523 (`sailing_boat_customisation_type`) to **1**, and varbit 19525 to the boat slot + 1.
2. Opens interface 939 the same way as for parts: script 2524, the modal, 8809, the option events, 8809. The events cover 0-8 on a cannon spot and 0-12 on the range's hotspot.
3. Closing it resets 19523, 19524, 19525 and 5190.

**Building a facility:** the Build trigger carries the facility row (8512 for the range). The server:
1. resets the customisation varbits and closes 939;
2. plays animation 3676 (`human_poh_build`) and sound 938;
3. takes the materials (the range: 4 steel bars, 2 charcoal, 1 tinderbox);
4. gives the facility's Construction XP (Wiki: Facilities; the rune salvaging hook's 1,233, the crystal extractor's 3,066 and the greater teleport focus's 3,582 match rsprox 937);
5. sets the hotspot varbits and `facilities_unaltered` 0;
6. replaces the placeholder with the facility's loc (range 59682) on the deck.

Without a saw and a hammer, the same tick resets the customisation varbits, closes 939 and opens `objectbox_double` with the saw (8794) and hammer (2347): "You need a saw and a hammer in order to build a<br>facility." (rsprox 960). The yard's Crate of saws (59733) and Crate of hammers (59732) Take-from gives one a tick after reaching it, with sound 2582 and an item box "You take a saw from the crate." (rsprox 960, 3448, 3651). A player who carries one gets only the box "The crate is full of saws, but you leave them as you already have one." ([Wiki](https://oldschool.runescape.wiki/w/Transcript:Crate_of_saws)).

There's no message.

**Modify** (op 5) opens the chat menu (219, script 58) "How would you like to modify this facility?" with "Completely remove it.", "Replace it." and "Do nothing.". "Completely remove it." asks "Really remove it?" with "Yes." and "No.". On Yes:
- animation 3685 (`human_throw_away`) and sound 10753;
- the hotspot varbits go back to 0 and the placeholder returns;
- nothing is refunded.

## Shipwreck salvaging

From captures of salvaging a small shipwreck with a sloop's adamant hook, deploying away from any wreck, and sorting at the sloop's salvaging station. The rest is the OSRS Wiki's (Shipwreck salvaging, each shipwreck's and each salvage's page), in `server/plugins/skills/sailing/data/sailing-salvage.json`.

**Wrecks** are loc pairs: an active form with "Inspect" (60464 small, 60466 fisherman's, 60468 barracuda, 60470 large, 60472 pirate, 60474 mercenary, 60476 Fremennik, 60478 merchant) and a sunken form with no ops (the next id).
- The cache map places every wreck sunken: 16 small spots (two groups of 8), and the other types in groups of 6 (barracuda's 43 are strung out unevenly). The small group south-east of the Pandemonium is at about (3085-3132, 2928-2989).
- The server raises some of each group, sinks a wreck when its time is up, and raises another of the group (Wiki: "When one shipwreck sinks, another in the area immediately rises").
- Sinking and rising animate (rsprox captures 235/3792, small and barracuda): on the tick a wreck sinks it becomes the sunken loc and plays its type's `*_shipwreck_full_to_depleted`; the next tick another of the group becomes the active loc with `*_depleted_to_full`; two ticks after each transition the loc gets its idle (`*_depleted_idle`, `*_full_idle`). Each type's four sequences are consecutive in the cache (small 13600-13603, fisherman 13604, barracuda 13608, pirate 13612, mercenary 13616, merchant 13620, Fremennik 13624, large 13628: full idle, depleted idle, full to depleted, depleted to full). Ours: a group with no other sunken wreck raises the one that sank.
- Salvaging starts a wreck's despawn timer: small 2:30, fisherman's, barracuda, large and pirate 3:00, mercenary 3:15, Fremennik 3:45, merchant 4:00. When it sinks: "You salvage all you can from the shipwreck before it is reclaimed by the sea."

**Inspect** (op 1 on an active wreck), a message box (rsprox captures, rev 235: 3457, 3461, 3467, 936, 938, 948, 1007, 4290): "It's a Barracuda shipwreck. You might be able to salvage something from the wreckage using a salvaging hook." Below the wreck's level it adds " However, you'll first need a Sailing level of 35 to do so." The names as captured: small, fisherman's, Barracuda, large, pirate, merchant; mercenary and Fremennik have no capture (ours: "mercenary", "Fremennik"). One rev 235 capture (3414) shows "It might be possible to salvage something from the wreckage, but you're not really sure how to do so yet." for a player who can't salvage yet; what decides it isn't known, so the server doesn't send it.

**Deploy** (op 1 on a salvaging hook):
- No wreck in range: "There are no shipwrecks within range of the salvaging hook." Nothing else.
- Only sunken wrecks in range: a message box, "This shipwreck has already been plundered. Perhaps there's another one nearby?" (rsprox captures 235/3792, 235/3834).
- Below the wreck's level: "You need a Sailing level of at least N to salvage this shipwreck." Ours: no capture or Wiki text.
- Otherwise: "You cast out your salvaging hook towards the shipwreck...", player animation 13576, and the hook loc plays 13573.
- 3 ticks later varbit `sailing_sidepanel_player_at_facility_n` (19193 + hotspot; 19200 for hotspot 7) goes to 1, and from then on every tick the player replays 13577 and the hook 13574.
- The first salvage came 10 ticks after the cast: "You reel in some salvage." (spam filter), the salvage in the inventory, and the wreck's XP (small 10).
- Players roll every 4 ticks (Wiki), against each wreck's success chart: per hook tier a `low`/`high` out of 256, interpolated by Sailing level (the standard skilling formula; small with a bronze hook is 50-100, with a dragon hook 67-135).

**Sort-salvage** (salvaging station: the boat facility 59699-59701, or a port's 60462/60463):
- "You begin sorting through your salvage...", animation 13599, sound 10864.
- Every 3 ticks one salvage is sorted: "You sort through the small salvage and find: 1 x Bones.", the loot in its place, sound 10860, and the salvage's XP (small 5.5; 5 and 6 alternate in the capture).
- The animation replays with each, with sound 10864 after the first and 10866 after the rest.
- With none left: "You have no more salvage to sort."
- Loot: each salvage's pre-rolls first (1 in n each), then its main table by weight.
- The find line is spam, with the amount written with a thousands separator ("find: 3,504 x Coins."). A find from the salvage's own collection log section (every pre-roll, and Opulent salvage's table Dragon cannonball) is a game message instead: Dragon nails, Mouldy doll, Broken compass, Rusty coin, Smashed mirror, Boat bottle, Sailors' amulet and Dragon cannon barrel every time in rev 235 captures. Opulent salvage's Dragon cannonball is spam in the earliest captures and a game message in later ones, which fits the 10 December 2025 update that put it in the collection log.
- Salvage above the player's level is left; sorting ends with "You do not have a high enough Sailing level to sort through any more salvage." (Wiki, Opulent salvage trivia; no capture). Ours: the same line refuses Sort-salvage when all of it is above the player's level.
- Cannonball amounts follow the Wiki (2-5, 2-7 and so on): rev 235 captures give the amounts from before the 18 March 2026 update that raised them (1-3, 1-5, 1-2, and 1 for the pre-roll Dragon cannonball).

## Shipwrights' workbench

Locs 59723 (`shipwright_workbench`) and 59724 (`shipwright_workbench_small`) beside the shipwrights:
Craft, Craft-hull-parts, Craft-repair-kits. Plugin: `plugins/skills/sailing/ShipwrightsWorkbench.Sailing.js`,
recipes in `plugins/skills/sailing/data/shipwrights-workbench.json`. The cache has no recipe table (only the
part tables' materials name the products), so recipes, levels, XP and ticks are the OSRS Wiki's item pages.

From rsprox captures (rev 235; recordings 3455, 3461, 3467, 3792):

- **Craft:** the player faces the bench on arrival; a tick later the chat menu "What would you like to craft?"
  with "Hull parts." and "Repair kits." (clientscript 58).
- **No hammer and saw:** "You need a hammer and a saw to use this workbench." (mesbox).
- **The menus:** skillmulti (270) with clientscript 2046: mode 36, Wooden ... Rosewood hull parts; mode 2,
  Repair kit, Oak ... Rosewood repair kit. The amount offered is what the materials make; the pick is
  remembered in varp 2673.
- **Each item:** `human_poh_build` (3676) with synth 938, then 3 ticks later the materials go, the product
  comes with the XP and a spam line: "You craft some oak hull parts.", "You craft a set of two camphor repair
  kits."; the next swing a tick after that.
- **Missing materials:** a mesbox naming the recipe, then the menu again after Continue: "You need two camphor
  planks, ten adamantite nails and five swamp paste to craft a set of two camphor repair kits." (also captured
  for mahogany and ironwood: "You need one ironwood plank, ten rune nails and five swamp paste to craft a set
  of three ironwood repair kits.").
- **XP:** the captures predate the 19 November 2025 halving of workbench XP (oak hull parts gave 300; the
  Wiki now says 150), so the Wiki's values are used.

From the Wiki only: large hull parts (5 hull parts, 5 ticks, 2.5 XP); planks from a carried plank sack after
the inventory's; kits that don't fit drop to the floor, but ironwood and rosewood kits need the room when the
planks are the inventory's. Not captured, so the texts are inferred: the large hull parts' place in the menu
(after the hull parts), the hull part and level refusals ("You need five oak planks to craft some oak hull
parts.", "You need a Construction level of 8 to craft some oak hull parts."), and Craft-hull-parts /
Craft-repair-kits opening their menu straight away (added 11 March 2026, after the captures).

## Cargo hold

**The loc** is a multiloc (60245 on the raft), chosen by varbit 19134:
- 0 gives "Basic cargo hold" (60577) with Open / Deposit-all / Modify;
- 1 gives 60581, whose first op is Deposit-held (when carrying cargo).

**What it holds** (OSRS Wiki, Cargo hold):
- **Capacity:** by boat and hold tier, from the cache: the hold's facility row (table 176, column 20) names a stats row (table 164) whose column 28 is its slots. A basic hold has 20 slots on the raft, 30 on the skiff and 40 on the sloop; a rosewood hold has 120, 180 and 240. Live's hold shows the same (rsprox, 943:5): raft basic 20; skiff basic, oak and teak 30, 45 and 60; sloop mahogany, camphor, ironwood and rosewood 120, 160, 210 and 240.
- **Slots:** every item takes a slot, except that a stackable item's whole stack takes one.
- **Which items:** only the wiki's "Storable items": sailing capes and tools, salvage, courier crates, bounty items, repair kits, cannonballs, ship drinks, fish, fish offcuts and crates, and fishing gear. Noted items aren't accepted.
- **Recovery losses:** courier crates, bounty items, salvage, fish and full fish crates are lost when a shipwright recovers the boat.

**Opening it:**
1. Op 1 "Open". You walk next to the hold and face it.
2. Varp 5204 (`sailing_boat_cargohold_inv`) is set to the boat's inventory: 963 for slot 1, up to 967 for slot 5. That inventory is sent in full.
3. Sound 10907, then script 917 `[-1, -1]`.
4. Interface 943 opens as the main modal and 944 as the side modal.
5. Events:
   - 943:10 slots 0-239, ops 1-6 and 10;
   - 944:1 slots 0-27, ops 1-6 and 10, plus drag;
   - 943:18 slots 0-4, op 1.
6. Text and title: 943:5 shows the capacity ("20"), and script 227 sets the title to "Cargo Hold: <boat name>".
7. The `busy` varbit (12393) is 1 while it's open.

**Closing:** varp 5205 and `busy` go back to 0, and 944 then 943 close.

**Items:**
- **Withdraw** is an op on 943:10 at the hold slot. **Deposit** is an op on 944:1 at the inventory slot, and the item goes to the hold's first free slot.
- **Quantity:** the 1 / 5 / 10 / X / All buttons (943:20-24) set `depositbox_mode` (varbit 4430) to 0, 1, 4, 3 and 2.
  - **Op 1 is the selected quantity.** Ops 2-6 are 1, 5, 10, X and All, with the selected one moved to op 1 (cache scripts 8873 and 8896). Op 10 is Examine.
  - **X** runs script 108 "Enter amount:" and reads the typed count.
  - Asking for more than there is moves what's there. Withdrawing 5 unstackable items takes them from several slots.
- **Whitelist:** varp 5205 is a bitmask of the inventory slots that can be deposited. It's rebuilt after every inventory change while the hold is open.
- **Repair kits:** the sidepanel's repair kit count (varbit 19210) is 5 uses per repair kit in the hold, and follows every change.
- **Refused:** "The cargo hold cannot store that item." (game message).
- **Deposit buttons** (943:13 Cargo, 14 Salvage, 15 Inventory):
  - Deposit Inventory moves everything storable, with sound 10905.
  - With nothing to move: "You have no cargo to deposit." / "You have no salvage to deposit." / "You have nothing suitable to deposit." (Inventory), with sound 2277.
- **Item stacking:** the toggle (943:3, op 1) is a button: the server flips `cargo_hold_draw_stacked` (varbit 19592) a tick later. It only changes how the client draws the hold.
- **Warning:** "Dismiss" (944:8) sets varbit 19123 and hides the warning on the side panel.

**The tools compartment:** shared by all your boats, and taking no space. Taking a tool is op 1 on 943:18, with sound 2582.

| Slot | Tool | Item(s) | Message |
| --- | --- | --- | --- |
| 0 | Captain's log | 31986 | You collect your captain's log from the tools compartment. |
| 1 | Spyglass | 31803 | You collect a spyglass from the tools compartment. |
| 2 | Current duck | 31805 | You collect your current duck from the tools compartment. |
| 3 | Crowbar | 31807 | You collect a crowbar from the tools compartment. |
| 4 | Diving gear | 7534 + 7535 | You collect some diving gear from the tools compartment. |

Depositing a tool, by Deposit Inventory or singly, puts it back in the compartment, with no message or sound. Each part of diving gear is deposited on its own click (the other part stays in the pack).

Refusals, each with sound 2277:
- No room: "You need one free slot to take a spyglass from the tools compartment." (one recording).
- The crowbar while carrying one: "You already have a crowbar in your inventory." (one recording).
- A current duck still out at sea: "You have a current duck out at sea. Either find it or wait # seconds to collect another."


**Tool unlocks:** script 9138 shows a tool only once its quest progress is reached. The captain's log always shows.

| Tools row | Shown when |
| --- | --- |
| 8010 | varbit 18314 ≥ 50 (The Pandemonium, which also switches the log between 31985 and 31986 at 46) |
| 8011 | 18314 ≥ 50 and 18282 ≥ 40 |
| 8012 | 18314 ≥ 50 and 18317 ≥ 20 |
| 8013 | 18314 ≥ 50 and 1895 ≥ 40 |

## Messages

| Where | Type | Text |
| --- | --- | --- |
| Boarding | spam | You board your boat. |
| Recovery | npc say (Port Wizard) | Another recovery? This won't take long... / Need a recovery? One moment please... / Recovery is it? Right, give me a moment... |
| Recovery | dialogue (Junior Jim) | All done! The boat is now docked here at the Pandemonium. |
| Hull upgrade | message box | With the help of some workers, you swap out the hull of your boat. |
| Cargo hold | game | The cargo hold cannot store that item. |
| Cargo hold | game | You have no cargo to deposit. / You have no salvage to deposit. / You have nothing suitable to deposit. |
| Tools compartment | game | You collect your captain's log / a spyglass / your current duck / a crowbar / some diving gear from the tools compartment. |
| Tools compartment | game | You need one free slot to take a spyglass from the tools compartment. / You already have a crowbar in your inventory. |

## Where tsps differs

- **Deck level:** people aboard stand on level 0 of the deck scene, not level 1. The tsps client already raises actors on a world entity by the deck height, so level 1 would lift them twice. Matching OSRS needs a client rendering change.
- **The HP-bar NPC** isn't placed: that needs NPC sync inside a boat's world view.
- **The boat's name varbits** (19149, 19150) aren't sent: their encoding is unknown.
- **The linen sail** isn't placed, because its live id is a fairy ring in revision 237. Neither are the skiff's and sloop's canvas sails, for the same reason.
- **New boats are base tier, with only a basic cargo hold** (OSRS Wiki, Sloop: "A newly purchased Sloop with no facilities"; the basic hold comes with every boat).
  - The hold's hotspot and value come from the captures. The raft uses hotspot 0 with value 15. The skiff's is hotspot 6 with value 1: the shipyard shows hotspots 0-3 as empty placeholders, then the hook (4), the inoculation station (5) and the hold (6). The sloop's is hotspot 10 (its last) with value 1.
  - The parts are a wooden hull (template column 0), bronze keel, wooden helm, wooden sails and wooden trim.
  - The part loc ids run in tier order in the cache:
    - keels: 59516-59522 (skiff), 59523-59529 (sloop);
    - sails: 59530 (raft), 59537 (skiff), 59544 (sloop);
    - helms, three ids each: 59554 (raft), 59576 (skiff), 59598 (sloop);
    - trims: 59624 (skiff), 59642 (sloop).
- **Base-tier stats** come from the wiki's component tables:
  - HP is hull + keel: skiff 30 + 50 = 80, sloop 40 + 70 = 110. This checks out against the captures: teak skiff 60 + steel 60 = 120, camphor skiff 180, camphor sloop 160 + adamant 100 = 260.
  - Armour is 100 (bronze keel).
  - Speed 192, speed cap 320, boost 20 and acceleration 64 (0.5).
  - No resistances.
  - Wooden per-style defence isn't known, so it isn't sent.
- **Skiff and sloop:**
  - Only their sails' "down" animation (and the skiff helm's inactive one) is known, so other sail and helm animations are skipped.
  - Their helms sit on the hull's edge, so Navigate is used from beside them rather than on their tile.
- **Client:**
  - A world view's collision isn't filled in, so a run step on a deck is drawn as if the deck were open floor. The server checks the real deck.
  - A despawned boat's added deck locs are forgotten, since the next boat reuses its entity index and deck coordinates.
  - A loc animation on a deck rebuilds the boat's scene with it, so it starts a moment late. The same animation sent again while it plays (a salvaging hook's idle, every tick) only extends it.
- **The skiff and sloop spawn tile** (3075, 2987) is one tile east of the raft's. tsps only has the raft so far.
- **Cargo hold:**
  - `busy` isn't set while it's open, because plugins get no close hook to clear it.
  - Varbit 19134 isn't driven, so the loc's first op stays Open (no Deposit-held).
  - Guessed rather than captured:
    - the loc's "Deposit-all" (taken to mean everything storable);
    - a tool you haven't stored (nothing happens);
    - diving gear needing both parts to be stored.
  - The wiki's bounty items aren't listed, since no item name matched.
- **Shipyard:**
  - The shown boat, and the owner while aboard it, are shown only to the owner. Other players in the shipyard see neither.
  - "Shipwright assistance" (paying to build without the Construction level) isn't built yet.
  - Facilities are built, removed and replaced there. At sea the cargo hold, salvaging hooks and station, wind and gale catchers, cannons, trawling nets, chum stations, range, anchor and crystal extractor work, the fathom stone and pearl locate shoals (docs/deep-sea-trawling.md), and the inoculation station and eternal brazier keep their hazards off (docs/sailing.md); the bosun's workbench is only placed.
  - Guessed rather than captured for facilities:
    - "Replace it." opens the hotspot's options, and building over a facility replaces it without a refund;
    - a hotspot's Build and a facility's Modify do nothing away from the shipyard;
    - which facilities face out over the side (column 23; see Facilities);
    - the raft's placeholder id (59661).
  - Guessed rather than captured:
    - the part names in the swap message ("mast and sails");
    - the level, materials and "already has that" messages;
    - after a refused Build (parts or a facility), the init (8809) runs again so Build's spinner goes, and 939 stays open. No capture has a refused Build;
    - a Build that arrives after 939 has closed builds nothing.
  - Materials come from the inventory only.
- **Ports**, guessed rather than captured:
  - Disembarking at a port's gangplank docks the boat there if it wasn't (the capture docked at the buoy first). It needs the port's level unless the boat is already docked there.
  - The too-low-level message, and that boarding a port's boat needs no level.
  - The mooring at every dock but the 18 recorded ones, and the landing for the mooring points without a captured disembark (see "The landing").
  - Locs on the shore can be used from up to 12 tiles away while aboard (the capture used a gangplank from 9).
  - Islands only differ in not being a "standard dock" (19146). Column 5's requirement isn't checked; it is empty for Red Rock, whose quest the quest itself checks.
  - A mooring point's level is checked against the unboosted level, for a guest disembarking too ([Wiki: Mooring point](https://oldschool.runescape.wiki/w/Mooring_point): not boostable; [Wiki: Tear of the Soul](https://oldschool.runescape.wiki/w/Tear_of_the_Soul): still required on a friend's boat). A port's level still counts a boost and a guest needs none there; neither case is captured.
- **Sailing** is a skill (23). Salvaging and sorting give Sailing XP; nothing else does yet.
- **Salvaging**, guessed rather than captured:
  - the hook's reach: 8 tiles from the hook to the nearest tile of the wreck (about what it is in OSRS, as played);
  - facing out over the hook's side of the boat while working it (the capture faced the hook tile, from beside it);
  - how many wrecks a group keeps raised (two thirds, from the Wiki's "typically 4 of the 6");
  - the first roll 6 ticks after the cast, then every 4;
  - the messages for too low a level, a full inventory and finding nothing, and stopping without a message when you walk, leave the boat or sail out of reach;
  - the hook animations for every boat size (the captured ones are the sloop's).
- **Salvaging, not yet:** the player's own salvage into the cargo hold (crewmates fill it; see docs/sailing.md, crewmates), "Inspect" on a wreck, clue scrolls and soup from sorting, and opulent salvage's rare seed, herb and gem tables (rolled as nothing). Tsps floors XP on every gain, so 5.5 XP a sort counts as 5.
- **Boat selection and recovery:**
  - The bank isn't sent when interface 934 opens.
  - The Port Wizard's line is only shown overhead, not also in the chatbox.
  - Stored HP is always full, because boats don't take damage yet.
  - A boat sunk by a teleport, Escape or death sends "lost at sea" (253); one that went down at 0 hitpoints sends "capsized" (254). A boat at sea with its owner sends port 0.
  - Guessed rather than captured: the bank before the inventory when both hold the fee, and the
    message for not having enough coins ("You need N coins to recover that boat.").
  - Boat bottles don't exist, so the bottled-boat lines aren't used.
  - None of the tool quests exist yet, so only the captain's log shows. The developer command `::sailingtools` sets the unlock varbits for your own client. The server doesn't check unlocks, so a hidden tool can still be deposited.

## Wanted captures

- Taking the helm, setting and trimming sails, steering and stopping.
- Teleporting from sea, Escape, and logging out and back in at sea.
- Disembarking at a port's gangplank without docking at its buoy first.
- Buying a boat: the refusals (Sailing level too low, no free slot, too few coins).
- Shipwrights' workbench: large hull parts, Craft-hull-parts / Craft-repair-kits, and the level and
  missing-planks refusals for hull parts.

## Missing charting tools: cargo hold reclamation

The Wiki's [Sea charting tools](https://oldschool.runescape.wiki/w/Sea_charting#Tools)
can be reclaimed from the hold when lost, without an earlier deposit. The new reclaim
path checks inventory, every bank tab and equipment; both captain's-log versions count
as owned, and diving gear is checked per part. Existing withdrawals of explicitly stored
copies retain their behavior. A full inventory and the existing current-duck-at-sea veto
still refuse without consuming stored state. There is no "Take all":
the Wiki's Sea charting page mentions a right-click "Take all" for these tools, but the
revision 243 client doesn't have one. Script 8877, which draws the tools (943:18), gives
each only option 1, "Take"; no hold object and no other part of the window has it; and live
enables only that option (`if_setevents_v2` com=943:18, 0 to 4, `[OP1]`: rsprox.com
`de12e37fd309499aaeb451714b86cd9c` tick 322, normal world 378, and
`f4cc2ba806c445faa5322ec1ed829fe5` tick 379, normal world 426).

Active revision-242 script 9138 confirms the unlocks: captain's log always; spyglass needs
varbit 18314 >= 50; duck also 18282 >= 40; crowbar also 18317 >= 20; diving gear also
1895 >= 40. These predicates live with the authored tool rows in sailing-cargo.json.
The crowbar threshold deliberately permits its quest's testing step before completion.
No new rendered-client or full quest-route validation is claimed for this correction.
