# Sailing

Design for Sailing in tsps: player-owned boats that sail the main world as world entities. It follows live OSRS as closely as possible; where the OSRS Wiki is silent, behaviour was checked in live OSRS and is marked **(live-checked)**.

**Status:** the first PR (engine, raft and saving) is implemented. What live OSRS sends, from wiki pages and live captures, is recorded in [the OSRS reference](sailing-osrs-reference.md).

The `Sailing` plugin switch controls the boat, port, crew and sailing activity modules.
Remove former module switches such as `SailingHelm` or `SailingCommands` from `world.local.json`.
Use `"plugins": { "Sailing": false }` to turn off Sailing on that world.

## Scope

The first PR delivers a playable raft end to end:

- the engine: world views, boat instances, movement and collision, and world-entity sync to **every nearby player**, not just the owner
- raft content: boarding at a gangplank, the helm and sails, disembarking at a dock
- saving: owned boats, where each boat is, and the rules for leaving a boat (disembark, teleport, Escape, death, logout)

Later PRs: the cargo hold, skiff and sloop, shipbuilding facilities and hull upgrades, boat hitpoints and capsizing, port tasks. Other players can **board** your boat as guests (see Guests below).

## OSRS rules

| Topic | Rule | Source |
| --- | --- | --- |
| Boat types | Raft (1x3, 1 facility slot), skiff (2x5, 7 slots), sloop (3x10, 9-11 slots); bought from shipwrights | Wiki: Sailing, Boat |
| Boats owned | 1 at level 1, 2 at 15, 3 at 50, 4 at 78, 5 at 91 | Wiki: Boat |
| Location | A boat is at a single port (or mooring point) at a time. Disembarking there sets it | Wiki: Boat, Mooring point |
| Hitpoints | From hull and keel; no natural regeneration. Repaired in full by a new hull or keel, and by a shipwright (50 coins per HP) or repair kits | Wiki: Boat |
| Logging out at sea | You log back in on your boat, at sea | live-checked |
| Teleporting from the boat | The boat disappears (is **sunk**). No gangplank can board it until a shipwright recovers it | live-checked |
| Escape | A helm option for a stuck boat with no teleport. The boat sinks, same as teleporting | live-checked |
| Death at sea | Gravestone at the last gangplank you set sail from; some cargo is lost | Wiki: Sailing |
| Capsizing (0 HP) | You are moved to the last gangplank you set sail from and keep your inventory; some cargo is lost | Wiki: Sailing |
| Return point | Disembarking at a gangplank or mooring point, or clicking a buoy, sets where you are sent after Escape or capsizing | Wiki: Mooring point, Buoy |
| Shipwright | At large ports: buy, destroy, customise, and retrieve a sunk boat or one at another port. The Pandemonium's is Junior Jim | Wiki: Shipwright |
| Recovery fee | Raft 250 gp, skiff 4,125 gp, sloop 50,000 gp; more with damage and built facilities | Wiki: Shipwright |

Cargo lost on death, capsizing and teleporting (courier crates, bounty items, salvage, trawling fish, fish crates) matters once the cargo hold exists.

## Concepts

- **Owned boat**: a saved record in the player's save: its type, name, hitpoints, facilities and location. A player owns 1-5.
- **Boat instance**: an owned boat that is out at sea, live in the world. At most one per player. It exists only while its owner is aboard (or logged out aboard, see below).
- **World view**: a separate coordinate space with its own map, collision and entities. The main world is world view -1; each boat instance is a world view keyed by its world-entity index. Players and NPCs belong to exactly one world view.
- **Deck frame vs world frame**: a boat's deck is a 13x13-zone scene placed far outside the real map (tiles 9600+), with the boat's cache template zone copied into its centre. People aboard stand in deck coordinates, on level 0 (OSRS uses level 1, but the tsps client already raises actors on a boat by the deck height). The boat itself has a world-frame position (1/128-tile precision) and angle, and is drawn there. Converting a deck tile to the world tile under it uses the boat's position and angle.
- **Root tile**: for anything measured in the main world (sync range, main-world locs like gangplanks), a player aboard counts as standing on the world tile under their deck tile.

## Pandemonium tutorial ship

