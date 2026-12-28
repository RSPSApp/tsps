# Minigame and home teleports

The Minigame Teleport spell (all four spellbooks) and the home teleports (Lumbridge, Edgeville, Lunar, Arceuus) share the long "home teleport" cast. Built from the OSRS Wiki ("Minigame Teleport", "Home Teleport") and two live OSRS captures (rsprox): a Nightmare Zone teleport, and a Rat Pits teleport followed by a second cast on cooldown.

## What OSRS sends

**Casting Minigame Teleport** (`magic_spellbook:teleport_minigame_arceuus`, 218:9 in the live game; our cache, revision 237, has the spell on 218:8 for every spellbook, so the server matches it by its cache name):

- varbit `busy` (12393) = 1;
- the minigames interface (951) opens on the main modal (`toplevel_pre_eoc:mainmodal`, 164:16).

**Choosing a minigame** (`minigames:minigame_n`, op 1) is tick 0 of the cast. The list is built by the client from the cache: enum 5924 maps list position to component (951:25 down to 951:5), enum 5923 maps list position to a row of db table 214, whose column 1 names the minigame (951:13 is Nightmare Zone, 951:11 Rat Pits). The cast, the same in both captures:

| Tick | Sent |
| --- | --- |
| 0 | `busy` = 0; animation and graphic reset; the interface closes |
| 1 | graphic 800 (`aide_chalk_circle`), animation 4847 (`aide_drawing_chalk_circle`); area sound 193, range 4 |
| 7 | animation 4850 (`aide_sitting_down_crosslegged`); area sound 196 |
| 13 | graphic 802 (`aide_player_book_get`), animation 4853 (`aide_player_getting_book`); area sound 194 |
| 17 | graphic 803 (`aide_player_book_portal`) at height -10 (65526), animation 4855 (`aide_reciting_incantation`); area sound 195 |
| 21 | `busy` = 1; graphic 804 (`aide_player_teleport`), animation 4857 (`aide_player_teleporting`) |
| 24 | `busy` = 0; the teleport; varp 888 = the current `date_minutes` (varp 3078); animation and graphic reset |
| 25 | animation reset again |

**Casting again mid-cast** starts the cast over. The main-game evidence is rsprox capture `rsprox_transcripts/239/900004.txt` (rev 239, standard world 351, Minigame Teleport): cast chosen at tick 274 (chalk circle and sound 193 at 275), the spell clicked again at 276, the second choice at 280 sends the animation and graphic reset, 281 the chalk circle and sound 193, then sound 196 at 287, 194 at 293, 195 at 297 and the teleport at 304. Local recording 1001238 (`rsprox_transcripts/231/911270.txt`, rev 231, Lunar Home Teleport) shows the same restart: clicked at tick 10286 and again at 10288; the second click's tick sends the reset, 10289 the chalk circle and sound 193, and the steps follow (sound 196 at 10295, 194 at 10301, 195 at 10305, the teleport at 10312). Its header says Sailing Beta World, which is not a normal world, so it is a cross-check only and the claim rests on the standard-world capture. The first cast sends nothing after the second click. The server keeps one cast per player: a new one stops the running one (#6630, where both ran and every sound played twice). Once the cast locks at tick 21 the movement block already refuses the spell (`TeleportHandler.checkReqs`), and the sequence itself refuses a new cast until landing.

**Rat Pits** closes the list and opens the chatbox menu (interface 219, script 58) "Which rat pit would you like to visit?" with "Ardougne (kittens)", "Varrock (grown cats)", "Keldagrim (overgrown cats)", "Port Sarim (wily cats)" and "Cancel". `busy` stays 1 until the choice, which is then tick 0.

**Landing tiles in the captures:** Nightmare Zone (2609, 3121), the Ardougne rat pit (2565, 3320). The Wiki gives (2609, 3114) and (2561, 3320); the server uses the captured tiles and the Wiki's for the rest.

