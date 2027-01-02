# Construction

Player-owned houses: rooms, furniture and what the furniture does. The plugin is
`server/plugins/skills/Construction.plugin.js`, with one unit per part in
`server/plugins/skills/construction/` and its tables in `construction/data/`.

Behaviour follows the [OSRS Wiki](https://oldschool.runescape.wiki/w/Construction) and
[rsprox.net captures](https://rsprox.net/database); ids come from the cache. Where neither
covers something, this page says so.

## Layout

| Unit | What it does |
| --- | --- |
| `House` | Hooks, house entry and exit, building and removing furniture, guests, adverts, house options, chairs |
| `Instance` | `PlayerHouseInstance`: the instanced house (an `Area`), its palette, doors, hotspots and furniture |
| `Data`, `Estate` | Tables from `data/*.json`; house locations and styles |
| `Stairs` | Climbing between floors, building a room through a staircase |
| `Portals`, `Altars`, `Storage`, `Servants`, `EstateAgent` | Portal chamber and nexus, altars and burners, costume storage, servants, Estate agents |
| `JewelleryBox`, `Mounted`, `SuperiorGarden`, `Lectern` | Teleport furniture, the spirit tree's spade rotation, and teleport tablets |
| `Workshop`, `Workbench`, `Kitchen`, `Tea`, `Study`, `CombatRoom` | Tool stores, clockmaker's bench, repair stand, flatpacks, larders, shelves, barrels, kettles and tea, telescope, crystal ball, clock, adventure log, combat dummies |
| `Heraldry` | Family-crest looks on oak/teak/gilded wall decorations and the round, square and kite shields |
| `Bookcase`, `TipJar`, `Scrying`, `CapeHanger`, `Trophies`, `LeagueHall` | Bookcases, tip jars, the scrying pool, the cape hanger, skill hall trophy displays, League hall displays |
| `DropWarning` | The question a guest gets before dropping an item |
| `CombatRings` | Boxing, fencing and combat rings, ranging pedestals, racks, the balance beam |
| `GamesRoom` with `Prizes`, `RangingGames`, `Hangman`, `ElementalBalance`, `AttackStone`, `Jester`, `TreasureHunt` | The games room |
| `Menagerie` | Pet houses, the pet list, roaming pets, the arena, the desert habitat's cactus |
| `Dungeon`, `ThroneRoom` | Guards, traps, doors, treasure, oubliette; the throne room lever, trapdoors and cages, challenge mode |
| `GoblinDecorations` | Christmas goblin kit on curtains, limestone/marble fireplaces, pools and spirit trees (rsprox 260/261; pools/trees by the same pattern) |
| `QuestList`, `Fireplaces`, `Beehive` | Achievement gallery quest list Read, fireplace Light, garden beehive Release-bees |
| `Ornaments` | League reward scrolls on the ornate pool, spirit trees, scrying pool, portal nexus and marble portals; Raging Echoes rugs and curtains are ordinary furniture |
| `GardenPlants`, `Pumpkin`, `Topiary` | Building with water, the pumpkin's candy, clipping the topiary bush |
| `MahoganyHomes` | Contractors, contracts, the clients' homes, the reward shop |
| `Menu`, `Commands` | The generic option menu (script 217); `::hotspots` |
| `Ids` | Ids by the cache's gameval names (`Ids.loc("poh_exit_portal")`); a name the cache lacks stops the plugin loading |

Walls, windows and scenery collide as the cache's template chunks place them (each room turned
with its rotation), with the chunks' blocked tiles; doors and furniture add their own collision.
Before this every wall could be walked through.

Empty slots take each floor's filler chunk: the basement and ground floor templates, and upstairs
the blank chunk, whose tiles all block, one slot past the grid too. Live sends the blank chunk
upstairs whether or not building mode is on (rsprox captures: 1,463 of 1,470 house rebuilds), so
an upstairs doorway into nothing is drawn as a wall outside building mode, and can't be walked through.

The house runs as an `Area`: per-tick work (chairs, servants, burners, the owner's Kick option,
combat dummies, dungeon traps and guards) happens in `PlayerHouseInstance.process` for
occupants only. Its `canAttack` lets players fight only inside a ring, and `canCastOnNpc`
sends spells on the elemental balance to the game.

## Data

Whatever the cache has is read from it when the plugin loads, by gameval name, so a cache update
needs no data refresh:

- Furniture name, level, materials, menu icon and hidden-in-menu from DB table 110 `furniture`;
  room level and cost from 111 `poh_room`; the house viewer's furniture rows per hotspot from
  112 `poh_hotspot`.
- The combat stone's crack forms (`poh_tbt_<stone>_<crush><stab><slash>` NPCs), each mounted
  cape loc and its cape and hood (`poh_mounted_*`), the trophy menu's trophies (enum 5215, their
  furniture rows and the `poh_trophy_<name>_<wood>` locs) and the Mahogany Homes homes (the
  `con_contract_<home>_hotspot<n>` multilocs and the furniture each turns into).

`plugins/skills/construction/data/` keeps only what the cache doesn't: each piece's experience,
built loc ids, build animation, tools and upgrade source (`furniture.json`), room names, template
chunks and hotspots (`rooms.json`), the hotspot locs, trophy experience (Wiki) and each Mahogany
Homes client and the Wiki's planks per piece. `yarn dump:construction` (in `server/`) reports rows
the data names that the cache lost, and cache rows and trophies with no hand data yet.

The units name every loc, NPC, obj, animation, graphic, varp, varbit and interface by its gameval
through `Ids`, and families by their pattern (`poh_nexus_tele_<n>`,
`poh_elemental_balance_<tier>_<colour><n>`, `chair_sit_ready_throne_<n>`, the door spaces
`poh_hotspot_door*`). Sounds, client scripts, enums and struct params have no gamevals and stay
named constants. The data files above still hold loc, obj and animation ids as numbers.

The house save attribute is `Data.HOUSE_ATTRIBUTE`; every unit that writes it imports that.