The [quest guide](https://oldschool.runescape.wiki/w/Pandemonium) puts the player aboard Will and Anne's boat, then has them deploy its hook at the wreck. [RSProx capture 381](https://rsprox.net/download/381), revision 231, identifies the owned tutorial as entity 16 at tick 336: an 8x8 scene copied from chunk `(480,800)`, with a 2x5 hull. The active revision 241 cache maps that hull to world-entity type 2 (bounds 256x640, deck centre `(512,448)`); type 1/chunk `(480,807)` is the raft. Boarding is local `(4,4)`, Will `(4,3)` and Anne `(3,2)`, all within the two-column walkable deck.

The camera stays on the player when boarding and moves to the ship when the helm is taken, as in the revision 242 recordings (recording 381's Sailing Beta moved it on boarding). The screen fades out, the player is aboard a tick later, it fades in on the next and Will speaks by himself on the third. The canonical crew conversation keeps stage 6 until Anne's last instructions, then changes to 8. The native helm interaction itself earns stage 10; the extra route-acknowledgement menu is unnecessary. Each spoken crew line turns the player to that actual owned deck actor, and taking the helm releases Will's initial facing target. A deferred boarding conversation cannot replace newer UI or survive its ship's retirement; interrupted stage-6 saves can recover by talking to the crew. Stage-8/10 resumes retain their helm/sails route, while the later Deploy and shore cameras remain separate.

The capture places `sailing_intro_navigating` at `(4,6)`, `sailing_boat_sails_intro` at `(4,4)` and `sailing_intro_salvaging_hook` at `(3,4)`, rotation 1, all on display plane 1. Those map to current ids 59620, 59553 and 60480. Hook opflags 15 include Deploy; the real OPLOC1 at tick 497 names the parent's historical id 58012, while its visible child is 60482 in this cache. Server-side deck lookup remains at z=0. Keeping the hook in the initial blueprint also makes the first native sync after a wreck-stage login send it.

The world map already contains `sailing_intro_wreck` 58208 at `(3031,3035,0)`; no extra wreck model belongs on the deck. The tutorial's course follows the observed full-sail start, headings and stopped wreck point from ticks 368–459, checked with the real hull/collision code. The course does not replay optional sail-trim boosts, so exact journey timing is not claimed. Arrival keeps the voyage camera; the capture's later fixed camera belongs to Deploy.

The ship isn't one of the player's own boats, so `Sailing.instanceAboard` is undefined on it. Helm, sail and gangplank code finds it with `suppliedBoatAboard` (`SailingContent.Sailing.js`), and its animations are those of the `boatType` named in `static-ships.json`. Disembark emits `sailing:disembark-supplied` for the quest to take the player ashore. Where the ship is kept between logins, going ashore and arriving are in [the quest's notes](quests/pandemonium/README.md).

Deploy builds an owner-only 13x13 instance: open sea from map origin `(2984,2984)`, with the 8x8 cinematic ship from `(1472,4480)` laid over the middle, so no edge of the set shows. The player stands at source `(1498,4510,1)`, the camera moves to `(1490,4513,550)` and looks at `(1510,4508,350)`, with rates 232/100 and `fov_clamp` (varbit 4606) at 3. These, and the ticks of every scene, are from the revision 242 recordings (1001910, 1001955, 1002185, 1002482); they replace capture 381's. The tick by tick order is in [the quest's notes](quests/pandemonium/README.md). The active cache's named cutscene Will/Anne are 14961/14966. The canonical transcript drives the human hook drop/reset (13576/13578), cup/medallion double box, approach, and simultaneous human-overboard/Anne-push sequences (13083/13084). These actor/sequence pairs are observed together in capture 381; they are not borrowed from other models.

The push plays in full view. Once the screen is dark the same instance switches to shore origin `(2984,2944)`, player source `(3034,2995,0)`, camera move `(3026,3000,550)`/look `(3036,2993,350)`, and captured floor/get-up sequences 10044/8328. Native Continue advances the existing shore text. The player then walks off up the beach as the screen fades out. Stage 14 remains pending until that fade finishes, when stage 16 and normal-world landing `(3049,2970,0)` commit together; the screen fades in as the player walks two steps into the pub. A client still building a map holds the fade, and the server's close of it, until the new place can be drawn (`SceneFrameHold`, 10 seconds at most), as OSRS does. Closing, replacement dialogue, logout, death or leaving removes only that scene's actors/tasks/source; retries retain a carried cup. Pose cleanup checks the last accepted animation generation, including after a sync flush, so it cannot clear a newer feature's animation. Existing version-two stage-16 and later saves are retained, as is the older stage-ladder migration; there is no blanket rewind of completed progress. Tests exercise native input, instance/camera packets, actor privacy, item/stage commits and cancellation/save recovery; browser rendering and exact frame parity were not tested.

Jim's first captain's-log conversation assigns courier task 599 at its canonical request message, before the first Port Sarim ledger visit. A full task list keeps the request pending for retry. A carried source-port crate can be returned to its own ledger without a boat: only its exact carried task's taken count decreases; no delivery, quest progress or reward is granted. Other cargo and crew remain attached to their own task/boat. Ordinary shipwrights refuse to destroy a boat while its hold contains outstanding noncancellable task cargo. Withdraw that crate and return it to its source ledger (or deliver it) first; unrelated cargo retains the normal destruction warning.

## Data model

A new `sailing` block in `PlayerSave`, owned by core (not a plugin attribute), because the engine's exit rules read and write it:

```ts
sailing: {
  boats: Array<{
    slot: number;             // 0-4
    type: "raft" | "skiff" | "sloop";
    name: [number, number, number]; // three words from cache db rows 8545-8547 (0 = none)
    hitpoints: number;        // PR 1: stored, not yet used
    facilities: number[];     // per hotspot, the facility's 1-based position in its list; empty = the type's defaults
    location:
      | { kind: "docked"; dock: string }                                // at a port or mooring point
      | { kind: "at_sea"; fineX: number; fineY: number; angle: number } // owner logged out aboard
      | { kind: "sunk" };                                               // needs a shipwright
    cargo: ({ id: number; amount: number } | null)[]; // the cargo hold, by slot
    parts: { hull: number; keel: number; sails: number; helm: number }; // tiers 0-6 into the cache's part lists
  }>;
  activeBoatSlot: number | null; // the boat the player is aboard or last set sail in
  returnPoint: { x: number; y: number; level: number } | null; // last gangplank, mooring point or buoy
  tools: number[]; // tools compartment slots holding their tool, shared by all boats
  missingToolParts?: number[]; // diving gear parts not stored, when only one part is in its slot
}
```

What a cargo hold accepts is data (`plugins/skills/sailing/data/sailing-cargo.json`): the tools by item id, and every other storable item by exact name or name prefix, grouped by category. `lostOnRecovery` marks the categories a shipwright's recovery loses.

Docks are every port in the cache (`plugins/skills/sailing/data/sailing-ports.json`): its id, name, docking level, buoy, gangplank, where the player lands on disembarking, and where a boat is placed when it isn't where it was left. What only some docks have, such as a shipwright or the shipyard, is in `plugins/skills/sailing/data/sailing-docks.json`.

The cache's `sailing_dock` table has 62 rows; revision 243 added The Graveyard (dock 61). Ports have a `sailing_gangplank_<port>` in the map; the 28 mooring points (docks 32-58 and 61) have none. Three docks have no land or sea coordinates in the table and take theirs from the map: Red Rock (dock 22) and Wyrmscraig and its cavern (59, 60, wide gangplanks). Their landing is the walkable tile beside the gangplank, and the boat moors on the water side, 4 tiles out for a raft and 5 for a skiff or sloop along the gangplank's row, except Wyrmscraig's sloops, which wouldn't float there ([The mooring](sailing-osrs-reference.md)). Red Rock's landing (2808, 2509), its dock number and "You dock the boat at Red Rock and disembark." are from an rsprox capture; no capture shows a boat spawned at these docks or anything at Wyrmscraig. Last Light has no gangplank in the map and is left out. The wide proxy gangplank at 2087, 2723 is the shipyard's.

The Graveyard (issue #8587; [Wiki: Mooring point](https://oldschool.runescape.wiki/w/Mooring_point)) is a mooring point: table 194 row 17362 (`sailing_dock_the_graveyard`) gives dock 61 and Sailing 65, and the map its buoy, loc 63924 at 2748, 3969, and its mooring point, loc 63925 at 2754, 3968, a multiloc onto the same Mooring point (59833/59834) every island uses, so the existing Board, Disembark and Dock handlers serve it. No recording covers it. The landing is ours: the tile the loc's rotation (0) faces is under the loc, so the player lands at 2757, 3973, where both of the Wiki's routes from the mooring point to the Prison of Ræun start ([Wiki: Prison of Ræun](https://oldschool.runescape.wiki/w/Prison_of_R%C3%A6un), Transportation). The boat moors 4 tiles south of the plank (5 for a skiff or sloop), side-on (angle 512), like Ynysdail's, the other mooring point facing north. The row has no `quest_required`; the Wiki's "Partial completion of The Graveyard" is not checked, because the quest is not implemented. The island beyond the mooring point (the sunken-ship gaps, the masts, the prow shortcut and the cave) and the Fremennik warriors who sail players there from Rellekka are not built ([agility-courses.md](agility-courses.md), Courses not built).

## Lifecycle

One state machine in core owns every transition, so no path can leave a boat half-alive (the trade and bank bugs came from exits that forgot to clean up).

| From | Event | To | Effects |
| --- | --- | --- | --- |
| docked at A | board at A's gangplank | at sea (aboard) | spawn the instance at A; send the deck scene; move the player onto the deck; set `returnPoint` |
| docked elsewhere / sunk | board at A's gangplank | - | refused; the shipwright message |
| at sea | Dock at port B's buoy | at sea, docked at B | the boat's port becomes B; set `returnPoint` |
| at sea | disembark at port B's gangplank | docked at B, where it is | move the player to B's landing tile; dispose the instance; set `returnPoint`; leave a moored boat there (below) |
| at sea | teleport (any source) | sunk | dispose the instance; the teleport proceeds |
| at sea | Escape (helm) | sunk | dispose the instance; move the player to `returnPoint` |
| at sea | death | sunk | dispose the instance as the death takes effect; gravestone at the last gangplank (`Death.Sailing.js`). A player's kill that a server stop cuts short docks it instead, cargo and all, at the port it last left ([player saves](player-saves.md#deaths-under-way)) |
| at sea | logout / disconnect | at sea (saved) | save the boat's position and angle; dispose the instance |
| at sea (saved) | login | at sea (aboard) | respawn the instance at the saved position; board the player |
| sunk | shipwright retrieve at port P | docked at P | fee: raft 250 gp (PR 1 has no damage or facilities) |

Teleports are caught in one core hook that every teleport passes through, not in each spell or item.

**The moored boat.** After a Disembark the boat stays in the world where it was moored (rsprox captures: the user's boat-docking recording, where the boat's world entity is still addressed on the tick of the disembark, and the pandemonium-gangplank one, where the Skiff's entity is deleted on the tick its owner chooses the Sloop to board; a login beside docked boats adds no world entity). `Sailing.moor` spawns it from the owned boat's spec at the saved placement: a `Boat` with nobody aboard, no owner aboard (`ownerPlayerId` -1) and `mooredFor` set to its owner's index, kept in `Sailing.moored` and not in `Sailing.instances`, so nothing that works on boats at sea (positions, guests, sea combat, trials) sees it as one. It is taken out when its owner boards any boat or logs out, and by a per-tick check when the owned boat is no longer docked at that spot (recovered, summoned, sold, sunk); the same check rebuilds it when its type, parts or facilities change (the shipyard). It holds a world entity index for as long as it stands. Ours: only the owner is shown it (`BoatManager.canSeeBoat`), since the captures show the owner's view only; and it is a new world entity rather than the one sailed (live keeps the index), which the client draws without a gap.

## Engine (core, TypeScript)

tsps has no world views, but it has `PrivateArea` (used by Construction's house): collision, pathfinding, object lookup and entity visibility are already scoped by the area an actor is in. A boat's deck is a `PrivateArea` at the deck coordinates, so walking and deck objects work without threading a world-view id through the engine.

- **Deck area** (`BoatDeckArea extends PrivateArea`): every tile of its scene is blocked except the boat type's walkable deck tiles; deck objects that block add their flags. Deck coordinates have no cache region, so without this they would read as walkable.
- **BoatManager**: allocates world-entity indices (3000-3999) and deck regions, builds deck collision from the template zone, ticks movement, and disposes instances. Ported from xrsps.
- **Movement and collision** (rsprox, Sailing recordings 856, 907, 908, 1030-1032, 3457, 3461, 3578, 3579): full sail the hull's base speed (wooden 192 fine units, 1.5 tiles, a tick), half sail half that, reverse 64 whatever the hull. The boat eases into that speed by its acceleration a tick (64, half a tile, plus the sails' extra from table 164), both ways: rsprox shows a sloop gathering way at 0.5, 1, 1.5, 2 tiles a tick and, stopped from 2.5, drifting on at 2, 1.5, 1, 0.5. A tick's move that would put the hull on something it can't sail over is replaced by its north-south part alone, else its east-west part alone, at full length: the boat slides along a coast, jetty or bridge and keeps its speed, taking up its full move again once clear (rsprox: ~870 deflections in ~620 Sailing recordings, rev 235-242; the blocked part is always exactly 0, the free part is the full component in most and the axis matches in ~88%, north-south first when either would fit; recording 00983 ticks 376-381 has a skiff at angle 1408 moving (0, +1) a tick along the Wizards' Tower bridge after (+2.25, +1) before it). Only when neither part fits does it run aground and lose all way at once; ours: it creeps up to the obstacle in half-tile steps first. A trim (or a released wind mote) adds 64 for the sails' boost duration; a Barracuda Trial's rapids push the sails up to the hull's speed cap; nothing takes a boat past its cap plus 64. Turning 128 units of angle a tick without losing speed. A move is checked in half-tile steps, so the boat can't hop over a thin strip of land. A tile is sailable when its level-0 overlay is water (decoded from the cache map), it isn't flagged blocked in the map (tile setting bit 1, clipping `0x200000`) and it has no solid object; only tiles the hull newly covers are checked. Live boats never cover a blocked-flagged water tile: none of 102,827 sampled free moves did, and the flag explains most of the places they turn aside. Open sea has no flag; the strip along coasts, harbours, jetties and bridge railings has it, so a boat can't sail onto the Port Sarim jetty or over the Wizards' Tower bridge (no recording has a boat under it: rsprox 03838, 03836, 00983, 01009 stop or slide at x 3108-3109 on its west side). The hull bounds are the world entity types' (enlarging them only blocks more free live moves). Ported from xrsps (`BoatMovement`, `BoatCollision`, `WaterMap`).
- **Sync**:
  - `REBUILD_WORLDENTITY` sends a boat's deck scene (template chunks) to each client that sees it.
  - `WORLDENTITY_INFO` is per viewer: each tick, boats whose world tile is in a viewer's range are added, moved or removed, like NPC sync.
  - Player and NPC sync measure range from root tiles, and a deck area counts as the main world for who-sees-whom. An NPC aboard is in a player's view exactly while its boat is, whatever the NPC view distance: live sends a world entity's NPCs along with it (rsprox 907, 936, 944, 948, 966, 1004, 3467 and 3863). When a player on a deck enters a viewer's list, the encoder writes its world-view id, and a player the viewer already sees who boards or leaves a boat is removed for one frame and added back with the new one. The client places them on the boat.
  - `NPC_INFO` gains the viewer's root tile in its header (server and client), so a player on a deck sees main-world NPCs where they are.
  - While a player is on a deck, the normal map keeps following their root tile, so the sea streams as the boat moves.
  - What plays on a boat (its deck locs' animations, the sail cloth's options, a cannon's flash) and the balls its cannons
    fire go to every client that has the boat (`BoatManager.viewersOf`), up to 32 tiles off, not only to those within the
    15 tiles players are seen from (rsprox 235/1016 tick 17257: shots from a boat some 35 tiles away).
- **Deck locs** (helm, sails) are sent per viewer as loc spawns in the deck scene.

## Content (plugins)

- boat types (`plugins/skills/sailing/data/boats.json`): template zone, size, hull bounds, deck centre, walkable deck tiles, deck locs, stats, facility hotspots, part tiers and loc animations. The raft, and the skiff and sloop with camphor hulls.
- gangplanks: Board / Disembark, routed to the lifecycle
- guests (`Gangplank.Sailing.js`, `Sailing.boardAsGuest`; rsprox 697 and 698, [Wiki: Boat](https://oldschool.runescape.wiki/w/Boat)): Board-friend on a gangplank or mooring point, or "Board friend's boat" in the boat list (934:8, Board mode), asks "Enter name:" and puts the player on that player's boat.
  - the named player has to be visible to them (online; private chat on, or on friends with them as a friend), else "That player is offline, or has privacy mode enabled." (a plain game message). The others are message boxes: "The player is not on their own boat, so you cannot join them.", "That player does not have a boat for you to board right now." and "There's no space for you on that boat." (table 166 `player_capacity`, owner included: raft 2, skiff 5, sloop 10).
  - a tsps boat is only sailed, and boarded by guests, while its owner is aboard (one left moored is empty), so a guest boards where the owner is aboard and moored: the boat's last port is this dock and it is within 15 tiles of the landing. Which of the two captured refusals live uses for "not at this dock" is a guess.
  - a guest is a passenger: `Sailing.instanceAboard` is undefined for them, so the helm, cargo hold and the other owner checks refuse them as they refuse anyone without a boat. They see the boat's sidepanel with role 0 (the guest's role value isn't captured), and the captain's head count (19235) follows them.
  - leaving: Disembark at the port the boat is moored at (line not captured; the owner's is used); a teleport, death or logout just takes them off. When the boat leaves the sea (its owner disembarks, sinks it or logs out) guests are put ashore at the boat's last dock with "You find yourself back on shore." (captured on a guest's next login).
  - Board-previous boards the boat last used without asking which (rsprox 242, local 1002482 tick 3613). If it isn't here the player gets Board's refusal for that boat, never another of their boats; with no last boat it works as Board (both ours).
  - not built: landing on [Limbo](https://oldschool.runescape.wiki/w/Limbo) by hopping worlds on somebody else's boat. Junior Jim (15238) stands there and takes a player to The Pandemonium (`ferries/Limbo.Ferries.js`); he leaves out "I want to get back on the boat.", which names the boat's world.
- helm: Navigate (walking onto the helm tile first) / Stop-navigating, the sail buttons (move mode from varbit 19175), clicking to set a heading; the first heading after taking the helm (moored, 4) sets full sail, while with the sails lowered at the helm (stopped, 0) a heading only turns the boat, on the spot at 128 a tick (the user's crew-combat capture: 640 -> 1280 in five ticks with the sails down after the Stop button); Escape, after a yes/no confirmation. Asking for more speed at full sail says "The boat is already going as fast as it can."
- helm animations (rsprox: the skiff's and sloop's; boats.json `anims.helm`, each size's set from the cache: `sailing_alpha_helm_raft01_*`, `sailing_alpha_helm_small01_*`, `sailing_helm_3x8_*` and their `human_` versions): taking the helm plays `active01` on the helmsman and the helm loc together; every 10 ticks after, both replay `active01_loop` while they navigate (the trim's own loop replaces it while the sails are trimmed); leaving resets the helmsman and plays the loc's `inactive01`. The raft's are matched by name, not captured. Navigate walks to the boat type's helm stand tile (boats.json `helmStand`, from the wheel), which the helm animations are made for (rsprox): the raft's own helm tile, south of the skiff's wheel, south-east of the sloop's (every recorded sloop navigation). At the helm the helmsman faces the bow, three tiles ahead (rsprox: the skiff's facing, the sloop's face angle 0), not the wheel. Stop-navigating resets the helm animation facing the bow and turns them to the wheel a tick later (live turns them on the same tick: face angle 768 on the sloop, 1024 on the skiff). Clicking any other loc from the helm leaves it and stops the boat (rsprox, salvaging hooks' Deploy from the helm); the sail cloth's options are used from the helm
- sails (rsprox capture of a skiff's sails, tick by tick): a boat's sail is two deck locs, the mast (the sails part) and the sail cloth beside it (`sailing_boat_sail_kandarin_<size>_<linen|canvas|cotton>`, the material the built sails' option names). Every change plays on both on the same tick (the cloth with the `_offset` animation): the transition (`down_to_full`, `full_to_half`, ...) or, when the state doesn't change, the state's own loop; a tick later the new state's loop (`down`, `half` or `full`). Full and half are up; stopped, moored and reversing are down. Each size's animations are in `boats.json` `anims.sail`.
- helm sounds and lines (rsprox captures, rev 235): taking the helm plays 10792 on the raft's 1x3 helm (49 recordings) and 10807 on the skiff's and sloop's (210 and 35), leaving it 10793 or 10808 (boats.json `anims.helm.sounds`); live sends no chat line when the helm is taken
- gangplank lines (rsprox captures, rev 235-239): "You board your boat." and the disembark lines are spam. Disembarking where the boat was docked says "You disembark at <port>."; where it wasn't, "You dock the boat at <port> and disembark." (both in the same recordings at Port Sarim, the Pandemonium and Musa Point). A Disembark within reach lowers the sails on the click, with the un-set sound (10833 from full, 10835 from half), whether the player goes ashore, is asked about cargo or is refused for their level (rsprox 235/3837 t8996 and t9435); the helmsman keeps the helm. Too far off, most recorded boats sail on, as here; two stopped (900143 t2202, 900144 t4152)
- salvaging station (rsprox captures, rev 235, 3752 Sort-salvage attempts): the begin line is a game message; each find is spam with synth 10860; the begin and every sort after a find play 10864, 10865 or 10866 at random; "You have no more salvage to sort." (a game message) on the tick the last salvage is sorted (3,642 of them); with none: "You do not have any salvage to sort through." in a message box
- salvaging hooks (rsprox captures, rev 235: a skiff's steel hook and a sloop's large mithril one, both the 2x5 hook model; every captured player session works a 2x5 hook. The sloop's 3x8 large hooks (`salvaging_hook_large_*_b`) run the same code but no capture has the player working one): the hook settles 3 ticks after the cast line, the idle starts and the first roll is made then, and later rolls every 4 ticks (the interval is the Wiki's): first reel-ins at cast+3 in 18 sessions and later ones on cast+3 mod 4 in 825 of 907. The reel-in that fills the inventory ends the salvage on the next tick, with the full-inventory message box and the player's animation cleared (30 of 30); the hook loc's `reset01` follows 2 ticks later, as it does after the step when the player walks away (3792 ticks 107 and 109). When the wreck sinks, the player's `human_..._reset01` and the hook's `reset01` play on the tick of the line. Not covered: taking over a hook a crewmate is working ("You start operating the salvaging hook...", two recordings), the low-level refusal's wording and Modify.
- one facility at a time: a cannon, a salvaging hook and sorting at a salvaging station end each other, for the captain and for a guest, and a hook or sorting ends once the player is no longer where they began. Recorded are a hook left for the salvaging station (rsprox 908 ticks 10963 to 10967) and by walking to the helm (3792 ticks 101 to 110), and sorting ended by a walk (1016 ticks 636 to 646). A guest who deploys a hook sends the crewmate off it and has the side panel show them at it, as the captain does (rsprox has the captain only). Ours: the other pairs, since each of them takes the player's hands.
- courier crates in the cargo hold (rsprox captures, rev 235): taking one out plays `human_pickuptable` with synths 10903 and 10908 and closes the hold; Deposit-held plays `human_pickuptable` on the click, then a tick later synth 10905 and "You deposit some cargo into the cargo hold."
- the sail cloth's options (rsprox): live sends deck locs with op flags (`loc_add_change_v2`), and the cloth shows only "Set" (op2, `0b10`) while the sails aren't set and only "Un-set" (op5, `0b10000`) while they are; reversing counts as set although the sails stay furled. Every sail change re-sends the cloth on the click's tick, before the animations (`setSailClothOps`, straight to the viewers: a loc that arrives after its animation starts over without it). Set raises full sail and Un-set stops, as the side panel's button, for whoever is at the helm; with nobody steering: "You or a crewmate must be navigating at the helm to adjust the sails." A crewmate walks beside the cloth; the helmsman uses it from the helm.
- gusts and Trim (`Trim.Helm.js`; the user's capture of a trim, tick by tick, and the gusts in about a hundred rsprox.net recordings, rev 235-238): while the sails are set (half or full), a gust comes when the boat's gust timer runs out: "You feel a gust of wind.", sound 10839, the cloth re-sent with Trim (op flags `0b10001`) and the size's gust wind (`vfx_wind_sail_<size>_full01`) on the cloth every tick. Trim catches it within 14 ticks: "You trim the sails, catching the wind for a burst of speed!", the helm's `trim_sails01` on the helm loc and the helmsman, sounds 10842 and 10841, the cloth back to `0b10000`, the boost wind (`_speedboost01`) every tick, and the trim loop every 4 ticks. The wind shows only while the sails are set (rsprox: lowering them stops it at once). The boat sails at its hull's speed cap (table column 25) for the sails' boost duration (column 27: 20 to 36 ticks; 24 in the capture, teak sails); then "The wind dies down and your sails with it." and `trim_sails02`. Left alone, a gust dies down after 14 ticks (271 of 300 recorded) with the same message. The next gust comes 50 ticks after a trim (334 of about 420) or 49 after an untrimmed gust dies down. The timer keeps running while the sails are down, so a gust can come as soon as they go up; a boat's first comes 49 ticks after its sails are first set. Trim with no gust: "The sails are already catching the wind well." Animations per size are `boats.json` `anims.trim`; the sloop's wind effects (`large01`) are matched by size, not seen in a capture. The client draws tile graphics on a deck tile through the deck's overlay map (`GfxManager.listWorldInstancesInView`), as it places NPCs aboard; before, they were only matched against normal map squares and never drawn. Not done: the boost's speed at half sail (half of the cap here) and trimming by a crewmate away from the helm (the helmsman animates) Our `loc_add_change` carries the flags as an optional ninth byte, and the client hides the ops whose bit isn't set
- strong winds (`StrongWinds.Sailing.js`, `Trim.Helm.js`; 49 caught and about 60 missed ones in 24 rsprox recordings, rev 231-235, e.g. 235/939 t705-730; [Wiki: Strong winds](https://oldschool.runescape.wiki/w/Strong_winds?oldid=15197461)): about 60% of ocean encounters ([Wiki](https://oldschool.runescape.wiki/w/Ocean_encounters?oldid=15411819)), rolled in `ClueTurtle.Sailing.js`. Sound 10969, then for 100 ticks 1 to 3 gust NPCs a tick (15117 low, 15118 medium, 15119 high) on one tile of a 7x7 area, each gone after 3 ticks. A boat with its sails set that touches them gets "Some strong winds are catching the sails!"; for 16 or 17 ticks high gusts follow it, then "The strong winds have died down." Meanwhile the sails' gusts come 46 ticks sooner: 4 ticks after a trim (46 recorded) or 3 after a lull or a mote's release (11), also while the sails are trimmed, when another trim starts the boost over. A crewmate at the helm still trims 3 ticks after a gust, but not within 10 ticks of the last trim. The gusts face a quarter turn (512) on from the boat's heading at the time, within about 250 on the water and 130 around the boat. Ours: how near the boat must be (its hull over the area), that only the player they came for catches them, and that a Barracuda Trial has none (starting one ends them). `::strongwinds` (developer) puts them ahead of your boat
- mysterious glow (`MysteriousGlow.Sailing.js`; eight whole chains in rsprox recordings 944, 948, 3456, 3818 and 3837, e.g. 235/944 t7273-7318; [Wiki: Mysterious glow](https://oldschool.runescape.wiki/w/Mysterious_glow?oldid=15197462)): 12% of ocean encounters, NPC 15115 with `random_event_glow_spawn01` (13559) and sound 10969, for 100 ticks. Reached by its player's boat (under the deck or a tile from it, by the boats' recorded positions) it plays `random_event_glow_despawn01` (13560), is gone the next tick and gives 8 Sailing XP; the same tick another appears near it, ahead of the boat, for twice as much (sound 10970). The last gives 64 XP, from level 41 128, 61 256, 71 512, 81 1024 and 91 2048; it, or one with no open water for another, leaves an uncut gem on a random tile of the deck's front row (sound 2655), its owner's for 100 ticks and gone after 200. A later glow that isn't reached goes after 16 to 18 ticks (17 here) and leaves no gem. Ours: that only the player it came for reaches it, none in a Barracuda Trial, and the gems' rates by level (recorded: sapphire and opal at 45 to 55, ruby and red topaz at 77; the Wiki lists the seven gems without rates). `::mysteriousglow` (developer) puts one ahead of your boat
- lost crates (`LostCrate.Sailing.js`, `EncounterReach.Sailing.js`, `LootNet.SeaCombat.js`; 25 crates in rsprox recordings, nine retrieved, e.g. 235/907 t5195-5218; [Wiki: Lost crate](https://oldschool.runescape.wiki/w/Lost_crate?oldid=15436933)): 12% of ocean encounters, after Pandemonium, NPCs 15125 (wooden) to 15130 (ironwood) from Sailing 5, 26, 51, 71, 86 and 95, with sound 10969, for 100 ticks. Retrieve works from 8 tiles off the deck (the helm let go of, the walk to the nearest deck tile), but not under the hull outside the walkable deck ("You can't interact with something under the boat!", as in all of 235/940), then the tick after they arrive the player picks up a crate beside them, or throws the net sea creatures' corpses are dragged in with: `sailing_human_loot_net_cast_01` (13273), spotanim 3519 and projectile 3520; 3 ticks later 3521 on the crate, then a tile a tick onto the player's own tile with 3522, the last with 3523 as the player plays `human_pickupfloor`. The next tick the loot is in the inventory with the box "This appears to have been a shipment of ...", 25, 50, 150, 235, 335 or 450 Sailing XP, and the crate is gone. The loot is one of the tier's eight kinds, 1/8 each. Ours: even odds between the tiers the level allows, only the player it came for may take it ("That isn't yours to retrieve."), a full inventory refuses it, and none in a Barracuda Trial. `::lostcrate [tier]` (developer) puts one ahead of your boat
- Ocean Man (`OceanMan.Sailing.js`; five meetings in rsprox recordings 940, 948 and 3467, e.g. 235/940 t9937-9990; [Wiki: Ocean Man](https://oldschool.runescape.wiki/w/Ocean_Man?oldid=15197447) and its transcript): 1.2% of ocean encounters, NPC 15116 with sound 10969, for 100 ticks. Talk-to works from the deck, up to 8 tiles off. After "Let me show you what I mean." the box closes and he crawls over, a tile every other tick, until he is beside the player; the tick after, "Give me your hand.", then one of seven cocktails, 1/7 each (`The man in the ocean hands you a drink.`), and one of five endings. He leaves the tick after his last line is closed; talked to again before that, he hands out another (Wiki). Without room for the drink he says "You need to make some room, man." and stays. Ours: one player at a time ("He's busy with someone else."), anyone aboard near him may talk to him, even odds between the endings, and none in a Barracuda Trial. `::oceanman` (developer) puts him ahead of your boat
- castaways (`Castaway.Sailing.js`; rsprox recording 235/948 t8176-8207, t8886-8892 and t11402-11427, and castaways aboard in about 85 others; [Wiki: Castaway](https://oldschool.runescape.wiki/w/Castaway?oldid=15317654) and its transcript): 6% of ocean encounters, one of seven (NPCs 15137 to 15149 adrift, the next id aboard: five people, a ball and a dog), with sound 10969, for 100 ticks. Rescue works from the deck, up to 8 tiles off. After "Quick, climb aboard! We'll get you to solid ground." they come over a tile a tick until beside the player, who plays `human_pickupfloor` the tick after; the next tick they are on the deck, for 5 times the Sailing level in XP. There they walk about (the ball doesn't) and have a line to say. Disembark at a gangplank or mooring point drops them off for 10 times the level, the dog 15: a tick after the click they go, with their thanks in a box that can't be continued, and 5 ticks later the player is ashore. A port the player is too low for still takes them (Wiki). Leaving the boat another way, or logging out, loses them (Wiki). Other plugins can hold up a landing the same way with "sailing:coming-ashore" (`Gangplank.Sailing.js`). Ours: even odds between the seven, one aboard at a time ("You already have a castaway aboard."), anyone on the deck may rescue them, they appear on the player's tile, and none in a Barracuda Trial. Not known: the chathead animations of the ball and the dog. `::castaway` (developer) puts one ahead of your boat.
- giant clam (`GiantClam.Sailing.js`; rsprox recordings 940, 944, 948, 1006, 1007 and 1029, e.g. 235/944 t1029-1067; [Wiki: Giant clam](https://oldschool.runescape.wiki/w/Giant_clam?oldid=15435049) and its transcript): 6% of ocean encounters from Sailing 40 (passengers may be lower), NPC 15123 with `npc_clam01` animation 13180 and sound 10969, gone 100 ticks after the last interaction. Each player has their own clam in it, by varbit 18555 (0 open, 1 closed, 2 holding a pearl) and 18556 (the item's value), saved as `sailing:giant-clam`. An open one takes one tradeable, alchemisable item, noted or not, after a warning and a choice: `human_pickupfloor`, a tick later the item is gone and the clam shuts (13183, sounds 2581 and 374), the tick after "You place your item in the clam and it quickly snaps shut." A clam that appears an hour or more later holds a pearl until it is taken: one of eleven, by the item's high alchemy value (Wiki), with 15 times the Sailing level in XP. It takes another item at once. Pearls are spat back. Ours: a damaged save gives the smallest pearl for a lost value and has it ready in the next clam for a lost time, "The clam won't take that." for other items it refuses, a full inventory leaves the pearl, an item used on a closed or pearl clam does what its option does, and none in a Barracuda Trial. Not known: live's extra warning for a valuable item. `::giantclam` (developer) puts one ahead of your boat.
- shipyard: a shipwright's Customise-boat takes the boat to the shipyard, whose boat schematics (interface 939) swap its hull, keel, sails or helm for any tier, or change its trim, sail pattern, flag or eternal brazier, at the cache's levels and materials, for Construction XP; parts, stats and fees come from the cache's sailing tables at runtime. Aboard the boat there (its own gangplank), a facility hotspot's Build builds any facility the hotspot allows (no XP), and a facility's Modify removes or replaces it; hotspots, facilities and materials are the cache's too
- Summon boat tablets (`SummonBoat.Sailing.js`; the user's rsprox captures of four breaks, and the Wiki): Break near a dock or mooring point opens the boat selection in its Summon mode (varbit 18553 = 6, table 149 `boat_selection_type_teleport_boat_with_focus`) with varp 5006 (`sailing_boat_selection_teleport_dock`) and 5005 set to the dock's row, and busy (varbit 12393) on; closing it without a choice clears them all. Choosing a boat with a teleport focus (or a greater one) moves it there as a shipwright's recovery does, losing the same cargo, and sets its port varbit; the player breaks the tablet at once (`poh_smash_magic_tablet` 4069 delayed 16, sound 965 delayed 15), and two ticks later "Your boat has been summoned to <the dock>." with `teleport_other_casting` (spotanim 343, seq 1818), area sound 199 and the tablet used up; busy clears two ticks after that. Away from a dock: "You need to be near a dock or mooring point to use this tablet." "Near" is within 16 tiles of the gangplank or landing here (the cache's dock zones are server side; the captured breaks were 6 and 13 tiles away). "Last boat" summons the boat last summoned (attribute `sailing:last-summoned-boat`) without the interface; it isn't captured, and neither are the no-focus, same-dock and nothing-summoned-yet messages, which are ours
- Teleport to boat tablets (`BoatTeleport.Sailing.js`; Wiki, not captured): teleport the player to the dock or mooring point where a moored boat with a greater teleport focus is, without boarding it. The boat is picked in the boat selection's Teleport to Boat mode (8). A portal nexus's Boat and Last Boat use the same boats, choice and refusals (`sailing:nexus-teleport`).
- teleport foci: each boat's `sailing_boat_N_teleport_focus` varbit (block offset 12: 19270 for slot 1) is 1 with a teleport focus and 2 with a greater one (rsprox). The boat selection greys out boats by it: table 149's Summon mode `requires_teleport_focus` (either focus), Teleport to Boat `requires_greater_teleport_focus`
- shipwright: Junior Jim at The Pandemonium retrieves a sunk raft for 250 gp (PR 1 needs this, or a sunk raft is stuck forever)
- shipwrights at every port: the cache names each by its dock (`sailing_shipwright_<dock>`, 15363-15377), and each one's Buy-boat, Customise-boat and Recover-boat (and the same steps in their dialogue) work for that dock: the boat selection opens with varp 5005 (`sailing_boat_selection_current_dock`) set to the dock's db row, a recovery docks the boat there, and Customise-boat needs it docked there. A recovery's Port Wizard appears on a random tile next to the player, facing them, and the Shipyard Portal's Exit returns the player to a random tile within one of where they stood when they went in (rsprox: every captured recovery and exit at Catherby, Deepfin Point, Port Piscarilius, Port Roberts, Port Sarim, Rellekka and The Pandemonium). Logging out in the shipyard saves the player back there too (ours: not captured). In dialogue, the shipwrights of Musa Point, Catherby, Port Piscarilius, Brimhaven, Port Khazard, Civitas illa Fortis, Corsair Cove, Aldarin, Rellekka and Prifddinas refuse below their port's level (boosts count), Corsair Cove's and Rellekka's also without The Corsair Curse or The Fremennik Trials, as their transcripts' messages say. The other transcripts have no such condition, and the right-click options don't check the level or quest
- side panel events (rsprox, every boarding): the crew picker (937:20) over the facility slots, its
  Back button (937:29, 0-11) and the crew tab's radio buttons (937:38, 0-3), with the panel.
- facility ops: built facilities are sent with op flags (rsprox, every capture): at sea ops 1-4 (`0b1111`, no Modify), in the shipyard only Modify (`0b10000`).
- facility facing: on a side hotspot, facilities that work over the side (cannons, hooks, nets, wind catchers) face out and the rest (a range, a keg) face in; chum stations and spreaders face in although they work over the side (rsprox: all 431 recorded placements), and fathom stones and pearls face out although they do not (all 34, on sloops; a skiff's are taken to do the same). A boat's facilities are saved by hotspot, and which way each faces is worked out whenever the deck is made. The centre line faces 0.
- kegs (`Kegs.Sailing.js`; [Wiki: Keg (facility)](https://oldschool.runescape.wiki/w/Keg_(facility)), rsprox 910, 911, 949, 960, 978, 3461, rev 235): 25 of an ale, all noted or all unnoted, used on the empty keg (59691) fill it: "You carefully pour all of the alcohol into the keg. ..." in an item box with the ale, `human_pickuptable`, synth 2401 (delay 5), the hotspot's `sailing_boat_N_hotspot_M_extra_data` set to the ale (block offset 27 + hotspot; hotspots 11-12 at 20209 + 4 * slot) and the loc changed to the filled keg, which is 59691 plus that value (3 whirlpool surprise, 4 kraken ink stout, 5 perildance bitter, 6 trawler's trust, 7 horizon's lure; 1 grog and 2 cider are unused). Check: "Unfortunately this keg is empty..." with a beer glass, or "This keg is filled with <ale>. A keg of <ale> ..." with the ale (recorded for whirlpool surprise and horizon's lure). A beer glass on a filled keg: "You fill a glass from the keg.", `poh_barrel_use1` (delay 11), synth 2609, the ale in the glass's slot; the keg never runs out (Wiki). Empty: "Are you sure you wish to empty the keg?<br>All of its contents will be lost." (Yes, empty the keg. / No, do not empty the keg.); nothing is returned (Wiki). Building another facility on the hotspot clears it. Effects while the owner is aboard: horizon's lure +2.5% Sailing XP, whirlpool surprise a crew minimum of 2 Deckhandiness and 2 Helmsmanship (with `sailing_sidepanel_whirlpool_surprise_active`, rsprox 910), perildance bitter +1 cannon max hit. Trawler's trust gives a trawled catch one more fish 5% of the time ([deep-sea-trawling.md](deep-sea-trawling.md)). Kraken ink stout (+4% ocean encounters) shortens the ocean encounter timer (`ClueTurtle.Sailing.js`).
- cargo hold capacity: the built hold's tier for the boat's size, from the cache (the facility row's stats row, table 164 column 28): raft basic 20; skiff basic 30 up to rosewood 180; sloop basic 40 up to rosewood 240. Live's hold shows the same numbers (rsprox: 943:5 for every hold opened, e.g. recordings 948, 3457, 3461 and 4295). Replacing a hold with a smaller one moves its cargo into the new hold's slots; with more cargo than fits, or removing a hold with cargo in it, the shipyard refuses with "You'll need to empty your cargo hold first." (ours: no capture shows a hold being replaced or removed with cargo in it).
- anchor (`Anchor.Sailing.js`; rsprox 901, 3461, 3650, 3737, 3755, 3837): Drop and Raise both turn the player to the anchor (`face_angle` in 14/14 Raise attempts). Drop: "You drop the anchor, bringing the boat to a stop.", the player's drop animation (13310) and the anchor's (13311 on the 2x5, 13315 on the 3x8), the lowered loc 4 ticks later. Raise: "You raise the anchor, allowing the boat to move.", pull animations (13318 / 13317 on the player, 13312 / 13316 on the anchor), the raised loc 3 ticks later. Clicked again before its loc has changed: "That anchor is already in use!" a tick later, and nothing else (recording 3755, a second click just after Raise). Used from the helm, the helmsman lets go first, as for any loc. While it's down the boat doesn't move or back up (a speed limit of 0), and 10 ticks after setting sail: "Trying to move the boat? Don't forget to weigh anchor!" with `sailing_boat_anchor_reminder` (19119) 1, once a login (ours: live sent it once in each of two recordings). The anchor stays down with the boat. The cache has no 3x8 drop animation for the player, so it plays the 2x5's.
- crystal extractor (`CrystalExtractor.Sailing.js`; rsprox: 5,454 harvests and 81 activations in about 70 rev 235 recordings, e.g. 4295; the OSRS Wiki's Crystal extractor): Activate turns the player to it, plays 13176 a tick later and two ticks after that "The crystal extractor is now enabled.", sound 10899, the switched-on loc 59702 and its active animation (13175). A mote comes 105 ticks after it was enabled or last emptied (4,241 of 5,122 timed motes; the other 881 at 100 ticks, for a reason the captures don't show): "<col=00e6e6>Your crystal extractor has harvested a crystal mote!" and the extracted animation (13177); it never made a second while one waited. Harvest with a mote: a tick later the player turns to it and plays 13178 (the face and the animation both at a median of +1), 4 ticks after the click sound 1298, 250 Sailing XP (Wiki, since the 3 December 2025 change), a wind mote for a wind or gale catcher that's on and has room (sound 10895), and after Song of the Elves a crystal shard 1 in 6 (Wiki; 846 shards in 5,454 recorded harvests). Without one: "There are no motes in the crystal extractor." a tick later and no animation. While it makes a mote, everyone who sees the boat sees its progress bar: NPC 15111 (crystal_extractor_headbar, with no options) is added on the extractor with the enable line or the harvest, with headbar 82 (40 wide in the cache) at 0, sent again every 5 ticks as the mote nears (0, 0, 2, 4 ... 38 over a 105-tick charge; 0, 2 ... 38 over a 100-tick one), and removed on the mote's tick (rsprox 4295, 939, 940, 944; also over onlookers' boats). Ours: the bar also goes when the extractor is switched off or its owner leaves the boat; Deactivate's "The crystal extractor is now disabled." (never captured), the mote being made is lost and one made is kept; it charges only while its owner is aboard; the crystal-flecked waters' second shard isn't modelled. Live's "The crystal extractor doesn't seem to respond in this area." (15 times, near a dock just after boarding) isn't either: the Wiki says it works at docks since 3 December 2025 and keeps the refusal for bank boats; here it works beside the bank boat, since no source says how near counts.
- range: cooking on a boat's range is the ordinary range's (`Cookers.Cooking.js` handles every loc named Range); live has only one Cook click on record, so nothing sailing-specific is captured.
- salvaging: shipwrecks rise and sink at every site the cache places them; a boat's salvaging hook reels salvage in from one nearby for Sailing XP, and a salvaging station (on a boat or at a port) sorts it into loot for more. Data in `plugins/skills/sailing/data/sailing-salvage.json`
- salvage sorting results (rsprox captures, rev 235: 62,000 "You sort through the <type> salvage and find: N x <item>." lines in about 80 recordings): every salvage type's finds and rates match its Wiki table except where the Wiki records a later change: cannonball quantities (raised 18 March 2026), Fremennik salvage's ironwood and rosewood logs, and Facility bottles (4 February 2026). Opulent salvage's other 40/424 go to the rare seed, useful herb and combat herb tables and a gem table whose empty slot is one coin, 10/424 each (41,430 sorts: 4.6% grimy herbs, 2.4% seeds, 1.2% gems, talismans and key halves, 1.1% single coins; only nature talismans). A ring of wealth doesn't change these rolls, since the salvage gem table has no "nothing" slot. Its talisman slot still rolls the imported talisman table, as every gem-table drop does, until the drop import gives the location talisman. No Sailors' amulet came from 57,000 Plundered, Fremennik and Opulent sorts, where the Wiki gives 1/300-1/450: it isn't rolled while the player owns one. The player's own hook puts salvage in the inventory (1,166 of 1,179 "You reel in some salvage." lines), and a full inventory gives "Your inventory is too full to hold any more <type> salvage." in a message box. Clue scrolls (Small beginner, Fishy easy, Barracuda medium 1/300; Martial hard 1/500; 95% of that with the tier's combat achievements; Fishy and Martial salvage's clues are pre-rolls that replace the sort's loot, the others tertiary) and Soup at 1/800,000 per sort are from the Wiki only
- Barracuda Trials (`BarracudaTrials.Sailing.js`): the Tempor Tantrum, the Jubbly Jive and the Gwenith Glide, in [barracuda-trials.md](barracuda-trials.md).
- the bank boat (`BankBoat.Sailing.js`; rsprox 3863, [Wiki: Bank boat](https://oldschool.runescape.wiki/w/Bank_boat) 15422415): a static ship at 2280, 2543 in the Barracuda Belt, world entity type 11 with its banker (15496) aboard, that nobody boards. Bank and Collect on the boat, its bank crab or its banker work from your own boat beside it. In the recording the player walks along their deck to the tile nearest it first, and hears "I can't reach that!" from a tile where that does not bring them close enough; here the reach is every static ship's, 12 tiles for its locs and 16 for its banker.
- deep sea trawling (`Trawling.Sailing.js`): the shoals and their routes, the nets, the chum stations, fish crates, the fathom stone and pearl and rod fishing a shoal, in [deep-sea-trawling.md](deep-sea-trawling.md).
- rapids and fetid pools (`Rapids.Sailing.js`; the cache map's locs, rsprox), for any player's own boat, on the Barracuda Trials' courses and off them:
  - rapids: gentle 60352, strong 60353, powerful 60354, deadly 60355. Each one sailed through adds a stack (at most 15) of half a tile a tick, up to the hull's cap; with none up, strong rapids start at two and powerful at three ([Wiki](https://oldschool.runescape.wiki/w/Rapids); 940, 944, 948, 1029). 16 ticks after the last one two stacks go, then two more every 4 ticks (3578 ticks 167-187; 908 ticks 3016-3040, 5254-5278). Sound 10698 the tick after.
  - charted rapids (59376-59445) are multilocs on their sea's `sailing_sea_*_charting_complete` varbit: nothing until the player has charted the sea, then gentle, strong or (Weissmelt) powerful rapids.
  - a helm below the rapids' tier (1-4) gets no speed but "The boat's helm was not strong enough to safely traverse the X rapids.", sound 10700 and a hit: 4 from gentle (996, 1001, 3455, 3795), 15 from strong (907, 1013). Off a trial, a boat sunk this way loses its cargo as in combat.
  - fetid pools (60359-60363) hold the boat to half a tile a tick for about 6 ticks. The first 6 ticks of a burst of speed keep them off and end a slow already on; later in the burst they slow the boat as usual (907, 908, 944, 948: all 75 slows during a burst come 6 ticks or more into it). The small bubbles (60358) don't slow it: 3 messages in 158 recorded passes well clear of the other pools.
  - a Barracuda Trial's start or restart clears the stacks and any slow (908 ticks 3061, 3452).
  - ours: deadly rapids' four stacks, the 15 powerful and deadly rapids take off a weak helm's boat, and the 3 tiles from a pool within which a burst says it protects the boat (82 of the 85 recorded messages, though 30 other bursts as near had none).
- sea charting (`Charting.Sailing.js`): the 358 charting tasks, their sea and ocean bonuses and the Captain's log variables, in [sea-charting.md](sea-charting.md).
- crewmates (`Crew.Sailing.js` and `crew/`; live captures from normal worlds and [rsprox.net](https://rsprox.net/database), the cache and the Wiki):
  - data: the ten crewmates are `data/sailing-crew.json` joined with cache table 173 (`sailing_crew`: the ship NPC, Helmsmanship/Privateering/Deckhandiness). The saved state is the `sailing:crew` attribute: met, recruited, five slots and each slot's job.
  - crew slots open at 40, 55, 70, 85 and 95 Sailing, unboosted (skill guide rows, Wiki). A boat holds table 166's `crew_capacity`: raft 0, skiff 2, sloop 5. The first slots go aboard.
  - recruiting goes through each crewmate's Wiki transcript (`npc-dialogues.json`), with the variant, the prose conditions and the recruit messages hooked (`Recruit.Crew.js`, rules in `sailing-crew.json`). A crewmate's own level stands for all of their requirements: quests, the Fremennik diaries for Bosun Zarah, 100 Tempoross kills (varp 2934) for Spotter Virginia. Live order: `_met` as the offer is reached; after their last line `_unlocked`, the highlighted "You have recruited X as a crew member.", the first free slot, and a message box over a fade while they leave their spot. With no slot free they "depart for the Pandemonium" instead, whatever the transcript says (live recruits "Captain Siad", by that name, to the boat). The box has no "Click here to continue" while the crewmate leaves (3 ticks); it's sent again with it as the screen fades back in a tick later.
  - where each crewmate stands comes from varbits. The client resolves their NPCs by them, so one world spawn each covers every state (`npc-spawns.json`; the spots are from recordings or the Wiki's maps, four Pandemonium spots are estimated). The visibility varbit is 0 at the recruit spot, 1 at the Pandemonium, 2 aboard and 3 on the docks. After disembarking, the first slot's crewmate waits on the docks (varbit 19503 on the `sailing_crew_on_dock` spawns).
  - the Crew Registrar's Manage-crew, or "Can I manage my crew?" in the transcript, opens interface 938. Its client scripts draw everything from the slot varbits; a crew list click is varbit 18311, a recruits list click 18310, Assign fills the slot (moving the crewmate from another), and Clear empties it and its job. Aboard (a Barracuda Trial master's "Can you help me transfer my crew away?" opens it at sea), Clear also clears the sidepanel slot (19243 + n) the same tick and the crewmate stops work, and their ship NPC leaves the deck on the tick the interface closes (rsprox 235/936, 235/3461). Their visibility varbit stays 2 until the boat is left. Ours, with no capture: a crewmate assigned aboard into a sailing slot boards on the boarding tile when the interface closes, and one pushed out of the sailing slots leaves as a cleared one does.
  - aboard: the ship NPCs spawn on the boarding tile and show Command to the captain (role varbit 19233 = 10). More crew assigned than the boat holds: "One or more members of your crew cannot board this boat due to its limited size." Crewmates run to a job and walk when they wander; idle ones say a line about every 220 ticks (counted in recordings). The crew tab's radio buttons (937:38) set varbit 19234: button 2 the crew, button 0 the players. Command opens "Crewmate Assignation: <name> (H# P# D#)" with:
    - "Helm and sails (H#)." (the helm's table 181 requirement);
    - "Repairs (D1).";
    - the one crew facility by name, or "Other facility." for a list of them, by `crew_facility` and with "Starboard side"/"Port side" on a sloop (`same_facilities_port_and_starboard`; starboard is hotspot side 1);
    - "Idle." ("Current - " marks the job).
    
    A stat below the facility's: "Your crewmate requires N Helmsmanship to use that facility." The captain says "<name>, take control of the <job>!", "<name>, make repairs!" or "<name>, take a rest!". Repairs with no repair kits in the hold: 2 ticks later (1 when back at it after boarding) "Your crew can only make repairs if the boat has repair kits in its cargo hold.", back to idle, and their line about it. The slot's position varbit is set (client script 9031: 4 helm and sails, 5 repairs, 6 + n hotspot n), and the crewmate walks there. The sidepanel's crew button on a facility row (937:25, fourth button; varbits 19106/19171) and its picker (937:20) do the same.
  - at the helm: the helm is theirs from the order (helm status 3). The captain steers by clicking the sea and sets the sails from the sidepanel. Arrived, they loop the helm animation every 10 ticks and set full sail 3 ticks later (sound 11089). They trim each gust 3 ticks in (sound 10841, and area sound 10807 at the sail cloth, range 5), and the captain gets 40/50/60/70% of the trim's XP at H1-H4 with "You gain some experience by watching your crew work." Taking the helm makes them idle, sails as they are. Trimming is worth the sails' tier in XP (Wiki: 10.5 to 125, `sailing-parts.json` `trim_xp`).
  - on a salvaging hook: with a raised wreck in range they cast on their own (crew cast 1180/1181). Every 5 ticks they play the hook's idle and roll at the player's level. Salvage goes into the cargo hold with their line, and the captain gets 10/20/30/40% of its XP at D1-D4. They stand on the hook's own tile facing out over the side (rsprox), and with no raised wreck in range neither they nor the hook animate (live too). A full hold: "Your crewmate on the salvaging hook cannot salvage as the cargo hold is full." A raised wreck above the captain's Sailing level: "Afraid that ship is a bit too complicated for me to salvage.", once, with the hook's reset (35 recordings, all other players' boats; the condition is the transcript's). A roll that misses: "'avin a butchers at the hook." about once in 72. Deploying their hook yourself makes them idle. Ours: an order to a hook that a player works is refused, as at a net. Hook animations follow the hook model's size (its loc's idle 13565/13572/13579), the player's too.
  - lines over their heads (idle, at the helm, trimming, salvaging) come from the transcripts' at-sea variants.
  - `::crew all | <name or id> | reset | list` (developers): recruits crewmates without their conversations or requirements, into free crew slots, or resets them.
  - Bank-cargo (`BankCargo.Crew.js`, rsprox): the dock crewmate's Bank-cargo, or "Can you help bank my cargo hold contents?", asks "Move all available items from your cargo hold to your bank?" (Yes/No) for the boat docked there; with several docked, the boat selection in its bank cargo mode (11) comes first. Yes: their first line with no "Click here to continue" as the screen fades (50 cycles, minimap kept), 3 ticks later "Your crew start moving the contents of the cargo hold..." (no continue), at 7 the cargo goes to the bank (what a full bank or a maxed stack can't take stays in the hold) and the screen fades in, at 10 their closing line by whether the bank had room. Lines from their transcript. An empty hold: their "nothing to move" line. No boat at that dock: Jenkins' captured lines ("This some 'ghost ship' joke? If not, I reckon yer boat ain't here."; without ghostspeak "Woooo..." and "You think Jenkins is either trying to tell you that your boat isn't at this dock..."); the others, whose lines weren't captured, "Your boat isn't docked here." (ours). The Wiki's Deckhandiness 2 isn't enforced: its refusal was never captured.
  - courier crates (`Courier.Crew.js`, rsprox; capacity from the Wiki): with the boat docked at the port, the crew carry what's left of a task's crates, 2 each with Deckhandiness 3-4, else 1, in slot order. Taking a crate at the ledger table: "Your crew come to help you carry the heavy cargo." and "...There are two more crates of this type to collect, but your crew can help with that."; each appears beside the player with a puff of smoke (2902) in their carrying form for that many crates (table 173 `cargo_npc`) and follows (the second follows the first). Boarding: "Your crew pack the cargo they were holding into the cargo hold.", and they count as taken. Disembarking at the destination with a crate in hand, a tick later they carry the task's other crates out of the hold, and the ledger takes theirs first: "Your crew drop off the cargo that needed to be delivered here.". `sailing_crew_held_cargo_n` (varp 5174+n, crate) and `_amount` (varbit 19473+n) per task slot, varp 5179 the hold they came from. Ours: crew who lose the player (leaving port, teleporting, logging out) put the crates back where they came from and go, cancelling the task drops theirs with it, and a hold too full to pack them leaves the rest at the ledger. A boat destroyed while its crew carry its crates takes them with it: the ledger counts only the crate in hand, and the lost ones are collected again at the source ledger.
  - wind and gale catchers (`WindCatcher.Helm.js`, rsprox 907, 908, 936, 1031, 4306): Activate and Deactivate (from the helm too), trims kept as wind motes while switched on (2, or 3 in a gale catcher; three quarters of the trim's XP, full XP owed on release), Release-mote on the loc or the side panel (the first button of the catcher's hotspot row: 937:25 slot (3 + hotspot) x 4, slot 12 on hotspot 0 as in every recording) for the trim's burst, the motes kept with the boat. Building one keeps its captured wind mote.
  - on a cannon or making repairs: see Combat below.
  - on a trawling net or a chum station: see [deep-sea-trawling.md](deep-sea-trawling.md).
  - not done yet: a crewmate working the wind catcher (they go there and stand; live's switch it on and off).
  - level-up unlock boxes: each level's picture(s) beside its text, as live (`plugins/interface/data/level-up-pictures.json`, see [settings.md](settings.md)).
- developer commands: `::maxboat [default|salvaging|combat|fishing]` gives the boat being customised in the shipyard (else the active one) every part's best tier, the eternal brazier and a preset's facilities, replacing what was built (not while aboard it; the shipyard's display is rebuilt); `::raft`, `::skiff` and `::sloop` give a boat docked at The Pandemonium, `::pandemonium` teleports to its gangplank, `::sailingtools` shows every tool in the cargo hold's tools compartment (their quests don't exist yet), and `::boatmats <hull|keel|sails|helm> <tier> [boat]` or `::boatmats facility <name>` spawns a part's or facility's materials for the shipyard. The dock is where xrsps's raft docks (gangplank 59836 at 3070, 2987); the Pandemonium quest comes later. Junior Jim's Buy-boat opens the Boat Emporium omnishop (`BoatShop.Sailing.js`), and the boat is moored at his dock

## Sea hazards

Hazardous waters and the edge of the charted sea. Code: `Hazards.Sailing.js` and `hazards/`
(`Areas`, `Kinds`, `Crew`, `Border`); tests: `server/tests/sailing-hazards.test.cjs`. Every player's
own boat is checked once a tick, after the boats move.

| Hazard | Kept off by | Effect | Source |
| --- | --- | --- | --- |
| Stormy | storm resistance (oak sails) | 10 to the boat every 12 ticks, lightning (NPC 15492) on the deck for 2; no slow | 3834, 1002175 |
| Jagged reefs | nothing | 5 (Crandor) or 20 (Aehecatl) to the boat every 15 ticks | 940, 944, 3467, 3795, 1002485 |
| Crystal-flecked | adamant keel | 20 to the boat every 6 ticks, spotanim 3333 by it, sound 3821 | beta 1001238, Wiki |
| Profane | nothing | 5 to the boat, the player and their Prayer every 12 ticks, 7 to a player with no Prayer left; no prayers; sound 10454 | beta 1001238, Wiki |
| Sunbaked | nothing | a warning, then 1 to 13 to the player every 18 ticks | 944 (the warning), beta 381 and 1001238, Wiki |
| Fetid | inoculation station | a warning; after *18 ticks* 5 to the player every *6*, and disease (from *20*) | 948, 3467 (the warning), Wiki |
| Tangled kelp | adamant helm | 4 to the boat every *6 ticks* | Wiki |
| Icy | eternal brazier | a warning, the crew frozen; after *18 ticks* the player frozen, and *2, 4, 6... up to 10* to them and the boat every *6* | 1029 (the warning), Wiki |
| Eternal cold | nothing | 50 to the boat every *15 ticks*, the crew frozen; after *18* the player frozen, and *4, 8, 12... up to 20* to them every *6* | 951 (the first hit), Wiki |
| Scalding | nothing | 10 to the boat, 4 to the player and a burn every tick | Wiki |

The numbers in *italics* are ours: no recording stays in those waters long enough, and the Wiki gives no
timing ("every few ticks", "soon afterwards", "increasing damage"). Recorded boats left fetid water after
7 ticks and icy seas after 15 with only the warning; 18 is the sunbaked seas' wait. 951's boat was in the
eternal cold for 9 to 15 ticks and was hit once, so 15 follows the reefs. To replace them, record some 60
ticks in each without the part for it.

- The first effect comes as the boat enters. The count runs on outside: coming straight back neither
  adds a hit nor skips one (3467 ticks 10112-10117).
- All but storms take the way off the boat at once and hold it to half a tile a tick (940 tick 3009:
  3 tiles a tick to half of one).
- The crew panic (position 1, all five crew slots and those aboard on the side panel), dropping their
  jobs; those at a hook say "It's not safe to salvage while in hazardous waters." (958, 959). They take
  no orders until the boat picks up speed outside, its second safe tick, and are idle then (940, 3467). In icy seas and the eternal cold they
  freeze instead: spotanim 369, no animation, no word from those at a hook (1029, 951).
- A frozen player can't walk, but at the helm can still steer out; away from it, a teleport is the way out. Leaving the waters or the boat
  thaws them (ours). They show the crew's spotanim (ours).
- A Sanfew serum's immunity keeps the disease off, not the damage (Wiki). Each effect puts
  the disease back at its worst (Wiki) without restarting its 30-tick clock, or it would never drain (ours).
- The burn is the shared one (`Burns.plugin.js`): at most 5 stacks, and it outlasts the waters. Nobody is credited with it.
- A wreck in waters the boat isn't safe in can't be salvaged, from outside them either (1002499).
  Protected boats salvage there as anywhere (3538 and many others).
- Lightning clouds slow any boat, but do 3 to 5 damage at storm resistance 1 and a blocked 0 at 2 (939, 940).
- The edge of the sea: "The seas here are dangerous. You cannot sail any further this way." every 5
  ticks, and from 16 ticks in sound 2218 and a camera shake every 6, until the boat turns back (966).
- Hazards can sink the boat (its cargo is lost as in any capsize) and kill the player. Dying aboard
  sinks the boat and puts the grave by the last gangplank, food included; a mooring point doesn't
  count (`Death.Sailing.js`; Wiki; `server/tests/sailing-death.test.cjs`). An Ultimate Ironman's items
  fall there too (ours, as is a guest's grave by the host's last gangplank). A player whose boat sinks
  before their death takes effect is ashore by then, and dies there as anyone does (ours).
- **Areas** (`data/sea-hazards.json`): the cache has none, only the hazards' scenery, so each is a
  polygon around its scenery, fitted to some 50 recorded crossings (nearly all within about 1.5 tiles, one off Crandor within 2) and to the charting
  tasks the cache tags with a hazard. In the beta, boats left the profane and sunbaked waters sooner
  than today's scenery ends; the areas follow the scenery. One task tagged icy (Winter's Edge's current duck) starts 24 tiles
  south of the ice. Kelp and scalding waters have no recorded crossing.
- Where two areas touch, the first in the file counts (ours); the eternal cold has icy scenery in it too.
- The counts are the boat's while it is out: logging back in at sea starts them over, with the
  warning. Live's isn't known.
- The Wiki's general text has hazards slow every ship; its stormy seas don't, nor do the recordings (3834, 1002175).
- Recorded difference: the beta's crystals didn't slow the boat; the Wiki says they do. Thirst
  took 12 and 3 in beta 381, and 7 and a 0 in 1001238; the Wiki's hazards table says 1 to 13, its Sunbaked
  seas page 12. How the damage is spread is ours (evenly).
- The sunbaked seas have their own line for a player with heat protection, which doesn't help there: water,
  a choc-ice, or any worn desert clothing, circlet or amulet (Wiki; that one piece is enough is ours).
- Ours: the north edge of the sea; guests suffer what the captain does; the line a blocked prayer
  gives; when crew start waving or crying, and which; 6 to 10 from lightning without storm
  resistance; a crewmate's refusal of a wreck out in unsafe waters. The player's hit shows a tick
  after the boat's (live: the same tick).
- Not there: the cursed seas, whose effects the Wiki doesn't know.

## Combat

Boat combat: sea creatures, the boat's cannons (manned by the player or a crewmate), ranged and
magic from the deck, the boat's HP and repairs, harvesting corpses, and bounty tasks
([port-tasks.md](port-tasks.md)). Code: `SeaCombat.Sailing.js` and `seacombat/` (`Cannon`,
`Effects`, `Creatures`, `BoatHp`, `Loot`, `Repairs`, `DeckCombat`, `EnemyCrew`), `crew/Cannon.Crew.js`,
`crew/Repair.Crew.js`, `porttasks/Bounty.PortTasks.js`; static ships' cannon fire stays in
`ShipCombat.Sailing.js`. Data: `data/sea-combat.json`. Tests: `server/tests/sea-combat.test.cjs`.

Sources: two of the user's own rev 241 rsprox captures (a rune cannon on a camphor sloop against
ospreys; Jittery Jim on a skiff's adamant cannon against terns, with the Pandemonium tern
bounty), rsprox.net recordings (https://rsprox.net/database: the other creatures' sounds and
animations, repair kits), the cache (cannon table 162 via facility table 176, cannonball ids in
table 165, task table 197) and the OSRS Wiki (Boat combat, the cannons' and cannonballs' pages,
Bounty tasks, Repair kits).

- **Cannons.** Operate mans one: `facility_lockedin` 19105 = 4, varps 5042/5043 the loc and its
  table 162 row (8080 adamant, 8081 rune), `sailing_facility_hotspot_number` 19103 = hotspot + 1,
  the combat tab as "Category: Cannon" (357 -> 33, `com_mode` 43 -> 5), "You man the cannon and
  take aim...", the side panel's `player_at_facility_n` and ammunition (`ammo_flags_n` 4,
  `ammunition_type_n`, `ammunition_count_n`), the engage animation 13325 then the idle 13327 and
  the cannon's 13322/13324. Operate again: "You disengage from the cannon." with everything put
  back; walking off (to the helm, say) says nothing. Levels: the facility's Sailing level and the
  table's Ranged one (our refusal wording).
- **Ammunition.** A cannonball used on a cannon sets the preferred one (varbit 19101, the
  cannonball's type 1-22 as in table 165): "Your preferred ammunition has been set to
  <red>adamant cannonballs</col>."; Check-ammunition shows it ("Your preferred ammunition is set to
  ...", or "You have no preferred ammunition type set. Set it by using a cannonball on any
  cannon."), Reset-ammunition clears it ("Your preferred ammunition type has been reset."). A
  cannon fires the preferred one if there's any, otherwise the highest tier it can (`ammunition_max_tier`; Wiki),
  the player's from the inventory first and then the cargo hold, a crewmate's from the hold only.
- **Chainshot and incendiary cannonballs** (Wiki: Cannonball; `Effects.SeaCombat.js`) deal the damage of the plain one of
  their metal and are fired by the same cannons, by the player or a crewmate, from the pack or the hold. Chainshot halves
  the target's speed for 8 ticks. Incendiary burns it: a fifth of the damage rolled, rounded down, before flat armour
  (so a hit of 0 can still burn, and a roll under 5 never does), six times over 30 ticks, whatever burns it is immune to.
  Another one doesn't stack: the six hits start again, at the higher damage of the two
  (`plugins/combat/Burns.plugin.js`, severity "incendiary"). Their projectiles (3768-3774, 3775-3781) and
  impacts (3764, 3765) are the cache's by name and have their sounds built in. The dragon ones can't be obtained; the Wiki
  presumes the same of them. The burn's damage counts towards the captain's share of the kill (event `combat:burn-hit`).
  **No recording found that fires either** (rsprox.net and rsprox.com, by projectile and impact), so these are ours: a
  plain ball goes before an incendiary and that before a chainshot of its tier when none is preferred; a miss neither
  slows nor burns; a slowed creature moves on every other tick, and another chainshot starts the 8 ticks again; the
  burn's hits come every 5 ticks from the landing, and another shot doesn't move them; of two captains the burn is the
  one's whose damage it uses, or the one's who keeps it going when that one has left the game; the burn gives no
  experience, as other burns; a hostile ship only takes the damage (the design blog's fires on its deck aren't built).
- **Firing.** Attack on a creature while manning fires every 7 ticks (`attack_rate`) until it dies
  or leaves the cannon's reach, 15 tiles in the 180 degrees in front of it (Wiki): "I can't reach
  that!". A shot: the gunner's 13326, the cannon's 13323 and its flash on the cannon's own deck tile, by
  the cannon's rotation (`vfx_sailing_cannon01_small01_attack01-04`: 3538 facing 1, 3540 facing 3,
  in 900 recorded shots), the cannonball's projectile from the tile outboard of the cannon (x - 1
  facing 1, x + 1 facing 3; 3487-3494; start 0, end 46 + 5 a tile, angle 15, heights 30 to a
  quarter of the creature's impact height: rsprox prints map_projanim_v2 heights four times over,
  120 -> 210 for an osprey, 264 a tern, 20 a shark), the impact 3541 (at the full height) delayed
  to land with it, and the hitsplat
  floor(end / 30) ticks after the shot (captured: 51-59 -> 1 tick, 61-89 -> 2, 96 and 111 -> 3) with
  sound 10927. The side panel's ammunition count goes down, `weapon_n_has_target` 1,
  `last_fired_ammunition_player` the type.
- **Damage and XP** (Wiki): the player's ranged max hit with the cannon's and cannonball's strength
  added to the worn gear it counts (not the weapon, shield or ammo slots), prayers and set effects
  included; accuracy the same way against the creature's heavy ranged defence. Cannonball bonuses
  are the Wiki's (table 165's stats are server side). 1 Sailing and 4 Ranged XP per point of the
  rolled damage, overkill included, on the shot (captured: 48 dealt to an osprey with 48 left gave
  59 Sailing, 236 Ranged). A crewmate's max hit is floor(floor((Sailing x (cannon + ball + 64) +
  320) / 640) x (Privateering + 13) / 20); their accuracy uses the captain's Sailing (ours). The
  captain gets 0.7 of a crewmate's damage as Sailing XP and no Ranged (captured: 9 -> 7, 13 -> 9,
  17 -> 12, 21 -> 15), with "You gain some experience by watching your crew work." at most every 21
  ticks (captured gaps 21-32).
- **Crewmates on cannons**: they stand on the deck tile inboard of the cannon, facing it (captured:
  Jittery Jim at 3876 for a cannon at 3875), and drop the cannon's idle pose when they leave it; by Command or the row's crew picker, needing the cannon's Privateering
  ("Your crewmate requires 3 Privateering to use that facility."), and not while the player mans
  it ("A player is already working at that facility."; the player manning it while they walk there
  sends them back to idle). No ammunition in the hold: "Your crewmate
  on the cannon can't find any ammo in the cargo hold." and "I can't find any ammo in the cargo
  hold." over their head, once until they next fire (live repeats it now and then). Orders are the cannon row's first two buttons (row 3 + hotspot: slots 16
  and 17 for a skiff's hotspot 1): the first cycles "Await further orders!", "Fire at will!" and
  "Attack my targets!" (`weapon_n_following_target` 1, 2, 0), the second is "Hold fire!", said by
  the captain. Following the captain they take the captain's target, whether the captain mans a cannon or attacks
  with their own weapon ("Fire!"); firing at will they
  pick the nearest creature the cannon reaches, for 10 minutes (captured: 1000 ticks), then follow
  the captain again.
- **Sea creatures** (`data/sea-combat.json`, every spawned kind; their animations, death sounds
  and aggression are the NPC definitions', with `npc-combat-defs.json` entries giving each no block
  animation, as captured): hit by a player on their boat, or near one when aggressive (krakens and
  every shark but the bull shark, Wiki; ours: 8 tiles), a
  creature takes the boat as its target, never the player aboard. It comes over the water to its reach of
  the hull (ours: birds 4 tiles as the captured osprey, the veiled kraken 6, the rest beside it) and attacks
  every attack speed ticks: its attack animation and sound (osprey 13233/10925, tern 13237/10936,
  rays 10933, frigatebird 10915, mogre 10802, dolphin 10912; sharks silent), then a tick later
  (captured) a roll against the hull's defence up to its max hit, less 1 per 100 of the keel's
  armour (Wiki; a creature with a lower max hit than that can't hurt the boat), with sound 11165
  for a block and 10700 for damage. Under the hull it can't attack (Wiki); it gives up 20 tiles
  behind (ours).
  **Krakens** fire magic instead (rsprox 948 and 944, 163 attacks, and a contributor's recording,
  29), from up to 13 tiles between their middle and the boat's: `npc_kraken01_magic01`, a cast
  graphic, an area sound (range 8) and a projectile per kind (pygmy 3516/10929/3513; spined and
  armoured 3517/10929/3514; vampyre 3518 at height 96/213/3515). It launches at cycle 41 and lands
  at 36 + 5 a tile, 60 at least; the hit comes `ceil((end - 6) / 30)` ticks after the attack (2 to 4),
  as all 163 did. It is locked onto the boat's HP-bar NPC, so it follows a sailing boat. Those are
  shots at a sloop, but for one at a raft from 9 tiles; at a skiff they are the same, from 5 to 12
  tiles (rsprox 935, 936 and 1030, 26 attacks). The veiled kraken attacks with
  Crush (Wiki) and is in no recording we found, so it keeps the plain attack and a reach of ours.
  Someone **ashore** a creature only fights back (Wiki, Bull shark: "they will not attack except in
  retaliation"), a kraken with its own projectile. For the aggressive kinds that is inferred: in rsprox
  1203, 3998 and 1211 a player stands ashore 12 and 13 tiles from krakens for some 260 ticks,
  unattacked, but never nearer. A **bull shark** follows someone ashore within 5 tiles of it
  (`follows` in the data; Wiki, and rsprox 243/975110 ticks 137-159, 243/976035 ticks 9776-9901) until the
  shore stops it, without attacking.
- **The boat's HP.** `boat_hp_npc_tiny/small/medium` stands on the deck (raft and skiff (3,3), sloop
  (3,8), captured for the skiff and sloop) while the player is aboard; hits on the boat show as
  hitsplats on it (the client draws a deck NPC's hitsplats and health bars where its deck is drawn) (12 for the owner's block, as captured) with the boat's health bar (headbar 19,
  100 wide, on a skiff; 21, 140 wide, on a sloop; the raft's 17, 60 wide, follows the sizes'
  pattern). The HP goes to `sailing_sidepanel_boat_hp` and the slot's stored HP. At 0 the boat is
  lost: all of its cargo goes when a creature, a ship, rapids or a sea hazard sank it (Wiki; a Barracuda Trial's hazards
  only send the player back, as before) and the player escapes to land; the boat is sunk until a
  shipwright recovers it.
- **Repairs.** A repair kit's Apply aboard (rsprox.net recording 3455): `human_repairkit`, sound 2101
  at 15, 30 and 45 cycles, "You use the repair kit to fix up the boat.", the kit used and the boat
  repaired by the kit's hitpoints (wooden 5, oak 10, teak 20, mahogany 30, camphor 40, ironwood 45,
  rosewood 50; Wiki). It holds off the player's next cannon shot 3 ticks (ours, as food). A
  crewmate on repairs uses the hold's kits (best first, every 5 ticks: ours) for the kit's
  hitpoints plus their Deckhandiness less 1 (Wiki), saying "Aye, that's better.". The side panel's
  repair kit count is what the hold's kits repair (5 a wooden kit, as captured).
- **Corpses and loot.** A creature dies with its death animation and sound (osprey 10926, tern
  10937, rays 10934, mogre 10799), and 2 ticks later lies as its corpse (`_dead`, op1 Harvest) for
  two minutes (Wiki), then respawns its usual time later. Its drops wait for the harvest: the killer's Harvest picks it up beside the
  hull (`human_pickupfloor`, the loot a tick later) or throws a net further out
  (`sailing_human_loot_net_cast_01` with spotanims 3519 and 3521, projectile 3520: start 30, end
  90, angle 255, progress 112, heights 128 to 0), pulling it a tile a tick towards the player for six ticks (its death left its movement locked; the net
  frees it, and while it's pulled, as while a creature fights a boat, its walk is scripted: core's
  NPC movement coordinator doesn't wander it or walk it home) (stopping beside the hull; the net's
  3522 on it from the third tick for four, then 3523) and looting 9 ticks after the throw (captured).
  Out of the net's reach (ours: 10 tiles), the player first walks along the deck to the tile
  nearest it (`BoatManager.deckTileToward`), as for any main-world NPC's option from a deck. The loot goes into the inventory, each item
  flying in (script 7192 with the corpse, a loot key counting up, the item and the amount) with
  sound 2581; without room for all of it, it all drops under the player (Wiki).
- **Loot rules**: a harvest's loot goes through the same hooks as a kill's drops (NpcDrops'
  `npc-drops:add`, `npc-drops:roll` with everyone who damaged the creature, `npc-drops:generated`,
  with the creature's own id), so an Ironman's shared kill keeps nothing, members items go on a
  free world and the collection log counts it; a bounty part only counts if it survives them.
- **Bounty parts** in a creature's drop table (Wiki tertiaries, "only dropped while on an applicable
  bounty task") come only from an active bounty (porttasks/Bounty.PortTasks.js); harvests drop them
  from the table's roll.
- **From the deck** (Wiki): bows and spells reach sea creatures from the deck of the player's own
  boat (the one a creature fights back against), measured from the
  boat's tile on the sea (core `CombatPosition`: across a deck both are measured from the
  main-world tiles under them, over main-world clipping, and projectiles fly in the main world);
  melee says "I can't reach that!", and nothing ashore can be attacked. Out of reach, the player
  walks along the deck to the tile nearest the target and attacks once in reach; when the deck
  takes them no nearer, "I can't reach that!" (captured). The client faces a target in another
  world view from where the player stands in the world, relative to the deck it turns with
  (`PlayerMovementSync.acrossDeckOrientation`).
- **An enemy ship's crew** (`EnemyCrew.SeaCombat.js`; Wiki: The Red Reef; rsprox 238/4152 ticks 749-903, 241/900144
  ticks 3854-4037) is fought the same way: bows and spells at the weapon's own range, no melee. In the ship's data
  (`static-ships.json`) each has a `role`. The captain shoots an iron arrow every five ticks at a player within seven
  tiles, unprovoked, and Protect from Missiles stops it; the others shoot only as the last one aboard. An NPC's shot
  across decks lands by the distance at sea (`Projectile.arrivalCycles`), as it does ashore. With both
  cannoneers dead the ship's cannons stop. Seven ticks after the last of them dies, the ship counts as sunk.
- **Not from a facility.** At the helm an Attack click on any NPC, at sea or ashore, is answered on its tick with "You
  cannot do that while operating a boat facility." (rsprox, 13 clicks, such as 948 ticks 1800 and 18074 and 1004 tick
  5593). The player looks at the NPC for that tick and turns back on the next, nobody walks and the steering goes on. A
  crewmate at a cannon still takes the target (3461 tick 11795). From further off it is "I can't reach that!" (3461 tick
  8084): 19 clicks from 12 tiles or more, against ten or less for 11 of the 13. Ten tiles as the limit is inferred from that.
  Also inferred, from the line's wording: trawling nets and salvaging hooks refuse in the same way, for captain and guest,
  and so do spells. A cannon does not, since attacking is what it is for. Ours: an auto-retaliation from a facility is
  dropped without a line, as nobody asked for it. A fight already under way ends with the click on the facility.
- **Not done**: the veiled kraken's 15 flat armour, the ballistic attractor, the cannons' auto-retaliate setting, the side panel's NPC
  target layer (937:26), Telekinetic Grab on corpses, the herb sack when looting, crewmates "fire at will"
  needing their target cleared, and multi-combat limits at sea.
- Shipwright Seb repairs the boat visiting the shipyard for 50 coins per missing hitpoint,
  with canonical confirmation, a remembered warning choice and PIN-guarded bank fallback.
  See [repair sources and verification limits](shipwright-repairs.md).

## Client

The tsps client already decodes `REBUILD_WORLDENTITY`, `WORLDENTITY_INFO` and world-view ids in player and NPC sync. Ported from xrsps: `worldEntityMotion` (placing the deck scene at the boat's position), the `WorldEntityAnimator` fix, `HelmSteering` (click-to-heading on the sea surface), and the picking, camera and minimap changes that follow the player's root tile.

- Steering from the helm (`HelmSteering.ts`): a click on the boat's deck scene, which includes its drawn border just outside the world view (`DECK_SCENE_MARGIN`), aims at where the mouse ray meets the water; any other click is a world tile. Before the margin, a click on that border was taken as a world tile thousands of tiles away and steered the boat off in a fixed wrong direction.
- A boat's deck is its own map square (overlay map 200 + entity index). It is never pruned with the map grid, which it is never in (or every grid move while sailing would drop the deck and rebuild it), and it never fades in like new terrain.
- A boat replaced by a new one (the shipyard respawns it after a build or part swap) gets a new entity index, as live does (970 -> 972 in a capture), so viewers despawn the old and spawn the new in the same update. The client keeps the old deck drawn until the new one's is built (or five seconds pass), so the boat doesn't vanish while its deck loads.
- Items dropped aboard lie on the dropper's deck tile in the boat's scene, with the usual reveal and despawn timers (rsprox capture 3837, rev 235: `obj_add` on the deck tile). The client puts them on the deck's map square, on the deck plane where its floor and locs are, so they move with the boat, and their click box is there too. WebGPU gives their meshes the deck's placement matrix each frame (`GroundItemMeshes`); WebGL lays them out again once a rebuilt deck square (a boat setting sail) gets its deck plane.
- A boat's idle animation (the raft's is sequence 13424: about 1.2 degrees of pitch and 5 model units of lift) is part of its placement, in the order the OSRS client composes it (`Scene.drawInternal`): move the deck to its hull centre, animate, turn to the heading, place in the world (`WorldEntityAnimator.compose`). Applied after the view matrix instead, the pitch turned the hull about the camera, so the boat rose and sank by tens of units, more the further the camera was.
- A boat's move ends 33 client cycles after its position arrived (`WorldEntity`, OSRS `LinearWorldEntityInterpolator`), not 33 after the move began. Positions arrive every 30 cycles, so a move starts about 3 cycles after its position and lasts 30. Counted from the move's start each lasted 34, the boat fell behind, and every few seconds it covered two positions in one move: a surge of speed.
- A boat moves every frame by one clock, `OsrsClient.getFrameCycle`, and by parts of a unit. Its cycle and the fraction of it used to come from two clocks (the client's cycle and the server tick's phase), so it jumped back and forth along its course by up to a cycle's distance. The camera following a boat eases by the same clock and isn't rounded to whole units.
- A player's grab, hold and trim sequences at a helm (13340-13344, 13351-13355, 13362-13366) are posed on the CPU with the game's whole-number steps (`needsWholeNumberPose`), unless vertex snapping is removed in the HD settings. The exact label-matrix pose puts a hand up to 8 model units (raft) or about 10 (larger hulls) from where the game does, beside the helm it holds; other sequences differ by 3-5 and keep the exact pose, so this id list is a special case of a general difference. A crewmate at the helm is gated the same way (`actorNpcs.ts`). The idle helm sequences (13334, 13345, 13356) are left out of scenery smoothing.

## Testing

Headless tests like `trade.test.cjs` and `bank.test.cjs`, one per lifecycle row: every exit path leaves exactly one consistent saved state and no live instance. Plus movement and collision, and sync range (a viewer gets the boat when it comes into range and loses it when it leaves).

## Open questions

- Recovery fee once boats take damage and have facilities (the wiki gives only the base fee).
- The Escape message and its confirmation prompt are placeholders; the live wording is unconfirmed. The board and disembark lines are captured.
- Logging out at sea when the boat last left from an island mooring point rather than a port (a Dec 2025 fix changed this; unclear if it differs).

## Sources

- [Sailing](https://oldschool.runescape.wiki/w/Sailing), [Boat](https://oldschool.runescape.wiki/w/Boat), [Mooring point](https://oldschool.runescape.wiki/w/Mooring_point), [Buoy](https://oldschool.runescape.wiki/w/Buoy_(Sailing)), [Shipwright](https://oldschool.runescape.wiki/w/Shipwright) — OSRS Wiki
- xrsps (`bank-overhaul` branch) `docs/internals/sailing.md` and its engine code, the starting point for the engine and client work