**On cooldown**, the cast only sends: "You must wait another 20 minutes before you can use the minigame teleports." (cast again right after landing). Varp 888 holds the minute of the last minigame teleport; varp 892 the last home teleport (RuneLite names them `LAST_MINIGAME_TELEPORT` and `LAST_HOME_TELEPORT`).

## Implementation

The Grouping tab's Teleport is a dynamic child of `76:32`: cache script 435 gives it the selected activity's slot from varc 64, named by enum 848. A pick from the list (951) passes the same checks, once the list has closed. The minigame plugin enables op 1 on those slots when group 76 mounts and routes eligible activities through the existing spell's cooldown, requirements, choices and cast. Slot 0, unknown slots and activities without a canonical teleport are ignored. The cache's `Sorceress Garden` is an explicit name alias in the canonical destination data. The separate PvP Arena button is handled by `plugins/minigames/duelarena/Matchmaking.DuelArena.js`.

- `server/plugins/combat/HomeTeleportSequence.js`: the cast above. It isn't cast while the player walks, chops, mines or fishes. Before tick 21, walking, combat, a click on a loc, an NPC, another player or an item, a window opening or closing, or a quest's journal or overview opening interrupts it; no teleport and no cooldown ([interface-interruption.md](interface-interruption.md)). From tick 21 the player is held until landing.
- `server/plugins/interface/MinigameTeleports.plugin.js`: the spell, the list, the enum mapping, Rat Pits' menu, requirements and the 20-minute cooldown (varp 888, saved per player).
- `server/plugins/combat/HomeTeleports.plugin.js`: the four home teleports with one shared 30-minute cooldown (varp 892); on cooldown, "You need to wait another N minutes to cast this spell." (OSRS). Destinations from the Wiki: Lumbridge (3222, 3218), Edgeville (a random tile of 3087-3090, 3501-3504), Lunar Isle (2094, 3913), Arceuus (within 2 tiles of 1700, 3882). They used to be instant teleports in the core spell tables.
- `server/plugins/world/DateMinutes.plugin.js`: varp 3078, minutes since 1970, on login and each new minute; the teleport varps are sent on login.
- `server/plugins/interface/data/minigame-teleports.json`: destinations and requirements per minigame (Wiki). Members-only minigames, skill and combat levels and quests are checked, by the quest's name as the quest runtime registers it (`quest:is-complete`); a quest not implemented yet blocks. Requirements the server doesn't track ("visited Keldagrim", "spoken to the Entrance Guardian", NMZ's five quests) are listed as notes. The refusal messages are ours; no capture shows them. Soul Wars lands on the Wiki's tile, 2210,2857 in the Isle of Souls lobby (Minigame Teleport); no recording shows this teleport. Barbarian Assault and Trouble Brewing land on the Wiki's tiles too, 2531,3577 and 3816,3024 (Minigame Teleport). The recorded arrivals land within a tile of them: Barbarian Assault at 2530-2532,3576-3577 (rsprox 224/01434, 224/01441, 230/00346, 230/02875) and Trouble Brewing at 3816-3817,3023-3024 (226/01638, 227/00075, 227/00076, 227/00090, 227/00129, 227/00161). Only 224/01434, 230/00346, 230/02875 and 226/01638 record `aide_player_teleporting`; the other cited arrivals do not establish that cast. The server lands on the Wiki's tile itself. The old Barbarian Assault tile, 2521,3570, was beside the games necklace's Barbarian Outpost landing (2520,3572 and 2521,3571 in 224/01533).
- `ArchiveTypeLoader.getCount()` now returns the highest id + 1 instead of the archive's file count: item ids have gaps, so the last ids (the Minigame Teleport spell items among them) were missed by loops over 0..count.
- `server/tests/minigame-teleports.test.cjs` checks the cast tick by tick, interrupts, the enum mapping against the cache, both cooldown messages and Rat Pits' menu.