A furniture row may also say `keepsMaterials` (building doesn't use them up) or `returnsMaterials`
(removing the piece gives them back).

A furniture row may say `savesAs`: an upgrade row (a trophy display's next wood) saves as the
furniture it makes.

Hotspot locs are shared between some rooms (the hall and dungeon stair spaces), so a loc is
resolved to a hotspot through its room (`Data.hotspotIn`). Building on a hotspot furnishes every
placement of it in the room (all tiles of a rug, every window's curtains); Remove takes them all.
A curtain whose window has become a wall, because the room across it is indoors, stays in the
save and is drawn as that curtain's wall decoration (`poh_wall_deco_1`, `poh_wall_deco_2`,
`poh_wall_deco_3` or `poh_wall_deco_league05`). In building mode, Remove on that decoration removes the curtains. Removing
that room brings the window and the curtain back. A doorway
facing an indoor room that has a wall on that edge is drawn as a wall outside building mode, and
stays a door hotspot in building mode. An upstairs doorway with no room across it is that wall
too: the empty plot is the blank chunk. A doorway onto a garden, or onto an empty ground-floor
or basement plot, stays a doorway. A garden's door space facing an indoor wall is not drawn as a
wall: that would sit a second wall in front of the room's solid wall. Outside building mode a
chapel window space is the house style's window, or that style's wall when the room across it is
indoors. That drawn window or wall blocks movement across the edge. Those drawn walls are taken
down before the room templates rebuild collision, so switching to building mode or removing the
chapel leaves the neighbouring room's wall closed. Built chapel glass replaces that loc. Deleting
the window space left a hole in the wall.

Some furniture draws nothing on part of its hotspot. A hall's rug and stair spaces are one hotspot
(the cache's `poh_hotspot` row `stair_hotspot`; the Wiki's Oak staircase and Opulent rug pages
list both under "Rug space, stair space"), so a staircase takes the rug tiles and a hall rug takes
the stair tile. Tool stores, combat rings and oubliette floors do the same. In building mode such
a placement's Build ghost is removed with the rest of the scene's built furniture: the space is
taken, and the server offers no build there (issue #4189).

## Furniture with behaviour

### Chat input

The menu (interface 187, script 217 with numbers shown), the nexus Teleport Menu
(`telenexus_teleport`), the jewellery box (590) and the furniture list (`poh_furniture_creation`)
run `chatdefault_stopinput` as they open, so typing goes to their number keys and not the chat.
Live sends `chatdefault_restoreinput` (2158) with their `if_closesub` whenever they close: after
it when the player closes them or walks away, just before it on a pick, in the same tick (rsprox
captures, rev 224-239: menu in recordings 312 and 2909, the Teleport Menu in 2890, 2900 and 2966,
the jewellery box closed in 2913, 3198 and 3209, and after a pick in 57 of 57 recordings). The
nexus configuration (`telenexus`) doesn't stop input, and live sends nothing when it closes.
`Menu.restoreChatInput` sends it on `interface:closed` (so always after the `if_closesub`; the
client sees both in the same tick), for these menus only: other content opens interface 187 too
and restores input itself.

### Teleports

- **Jewellery boxes:** Teleport Menu opens interface 590 after script 2524 (-1, -1), then its
  init script (1685: tier, name, requirement bits); a pick is `resume_pausebutton` on 590:0 with
  the slot (captures, 2966). The
  teleport lands on the third tick and sets varbit 2308 to slot + 1, which picks the box's
  multiloc and so names its quick-teleport op (last destination). Tiles are the jewellery's own
  (`plugins/items/Teleports.Jewellery.js`). Of the requirement bits (Tears of Guthix, Kourend,
  Miscellania, Dondakan's Rock, Fortis Colosseum), the first four are sent set, as the jewellery
  doesn't gate them here; captures (rev 224-239, 61 of 62 recordings) send 15, and Fortis
  Colosseum's bit is set only with the Colosseum's Hero title (`colosseum:has-rank`; Wiki, Ring
  of dueling). A struck-out row shows the jewellery's own locked message.
- **Mounted amulet of glory, mythical cape:** one op per destination.
- **Mounted Xeric's talisman and digsite pendant** (portal nexus room): Teleport menu and
  Configuration use the generic menu ("Xeric's Talisman teleports" / "... left click", from
  captures). Each left-click setting is a separate loc, swapped in as the furniture's displayed
  loc. Xeric's casts `arceuus_necromancy_anim` with `xeric_teleport_spotanim`; its tiles are the
  middle of the captured landing spots (tsps has no Xeric's talisman item yet).
- **Superior garden spirit tree, fairy ring, spiritual fairy tree:** hand the player to the
  networks (`spirit-trees:open`, `spirit-trees:last-destination`, `fairy-rings:configure`,
  `fairy-rings:zanaris`, `fairy-rings:last-destination`), whose rules apply. The standalone house ring
  forwards the selected Favourites slot through `fairy-rings:favourites`. The way in is the
  spirit trees' "Your house" and the fairy ring code DIQ ([fairy-rings.md](fairy-rings.md)). A spade on a spirit
  tree or a spirit tree & fairy ring, in building mode, asks which way to turn it
  ("Which direction would you like to rotate the tree?": Clockwise / Anti-clockwise / 180 degrees)
  and plays the dig dialogue (rsprox.net [2884](https://rsprox.net/download/2884), rev 230). The
  first time is the long objection; the house save remembers that (`spiritTreeUprooted`, resent as
  `poh_spirit_tree_uprooted` on login and on entering the house), so later turns, including after
  a relog, are the short one. Outside building mode: "You must be in building mode to try rotating the tree." The turn
  is kept off the hotspot's face, so Remove still finds the tree, and the 2×2 footprint (and the
  house landing beside it) stays where it is.
- **Lecterns:** Study opens `teletabs_craft_if` (403) after setting varp 4074 to the lectern's
  tablet enum (4108, 4178, 4179, 5267-5271 by lectern) and varp 2224 (quantity). Tabs set varbit
  10600; confirm makes one tablet every 4 ticks (`poh_create_magic_tablet`, synth 228), each
  taking soft clay and runes (staves and the rune pouch count). Levels, runes and experience per
  tablet are the Wiki's (Magic tablet).
  The three lecterns out in the world use the same menu, each on its own spellbook: Arceuus
  (28802, enum 2628, dark essence blocks), Lunar Isle (40358, enum 3253) and the Ancient Pyramid
  (40357, enum 3256). Varbit 10599 picks the menu's title and border (cs2 3584 and 3588): 0 house,
  1 Ancient, 2 Lunar, 3 Arceuus. Each kind keeps its own last tablet and amount for Create-last.
  The refusals are recorded on normal worlds, rev 231: the Lunar ones in rsprox.net
  [3027](https://rsprox.net/download/3027), the Ancient ones in
  [3017](https://rsprox.net/download/3017).

### Portal nexus

Its interfaces are the live ones (rsprox captures; cache enums 1375 and 1377 and their structs
give each destination's name, runes, Magic level and alternate). The player's slots are varbits
`poh_nexus_tele_<n>` and `poh_nexus_left_click`; the interfaces work on their `_temp` copies.
Guests in another player's house see and use the owner's destinations and left-click option
(Wiki: Player-owned house, Guest access). Diary alternates still use the guest's own rewards.
Live leaves the guest's own `poh_nexus_tele_<n>` and `poh_nexus_left_click` as they were
(rsprox 229/02529, 229/02530, 236/03951); the loc op name and the Teleport Menu `_temp`
copies carry the owner's. A guest who picks Configuration is refused with "This is not your
portal to configure." and `poh_nexus_id` is set to the nexus tier (the same line as the
exit portal).

- **Teleport** goes to the left-click destination (the menu when there is none): the player
  faces the portal and leaves two ticks after arriving, with `poh_nexus_id` set (captures,
  revisions 228-239). The saved choice is varbit `poh_nexus_left_click` (6653). The world
  option text is a loc op override, not a cache rewrite: live house loads send the nexus
  loc with `ops={0=Grand Exchange}` (rsprox 238/04248). Other ops keep their cache names, so
  Configuration still works. With no left-click destination live hides the first option
  (`opflags=0b11110`, no name: rsprox 230/02894 tick 3830, 02895 ticks 27 and 2386). After
  Save & Close live resends the nexus with the new name (230/02894 ticks 927 and 1484).
  Ours: if that destination is a diary alternate the player cannot use, the Teleport Menu
  opens instead.
- **Teleport Menu** opens `telenexus_teleport` (17) after script 2524 (-1, -1) (rsprox 2890,
  2966, 4248, 4260); a row teleports at once, and the second
  list gives the Grand Exchange, Seers' Village and Yanille. A pick uses the slots the menu
  opened with; a destination the owner has since removed does not teleport. Landings are the spell's: a standard
  spellbook teleport lands anywhere in its 5x5 square (captures of Varrock, Lumbridge, Falador and
  the left-click Grand Exchange), as do the Grand Exchange and Seers' Village alternates; Yanille
  keeps its one captured tile. Framed portals in the portal chamber land the same way. Both ask
  SpellTeleports for the tile (`spell:landing-tile`).
- **Scry Mode** (captures 2899, 2901, 2854, 425, 1579; revisions 225-232): the menu's Scry Mode
  button (`options_layer` sub 3) sets `poh_nexus_tele_scry_mode` to 1, and the menu opens again
  with the nexus icon (`nexus_model`) clickable. A pick then views the destination as the scrying
  pool does ("You view Lumbridge...", the overlay), the icon views the house's portal ("You view
  the Yanille portal..."), and continuing says "You see N adventurers in the area." ("You see no
  adventurers in the area.") and returns the player to the house. In building mode a pick is
  refused with "You cannot use the scrying function while in building mode." A Wilderness
  destination (Ghorrock, captured) gives only the adventurers line and no view (Wiki: Portal
  nexus). The scrying player is hidden as the pool's view is, the side tabs close for the view
  (2901 tick 552), and a death ends the view. Ours: sub 2 turns the mode off, the
  mode is kept across logins, "in the area" is 15 tiles, the line for one player reads "1
  adventurer", and views other than Lumbridge, Falador, the Grand Exchange, Seers' Village and
  Arceuus Library (captured view tiles) look from the landing tile.
- **Configuration** opens `telenexus` (19) after the same script 2524 (-1, -1) (2890, 4260).
  Live then runs script 149 on `confirm_details` with inventory 619 so the cost panel can
  draw the runes (4248 tick 27, 4260 tick 39).
  Rev 238+ enables slotted and available rows 1-41 and the Teleport Menu rows 0-40 (4248, 4260);
  rev 230 used 1-31 and 0-30. `cost_bounds` stays visible over the slotted list with only
  its press script (2269 sets onClick 2657; live sends no IfSetHide for interface 19). A
  press there still reaches the slotted row, so the row can be dragged (4248). Dragging a slot onto the portal makes it the
  left-click destination and its options pick it or its alternate (4248 ticks 260-261).
  Save & Close runs cache script 2659: if the slot sums match, the client closes and sends
  the Done button in the same tick (230/02894 tick 3829, 02895 ticks 2371 and 2385). That
  Done saves a reorder or left-click. A plain close discards (230/02894 ticks 777-779 and
  4160-4162; 238/04248 ticks 396-399 is a close after the slots changed). Saving resends
  the nexus loc with op1 set to that destination's name so the world option updates. If the
  slots changed, the cost panel opens and Confirm saves. A destination dragged from the available list goes in the first free slot,
  dragging one slot onto another swaps them (2890 ticks 137 and 143), and a slot dropped on the
  available list empties until Confirm closes the slots up (recording 230/02894). Dropping a
  destination without its runes in the inventory prints
  "To use X as a destination:" with a "You need 1000 x law runes." line per rune and changes no
  slot (recording 238/04248; ours: only the runes short are listed). Boat is available-list row
  41; dropping it without runes prints the captured 2000 law, earth and water refusal (4260 tick
  45). Adding Boat needs Pandemonium and Magic 67 (Wiki). New destinations cost 1,000x
  the spell's runes from the inventory on Done and need its Magic level, removing refunds
  nothing, and a nexus holds 4, 8 or 41 (Wiki). Boat opens the boat selection and
  Last Boat goes straight to a boat, the player's own even in another player's house; the player
  leaves the house for its dock at once. Neither is in any local or public recording: the boats and
  refusals are the Teleport to Boat spell's (Wiki). Scry Mode doesn't show them.
- Older saves' destination lists on the nexus become the player's slots.
- **Remove** (building mode) first opens a message box, "Warning: If you remove this nexus you
  will have to pay for your upgrades and teleports to be used again." (rsprox recording 2904 on
  the crystalline nexus; Leagues recording 4308 shows the same text on the marble one), then the
  usual "Really remove it?". The recordings end at the warning, so that order is the generic
  remove flow's, not captured. Confirming Remove, or removing the room the nexus stands in,
  clears the player's slots and left-click destination, so the runes are paid again when a nexus
  is rebuilt (Wiki, Portal Nexus). Upgrading a tier keeps them (Wiki). Removing the room warns
  first: "Warning: If you remove this room you will have to pay for your teleports to be used in
  the nexus again." (recording 2904).

### Floors

Staircases (Climb-up, Climb-down, Climb on spiral staircases) and the garden's dungeon entrance
move the player a floor, keeping their tile. The room at the other end must have connecting
stairs, and two halls must face the same way. Otherwise the captured messages say why. In
building mode a staircase that leads nowhere offers to build the matching room with its
staircase ("These stairs do not lead anywhere. Do you want to build a room at the top?").
Halls' spiral staircases and the garden's entrance lead to the dungeon stairs room; a throne
room's trapdoor (Open, then Go-down) leads to the oubliette's ladder, and building mode offers
"Do you want to build an oubliette below the throne room?". House ladders and staircases answer
the generic Ladders plugin's `ladders:climb`, which otherwise claims every Climb.

### Workshop and kitchen

- **Tool stores:** each rack lists its tools ("Select a tool", and tool store 4 "Select a mould"); a
  store with more than four shows three at a time with "More..." and loops back (rsprox 2603 and
  2600, rev 229; tiers and contents from the Wiki's Tool space). A pick gives the tool with a spam
  "You take ..." line, or the game-message refusal "You already have one on you." when it is
  carried and "You don't have any free inventory space." with a full inventory. Tool store 5 gives
  an empty watering can (5331). Every pick, including a refusal, plays `human_use_toolrack` (3697).
  The saw and hammer take lines follow the captured pattern; 2603 records only their already-carried
  refusal.
- **Clockmaker's bench:** menus by table tier, then "Select a toy" / "Select a horsey colour"
  (captures); 15 Crafting experience per product, levels from the Wiki. The watch's
  missing-materials message is inferred from the captured ones.
- **No dropping:** in building mode the Drop option, a pet's included, says "You cannot drop items
  while in building mode." and the item stays, with no sound (rsprox.net recs 246, 254, 265, 267-269,
  289, 2572, 2593, 2598, 2600, 2773 and 2783, rev 229). It is refused on a chair or bench (Wiki, Ava's
  device) and a workbench's stool ("the player cannot drop items while sitting", Wiki, Wooden
  workbench) too; a throne is taken to be the same. No capture shows that one: "You cannot drop items
  while sitting down." is ours, and the player stays seated. The refusal comes before an item's own
  Drop (`HandDrops.js`), so nitroglycerin doesn't explode. Destroy still works, and what doesn't fit
  the pack still falls to the floor. A table takes no item in building mode; using one from a seat
  gets the player up first.
- **Workbench:** Work-at opens the flatpack categories (enum 3526), then the category's
  furniture; a pick makes the flatpack with the furniture's materials and experience, up to the
  bench's level. The player sits down on the bench's stool as the flatpack is finished and works
  from it (captures); moving or any other action gets them up again, and the stool is drawn
  back. Using a flatpack on a hotspot installs it in building mode.
- **Repair bench** (`poh_repair_1`): repairs the Dig Site's broken arrows (8 Fletching
  experience) and broken staves (14.5 Crafting experience) in a house, as described under
  *Repairing finds* below. Damaged armour, broken armour or a rusty sword used on it gets "You
  need an armour repair stand to repair armour.". Anything else gets "That can't be repaired.",
  from a fallback handler that runs only when no other item-on-object handler took the item.
- **Armour repair stand** (`poh_repair_3`): repairs broken arrows and staves as the bench does,
  and also rusty swords, damaged armour and broken armour (25 Smithing experience each). Any
  other item goes to the repair menu of `EquipmentRepair` (see
  [Barrows equipment](barrows-equipment.md#repair)) for the piece used on it, through the
  `equipment-repair:stand` event: each item at Bob's price x (1 - Smithing / 200) (Wiki), rounded
  up (Module:Moons item repair calculator) for each item on its own (rsprox 2600 tick 224); 25
  Smithing experience per item repaired (rsprox 2600, 2601).
- **Repairing finds** (`Workshop.Construction.js`, data in `construction/data/repairs.json`): the
  player plays seq 3654 and the find leaves its slot. The repair succeeds with chance
  (1 + floor(low x (99 - L) / 98 + high x (L - 1) / 98 + 0.5)) / 256, where L is the skill's
  current level plus any `skills:level-boost`. A success puts one of the find's results, picked
  by weight, in the same slot, gives the experience, plays sound 2104 and opens a message box
  with the result's item and line. A failure leaves the slot empty, gives no experience and
  shows the break line in a plain message box.
  - Recorded (rsprox 2601, rev 229, world 367, flags 1, the repair bench, object 6800): tick 1231,
    a broken arrow on the bench gives seq 3654, the iron arrow in the arrow's slot, sound 2104,
    8 Fletching experience and the item message box "You repair the arrow and find it is an iron
    arrow."; tick 1080, damaged armour on the bench gives "You need an armour repair stand to
    repair armour."; tick 884, Torag's hammers on the bench give "That can't be repaired.".
  - From the Wiki: the skill, experience and success chart (low/high) of each find and the
    furniture that repairs it (Broken arrow, Broken staff, Rusty sword, Damaged armour, Broken
    armour, Whetstone: the whetstone, `poh_repair_2`, mends arrows, staves and swords), the results and their weights from the same pages' drop tables, and every result
    and break line (Transcript:Armour stand).
  - Not recorded: the seq and sound for anything but the bench's arrow (staves, swords, armour,
    and every repair on the whetstone and the stand reuse them), the break line's plain message
    box, the line for a rusty sword on the bench (the code gives it the armour line), and what the
    whetstone says to anything it can't mend (nothing of its own here).
- **Larders, shelves:** "Select an option", four at a time with More... (captures; contents
  from the Wiki). The shelves' cup is from captures (the Wiki's table leaves it out).
- **Barrels:** a beer glass on a barrel fills it, with the barrel's pour animation.
- **Spice rack** (the kitchen's wall space, `poh_kitchen_8`): 60 Construction, 374 experience
  (Wiki), materials from the cache. It keeps the owner's red, brown, yellow and orange doses in
  saved attributes, so they outlast the rack and the kitchen (Wiki). From rsprox captures (rev 229
  recordings 271 and 272) and the Wiki's Transcript:Spice rack:
  - Store: "Which Spice would you like to store?" (Red./Brown./Yellow./Orange./All.) takes every
    shaker of the colour; a spice used on the rack does the same for its colour. Other items:
    "You can't store this in the spice rack."
  - Take: "Which Spice would you like to take?", then "How much spice would you like to take?:".
    It gives full (4) shakers and one smaller shaker with the rest, one per free slot. A full
    inventory gets nothing, with no message.
  - Check: "N x Red Spice.<br>N x Brown Spice.<br>N x Yellow Spice.<br>N x Orange Spice."
  - Visitors get "You can only use this in your own house." on every option.
- **Stoves:** the firepits cook as fires, the ovens and ranges as ranges (Cooking). Kettles
  fill at sinks (WaterSources).
- **Tea:** a full kettle on any stove but the plain firepit shows the stove's kettle loc ("You
  place the kettle over the fire."), boils after eight ticks ("The kettle boils.", synth 935),
  and Take-kettle gives a hot kettle. Leaves, hot water, pouring and milk follow the captures.
  Drinking is the Potions plugin's: the cup's own drinking animation and messages, and
  Construction +1, +2 or +3 for clay, porcelain or gilt (Wiki). Cups of tea don't leave the
  house (Wiki).

### Study, gallery, garden and skill hall

- **Telescopes:** the next shooting star's region and a landing window as wide as the
  telescope's accuracy (Wiki: oak 24, teak 9, mahogany 2 minutes), via
  `shooting-stars:forecast`. Which regions take "the" is inferred beyond the captured
  "the Kharidian Desert".
- **S.T.A.S.H chart:** the wall chart space's fourth chart (furniture row 5790,
  `poh_wallchart_4`): Construction 40, a bolt of cloth and a S.T.A.S.H blueprint, 16 experience,
  `human_poh_build_wall` and synth 938 (rsprox.net rec 2804, rev 229, ticks 4949 and 5330). View
  opens the same STASH units chart as Watson's noticeboard (ticks 5337-5338; see
  [treasure-trails.md](treasure-trails.md)). Watson sells the blueprint (500 coins, rec 2804
  ticks 5098-5100).
- **Build menu names:** the furniture row's name, sentence-cased ("Spice Rack" is sent as
  "Spice rack", "Oak Telescope" as "Oak telescope"; recs 271 and 2804). Under it come the first four
  materials. Pieces with more have live's own lines, `menuMaterials` in `furniture.json`: the spice rack
  ("4 dose spice shaker", "of each colour", rec 271), the three rune cases ("Earth, Air, Fire", "and
  Water runes", rsprox 229/2631 tick 24) and the dark altar ("5k Blood & Soul runes", rsprox 227/910377
  tick 4071, Leagues V). The occult altars have more than four too; no recording shows their rows.
- **Crystal ball, elemental sphere, crystal of power:** change an elemental staff's element;
  battlestaffs cost 100 and mystic staffs 1,000 runes of the new element (Wiki).
- **Bookcases:** `poh_bookcase` (910) lists enum 5210's books and shows the found ones from
  varps 805, 261-266 and 1037 (cache scripts 7834-7843); a click takes a copy with the captured
  messages. Successful additions to the player's actual inventory immediately remember catalog
  books, including when the last copy is dropped before the first Search. Planning inventories,
  save snapshots, failed additions and bank placeholders do not discover books. Login/Search
  also remember positive quantities already carried or banked by older saves; previously lost,
  unrecorded history cannot be reconstructed.
  Books whose Wiki page gives a condition become recoverable only once it is met (table below; all
  161 pages read on 2026-12-23). Both the displayed found state and Take enforce these
  requirements, including for older premature saved flags;
  acquisition history itself is retained. Three books need no acquisition: the
  [Construction guide](https://oldschool.runescape.wiki/w/Construction_guide?oldid=15282398) is in
  every house's bookcase, and the
  [Embalming manual](https://oldschool.runescape.wiki/w/Embalming_manual?oldid=15282364) is there
  once Icthlarin's Little Helper is complete, and
  [Dwarven lore](https://oldschool.runescape.wiki/w/Dwarven_lore?oldid=15282362) once Between a
  Rock... is. Original recovery sources remain separate, including the Exam Centre. A book lost
  while its quest still needs it comes from the quest:
  - The Lost Tribe: the palace library shelf, before the book was read (ours) and again after the
    quest ([recording 3222](https://rsprox.net/download/3222),
    [Wiki](https://oldschool.runescape.wiki/w/Goblin_symbol_book?oldid=15319426)).
  - Between a Rock...: Rolad, from his handing it over until the schematic in it is found (the
    Dwarven lore page).
  - Shadow of the Storm: the kiln, then Matthew from the book being shown to him until the summoning
    (ours).

  Grand Exchange collection uses its committed receipt event, since it stages items on a copy
  before replacing the inventory or bank contents. A failed collection discovers nothing.
  `tests/poh-bookcase-discovery.test.cjs` exercises real shop purchase, native Drop/Take, the
  existing Exam Centre quest source, every quest, tutorial and tome gate, GE/Bank/pickup/trade
  transfers, item identity/metadata, partial/clamped additions, capacity and a save round trip.
  Capture 230/02922 also supplies Take's spam channel and sound 2582 with delay 5, and the
  full-inventory refusal; duplicate and capacity refusals do not play the Take sound.
  Search enables the captured Take/Check and Examine actions on every interactive catalog row;
  the range follows the cache enum so the actual client can transmit these clicks.

  | Held back until | Books |
  |---|---|
  | Dwarf Cannon | [Instruction manual](https://oldschool.runescape.wiki/w/Instruction_manual?oldid=15282352) |
  | The Dig Site | [Book on chemicals](https://oldschool.runescape.wiki/w/Book_on_chemicals?oldid=15282307) |
  | The Golem | [Varmen's notes](https://oldschool.runescape.wiki/w/Varmen%27s_notes?oldid=15282345) |
  | The Lost Tribe | [Goblin symbol book](https://oldschool.runescape.wiki/w/Goblin_symbol_book?oldid=15319426) |
  | Desert Treasure I | [Translation](https://oldschool.runescape.wiki/w/Translation?oldid=15282330) |
  | The Grand Tree | [Translation book](https://oldschool.runescape.wiki/w/Translation_book?oldid=15282283), [Glough's journal](https://oldschool.runescape.wiki/w/Glough%27s_journal?oldid=15368920) |
  | Horror from the Deep | [Journal (Horror from the Deep)](https://oldschool.runescape.wiki/w/Journal_%28Horror_from_the_Deep%29?oldid=15282333), [Manual](https://oldschool.runescape.wiki/w/Manual?oldid=15282347) |
  | Legends' Quest | [Binding book](https://oldschool.runescape.wiki/w/Binding_book?oldid=15355780) |
  | Throne of Miscellania | [Ghrim's book](https://oldschool.runescape.wiki/w/Ghrim%27s_book?oldid=15297802) |
  | Underground Pass | [History of Iban](https://oldschool.runescape.wiki/w/History_of_Iban?oldid=15313998) |
  | Tribal Totem | [Guide book](https://oldschool.runescape.wiki/w/Guide_book?oldid=15301962) |
  | Between a Rock... | [Dwarven lore](https://oldschool.runescape.wiki/w/Dwarven_lore?oldid=15282362) |
  | Shadow of the Storm | [Demonic tome](https://oldschool.runescape.wiki/w/Demonic_tome?oldid=15282350) |
  | Ratcatchers | [Book (Ratpits)](https://oldschool.runescape.wiki/w/Book_%28Ratpits%29?oldid=15282323) |
  | Mourning's End Part II | [Edern's journal](https://oldschool.runescape.wiki/w/Edern%27s_journal?oldid=15282298) |
  | Making History | [Journal (Making History)](https://oldschool.runescape.wiki/w/Journal_%28Making_History%29?oldid=15342881) |
  | Swan Song | [Herman's book](https://oldschool.runescape.wiki/w/Herman%27s_book?oldid=15282371) |
  | Cabin Fever | [Book o' Piracy](https://oldschool.runescape.wiki/w/Book_o%27_Piracy?oldid=15365438) |
  | What Lies Below | [Dagon'hai history](https://oldschool.runescape.wiki/w/Dagon%27hai_history?oldid=15282325) |
  | Lair of Tarn Razorlor | [Tarn's diary](https://oldschool.runescape.wiki/w/Tarn%27s_diary?oldid=15282360) |
  | Eagles' Peak | [Bird book](https://oldschool.runescape.wiki/w/Bird_book?oldid=15314505), [Feathered journal](https://oldschool.runescape.wiki/w/Feathered_journal?oldid=15282353) |
  | The Great Brain Robbery | [Prayer book](https://oldschool.runescape.wiki/w/Prayer_book?oldid=15383933) |
  | In Aid of the Myreque | [Histories of the Hallowland](https://oldschool.runescape.wiki/w/Histories_of_the_Hallowland?oldid=15314006), [Modern day morytania](https://oldschool.runescape.wiki/w/Modern_day_morytania?oldid=15282313), [The sleeping seven](https://oldschool.runescape.wiki/w/The_sleeping_seven?oldid=15367227) |
  | Elemental Workshop II | [Beaten book](https://oldschool.runescape.wiki/w/Beaten_book?oldid=15331583) |
  | Another Slice of H.A.M. | [Goblin book](https://oldschool.runescape.wiki/w/Goblin_book?oldid=15282285) |
  | Monkey Madness II | [Book of Spyology](https://oldschool.runescape.wiki/w/Book_of_Spyology?oldid=15370449) |
  | Song of the Elves | [Ode to eternity](https://oldschool.runescape.wiki/w/Ode_to_eternity?oldid=15282278) |
  | Aluft Gianne's cooking tutorial | [Gianne's cook book](https://oldschool.runescape.wiki/w/Gianne%27s_cook_book?oldid=15322048) |
  | Blurberry's mixing tutorial | [Cocktail guide](https://oldschool.runescape.wiki/w/Cocktail_guide?oldid=15282259) |
  | The tome has all four pages | [Tome of the Sun](https://oldschool.runescape.wiki/w/Tome_of_the_Sun?oldid=15378394), [Tome of the Moon](https://oldschool.runescape.wiki/w/Tome_of_the_Moon?oldid=15378396), [Tome of the Temple](https://oldschool.runescape.wiki/w/Tome_of_the_Temple?oldid=15378395) |

- **Tip jars:** guests tip coins or platinum tokens (amount prompt ours); the owner sees the
  captured contents box and takes them to the inventory or bank; Setup shows and switches
  notifications and banking on logout. One balance per house; Ironmen can't tip (Wiki).
  With money in it, no jar can be removed: "You can't remove the tip jar while there's money in it."
  is a message box after Yes to "Really remove it?" (rsprox.net 254, rev 229) and at once for its
  room in the house viewer (254, 2803), unless another room has a jar too (Wiki).
- **During a scrying view** (pool or nexus) the side tabs are closed, as live closes them (rsprox 230/02901
  tick 552), and the server takes nothing but Continue, talking, the lists that stay open and logging out;
  nobody can target the player. A pool aimed at the Wilderness only counts the players there (Wiki:
  Scrying pool). A logout, a lost connection or a server stop puts the player at the house's portal, and a
  death is the house's.
- **Scrying pool:** Scry offers the room's directed portals and the entrance, places the player
  at the destination with the captured overlay and "You view ..." ("You view the Yanille
  portal..." for the entrance), and when they continue says how many players are there ("You see
  no adventurers in the area.", "You see 2 adventurers in the area.") and brings them back to the
  pool (capture 2854). A Raging Echoes scrying pool returns them to the house entrance portal
  instead (Wiki: Scrying pool). The view tick hides the player and transforms them into NPC 716;
  the next ticks stay hidden with the transform cleared, and returning unhides them (rsprox 2901
  ticks 552, 555 and 557; 2899 ticks 1036 and 1056). The view tick also closes the side tabs
  (2901 tick 552). Returning restores the hide and transform the player had before the view;
  a death shows them.
- **Garden plants:** furniture planted from a bagged plant (the `poh_sapling_*` objs: trees,
  plants, flowers and hedges) waters in, as rsprox captures show (rev 230-234, recordings 2856,
  3267, 3275). The pick plays `farming_watering` with
  spotanim 410 at height 92, takes one charge from a watering can or Gricoller's can (through
  Farming's `farming:use-water`), plays synth 2446 and gives Farming experience equal to the
  Construction experience (Wiki: Bagged plants). With no water: "You need a watering can with
  water in order to plant garden plants." The menagerie's habitats water in too but give no
  Farming experience (Wiki: Pet house). Garden plants take no saw or hammer, only the watering
  can (Wiki: Formal garden, Hedging; rsprox recordings 911430, 923299 and 923725, rev 241 and 243,
  plant with neither); other furniture still asks for both.
- **Hedging:** each formal-garden hedge draws three locs, end, corner and middle. The corner
  hotspot `15372` draws the corner loc, the middle hotspot `15371` draws the middle loc, and the
  end hotspot `15370` draws the end loc. A turned garden draws the piece with the hotspot face
  plus the room rotation, so the hedge follows the fence. A built fence stays on the same tile, as
  a wall shape beside the hedge. Live tall box hedges match that layout and those rotations
  (rsprox 231/412 and 230/2857). The other six hedge types use the same layout in rsprox 230/2855.
- **Superior garden builds with water:** the topiary bush, the Zen, Otherworldly and Volcanic themes,
  the spirit tree, the fairy ring and the two together also take the watering can alone and one charge
  from it (Wiki: Topiary bush, Theme space, Teleport space). They are hammered in, not watered:
  `human_poh_build` (3676) and synth 938. Recorded in rsprox 2884 (rev 230): the Zen theme (tick 7435,
  474 experience in Construction and in Farming), the Otherworldly theme (tick 8336, 316 Construction
  only) and the topiary bush (tick 9928, 141 in each); in 2879 (rev 230): the fairy ring (tick 4736,
  535 Construction only) and the spirit tree (tick 8194, 350 in each). Those players carried a saw and
  hammer; 1851 (rev 227, a Leagues world) builds the tree and ring at tick 18562 with no saw. The
  Volcanic theme isn't recorded; it follows the other two.
- **Pumpkin:** the magical pumpkin plants a pumpkin in either big plant space of the garden and the
  formal garden. It waters in like a garden plant with a watering can alone, sends "You take some seeds
  from the pumpkin and plant it in the ground. It grows fast and the produce is sweet!", gives 1
  Construction experience and no Farming, and is kept (rsprox 2856, rev 230, ticks 1404 and 2330).
  Take-candy plays `human_pickuptable` and synth 2581 and hands over a candy a tick later: "You grab a
  candy from the pumpkin.", or "You don't have space for any candy." (rsprox 245, rev 229, ticks
  41-475). The colours' chances are the Wiki's (Pumpkin (Construction)); eating one is Food's.
- **Greenman statue:** a hammer and saw put the statue in the garden's centrepiece and big plant spaces
  or the formal garden's centrepiece, for no experience: `human_poh_build` and synth 938 (rsprox 3950,
  rev 236, tick 9490, a centrepiece). Removing it gives the statue back (Wiki: Greenman statue
  (Construction)). Ours: with no free slot it stays up, "You don't have enough inventory space."; and
  removing its whole room, which no source covers, gives nothing back.
- **Annihilation exit portal:** the garden and formal garden centrepieces also offer "Exit portal
  (Annihilation unlock)". A hammer and saw build it on an empty centrepiece from 10 iron bars and the
  Annihilation exit portal blueprints, for 100 Construction experience, and it draws
  `poh_exit_portal_wilderness` (60789). The blueprints are not returned when it is removed. It has the
  same Enter, Lock and Remove board advert as the regular exit portal, and it counts toward the house's
  one required exit portal. Wiki: Exit portal, Annihilation exit portal blueprints, Garden; cache rows
  9654 and hotspot builddata 6107/6108 on `osrs-243_2026-12-09`. The garden build menu lists row 9654
  last, after the Greenman statue, as "Exit portal (Annihilation unlock)", level 1, with "Iron bar: 10"
  and "Annihilation exit portal blueprints: 1" (rsprox 3950, rev 236, world 367, tick 9454). The pick
  plays `human_poh_build` (3676) and synth 938 and takes the bars and the blueprints (tick 9457); loc
  60789 stands there on the next tick (tick 9458). Remove asks "Really remove it?" (tick 9475); Yes
  leaves the centrepiece empty and returns no blueprints (tick 9479). In that recording, using the
  blueprints on a standing ordinary exit portal says "Nothing interesting happens." (tick 9433). One live house load
  also places the loc (rsprox.com 5b9207d6c0634e9f9c5525b89a48e311 tick 23, rev 242, world 330). The
  3950 player already carried the blueprints, so whether live hides the row until the Wilderness theme
  is unlocked is not recorded. Recording 3950 clicks Remove on this portal and does not click Enter.
  The blueprints themselves are untradeable and only given after that unlock.
- **A loc for each space:** the pumpkin, the Greenman statue and the Forestry beehives have a different
  loc for each garden space (`objectIdByHotspot` in `furniture.json`): `_rot2` for the garden's first big
  plant space, `_rot3` for its second, `_small` for the formal garden's. Recorded for the pumpkin on all
  four, the first beehive on the garden's first space (rsprox 2822) and in the formal garden (1579), and
  the statue on a centrepiece (`_rot0`); the rest follow the names.
- **Topiary bush:** Clip, on the plain bush or any shape, needs secateurs or magic secateurs
  (carried; magic secateurs also wielded): without them "You'll need some secateurs to clip the
  topiary bush." (rsprox.net recs 2581 tick 295, 2884 tick 10243). With them it opens menu 187
  "Choose a shape" (None, Kraken, Zulrah, Kalphite Queen, Cerberus, Abyssal Sire, Skotizo,
  Vorkath, Alchemical Hydra, The Nightmare). A pick plays `pruning_all` and synth 2440, and three
  ticks later the animation resets and the bush becomes that shape's `poh_topiary_*` loc, saved
  with the house (rec 2884, rev 230, ticks 12577-12725). No message or experience. Picking the
  shape the bush already has opens a mesbox, "It's already in that form.", and prunes nothing
  (rec 2884 tick 12537, None on the plain bush). Each shape
  needs that boss killed once (Wiki: Topiary bush), read from Combat Achievements' kill counts,
  so Phosani's Nightmare doesn't unlock The Nightmare. The Wiki asks for the post-quest Vorkath;
  Combat Achievements also counts the Dragon Slayer II one (npc `vorkath_quest`), so the shape
  needs a recorded death of npc `vorkath` (`construction:topiary-vorkath-killed`); a kill count
  alone can't tell them apart. Ours: the refusal "You need to have killed <boss> to clip that shape.",
  owner-only reshaping, and None giving the plain bush back.
- **Cape hanger:** while a cape hangs there, neither the gallery nor its room can be removed, as with
  any furniture that holds items (Wiki: Costume room); the line is the other storage's, not captured.
  Cape and hood mount as their `poh_mounted_*` loc; Take, Admire and, for the
  owner, the cape's options through `skillcape:operate` in the SkillCapes plugin. Untrimmed
  skillcapes show trimmed once the owner has two 99s (Wiki).
- **League hall:** using a League trophy, banner or Relic Hunter set on the matching piece
  stores it on the furniture and draws that item's `poh_leaguehall_*` loc (rsprox.net 687-691,
  2632, 2635, rev 229). Inspect plays `vm_display_case_ponder`; Remove-trophy / Remove-banner /
  Remove-outfit gives the item back. A filled piece asks to swap. The oak and mahogany trophy
  cases Open to `*_open` and open `league_trophies` (447); View-trophies does the same, Close
  shuts them (701, 702). The hall rug space also takes the Trailblazer rug (locs 41131-41154,
  every tile at the room's rotation, rsprox 2635) and the Raging Echoes rug. A stored tier 3
  outfit sets varbit 11757 so Relic unlock works, including on login. Removing the hall while
  the Trailblazer rug is built is refused
  (688 tick 3093). A filled pedestal, banner stand or outfit stand must be emptied before
  the piece or the room can be removed. Inspect on the two statues and the Trailblazer globe shows live's box, and
  Spin-globe turns the globe with "Oh... It spins!" (rsprox 229/701 ticks 248, 542, 640 and 852).
- **Trophies:** the head and fishing spaces take teak/mahogany/gilded and oak/teak/mahogany
  displays (upgrades keep the trophy). Combat room and achievement gallery have no head stand;
  stuffed heads go on the skill hall Head trophy space displays (loc 56110 teak, Trophies op).
  Jagex, [Game Jam: POH Improvements](https://oldschool.runescape.wiki/w/Update:Game_Jam:_POH_Improvements)
  (26 Feb 2025): in building mode, Trophies opens Mounted Trophies, then a stuffed head in the
  inventory is mounted. Wiki [Head trophy space](https://oldschool.runescape.wiki/w/Head_trophy_space)
  and [Teak display (head trophy)](https://oldschool.runescape.wiki/w/Teak_display_(head_trophy)).
  Trophies opens `poh_trophy_menu` (912) and `poh_trophy_side` (911) with varps 261 (wood), 262
  (shown), 263 (2 heads, 4 fish) and 264 (mounted bits). CS2 7851 copies inventory 93 onto
  `poh_trophy_side:items`; 7854 names Mount and Examine on each copy; 7850 names Display and
  Examine on the menu rows. Those scripts do not set transmit flags, so opening the menu also
  enables op 1 and op 10 on the side-panel slots and the three tier lists. Mount reads the
  clicked inventory slot. A stuffed item is mounted for good with its experience (Wiki; the
  basilisk's Slayer 341 is captured), boss heads asking first about their combat experience;
  Display shows a mounted one if the wood allows. Every menu row stays selectable: rsprox.net
  2626 enables Display and Examine on the tier lists, and Examine on an unmounted head says
  "<name>: Requires level # Construction." (Vorkath's head, tick 8609), including when the
  player does not hold that head. The cache name "Vorkath's Head" is sent as "Vorkath's head".
  Mounting an unstuffed head says "You'll need to get that stuffed by a professional
  taxidermist before you can mount it." and another item says "You can't mount that." (2626).
  A boss head then shows the item box "You can get 200 XP in Defence, Attack, Strength,<br>Ranged
  and Magic for installing that head." and "Accept the combat XP?" with "Accept XP.",
  "Decline XP" and "Cancel." (2626, Kalphite Queen head).
  Accept mounts and grants the combat experience; Decline mounts for Construction only;
  Cancel keeps the head and reopens the menu. The Alchemical Hydra head mounts only on a
  gilded display; the Wiki gives the same 223 Construction and optional 200 in each combat
  skill, and the cache row is level 82 with stuffed item 23079. Old-system trophies become the
  display of their first wood showing that trophy. Using a stuffed head on the display is the
  pre-2025 interaction and is not handled.
  Talk-to on a mounted head uses the Wiki transcript of that head. The chathead is the cache
  `poh_mounted_*` NPC for that wood (crawling hand teak 14158, kurask mahogany 14172, Kalphite
  Queen 128, Vorkath 8026, hydra 8634, King Black Dragon left/middle/right 125/126/127). Those
  defs carry the trophy models; the combat monsters do not. rsprox.net 4065 tick 256 Talk-to
  on mounted Vorkath starts "A defeated dragon is a good dragon." Guests hear the owner's name.
  Whether live refuses Trophies outside building mode is unrecorded; the loc still offers
  Trophies, and the menu still opens.
- **Clocks:** "It's Rune o'clock." (captures).
- **Adventure logs:** the owner's log menu; Collection log opens the collection log.

### Combat room

- **Combat dummies:** Attach creates one dummy NPC facing the same way as the furniture.
  A repeated Attach leaves that NPC in place. It takes hits, never
  retaliates and never falls; Detach swaps back (captures). While it is attached, the NPC's
  Upgrade says "You should detach the sand bag first." and Remove says "You must detach the
  sand bag before you can remove this.", both on the click tick (rsprox.net recs 2765, 2767).
  Hitting it pays no experience (Wiki, Combat dummy, revision 14913427). Ours: nor does the cast,
  a spell's base experience or Invocate's.
  The ornate undead dummy goes over the undead one. Swap, on it or on its NPC, opens "Pick a dummy":
  the undead and plain kinds are free, the wilderness, Kalphite, Kurask, Vampyre and dragon ones
  each cost their items once (rsprox 229/2767 ticks 665-2202). The kind and what is unlocked are the
  house save's `ornateDummy`; the client's copy of the kind is `poh_dummy_current`. Guests can attach,
  hit and detach the owner's dummy. Ours: only the owner can Swap. Missing: a kind doesn't yet count
  as undead, a dragon and so on in combat.
- **Rings:** Climb-over (Walk-through for the pedestals' barrier) places the player on the tile
  across and plays `human_get_over_combatring_nogloves` (3688), or `_redgloves` / `_bluegloves`
  (3689 / 3690) when those boxing gloves are worn in the weapon slot. Live sends the destination,
  exactmove delays 30/69 and sequence delay 30 on the tick after the click once the player is on
  the rope (rsprox.net 2770 ticks 2035, 8174, 8198; 2772 ticks 3224, 3234, 3239; rev 229.1, world
  367, 30 Mar 2025). The click tick faces the ring and the climb starts on the next tick (2770
  ticks 8112-8113 face 1536 then climb east; 2772 ticks 1243-1244 face 1024 then climb north).
  Exactmove angles are east 1536, west 512, north 1024 and
  south 0 (2770 ticks 2035 and 8198; 2772 ticks 1244 and 1253). A corner step keeps the east or
  west angle of its sideways part (2772 tick 3732). A south climb stores direction 2, because
  PlayerSession sends a stored 0 as north 1024; the client then receives angle 0. Ours starts
  that climb from the click tile, which may be beside the rope. Exit lands on the rope tile.
  Gloves still in the pack keep the nogloves climb (2770 tick 8174).
  The boxing ring refuses "You can't wear weapons or armour in the boxing ring (except boxing
  gloves)." on the way in, and inside it Wear of anything else says "You can't equip any item
  other than the boxing gloves in the boxing ring." (2770 tick 7062). The fencing ring refuses
  "You can't wear any armour in the fencing ring." A teleport inside a combat ring says
  "You can't teleport while in a combat ring." (2772 tick 3243, 2773 tick 706; Wiki: teleport
  spells excepted). Climbing into a fencing or combat ring shows Attack, and climbing out clears
  it (2772 ticks 901, 3224, 3234). Live sends that as player option 2. This client attacks on
  slot 1 and trades on slot 2, so Attack is sent on slot 1; the menu then shows Attack, Follow
  and Trade with, and a click attacks. Kick stays on slot 7. Players inside the same ring can fight.
  The only public combat-room death is the balance beam in rsprox.net 2773 (rev 229.1, world 367,
  30 Mar 2025): hitpoints reach 0 at tick 8616, ticks 8618-8622 have no packets, and tick 8623
  sends "Oh dear, you are dead!" (`type=gamemessage`), jingle 90, sequence -1, a teleport from
  the beam at (2010, 5733, 2) to the rail at (2014, 5734, 2), the pugel off the weapon slot, and
  hitpoints and agility back to 99. An ordinary death plays `human_death` 836 three ticks after
  0 hitpoints (rsprox.net 2508 tick 1708; 426 tick 1131); 2773 never sends 836. No public
  recording dies on a boxing, fencing or combat-ring mat. Manual play confirmed that a combat-ring
  death plays that ordinary `human_death` animation. A ring death uses the same seven-tick death,
  message, jingle and stay in the house, plays 836 on the third tick, and is put on a tile beside
  the ring; the beam's landing tile, missing 836 and pugel unequip stay on the beam. "You have
  been defeated. Better luck next time!" is not in the public recordings and is not sent. A death
  elsewhere in the house is an ordinary death that costs nothing: `human_death` three ticks after
  0 hitpoints, then on the seventh the line, the jingle and the way out by the portal, with every
  item kept and the stats restored (237/01087 ticks 1375-1382 and 2256-2263, 230/911189 ticks
  297-304; `server/tests/poh-treasure-chest.test.cjs`). Content that takes a carried item on any
  death asks `player:death-keeps-carried` first, so a Gnome Restaurant order and a stolen artefact
  stay, as they do on leaving by the portal. A following cat still runs off, as on any death
  (Wiki, Cat), and a looted Barrows run starts over, as the next dig would start it anyway.
  Combat-ring burns on leave stay as the earlier burns fix.
- **Boxing gloves:** Wear puts 7671 / 7673 in the weapon slot, takes off a shield (two-handed)
  and anything in the glove slot, and sets ready 3677 and walk 3680 with run 824 (2770 tick 8177;
  Wiki). An attack plays `human_boxing_jab` 3678 (2770 ticks 9738, 9761, 9765, 9769) and a block
  plays `human_boxing_block` 3679 (2770 tick 9719). Other gloves cannot be worn over them (Wiki).
  The engine still does not treat cache wearPos3 (hands) as a third worn slot, so putting ordinary
  gloves on is refused in content while the boxing gloves are worn rather than by the equip path
  itself.
- **Racks:** "What do you want to take?" with gloves, "Wooden sword" and shield and the pugel by
  tier (2773). These items don't leave the house.
- **Not done:** boxing-ring and fencing-ring teleport refusals (no recording); ranging-pedestal
  Walk-through exactmove (same climb path, unrecorded); combat magic inside a boxing ring.
- **Balance beam:** Stand-on at an end wields the pugel ("Climbing on to beam.", captured
  checks), Get-down jumps off. 2773 shows pugel hits reducing hitpoints and agility, and a
  hitpoints-0 death on the beam; pugel blows here still deal no damage, and a landed one knocks
  the other player off a third of the time (ours). The recorded death is the ring death above.

### Games room

- **Prize chest:** the owner puts coins in, up to the chest's Wiki maximum. When the owner
  starts a game while it holds a prize, they are asked "Offer the prize for this game?"; that game's
  winner gets a prize key ("A little key appears in your pack!"), which opens the chest.
- **Hoop and stick, dartboard, archery target:** captured animations, projectiles, sounds and
  the `poh_ranging` overlay; ten shots each, the best score wins. Hit chances and scores are ours.
- **Hangman:** the Wiki's words, single letters or up to five with Guess, a piece of armour
  (armour1-10) per wrong guess, turns, and the captured word and winner messages. The
  no-winner ending is ours.
- **Elemental balance:** Activate plays area sound 975 range 5 and `elemental_orb_opens`, and
  the orb is out on the same tick as "Offer the prize for this game?" (rsprox 2745 tick 2427).
  Strike to surge spells move the orb 1-5 shades towards their element (Wiki), shown as the
  cache's colour and brightness NPCs; runes from the inventory only. A shade that does not
  balance it plays no sphere sound. Turning it white plays 973 and 974, `elemental_orb_closes`,
  and "You have put the sphere in perfect balance!"; the orb despawns 3 ticks later (2746 ticks
  9124-9127). Banish asks "Banish the sphere?" Yes|No; Yes plays 974 and `elemental_orb_closes`,
  and the orb despawns 3 ticks later (2745 ticks 2444-2448). The close timer belongs to the
  house, so a guest leaving does not leave the furniture hidden. A prize answer from a finished
  round does not mark the next round. How unbalanced it starts is ours.
- **Attack stones:** Set-up, Hit; the stone cracks by crush/stab/slash damage, "Fragments of stone
  hit you in the face!", "You shatter the stone!" (captures); 2.5% experience, none in Hitpoints
  (Wiki). Most damage wins.
- **Jester:** the captured summoning, then default emotes to copy within three tiles; ten copies
  win (Wiki). Emote timing and count messages are ours.
- **Treasure hunt:** the fairy hides on the fairy house's floor; Feel says the captured cold to
  very hot, and finds her on her tile. The distances behind each message are ours.

### Menagerie

Using a pet on menagerie furniture other than the arena stores it; the pet house's View lists the stored pets (enum
985, varps 864, 1416 and 4718, cache scripts 639-643) and takes them back, and Toggle (varbit
2013) lets them roam the menagerie outside building mode. Stored pets count as owned
(`pets:held-elsewhere`). Roaming unique pets spawn the cache house NPC (`poh_*`, `isFollower`
false): a follower NPC hides every option on a client whose follower index is not that NPC
(`WorldMenuBuilder`, `check.ts`). The Pets plugin fills a missing `houseNpcId` from the cache
gameval (`poh_` plus the follower name, with aliases such as `core_pet` → `poh_corepet` and
`raids_olm_pet` → `poh_olm_pet`). Verified by `server/tests/menagerie-house-npc.test.cjs`:
Lil' Zik stored from a real pet house roams as `poh_verzik_pet` (8336), not follower
`verzik_pet` (8337).

**Extras** (pet rocks, cats, dogs, fishbowls, toy cats, broavs, spooky chairs, Humphrey Dumphrey,
the Mayor of Catherby and Archibald; `data/menagerie-extras.json` maps each item to the `poh_*`
NPC that roams for it) live in inventory `poh_menagerie_pets` (517), which script 641 draws after
enum 985's slots, so list child `enum size + inv slot` is that slot. From rsprox captures 2779
and 2782 (rev 229):

- Using the pet rock on an oak house takes it on the tick with no message and its `poh_rock` starts
  roaming (2779 tick 1019, 2782 tick 27).
- View sends the inventory in full before it opens interface 211, which opens list children 0
  to `enum size + 12` (0-75 with that revision's 63 slots). Taking an extra back empties only its
  slot (2779 tick 2090, child 63).
- A kitten is turned away: "Kittens need more personal care and attention than the pet house can
  provide." (2779 ticks 911, 987).
- Extras count toward a pet house's limit. In 2779 (tick 1050) a supreme, a K'ril and the rock
  filled an oak house, so the chompy chick got "The pet house is full. Only 3 creatures can live in
  this kind of pet house."

The limits are oak 3, teak 5, mahogany 7, consecrated 9 and desecrated 12, taken from the best pet
house in the house; the nature house takes every unique pet plus 12 extras (Wiki: Menagerie).
Puppies aren't extras (Wiki: Dog), so nothing happens when one is used. Pick-up on the roaming
rock emits `construction:menagerie-pet-picked-up`, which completes the Fremennik Diary's "Pick up
your Pet Rock from your POH Menagerie" (Wiki: "use your pet rock on a pet house, then retrieve it
off the ground").

While any pet is stored, neither menagerie room can be removed (a doorway, the house viewer or
stairs): "You must remove all pets from the room before removing the room itself." (2793, rev 229,
tick 62). Nor can the pet house: "You can't remove the pet house while there are pets in it." (2779
tick 1122, 2793 tick 94). Both are message boxes before any question.

With no pet house built, a pet used on other menagerie furniture gets "There does not appear to
be a pet house to store pets in this house." (2777 ticks 3172-3173). Ours: "Your menagerie can't
hold more than 12 of those pets." for a 13th extra in a nature house; no recording or Wiki line
covers it.

Roaming pets start on an open menagerie tile, including the room edge, and wander up to the
farthest walk recorded from that spawn. rsprox 2779 (rev 229) tick 634 places K'ril at
(2040, 5700), an empty tile, and ticks 1013-1045 walk Dagannoth Supreme Jr. from (2041, 5701)
to (2047, 5697), six tiles away, before the house view shifts. The room wall may hide a larger
radius. The 20-pet roam cap is still ours: no recording stores that many.

Using a pet on a mat or the ring places the house NPC on that mat and sets the same pet-house
bit as storing it, so View still lists it (2779 ticks 407-408 and 429-431 set varbit 4362 for
K'ril; 2780 ticks 19 and 22; 2781 ticks 988 and 992). Arena pets stay on the mats and do not
roam. Each arena extra keeps the list slot it was given, so taking back another extra of the
same item leaves the arena pet on its mat. A list click on that arena slot takes the pet back
and clears the bit. The next tick the pair
face each other, speak and play their attack sequences, and each pet acts again every 4, 5 or
6 ticks (2781 ticks 993-2936: Supreme 392 swings, K'ril 389, every gap 4-6). Supreme plays
`DAGANNOTH_MEGANOTH_ATTACK_RANGE` (2855) and sound 1075; K'ril plays `GODWARS_ZAMORAK_ATTACK`
(6948); the squirrel, rift guardian and phoenix play 7311, 7308 and 6811. Chompy chick, beaver,
Lil' Zik and the pet rock send sequence -1. Overhead lines in those recordings include
Supreme's `Skrrr!` set, K'ril's Zamorak lines, the squirrel's nut lines, the rift guardian's
altar lines, Lil' Zik's Theatre lines and the rock's `!` and `:-#`. The rock's Wiki transcript
also lists `?` and `:-(`, and the other pets' arena lines are those transcripts' "Battling
another pet in the arena" sections, including the thermonuclear smoke devil's `Skrrr!` set.
A pet whose transcript lists only `*slap*`, `Grrr!`, `Grrrr!` and `Grarrr!` uses that set.
No hitsplat is sent.
Pick-up returns the item on the tick, clears the pet-house bit and the other pet stops facing
(2779 ticks 418 and 585-586, 2781 ticks 2938-2941). With roaming off, the arena answers "You can't spawn pets unless they're
permitted to roam the house." (2781 ticks 29 and 977). With no pet house, 2777 ticks 3172-3173
still refuse the pet. Loading the house again puts arena pets back on the mats; no recording
reloads a house with pets still in the arena. A third pet is refused with "There are already
two pets in the arena."; no recording uses a third. Talk-to on a roaming house pet is still
the Pets follower path.
Verified by `server/tests/menagerie-pet-arena.test.cjs`.

The Pet list's Read opens `poh_petlist` (210) as rsprox captures 2581, 2777, 2782, 2793 and
3121 send it: script 2524 (-1, -1), the modal, Examine (op10) on list slots 0 to the last slot
of enum 985, and script 647 with one green "Owned" or red "Not owned" cell per slot, each
followed by `|`. A slot is Owned when the reader owns that pet (`pets:owns`, the insurance
record): recording 2581's nine Owned slots are exactly its nine `pet_insurance_*` bits, with
nothing stored in the menagerie. Examine sends the pet's examine for owned and unowned slots
alike (2581: "A tiny frost nagua." on the unowned Moxi, slot 61).

Pick-up on a roaming pet takes it back as Take does (rsprox captures 2779-2784, rev 229,
on Dagannoth Supreme Jr., K'ril Tsutsaroth Jr., the phoenix, Lil' Zik, the rift guardian and
others): on the tick the owner reaches it the NPC goes, the pet item arrives and its stored bit
and form varbit clear, with no animation or sound. Only that pet goes; the others keep roaming.
Ours: a full backpack gets "You don't have enough inventory space." (as Take), a guest's
Pick-up does nothing, and an account with a bank PIN is asked for it first (as Take).

The desert habitat's cactus (`poh_menagerie_habitat_feature_3`) has Touch. In rsprox capture
2792 (ticks 768-890) the player walks up, faces it and plays `human_pickuptable` (832); the
next tick sends "That was unwise." as a spam message and a 2-damage hitsplat, and held clicks
touch every other tick. The Wiki (Desert habitat) gives the same 2 damage and message.
It never kills: at 1 hitpoint (2792 ticks 993-998) each touch still sends the message but hits
a blue 0. Ours: at 2 hitpoints it takes 1, as no recording touches at 2.

### Dungeon and throne room

- **Guards and guardians** stay as their furniture locs until challenge or PvP challenge mode
  is on, then the loc goes and the NPC stands in (rsprox.net 2877 ticks 59 and 186, 2904 tick
  2306). Ending the mode puts the loc back (2877 tick 471). In either mode they attack nearby
  players, including the owner (Wiki: Dungeon; 2877 ticks 197-198, a combat-126 owner).
  Each statue makes one monster, on its own tile: one Rocnar in an oubliette (rsprox.net 2874
  ticks 1336-1347, rev 230).
- **Doors and cages** open and close; in challenge mode they are locked to guests, who pick or
  force them at the Wiki's odds.
- **Oubliette cage Build-in:** the floor sits inside the cage, so the cage's Build-in (op4) opens
  the floor space's build menu (Spikes, Tentacle pool, Flame pit, Rocnar). With a floor built it
  asks "Select an option" / "Remove the contents of the oubliette|Never mind", then the usual
  "Really remove it?" Yes/No, and Yes removes it like any Remove (rsprox captures 2872 ticks 176
  and 196, 2873, 2877; rev 230). Outside building mode it does nothing (ours: not captured).
- **Traps** (challenge mode, Agility dodges) and oubliette floors hurt guests; damage the Wiki
  doesn't give is ours. Other traps still spring only for guests.
- **Teleport traps** spring for the owner and guests in challenge or PvP challenge mode
  (rsprox.net 2885, rev 230.1, world 367 flags 1: the owner stepped the trap after "Challenge
  mode is on." at ticks 254, 751 and 1732). A dodge gives 20 Agility experience, plays
  `human_spike_trap_miss`, jumps to a side of the trap, opens `deserttreasure_pitfall` on the
  stepped tile with synth 2469, and sends no chat line (2885 ticks 2857, 3912, 5064 and 5069).
  Both tiles of a two-tile trap spring (5064 and 5069). A fail hangs in `desert_comedy_fall`
  with `comedy_smoke_fall`, drops four ticks later into the oubliette, and lands with
  `human_fall_from_sky` and synths 964 plus the floor sound (4166-4172); there is no chat line.
  Challenge mode draws the trap as `poh_trap_5_hidden`; the pit returns to that hidden loc after
  7 ticks (2864, 3919, 4174, 5071, 5076). Wiki Teleport trap: dodge chance 12% at Agility 1, 47%
  at 50 and 82% at 99, linear, using the current level; 50/50 forwards or backwards; with
  several oubliettes the most expensive, then the last built; with none, up to twenty tiles
  away. The Dungeon page says the first-built oubliette on a tie, and Teleports says a random
  dungeon tile with no oubliette; this follows the Teleport trap page. Each room saves
  its place in the build order (`built`), which moving, rotating and furnishing it keep. Ours: rooms
  from before that count as the oldest, and tie by the last in the house grid. No recording
  covers a guest, a missing oubliette, or two oubliettes.
- **Treasure chests** hold the owner's coins up to the chest's limit, added every 5 minutes;
  guests take them in challenge mode once the guardian is dead. From the user's rsprox capture
  (local rec 1001168, rev 230): a guest outside challenge mode reads "Guests can only open the
  chest when the house is in challenge mode." (tick 58), with the guardian up "You must defeat
  the guardian before you can open the chest." (116). A guest's Open plays human_lockedchest and
  synth 2419 and turns the chest into its open loc (`poh_treasure_open*`) for 9 ticks; opening
  or searching it again doesn't extend that (281-290, 291-300). With treasure, "In the chest you
  find N coins!" comes on the click and "<name> has reached the treasure: Coins x N" on the next
  tick (281-282; ours: every occupant reads it); an empty chest's Open or the open chest's Search
  says "The prize chest is empty." with emote_cry on the next tick (291-296); a click on
  that tick is dropped (296). Entering building mode shuts an open chest. The owner's Open
  outside challenge mode says the amount and opens the chest for 9 ticks too; in challenge
  mode it refuses with no loc change (rsprox.net recs 2902 tick 937, 2904 ticks 60 and 2315).
  The owner's Search on an open chest says the amount (ours: not recorded). The open loc keeps
  the chest's collision.
- **Sitting:** Sit-on walks the player to the seat's front tile, then teleports them onto it
  with `chair_sit` (delay 17) and an exactmove. The next tick plays the ready pose and swaps
  the seat to its invisible loc for every occupant, and keeps that loc as a house stand-in
  so a player who comes in, or a furniture redraw, is sent it after the real seat (like the
  workbench stool). The ready pose holds the seat model, so the furniture loc is hidden
  rather than drawn under the seated player (rsprox.net 257 tick 5675 and 262 tick 1001;
  3951 ticks 38 and 149). The invisible loc has no Sit-on option. Dining benches do the
  same hide, and also flash the inactive half. A walk click, or Sit-on on the seat already sat on, gets the
  player up: teleport back, `chair_get_up`, exactmove, appearance, and the seat loc restored
  (rsprox.net 257 ticks 464, 584 and 3394; 2860 tick 3727). The sit exactmove always glides from
  the front onto the seat, and the get-up one from the seat back to the get-up tile. RSProx prints
  POH tiles in template space but applies the world-space exactmove deltas to them, so in a rotated
  room its `to1`/`to2` look off the seat; read the deltas instead (`T(old) - to2` is the start,
  `T(old) - to1` the end, both from the new tile). Every seat is sat on from the tile south of it
  at loc rotation 0, turning clockwise with the rotation, except dining benches (below): parlour
  chairs (257 ticks 114, 526 and 701), thrones (2860 tick 6304), throne-room benches (2860 ticks
  4132, 5130 and 5229) and garden benches (4276 tick 200; 2884 tick 15069). A corner chair (shape
  11) uses `chair_sit_diagonal_right` / `chair_ready_diagonal_*` / `chair_get_up_diagonal_right`
  and stands up onto the tile beside its front, north-east at rotation 2 and north-west at
  rotation 1 (257 ticks 464 and 3560). Dining benches sit from the north-east diagonal at
  rotation 0, draw `poh_diningchairs_*_inactive` on the tile north of the seat for one tick, then
  delete it (275 ticks 7086-7087, 7168-7169, 8141-8146 and 11470-11476). Teak and gnome garden
  benches sit on the clicked half (4276 ticks 183-190; 2884 ticks 15066-15094). An occupied seat says "Someone is already
  sitting there!" (257 tick 5674). A refused building-mode toggle gets the player up in the
  same tick (275 tick 11475). Wiki: seating space, chair space, throne space. Garden bench
  faces 1 and 2, and dining faces other than 0, follow the recorded rotations. Marble and
  obsidian garden benches keep Sit-on in the cache, so they sit the same way; the Wiki still
  calls them decorative.
- **Throne room:** thrones sit like chairs; the lever's Pull drops guests on a trapdoor floor
  into the oubliette ("The trapdoor opens!") or cages them for the owner to release, drop or
  expel (captured menus); its second op turns challenge mode on and off: "Challenge mode is
  on." then "Treasure: Coins x N", and "Challenge mode has ended." (rec 1001168 ticks 115, 209,
  242, a guest's view; ours: every occupant reads them, and no "Treasure:" line when empty).
- **Throne room:** thrones sit like chairs; the lever's Pull works the floor trap. With a
  trapdoor and an oubliette below, Pull says "The trapdoor opens!", swings the lever, and
  turns the 2x2 floor into `deserttreasure_pitfall` for 7 ticks even when nobody is standing
  on it (rsprox.net 2858 ticks 1431-1439). Live sends `human_pull_lever` and loc anim
  `poh_lever_pull` on that same tick (2858 tick 1432; 2859 ticks 950 and 2019; 2873 tick
  1139). The OSRS client starts the loc anim on the drawn lever at once, by wrapping it in
  a `DynamicObject`. Ours sends both on that tick as well. The renderer starts a loc anim
  by rebuilding loc geometry (`onLocAnim` in the WebGL and WebGPU clients), so the lever
  can swing after the player pull. A cage or trapdoor loc change on the same tick can
  restart that rebuild. The same delay is already noted for loc anims on a boat deck.
  A guest on the trap plays `desert_comedy_fall` with `comedy_smoke_fall`, hangs for 6
  ticks, drops onto the matching oubliette tile, and lands with `human_fall_from_sky`
  (2858 ticks 2152-2161, 2873 ticks 1142-1151). Wiki:
  Trapdoor. The open pit is this visit's look: it is not written into the house save, and
  leaving or re-entering while it is open draws the floor shut. Without an oubliette, Pull
  only says "You must build an oubliette below your throne room for the trapdoor to
  function." (2858 tick 1142). A steel cage or magic cage
  Pull raises the cage even when nobody is standing on the floor (2873 ticks 1247-1248).
  Magic cages add `poh_magic_cage_lesser` or `poh_magic_cage_greater` and four
  `poh_inviswall_active` walls; Release takes them off, while Drop into oubliette and
  Expel from house leave the circle up (2873 ticks 1139-1142 and 1209; 2859 ticks 2269
  and 2320). Each type-2 corner wall blocks only two edges, so the raised cage also seals
  every floor edge whose neighbour is outside the 2x2; Release takes that seal off with the
  walls. The circle is a 2x2 loc, drawn from its south-west tile so it sits on the
  trapdoors. Live packets place that loc on the north-west tile (2873 tick 1139).
  Release, Drop, Expel and a Teleport pick pull the lever again (2873 ticks 1142 and 1209;
  2859 ticks 787, 2269 and 2320; 2857 tick 1899). Cancel on the steel cage closes the menu
  and leaves the cage and anyone held as they were; no recording picks Cancel. A guest
  held by a cage or the trapdoor is freed if they or the owner leave the house. Expel also
  plays the house portal sound 984
  (2859 ticks 2320 and 3180). The greater cage also offers Teleport to..., which opens
  menu 187 titled "Teleport to..." with "(Previous)" then the destinations; Previous
  reopens the lever menu, and a pick pulls the lever, plays 984 and takes the circle
  off (2859 ticks 2380, 2511 and 3045). That April 2025 recording listed Varrock and
  Camelot, the house's two directed portal-chamber portals, while its nexus held 17
  destinations. Wiki (Greater magic cage, 27 February 2026) says the list now includes
  portal nexus destinations. Ours lists those nexus landings too, including Troll
  Stronghold, Weiss, and a diary alternate when the owner has claimed it. Wilderness
  destinations stay on the list struck through; a pick says "You can't teleport people
  to the Wilderness." and "It's not polite." on the next line, leaves the cage up, and
  opens the list again. Boat destinations are left off. The rsprox.net archive has no
  capture of that refusal or of a struck-through cage destination. Cage traps still hold guests
  for the owner to release, drop, expel or teleport (captured menus). Challenge-mode while both modes are off opens "Select an option" /
  "Challenge mode|PvP challenge mode" (rsprox.net 2877 ticks 183-186, 2860 ticks 128-131).
  Challenge mode says "Challenge mode is on." then "Treasure: Coins x N" when the chests hold
  coins (2904 tick 2306; rec 1001168 ticks 115, 209, 242, a guest's view). PvP challenge
  mode says "PvP Challenge mode is on." (2860 tick 143) and, underground, sets Attack on other
  players (2860 tick 208). That Attack is slot 1 on this client, the same slot the combat rings
  use. Either mode ends on the next Challenge-mode click: "Challenge mode
  has ended." (2877 tick 471, 2860 tick 138). Ours: every occupant reads the lines, and no
  "Treasure:" line when empty.

### Mahogany Homes

Amy (Falador), then Marlo, Ellie and Angelo give contracts at the Wiki's tiers for a random
client's home. Each home's hotspots show, per player, broken (Repair: a plank, or a steel bar
for a sink, range or bath), repaired, old (Remove), empty (Build: the Wiki's planks) or the new piece.
The client pays the tier's experience and Carpenter points and restores run energy (the Carpenter's
outfit adds to the experience, see below). Last-tier contract repeats the last tier; Amy's Rewards, and
"Could I see the reward shop?" in her Talk-to, open the shop (673) with the Wiki's prices; the supply crate rolls the Wiki's table. A crate is kept while the
pack holds a stack of its possible loot with no room for more (the Wiki's [Stackable items](https://oldschool.runescape.wiki/w/Stackable_items?oldid=15326148): a full stack acts as a full pack; asking for every roll and the line are ours, as the loot containers of `OpenableItems`). Open spends the clicked crate.

**rsprox captures** (the user's own rev 241/242 runs in `rsprox/mahogany-homes/`: 42 sessions,
143 completed contracts at every tier but Expert, all twelve clients; cited by recording id and tick):

- **Amy's first Talk-to** (20261012T114410 t3706, 20261027T082315 t415): "Hey I'm Amy, how may I help
  you?", the player's three questions and her answers, ending "The clients that I would offer you to
  go help could be in any of those cities, it might be a bit of a journey to get there!". Continuing
  that line sets `con_contract_discussed` and offers "I'd like a construction contract." / "Thanks
  for the information."; the first is followed by "What kind of contract would you like?" and the
  tier menu. Marlo/Ellie/Angelo's later Talk-to, and theirs before Amy, are not captured (ours).
- **Amy's later Talk-to** is not in these captures (no public rsprox recording opens 673; the ones with Amy nearby
  were not read) and follows the Wiki's
  [Transcript:Amy](https://oldschool.runescape.wiki/w/Transcript:Amy) ("Subsequent dialogue"): "What's my current
  contract?" or "I'd like a construction contract.", "Could I see the reward shop?" (opens 673), "How is the company
  doing?", "Why don't you have a construction cape?" (Construction cape worn, trimmed or not) and "Nothing, never
  mind.". The menu's title and the chathead animations are ours; a current contract answers with the captured
  Last-tier reminder instead of the transcript's shorter line.
- **Tier menu** (Contract, op3): "Select an option", `Beginner Contract`, `Novice Contract (Requires
  20 Construction)` ..., `I'll pass actually.`; a tier above the player's level is prefixed `<str>`.
  The pick says "Could I have a/an <tier> contract please?" ("an adept"), and on its continue the job
  arrives as a game message `<col=ff0000>Novice Contract</col>: Go see <where>.` and the line
  "Please could you go see <where> for us? You can get another job once you have furnished his/her
  home." (20261027T082315 t509-514). Last-tier contract (op4) gives both at once (20261108T011509 t626);
  with work unfinished it is "What's my current construction contract?" and "You're currently on
  a/an <col=ff0000><tier> Contract</col>. Go see <where>. You can get another job once you have
  furnished his/her home." (20261029T203602 t7142, 20261031T132042 t30455). Contract with work
  unfinished is not captured and answers the same. `data/mahogany-homes.json` `descriptions` holds
  each client's `<where>` as sent, including Bob's `Bob </col>in`.
- **Hotspots:** Remove plays `human_throw_away` with synth 2097 or 2098 (delay 20), state 3 to 4;
  Build and Repair play `human_poh_build` with synth 938; Build goes 4 to 5 + tier, Repair 1 to **2**.
  Experience lands in the same tick (Novice 48 a plank, 160 a plank repair, 120 a steel repair;
  Adept 72, 190, 120). A job walked up to is done two ticks after the last step, one from beside the piece
  with the click; clicks in between are answered. A Repair or Build walked up to sends `busy` (12393) for its tick (a
  Build: rsprox.com 89146f6b09594e6a90f1fd3e7e9864b5 t9881-9885, 81e28de66a01458eb353b0573a2fc27c t86-89), one from
  beside the piece and a Remove don't. Remove on a piece that is already built has the player say "I think this is fine as it
  is.", after the same wait (8 of 8: 81e28de6 t97-129, rsprox.com c612df1694464d5d98f2df7771e7ff49 t614-648). Live holds
  `busy` while that line is up; not built. A tick after the last job:
  `@mes_hl_gre@<client> seems happy with your work. Talk to him/her for your reward.</col>` (resolved for the chatbox's
  transparency), with a space before `</col>` after a Build and none after a Repair. Read on normal worlds in 23 houses,
  e.g. rsprox.com 28de9193dfed4dd2a12a85b7b14b3ca4 t558-622 and 09f62b3399c74fa9800a659bee914445 t3037-3109. Without
  the planks live's Build opens the furniture window (458; 9065c75d8c8c498494a64238a8045824 t251-260), which is not
  built here: ours refuses with a line. `busy` is sent after the tick's clicks, and not while a window or question is up,
  because a teleport's question ends at any write of it (ours).
  The level for a Build is boostable, the crystal saw's three invisible levels too, and a charge goes only where they
  were needed; a Repair asks no level (Wiki, Mahogany Homes, oldid 15439205, 22 December 2026). A contract's level isn't.
- **Displays:** the eight `con_contract_hotspot_<n>_display` varbits are shared by all twelve homes,
  so live sends a contract's states only while the player is in its home's area and zeroes them on
  leaving (20261108T011509 t486 in, t618 out; every run). The areas in `data/mahogany-homes.json`
  `areas` are the 8x8 zones where captures sent or cleared them, joined with the hotspots' zones; the
  exact edges live uses are not known. After the reward the finished home stays on show until the
  player leaves it (t610-618).
- **Completion** (20261108T011509 t584-602, 143 alike): the player says "I've finished with the work
  you wanted."; continuing it pays, with "You have completed <col=ef1020>N</col> contract(s) with a
  total of <col=ef1020>P</col> points." and the contract experience, and the client answers "Thank you
  so much! Would you like a cup of tea before you go?". The player says "Yes, I'd love a cuppa.", and
  continuing it plays `human_eat`, synth `liquid` (2401), overhead "Aaah, nothing like a nice cuppa
  tea!", the spam line "You drink the tea, you feel energized!" and sets run energy to 100%. P is
  taken as the points held (a purchase between two completions is not captured).
- **Reward shop** (20261012T114410 t3726): Rewards (op5) sends inv 247 with one `burntfish1` per
  entry whose count is its price (400, 800, 600, 200, 350, 25, 500, 2000, enum 2645's order), opens
  673 and enables `construction_contract_shop:confirm` (673:6) slots 0-7. Picking an entry is
  client-side (script 3530); Confirm is created in child 6 at the entry's index, so its click names
  the reward. What a purchase sends back is not captured.

The worklist (one Leagues capture, recording 1863, decoded snapshot `recordings/1863.txt`, header
revision 227.1, transcript SHA-256
`4d6405c839d36cb0563148927df5527f54e22d94980103edc34a3a9ca40242df`, lines 88589–88820, and
20261111T195440 t1024-1039): "Hey, I'm your contractor from Mahogany Homes, what did you want done?",
then one line a piece in hotspot order, "I'd like a Wooden shelf built." ... "I'd like my mirror
fixed.", "an" before Oak ("I'd like an Oak small table built.").
The request vocabulary comes from the
[homeowner transcripts](https://oldschool.runescape.wiki/w/Transcript:Jeff_(Mahogany_Homes)),
not the loc's generic display names (for example, "Shelves"). The other homeowner transcripts
also group duplicate pieces, such as Bob's bookcases/cabinets and Leela's small tables; requests
combine unfinished pieces of the same kind. The exact singular wording after partially finishing
a pair is a template inference, and unrecorded clients/tiers are not claimed as captured wording.
The player question precedes the list. Removed spaces remain on the list until built; completed
pieces disappear from it.

[`Mahogany Homes/Mechanics`](https://oldschool.runescape.wiki/w/Mahogany_Homes/Mechanics?oldid=15141725)
documents fixed client/tier layouts. `data/Layouts.Construction.js` records its 138 table rows as
137 distinct work orders: Expert Larry has a duplicate row. Beginner Norman has two orders
and Tau four; Sarah has two at every tier; Expert Bob and Jeff have two. The shared Beginner/
Novice layouts and the Adept/Expert differences are retained. Equal selection among distinct
documented orders is an inference; neither exact probabilities nor an undocumented third
Expert Larry order are asserted. Every work order the user's captures assigned (137 contracts,
Beginner to Adept, each client) is one of these rows. The Wiki's display-state table is explicitly unverified;
work orders use the active cache's repair/remove states, and removal/building continue using
its empty and tier-built states. Existing saved contracts are not migrated or rerolled, and
both contractor actions refuse to overwrite unfinished work.

Lines not listed above (a client before their contract, the refusals) are ours. The captures
establish sent dialogue and actions, not probabilities or rendered UI. The native regression
is `node --test tests/mahogany-homes-contract-work.test.cjs` after `yarn build` in `server/`.
It loads the real cache and plugins and uses registered NPC/object hooks and dialogue resumes
with seeded players/house ownership; it does not claim walking, login persistence or rendered
client coverage.

### Adding a room

Rsprox captures of picking a room in the room menu (212, rev 229-236):

- **At a door hotspot:** the room list closes and the chatbox asks "Select an option" with Rotate
  clockwise / Rotate anticlockwise / Build / Cancel (Build / Cancel for the one-door rooms:
  portal chamber, throne room, treasure room). Meanwhile the room shows in place: a
  `poh_preview_wall` on each doorway and its furniture spaces, turned with it. Rotating redraws
  it and asks again; Build takes the coins and rebuilds the house; Cancel takes the preview away.
- **From the house viewer:** the viewer shows the room at the spot (varbits 5329-5335, script
  1376), Clockwise and Anticlockwise turn it, Done builds it and opens the viewer again, and
  Cancel goes back to the plain viewer.

Either way the room starts turned so one of its doorways meets a neighbour's. Build or Done (and
moving or turning a room in the viewer) closes the menu and puts up the loading screen
(`poh_loading`, minimap off) with the house style's loading jingle; the house is rebuilt a tick
later and the screen closes the tick after, when the viewer opens again (captures 2591, 2621,
3950; 167 of 187 viewer Done clicks). Rooms built
through a staircase or trapdoor ask Yes/No instead (captures). No room build sends a "You build"
line.

The gateway's official client keeps loc changes across `REBUILD_REGION`, and
`UPDATE_ZONE_FULL_FOLLOWS` restores a zone's loc changes to the locs stored before each change.
Before an instance rebuild, the gateway resets every changed zone whose template chunk the new
scene replaces while the old template is still loaded, so a removed, moved or turned room's
furniture and preview locs are cleared on the old template and nothing carries into the new one.
Unchanged-template zones are reset after the rebuild, before tsps's replay and the ground items,
or a removed POH chair stayed until the player left the house. Resetting a changed zone after the
rebuild would restore the old template's locs over the new template, hiding a new room's
template-chunk hotspots until the next rebuild (issue #8183's outdoor menagerie). The browser
client drops its loc overrides on `REBUILD_REGION` itself. Building mode sends no hotspot loc
packets, as rev 243 normal-world recordings 923728, 923299, 923725 and 930053 show.

Refusals (captures, rev 229-235): "You can't afford to build that room." is a chat line on the
pick, and the room list opens again (recordings 2549, 2572); the rest are message boxes: "You can only build 38 rooms with your Construction level."
(the player's cap), "That room can only be built underground." / "... on ground level.", "You
can't build a room that would have no room to support it.", "Your house is already the maximum
length.". A costume room, portal nexus or menagerie the house already has asks "You can only
build one of those rooms." ("You can only build one menagerie.") with "Move the room here." /
"Cancel."; the move goes through the same rotate menu and is free. If it can't move, the box says
"You already have one of those rooms. " and why.

Moving a room in the viewer refuses with message boxes: "That room can only go underground." /
"... on ground level.", "That room is supporting something else, so it can't be moved.", "You
can't move it above itself. It would fall down.", "You can't put it above that room.".

### Removing a room

Build on a door hotspot into a built room, or Delete in the viewer, asks "Remove the parlour?"
Yes / No (captures, 14 of 16 recordings); Yes says "Room deleted!". The door removes the room on
the far side from the player. "You can't remove a room that is supporting another room." and
"Your house must have at least one exit portal." are message boxes. Yes rebuilds the house behind
the loading screen, as building does (recording 2575).

A room whose stairs lead to another floor first shows a red warning box, then the question
(16 recordings, rev 229-230): "Warning: If you remove this room you may be unable to access the
basement from the ground floor." for a basement room with stairs up (dungeon stairs, the
oubliette's ladder), "... the basement level." for a ground floor room with stairs down, and
"... the upper floor from the ground." for an upper floor hall. The stairs in the room are the
whole condition: in 96 removals over 40 recordings every room with such stairs warned and no
other room did, also with no way left to the other floor's room (2853 t9205) or with other
stairs still leading there (2609 t848, 2621 t3499). An oubliette warns with its ladder (2864
t535) and not without (2859 t87). In recording 2575 the warning at t49 is for the hall clicked at
t46, which stays; the study removed at t57 had its own click at t53 and no warning.

Remove-room on stair furniture (staircases, the oubliette's ladder, the throne room's trapdoors)
removes the room at its other end (rsprox captures: recordings 2551, 2608, 2611, 2613, 2617, 2620,
2621, 2632, 3897 and one of the user's own, rev 229-235): stairs up take the room above, stairs
down the room below, and a spiral staircase asks "Remove which room?" with Room above / Room
below. That room then goes as through its door: its floor warning, "Remove the skill hall?",
"Room deleted!". Message boxes refuse: "You can only do that in building mode.", "There is no
room above to remove." and, on the upper floor's stairs down, "The room below is supporting this
room!". Ours: "There is no room below to remove." mirrors the captured line for the room above;
the garden's dungeon entrance (loc 4529, with the same Remove-room option) removes the dungeon
stairs room below it like the other stairs down, which no recording shows.

### Building furniture

Captures of the build menu (`poh_furniture_creation`, 542 picks in 123 recordings, rev 226-239):

- Each row's text is the name, then four lines whatever the count
  (`Oak chair|Oak plank: 2<br><br><br>`).
- A pick plays the piece's animation with synth 938 (111 of 123 recordings). Without nails it
  takes the materials and gives the XP on that tick; the piece shows a tick later.
- The space decides the animation (`human_poh_build`, `_wall` or `_floor`), not the piece: of the 66 spaces with
  two or more pieces recorded, 65 have one each. In the combat ring's the part clicked decides: the wall gives
  `_wall`, the floor `_floor` (recordings 2770 to 2773). A rug placed from the hall's stairs plays
  `human_poh_build` (252 and 2620), one from a parlour's rug space `_floor` (263). Ours: `_floor` from the hall's
  rug spaces too, which no recording shows.
- With nails nothing goes on the pick, which plays `human_poh_build`; each tick after it uses one nail
  ("You use a nail.", spam), with that animation every tick and the sound every second tick. The last
  nail plays the piece's own animation, takes the rest and gives the XP (recordings 258, 265, 268 and
  2851). The best nails go first (Wiki). Live nails also bend ("You accidentally bend a nail.",
  recording 2594) at a rate neither the captures nor the Wiki give, so they don't bend here; running
  out mid-build says "You don't have enough nails left.". Ours: another pick for that space while the nails
  go in does nothing.
- No "You build ..." line.
- Refusals: "You need a saw and a hammer in order to make furniture." (rev 236), "That can only
  be built by upgrading the previous piece of furniture.", "That can only be built if the hotspot
  is empty.", "You already have a tool store of that level in the room.", and a message box
  listing every material with the missing ones red: "You don't have the right materials: 2 x
  Plank, <col=ef1020>2 x Nails</col>".
- Remove asks "Really remove it?" Yes / No and the Yes is silent (recordings 257, 2594).
- A flatpack installs with the animation and synth 938, no XP or message, and needs a hammer
  ("You need a hammer in order to install flatpack furniture."); a space that doesn't take it says
  "You can't place that there." (recording 2605).

### Estate agent

Captures (rev 229-236): Relocate opens "Select a New Location" with "Rimmington (5,000)" rows;
Redecorate opens "Choose a style:" with "Basic wood - 5,000 coins", "Twisted theme - Twisted
blueprints" for blueprint styles, grey (`<col=5f5f5f>`) while a style can't be picked, Canifis
before Civitas, and Cancel. A pick has no confirmation: the coins go and the agent says "Your
house has been moved to Taverley." or "Your house has been redecorated.", "Your house is already
there!", or "Hmph. Come back when you have 5,000 coins.". Twisted theme first says "Absolutely,
let me borrow your blueprints ..."; leaving it shows "The Estate agent returns your blueprints."
(message box). The Wilderness theme is only listed once it can be used (the captures show it
rarely, so when it shows otherwise isn't known).

A bought starter house is in Rimmington unless a mode answers `construction:starter-house`
{ player, location } with another town's name. A Demonic Pacts league character's is in Aldarin,
as recorded (rsprox 237/01098 at Civitas's estate agent: "I can sell you a starting house in
Aldarin for 1000 coins.", then on Yes `poh_house_location` 0 -> 13 and "Thank you. Go through the
Aldarin house portal ..."). A Raging Echoes character buys in Brimhaven (rsprox 227/01723 and
227/1000359 show both Brimhaven lines and `poh_house_location` 0 -> 5). A move is refused before the coins go when the new town's portal is
somewhere the player may not go (`TeleportHandler.destinationAllowed`): a league character's
house moves only into unlocked areas (Wiki Demonic_Pacts_League/Guide/Construction), with the
league's own "You haven't unlocked that area yet." (no recording has the refusal). Teleport to
House's Cast, like its Outside and the house tablet, goes by the house portal in the house's own
town (`construction:house-tablet`), so a league asks about that town rather than the spell's fixed
Rimmington.

Friend's house on a house portal opens script 109 "Enter name:" (`resume_p_namedialog`). A name
that cannot be visited answers "That player is offline, or has privacy mode enabled." as chat
type 4 (`type=engine`), with the comma (rsprox.net 2567 ticks 309, 327, 355, 476 and 495, rev
229.1, world 367, names `07 corey` and `07_corey`; 2579 tick 1015, Pollnivneach portal 15479,
name `asklg`). Neither capture records whether that player was online or what their private
chat was. A visit that is allowed starts the house load: `minimap_state` 6719 goes 0 to 2 and
synth 984 plays (2568 tick 1784, world 368, the same name `07 corey` after the 2567 refusals;
2822 tick 435 name `grianndn`; 2529 and 2530 name `ttoz`; 3951 name `c5`). Those successes also
do not record the host's private-chat setting. 2568 ticks 1785-1786 and 2822 ticks 436-437
put the visitor in the house, and neither recording ever shows the named host as a player, so
the owner need not be inside. An owner found online is refused with that same privacy line
when `canReceivePrivateMessageFrom` is false, which is private chat Off, and is visited when
private chat is On, or when it is Friends and the visitor is on the owner's friends list.
The ignore list uses that same check; no visit capture covers Friends or the ignore list.
A house in another town answers "Their house is in Rellekka." (272 tick 28, Yanille portal,
name `z-kris`) or "Their house is in Prifddinas." (1579 tick 996, name `dono`). Ours, with no
capture: an owner who does not own a house still gets "That house is unavailable or its owner
is not accepting guests."

The exit portal's Lock and Remove board advert (rsprox captures local 1001005, local 1001008 and
248, rev 229): Lock answers on the click's tick in a message box, "Your house is now locked to all
visitors." or "Visitors can now enter your house.", and sets `poh_house_locked`; a guest gets "You
can only lock your own house." (message box). Remove board advert asks the board's "Remove your
advert?" (Yes. / No.); Yes says "Your house is no longer being advertised.". A guest gets "This is
not your portal to configure." and an owner with no advert up "You are not currently advertising
your house." (both game messages).

**A guest's drops** (`DropWarning.Construction.js`; rsprox.net recs 2529 and 2530, rev 229, the same
guest and host on two logins): Drop in someone else's house asks first, in a message box: "Are you
sure you want to put that down in \<owner>'s house? If you are expelled you will not be able to recover
it.", then "Select an option" with "Put it down." and "Don't put it down.". The first drops the item
(2529 ticks 2696-2700, 2530 ticks 1828-1834). Later drops in that house don't ask, after leaving and
coming back too (2529 ticks 2718, 2838 and 2874), until the guest's next login (2530 tick 936).
Walking away from the box keeps the item, and the next drop asks again (2530 ticks 936 and 1828).
The owner's own drops don't ask. An item that has another warning too, such as the valuable item
one, asks both in turn. Ours, not recorded: "Don't put it down." only closes the box, and a yes
counts for that owner's house alone.

**The owner logs out.** Live (rsprox.com
[5b9207d6c0634e9f9c5525b89a48e311](https://rsprox.com/recordings/5b9207d6c0634e9f9c5525b89a48e311/?from=1255#t1255)
tick 1255, rev 242, world 330 normal, house-party world) sends the guest a message box
"The house owner has logged out.", then rebuilds them outside: the recorded guest lands at
(2953, 3221, 0) by the Rimmington portal they entered from at tick 23. The Wiki's House party
page says the same: if the house owner logs out, guests are kicked out. Kick and Expel Guests
still take the guest out. No public recording contains "The house owner has expelled you."
(rsprox.com and rsprox.net message searches, and the local transcripts, only have the guest-drop
warning "If you are expelled you will not be able to recover it."), so that chat line is not sent.
If the owner walks out of the
house, guests stay (Wiki: Player-owned house, Guest access: "Guests will remain in a house if
the host leaves."). Manual play confirmed the owner-logout box and the guest being taken out.
The recording does not say whether the owner clicked Logout or lost the
connection; this server uses the same path for both. Ours: guests land on the house portal
tile (Rimmington 2954, 3224), the same exit as leaving, not the recorded nearby tiles; the
message box is opened after the guest is moved out, because leaving the house closes the
chatbox. Verified by `server/tests/construction-owner-logout.test.cjs`.

A new house's save lists its garden's exit portal by hotspot only; loading a house now places
such furniture, so the portal shows, and you arrive in front of it.

Costume room storage (`Storage`): Open on a treasure chest, toy box or fancy dress box plays
`human_openheavychest`, on an armour case or magic wardrobe `human_openhighcupboard`, both with
sound 62. The furniture shows its open loc (`poh_cos_room_<piece>_open_<wood>`, options Search and
Close) a tick later and the storage opens a tick after that, Bank PIN first if one is set. Search on
the open loc opens the storage at once; Close plays `human_closechest` or `human_closehighcupboard`
with sound 60 and shows the closed loc a tick later. The cape rack has no open loc and is searched
as it stands. The treasure chest reopens on the tier last picked, in any chest, and the interface
keeps its search and scroll when the same storage reopens, upgraded or not (rsprox captures 229/2803,
229/2808, 229/2812, 229/271). Ours: the open state isn't saved, an upgrade builds the piece closed,
and the remembered tier lasts until logout.

Goblin decorations (`GoblinDecorations`, item `xmas20_decor`): in building mode, use on POH
curtains, a limestone/marble fireplace, a pool, or a spirit tree / spirit tree & fairy ring draws
the Christmas locs (`xmas20_poh_curtains_*`, `xmas20_poh_fireplace_2` / `_3`, `xmas20_poh_pool_*`,
`xmas20_poh_spirit_tree` / `xmas20_poh_spirit_ring`) and leaves the item in the inventory, with
"You decorate the Curtains/Limestone fireplace/... using your goblin decorations." Outside
building mode: "You must be in building mode to try installing furniture." A clay
fireplace answers "Only ordinary logs can be used to light the fireplace." Remove-decorations
needs building mode ("You can only remove this kit in building mode."), then "Remove
decorations?" (Yes - remove it. / No - leave it.) and clears the look with
"You carefully remove the decorations from the Christmas curtains/Decorated limestone
fireplace/..." Evidence: rsprox.net
[260](https://rsprox.net/download/260) (curtains) and [261](https://rsprox.net/download/261)
(limestone fireplace), rev 229; marble, pools and spirit trees match that pattern (no separate
public capture; user). The item is not consumed (user). One use or remove updates every
compatible piece of that category in the house (all curtains, all stone/marble fireplaces, all
pools, all spirit trees). The choice is saved on the house as `goblinDecorations`
(`curtain`, `fireplace`, `pool`, `tree`). A piece of a chosen category is drawn with that look,
including one that was built or loaded without it. Varbits `xmas20_curtain` / `xmas20_fireplace` / `xmas20_pool` /
`xmas20_tree` follow whether that category is decorated. Decorating and removing then reload the
house behind `poh_loading` with that style's loading jingle. Frozen pools keep Drink;
Christmas-Spirit Tree keeps Travel. A decorated limestone fireplace Lights to `xmas20_poh_fireplace_2_lit` (rsprox 261 ticks 386-391). Not done: the decorate animation.

League house kits (`Ornaments`): in building mode, the Trailblazer Reloaded rejuvenation pool
scroll used on an ornate rejuvenation pool is consumed and restyles every ornate rejuvenation
pool in the house (`league_4_poh_pool_rejuvenation`). The choice is saved as
`leagueDecorations.pool`. A newly built or loaded ornate pool takes that look. Revert on any
fiery pool clears the theme from every ornate pool and returns one scroll. Varbit
`poh_decor_leagues_4_pool` follows the house. Removing a garden returns the scroll only when no
ornate rejuvenation pool is left. A save from before the house-wide flag, with more than one
fiery pool, gives back every extra pool scroll when it loads. The Raging Echoes spirit tree, scrying pool, portal nexus and
marble portal scrolls stay one piece per scroll: use consumes it, Remove gives it back. After a
view on a decorated scrying pool, the player returns to the house entrance portal. A decorated
marble portal keeps its look across a logout. An undirected portal stores no `ornamentPlain`.

The Raging Echoes rug and curtains are ordinary furniture (Wiki: Raging echoes rug (Construction),
Raging echoes curtains (Construction); cache rows 5528 and 5538). The rug is 73 Construction, 82
experience, 4 bolts of cloth and a Raging echoes rug (item 30554); the curtains are 65, 487
experience, 3 mahogany planks, 3 bolts of cloth and Raging echoes curtains (item 30557). Each
menu row is listed like any other piece, and greyed when the League item or the other materials
are missing (rsprox 260, 258, 2635, 252 and 2609). Building fills the rug or curtain spaces of
the room being built in. Every kind of curtain plays `human_poh_build_wall` (rsprox 258 and 260). Remove returns only the
League item. Deleting the room gives that item back once per hotspot. The rug also
goes on a hall or dungeon stair space. The rug's three locs follow the hotspot pieces: `56078`
on the centre, `56077` on the edge, `56076` on the corner (rsprox 2610). A walled
League curtain draws `poh_wall_deco_league05` (rsprox 258).
Goblin decorations do not restyle League curtains. The dungeon corridor and junction still have
no rug space.

The Deadman rug is ordinary furniture on the same rug and stair spaces (Wiki: Deadman rug; cache
row 5527 `poh_rug_deadman`). It is 28 Construction, 283 experience, 4 bolts of cloth and an
Armageddon rug (item 29619). The cache rug hotspot lists it after the opulent rug and before the
Raging Echoes rug; the stair hotspot lists it after the staircases and before the League rug.
The League hall rug space does not take it (cache `league_rug_hotspot`). Building fills that
room. Remove returns only the Armageddon rug. Wiki: deleting the room does not return it. The
three locs follow the hotspot pieces: `54116` on the centre, `54115` on the edge, `54114` on the
corner. Examine: "A rug adorned with the icon of Deadman." rsprox 229/00263 t4761-t4768: Remove
returns item 29619 once and the menu lists the Deadman rug after the opulent rug, level 28, 4
bolts of cloth and the Armageddon rug; rsprox 225/01579 t1026: locs 54114-54116 on rug spaces.
Wiki: deleting the room does not return the rug; no recording shows that case.

Pools of restoration to ornate rejuvenation (RejuvenationPool plugin) play `poh_pool_drink`
when drunk from, with no message or sound (captures).

Chapel lamps (`Altars`), from rsprox captures 230/2850, 227/86 and 227/572: Light on a torch or
candlestick needs a tinderbox, says "You light the torch." (also for candlesticks), plays synth
2596 and leaves the lit loc, which goes out after 262 ticks (230/02850 t5357-5620, t5387-5649: steel
torches at 99 Firemaking) or when building mode is turned on, which reloads the house (230/02850: a
wooden torch lit at t6128, a steel candlestick at t6195 and a gold one at t6313 are unlit at t6165, t6282
and t6386, after building mode went on at t6163, t6280 and t6384). Light or Re-light on an incense burner uses one clean
marrentill: "You burn some marrentill in the incense burner." (spam), synth 2066, the lit loc, with
`human_light_torch` for both. Neither gives experience. Refusals: "You can't light that in
building mode.", "You need a tinderbox to light the fire." and "Incense burners must be lit with
Marrentill.". Ours: the Wiki's Firemaking 30 for burners and its message, the order of the
checks after building mode, and the torches' 262 ticks at every level and for the wooden torches and
candlesticks. Lit incense burners are left lit when building mode goes on (no recording shows it), and the
recordings show nothing for turning building mode off or for leaving and coming back, where nothing can be lit.

Bedroom mirrors (`Bedroom`), from rsprox capture 229/2610 (building mode on): on the oak shaving
stand and every dresser, Haircut opens the makeover interface on hair (the hairdressers' open,
`docs/makeover.md`, through the `makeover:open` event) and Preen plays `poh_pose_at_dresser` with
one of five held player lines, each with its own chathead anim ("Looking good!" 567, "Do I look
okay?" 575, "How about this?" 554, "Hmm, how do I look?" 588, "Hmm..." 592), then three ticks
later "Select an option": "Change hair", "Change facial hair" (each opens that category) or
"Finish". World clicks during those three ticks are dropped, not replayed after them (a second
Preen at t7389 got no response, and the menu came at t7390, three ticks after the first). Preen on the plain shaving
stand is only "Looking good!" (567) with a continue. Ours: Shave opening facial hair (no Shave click
is recorded; the hairdressers' Shave and Preen's "Change facial hair" both open it), the
hairdressers' hat refusal applying here, guests using them, and a walk click during the wait being
dropped like the rest (no walk-off is recorded).

Bedroom wardrobes (`Bedroom`), from rsprox capture 229/2610, the look read from player_info
(the transcriber's appearance filters): Change-clothes on the shoe box, drawers or a wardrobe plays
`human_openheavychest` (shoe box, drawers) or `human_openhighcupboard` (wardrobes), the loc anim
`poh_wardrobe_wooden_open`, `poh_drawers_open` or `poh_wardrobe_open`, and synth 96. Next tick
the player steps one tile further from the furniture, the camera moves two tiles to that step's
left (height 300) and looks at the player (height 250), and "Select an option" offers the tier's
changes: shoe box shoes; oak drawers + hands; oak wardrobe + sleeves; teak drawers shoes, hands,
torso style, sleeves; teak wardrobe Change top and shoes; mahogany Change top, legwear style and
shoes; gilded Change top and Change legwear. Change top opens torso style, sleeves, top colour,
hands and Back; Change legwear opens legwear style, legwear colour, shoes and Back. Each change
applies at once with synth 942, is kept, and re-sends the menu: shoes swaps the two shoe kits and
picks one of the six shoe colours at random; hands swaps the two hand kits; sleeves, torso style
and legwear style step to the next kit in id order and wrap (sleeves 26-32, 84-88, 260, 263, 264;
legwear 38-41, 100-104, then 36); top and legwear colours step through the 29 colours and wrap.
Top colour answers a tick later with no sound. Finish, or leaving the menu any other way (walking
off, as recorded; a teleport, Escape or another dialogue, ours), resets the camera. Ours:
the kit lists past what was recorded (the character designer's kits below the newest batch, ids
248 and up, plus the recorded 260, 263 and 264), female kits (the recording is a male player),
staying put when the tile behind is blocked, and guests using it.

Chapel instruments (`Altars`), from rsprox capture 230/2849, every click in building mode (which
doesn't refuse Play): Play on the windchimes plays `human_use_windchimes`, loc anim `windchimes`
and synth 2225; on the bells, `human_use_windchimes`, loc anim `musical_bells` and synth 932; on the
organ, `human_use_chapel_organ` and jingle 72 (25,860 ms), which each click restarts. No message,
interface or delay. Ours: the loc anim goes to everyone in the house and the synth only to the
player who plays (a plain `synth_sound`); no guest was recorded.

Heraldic wall decorations and shields (`Heraldry`). Wiki (Heraldic crest, Oak/Teak wall decoration,
Gilded decoration, Round/Square/Kite shield (Construction)): oak, teak and gilded decorations and
the three shields show the owner's family crest from Sir Renitee. A new crest shows from the next
house load; a house that is already loaded keeps the old crest (checked on live). Each piece is
16 cache locs in crest order (`poh_decor_oak_*` 13798-13813, `poh_decor_teak_*` 13814-13829,
`poh_decor_mahogany_*` 13782-13797, `poh_round_shield_*` 13734-13749, `poh_kite_shield_*`
13750-13765, `poh_square_shield_*` 13766-13781), not a multiloc. Live keeps the crest in varbit
`poh_house_logo` (2189, bits 10-15 of varp `poh_house_data` 738; rsprox 9c422a56 t1659 sets it
0 -> 2 for Asgarnia), but no clientscript reads it and no loc or NPC transforms on it, so the
drawn loc is the server's choice; we do not send the varbit. `furniture.json` keeps the cache default loc (Arrav on the wall decorations, Dragon
on the shields); drawing remaps to the owner's `sir-renitee:crest`. Guests see the owner's
crest. With no crest assigned the cache default is drawn. rsprox.com's loc database has no
capture of these locs. Ours: building them without a crest is still allowed (the Wiki says a
crest is required; the refusal line is not recorded).

Heraldry stands (`Workshop`), from rsprox capture 229/2599 (the pluming stand, then the banner
easel built in its place): Make-helmet on the pluming stand, and Use on either easel, opens "What
would you like to make?" (the list menu) with the seven heraldic items, the ones that stand
can't make struck through and answered with "You can't do that here.". The pluming stand
makes the three helmets, the banner easel all seven. A helmet or shield replaces the plain full
helm or kiteshield with the crest's `poh_helmet_<crest>` / `poh_shield_<crest>` (`_adamant`,
`_rune`), plays `human_use_armour_repair_stand` and gives 37.5 (helmet) or 40 (shield) Crafting
xp; a tick later "You make a helmet in your colours." or "You make a shield with your symbol
on." and synth 2103. The banner starts a tick after the pick: `human_use_painting_stand`, a plank
and a bolt of cloth into `poh_banner_<crest>`, 42.5 xp, then "You make a banner with your
symbol on." and synth 2104. Without the helm, an item box with it says "You need a steel full
helm."; without the banner's materials, "You need a wooden plank and a piece of cloth.". The
crest is the one Sir Renitee assigned (`sir-renitee:crest`). Ours: the shield easel's list
(helmets and kiteshields, as the Wiki says; no recording uses one), the levels (Wiki: 38, 43, 48)
and their refusal, the no-crest refusal (the Wiki's "You must speak to the chief herald of
Falador before you can make heraldic items."), the kiteshield's missing-item box (as the
helm's), the banner's 42.5 xp (one make, shown as 42), and guests using them.

Already there before this page: portal chamber and nexus teleports, altars and incense burners,
spellbook and occult altars, pools, costume room storage, servants, the Estate agent, guests and
adverts, house options, the house viewer, chairs.

Moving the house to Hosidius needs a visit to Great Kourend first, and Aldarin a visit to
Varlamore (Wiki). The cache's `zeah_playerhasvisited` and `varlamore_visited` varbits are not
saved (the Kourend quest's boat ride and the quetzals' first Fortis landing set and resend them,
and `AreaUnlocks.LeagueMode` also gives it to a league character born in Varlamore), so `House`
keeps `visitedKourend` / `visitedVarlamore` in the house save from `onPlayerMapSquareChange`,
which fires once per 64x64 map square crossed. It is a global hook because both regions span
hundreds of map squares, the case `docs/agents/areas.md` gives it for; the estate agent also
accepts either varbit if a quest ever sets it.

### Servants

When the owner enters, the hired servant appears on a random open tile of a built room,
including the basement and the upper floor. The pick chooses a built room and then a tile
of that room, and retries a blocked tile, or an open tile with no step to a neighbour, a
fixed number of times. The house tiles are not listed. Call Servant still brings the servant
to the player, including when the owner is sitting on a chair. After that the servant wanders
with a radius equal to the house width, so the spawn tile does not cap how far they walk.
Wander destinations and wander steps stay on built rooms of the current floor, so a garden
does not open onto the unbuilt filler. After a room edit in building mode, a servant left
outside a built room, or on a blocked tile after a room is removed, is placed on a load tile
again. A guest entering rebuilds the house too, and that rebuild leaves the servant where a
call or carried goods put them, including on a seated owner's chair. Guiding a guest,
carrying goods and a call keep the servant where that work puts them. Walking up to a guest
pauses the wander until they are reached. Guests stay when the owner leaves (walks or teleports
out), and the servant stays with them: held goods go to the owner's bank, any errand or
unfinished meal is cleared (a servant out on an errand returns to the house for remaining guests),
and the house and servant clean up once the last guest leaves (owner logout still expels guests
with `"The house owner has logged out."`). Visiting another house while the first house still
stands preserves house drinks held in the visited house. No recording shows a servant using the
stairs while watched, so wandering stays on one floor.

`Servants` speaks each servant's own lines, kept in `data/servants.json` by the cache name of
the NPC (`poh_servant_dogsbody` Rick, `_waiter_woman` Maid, `_cook_woman` Cook,
`_maitre_d_man` Butler, `_demon` Demon butler) and the situation. A situation a servant has
no line for is left out and the flow goes on without it; the file's `_wiki` lists name the
lines that come from the Wiki transcripts rather than captures.

From rsprox recordings 303-311 and 2930-2947 (all revision 230), except where a line says
Wiki:

- Guild: greeting, then "What can you do?" / "Tell me about your previous jobs" / "You're
  hired!". The level refusal is the servant's line (Wiki). A missing second bedroom is a
  message box; so is "You already have a servant." (Wiki, a `tbox` like the bedroom line). With
  no coins and a money bag built, the player says "...you should find some in a bag in the
  bedroom. How's that?" and the servant refuses; without a bag the player's line is the Wiki's
  "...can I owe you? I'm good for it, honest.". The Chief servant's first option is "Tell me
  about servants." or, with a servant, "I'd like to dismiss my servant, please.".
- While tea or drinks are being made the servant works in the kitchen (recording 2931): no
  second order or errand is taken. Ours: Talk-to does nothing then, and a call says "The
  servant is not back yet.". Dinner frees the servant once it is on the table.
- `poh_servant_pay` is 16 on hire; an errand takes 2, tea 1, dinner 2, sending held items
  back 1, drinks nothing. Tea is charged before the kitchen check (Rick still says he can't
  work without the equipment); dinner checks the dining table first. At 0 the servant asks
  for the wage on its return and on every talk; a money bag holding the wage pays it on the
  return with "Your servant takes some payment from the money bag. N coins remain.".
- `poh_servant_lasttasktype`: 1 bank, 2 un-note, 3 fetch, 4 sawmill. Talk-to offers
  "Repeat last task?" with "<kind>: N x <item>" while the item is still where the task takes
  it from; else the servant's greeting (or "You rang" from the bell) and the menu
  "Serve... / Go to the bank... / Go to the sawmill... / Greet guests / You're fired".
  Hiring pays on the continue of "You're hired!" and the hired line then closes on one
  continue (rsprox 305 ticks 111-112). The Chief servant's "Can I hire a servant?" answers
  match the Wiki transcript and recording 2947.
- The Demonic pacts demon butler scroll (Wiki transcript) is Read, then "Read and consume
  the scroll." consumes it and says "You may change the Demon Butlers appearance by talking
  to them inside your Player Owned House." A Demon butler whose owner has read it offers
  Outfits. The Wiki lists Outfits as a sixth house option; the chatbox prompt holds five, so
  the menu pages as three and "More options...", then the rest and "Previous options...".
  That paging is the usual chatbox rule; no butler capture shows it. Outfit lines are the
  Wiki's, including "chaning" and "You wish is my command", with sir, madam or neither from
  the player's pronouns. Chatheads are ours. The Leagues VI form is NPC
  `poh_servant_demon_leagues_6` (15711). Unlock and the worn outfit are also sent as varbits
  `league_6_butler_unlocked` and `poh_demon_butler_cosmetics` (1 while that form is worn; the
  worn value is inferred from the two-bit varbit, not captured). The house NPC is spawned as
  the base Demon butler and the saved outfit is a transformation, so Default appearance returns
  it to 229. Outfit address uses the player's pronoun choice. The Wiki marks both last outfit
  lines as the end of the dialogue; one continue of "You wish is my command" or "Of course not
  sir. Whatever you require." changes the outfit and closes the chatbox.
- Fetch: the player's line, the bank PIN if not yet entered, the servant's reply, then the
  pages "Wooden planks..Mahogany planks", "Soft clay..Cloth", "Gold leaf..Magic housing
  stone", each ending in "More..." (the last back to the first).
- An item used on the servant: bones are refused in the servant's words; notes ask
  "Yes / No, just take it to the bank. / No, never mind."; logs on a sawmill servant
  "Sawmill / Bank / Never mind"; anything else "Yes / No". A full bank is answered before the
  amount, an amount of 0 after it. Sawmill: the servant names the fee, then
  "Convert the planks for N coins?".
- Tea is offered 40 ticks after it was asked for, with "Yes please / No thanks / Actually I
  don't want any"; drinks with "Yes please / No thanks / Something else". Ours: drinks after
  27 ticks.
- Guests (recordings 911210, 911211 and 911214-911218, world 367): a servant told to greet
  guests sets off towards one two ticks after they arrive, bows and speaks; Talk-to, or an item
  used on the servant, opens the same talk. Rick asks "Shall I take you to the guvner?" with
  "Lead on. / I'll find my own way. / Can you show me out?"; the Maid, Cook and Butler say good
  day with "Thank you / Can you show me out?". When the owner is in the same room as the guest,
  the Demon butler says "May the great powers smile upon you, honoured guest!" with "Thank you /
  Can you show me out?" (911217). When the owner is in another built room (Wiki: Servant;
  dialogue samples on [chisel.weirdgloop.org](https://chisel.weirdgloop.org/dialogue/content/21876),
  [39541](https://chisel.weirdgloop.org/dialogue/content/39541),
  [44843](https://chisel.weirdgloop.org/dialogue/content/44843),
  [32355](https://chisel.weirdgloop.org/dialogue/content/32355) and
  [24653](https://chisel.weirdgloop.org/dialogue/content/24653); chatheads on the room greeting
  and own-way reply are ours), the Demon butler names the owner's room and offers "Lead on. /
  I'll find my own way. / Can you show me out?"; "I'll find my own way." is answered with "May
  the dark gods speed you on your noble quest!". Being shown out is black on the last continue
  and outside two ticks later. "Lead on." sets the guest and servant down beside the owner two
  ticks after the black, and a greeting servant returns to the entrance six ticks on; for an
  owner inside a combat ring or on a balance beam, the Demon butler lands the guest on the
  nearest open tile outside it while Rick still refuses. A raised throne-room cage or an active
  trapdoor fall refuses both "Lead on." and "Can you show me out?". Ours: a servant on another
  floor comes straight back to the entrance, one who cannot reach the guest in 30 ticks gives
  up, one whose wage is due says "The servant is busy.", and the combat-ring/held-guest guards
  have no public recording. After the owner has left, talking to a servant (or using an item on
  them) tells the guest the host is away and still offers "Thank you / Can you show me out?";
  Rick and the Demon butler refuse "Lead on." if the owner has left (including mid-fade), and an
  active arrival approach or return to post finishes while the owner is away. The Demon butler's
  host-left lines ("It seems that your host has left the house, {sir}." and "I regret that my
  {Lord} {owner} is currently away from home.") are from the same dialogue samples (chatheads are
  ours); the other four servants' host-away lines are ours.

Not covered by either source: the Maid's and Cook's in-house greeting and "You rang", the
wage demand of Rick, the Maid and the Cook, a full-inventory line other than the Demon
butler's, a servant's choice of drinks for a guest (911212 ticks 2392-2401 shows Rick offering one,
not built), and a live capture of a servant talking to guests while the owner is out of the house
(the non-Demon host-away lines and the host-absent menu are ours).

### Boss lair display

`BossLair.Construction.js`, with the jars in `Storage.Construction.js` (rsprox captures 2909,
rev 230; 3897, rev 235; local 1001171, a guest):

- **Jars** opens the costume-room storage on enum 3300 (one row per jar, 16 in rev 242):
  `poh_costumes_init` gets 3300, whether the viewer may change it (owner only), and the reset
  flag. Ours: removing the display is refused while it holds a jar, like the costume room;
  live asks "Really remove it?" with a jar inside (2909 tick 2481) and what Yes does with the
  jar is unrecorded.
- **Configure** opens the list menu (`menu`, script 217) titled "Choose a lair": `Empty`, then
  each lair in enum 3300's order, struck through (`<str>`) unless its jar is stored. A stored
  lair or Empty: the player does `human_pickuptable` (832) with area sound 2942 (delay 10,
  range 7) and the display becomes that lair's loc (`poh_display_*`, saved as the furniture's
  `displayObjectId`) a tick later. A lair without its jar opens a message box, "The display
  does not contain the jar of that creature.", and the menu again after it (2909 tick 5214).
  Picking what the display already shows (a lair, or Empty when blank) opens a message box,
  "It's already in that state.", with no reach (2909 tick 4739).
- A guest's Configure: "You can only configure the display in your own house." Their Jars
  opens the storage to look at only.
- Taking out the shown lair's jar closes the storage, the player reaches in with the same
  animation and sound, and the display is blank a tick later (3897 tick 1092).
- The boss must also have been killed once (Wiki), by Combat Achievements' kill count; for
  Vorkath a kill of the post-quest form (8061), which the display records on its death, since
  that count also counts every quest-form (8060) kill; a player Dragon Slayer II never marked has
  only met 8061, so their count still answers.
  Phosani's Nightmare's kills count for The Nightmare. Ours: the refusal, a message box "You
  haven't killed that creature yet." with the menu after it, like the missing jar's; no capture
  shows one.
- Ours: the Shellbane Gryphon and Mad Angel menu labels (the Wiki's names; no capture lists
  them).

Quest list (`QuestList`): Read on `poh_quest_list` opens `questdisplay` (473) and runs script
5997 with the house owner's name, their quest points, and one digit per cache quest id
(rsprox.net 2914 ticks 15-19, rev 230.1, world 367). Script 1412 colours 1 not started, 0
started and 2 completed. The capture is the owner reading their own list: every digit is 2
and the points are 321/321. The digits come from the server, so a guest sees the owner's
progress. Wiki: [Quest list (Construction)](https://oldschool.runescape.wiki/w/Quest_list_(Construction)).
Remove stays the usual furniture Remove. Manual play confirmed Read.

Fireplaces (`Fireplaces`): Light on a clay, limestone or marble fireplace, including a
goblin-decorated limestone or marble one, needs ordinary logs and a tinderbox. Building mode
refuses with "You can't light the fire in building mode." (rsprox.net 261 ticks 84/86, rev
229, world 367, activity `-`; 262 the same day). Using teak logs on the fireplace says "You don't have any normal logs to light a fire with."
Light with no normal logs says the same line, and Light with normal logs but no tinderbox
says "You need a tinderbox to light the fire." (live confirmation). Using a tinderbox on the
fireplace still says "Only ordinary logs can be used to light the fireplace." (261). A successful
Light plays `poh_fireplace_light`, consumes one ordinary logs, plays synth 2596, then about
five ticks later spam "You light the fireplace.", draws the lit loc (plain loc + 1, or the
decorated loc + 1) and gives 80 Firemaking (262 ticks 151-158 limestone 6782 to 6783; 261
ticks 386-391 decorated 40774 to 40775). The tinderbox stays. Recorded burns lasted 107 and
131 ticks; ours last 100-139 ticks (Wiki: 1-2 minutes). The Wiki furniture pages give 80
Firemaking; the general Fireplace page's "equivalent to burning logs" (ordinary logs 40)
disagrees with the recordings, and the recordings win. Clay lighting follows the same Light
option and Wiki clay page; no separate clay Light capture. Wiki, not
captured here: marble goes out in building mode; any fireplace goes out when the house is
empty. A guest leaving while others remain keeps the fire. Manual play confirmed lighting.

Beehive (`Beehive`): Release-bees on a Forestry garden beehive says "You release the bees...",
plays `human_pickuptable`, spawns `forestry_poh_bees` on the player's tile and plays area
sound 3046 range 3 (rsprox.net 2822 tick 459, rev 230, world 367, activity `-`, 9 Apr 2025).
While the swarm is out, another Release-bees asks "The bees are still at large. Return them
to their hive?" with "Return the bees." and "Leave the bees to roam." (tick 534). Return
says "You guide the bees back to their hive." and despawns them (tick 589). Adjacent bees
sting for 0 with `human_unarmedblock`, `forestry_poh_bees_attack`, synth 7529 and the
overheads "Not the bees!" or "Ouch, that stings!" (ticks 464 and 469). The swarm despawns
after 50 ticks (ticks 459-509). Across the four swarms in 2822, every one-tile crawl stayed
within 4 tiles of the tile the swarm spawned on in that room; the first swarm reached 4 at
tick 476. Jumps of 5 or more tiles happen as the player changes rooms, so they are not a
roam distance. The bees spawn with wander radius 4. Examine
"These bees don't look very happy." is the cache examine (tick 603). Wiki
[Agitated bees](https://oldschool.runescape.wiki/w/Agitated_bees) also lists "Aah!", which
2822 did not say. The sting cooldown is 5 ticks, matching the capture gap, and the swarm
despawns when the house is empty. Building mode and a guest Release-bees are uncaptured and
currently allowed. Manual play confirmed the swarm.

## Not done yet

- Fish trophy experience the Wiki doesn't list (haddock and orangefin on teak use the
  mahogany values).

## Testing

Developer commands:

- `::housemats <furniture or room>` gives what building it needs: its materials, a hammer and
  saw, and a tinderbox for burners; a room gives its cost in coins. A name matching several
  pieces (the head and fish "Teak display") lists them, and their keys work too
  (`::housemats HEAD_DISPLAY_TEAK`). An upgrade says what it needs built first.
- `::deletehouse` deletes your house, taking you and any guests out of it, so you can buy a new
  one from an Estate agent.
- `::maxhouse` replaces your house with one of every room (27; not the League hall), each space
  holding its highest-level piece (the garden keeps the exit portal). The ground floor grows from
  the garden with every room's doorways meeting a neighbour's, the halls' upper halves stand over
  them, the dungeon stairs under the skill hall and the oubliette under the throne room, and the
  dungeon grows from the stairs. The portals and nexus are directed, the cape hanger holds a max
  cape, the trophy displays show Vorkath's head and a swift marlin, and the prize chest holds
  100,000 coins. Levels, room counts and house size are ignored. `::restorehouse` brings back the
  house it replaced.
- `::creativehouse` toggles free building, kept across logins. While it is on, furniture built on
  a hotspot and rooms (from a door, the house viewer or stairs) need no Construction or second
  skill level, tools, materials, nails, water or coins, go in at once, and give no experience.
  Room counts and house size follow level 99; the layout rules (doorways, supports, ground-only
  rooms) and upgrade chains still apply. Workbench flatpacks still cost their materials.

`::hotspots` (developer) lists the build hotspots of the room you stand in, with their tiles, so
furniture can be built with the agent MCP: `object_option` Build on the hotspot, then
`send_packet` `dialogue_continue` on 458:2 with the menu choice (1-based) once 458 is open. Rooms
are picked from a door hotspot the same way with 212:4 and the room id, then built with
`dialogue_choose` "Build" (or "Rotate clockwise" first).

## Carpenter's outfit

`construction/CarpenterOutfit.Construction.js`. OSRS Wiki (Carpenter's outfit): helmet +0.4%, shirt
+0.8%, trousers +0.6%, boots +0.2% Construction experience, and +0.5% more with all four worn
(2.5% in all). The Wiki describes it as a boost to the experience received when training
Construction, names the Mahogany Homes contract experience (since 19 June 2024) and the
shipwrights' workbench (since 26 November 2025), and excludes the experience Barlak pays for long
and curved bones. Each piece counts on its own. Here it applies to the Construction experience of
furniture built in the player-owned house, workbench flatpacks, staircases, Mahogany Homes and the
shipwrights' workbench; a piece's second skill (Smithing, Runecraft, Farming) is not boosted. Plugins
outside Construction ask for the multiplier with the `construction:outfit-multiplier` custom event
(`{ player, multiplier }`); the shipwrights' workbench does. Tested in `tests/carpenter-outfit.test.cjs`
and `tests/shipwrights-workbench.test.cjs`.

## Crystal saw

`items/CrystalSaw.plugin.js`. OSRS Wiki (Crystal saw): carried in the inventory (it can't be wielded)
it lets the player build furniture up to 3 levels above their Construction level. Only builds that
take a saw and a hammer count, flatpacks made at a workbench included; rooms and garden plants (the
watering-can builds) don't. It has 28 charges, 56 with the medium Western Provinces Diary, and one
goes per piece that needed the boost; with none left the saw reverts to its seed, which the singing
bowl sings back into a full saw. Check says "Your saw has # charges left." (rsprox captures,
recordings 260 rev 229 and 310 rev 230, a game message on the click's tick).

House asks for the boost with `construction:level-boost` (`{ player, buildable, boost }`, see
`House.furnitureLevel`) and emits `construction:level-boost-used` (`{ player, buildable }`) from
`useMaterials` when the Construction level alone was below the piece's. The charges used are a
player attribute (`crystal-saw:charges-used`). Ours: the line shown when the saw reverts; the
Sailing facilities and boat parts, STASH units and the Hallowed Sepulchre bridge don't use the
boost yet. Tested in `tests/crystal-saw.test.cjs`.
