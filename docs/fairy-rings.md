# Fairy rings

`server/plugins/world/FairyRings.plugin.js`, built from two live OSRS captures (rsprox) of a player using a fairy ring: Configure, turning the dials, Confirm (once refused at a warning, twice teleporting from beside the ring), "Last-destination" to the ring they stood on, and "Zanaris". The OSRS Wiki ("Fairy ring") covers the requirements.

## The cache

All 64 dial combinations are rows of **db table 89**:

| Column | Holds |
| --- | --- |
| 0 | the destination id the server sends in varp 817 (`fairyring_destination1`): AJR 32, AJQ 33 |
| 1 | the combination's index, sent in varbit 5374 (`fairyring_lastloc`): AJR 14, AJQ 15 |
| 2 | the destination, a packed coordinate; combinations with no destination have a placeholder, as has DIQ |
| 3 | the code, spaced ("A J R") |
| 4, 5 | the travel log's text and "Add Favourite" star components (interface 381) |
| 7 | the name ("Fairy ring (AJR)") |
| 8 | the travel log text ("<br>Fremennik Province: Fremennik Slayer Cave") |

The dials are varbits 3985/3986/3987 and count **anticlockwise**: by value 0-3 the letters are A D C B, I L K J and P S R Q, so the index is `dial1 * 16 + dial2 * 4 + dial3` (AJR is 0 3 2 = 14). The rings (`fairyring_minorhub` 29495, Zanaris' 29560, the POH ring 29228) are not multilocs: op 3 is a plain "Last-destination" for every code. Varbit 20251 (`fairyring_lastloc_opvis`, 64 + the index) is sent with it; our client does not use it, so the option shows (as "Last-destination", without the code) before a first use too.

## What OSRS sends

- **No staff wielded:** "The fairy ring only works for those who wield fairy magic." (A staff in the inventory isn't enough.)
- **No permission from the Fairy Godfather yet:** "You don't have permission to use that fairy ring." (rsprox.com [328523c1](https://rsprox.com/recordings/328523c1f6d14639b3fbeac7b29e1298/?from=23279&to=23280#t23280) tick 23280 and [8c1771c6](https://rsprox.com/recordings/8c1771c652764c49a9617ee0f1458e48/?from=6659&to=6663#t6663) tick 6663, rev 243, both on "Zanaris"). It comes before the staff's line: both players had neither. 11 and 9 ticks before the refusal they catch a butterfly with a net (animation 6606; ticks 23269 and 6654), and nothing they wear changes in between.
- **Configure:** the dials reset to 0; the travel log's text is set for every code (blank for codes not used yet), the Fairy Queen's Hideout line ("<col=ffffff>AIR</col> DLR DJQ AJS<br><col=ff981f>Fairy Queen's Hideout</col>") and the 10 favourite slots; script 917 (`toplevel_mainmodal_background`) with `[4212288, 50]` dims the whole game view; then the dials (398) open on the main modal and the travel log (381) on the side modal. Varbit `busy` (12393) = 1 follows a tick later.
- **A rotate button** (398:19-24, clockwise and counter-clockwise per dial) turns its dial one step.
- **Confirm** (398:26), tick 0: varp 817, varbit 5374, varbit 20251 (`fairyring_lastloc_opvis`) = 64 + the index; the player, configuring from beside the ring, walks onto the ring's own tile (facing reset); both interfaces close and `meslayer_close` (script 101) runs with `[28]`, closing the travel log's search box if it is open. Then:

| Tick | Sent |
| --- | --- |
| 1 | graphic 569 (`fairy_flower_ring`), animation 3265 (`human_fairy_vanish`) with delay 30, sound 1098 |
| 4 | the teleport; animation 3266 (`human_fairy_appear`) |
| 5 | `busy` = 0; animation reset |

  The ticks are the same for a player who is on the ring's tile already: only the step is missing (rsprox.com [e4097f31](https://rsprox.com/recordings/e4097f31bef3486c90fefed1b76982c8/?from=4234&to=4240#t4234), rev 243, ticks 4234-4240; [d53c688b](https://rsprox.com/recordings/d53c688b24434f6e8f477502f0e8de91/?from=3543&to=3549#t3544), rev 242, ticks 3544-3549). Live clears `busy` a tick later when the client is slow to build the new map; ours doesn't wait for it.

- **"Last-destination"** (op 3) and **"Zanaris"** (op 1, code BKS) skip the dials. Both were captured from the ring's tile: `busy` and the flowers at once, the teleport 3 ticks later, `busy` 0 a tick after. To the ring the player stands on, the animation plays without moving them.
- **Close** (398:27) is client script 29 (`if_close`); the server only clears `busy`.
- **AJQ** (Dorgesh-Kaan cave), for a player without a light source: at Confirm, varbit 3865 (`cws_warning_15`) = 1, `meslayer_close [28]` and `toplevel_mainmodal_open` (2524) `[-1, -1]` run, and the warning (578) opens: "This fairy ring code leads to a dark area. Are you sure you want to go there without a light source?" with "Yes I am sure." (578:17) and "No, I am not properly equipped." (578:18). No closed it and cleared `busy`.

## The travel log and favourites (rsprox captures 3997 and 3998, rev 237; 236/3951 and 230/312 for Use code)

- **Use code** on a used code, a favourite or the Fairy Queen's Hideout: synth sound 2871 and the dial varbits, on the click's tick. The rotate buttons play no sound.
- The hideout row highlights and presets the next code in AIR → DLR → DJQ → AJS, reading
  Fairytale II's existing per-player route prefix (issue #7550; Wiki, Fairytale II — Cure a Queen,
  "Regrouping"). Reading or cancelling the log does not advance it: only actual travel, including
  DJQ's no-trip step, does. Wrong codes and logout keep the quest's existing reset rules. Completing
  the route starts the next visit at AIR; there is no separate log counter or saved route state.
- **Add Favourite** (a code's star, or op 2 on its row) puts the code in the first empty slot of 10, with the game message "Added A K R to your favourites." (the code spaced). On the same tick: `fairyring_fave_<slot>` (varbits 20240-20249, 7 bits: 64 + the code's index, so its three dial letters and a set flag) and `fairyrings_favourite_opvis` (20239, one bit per filled slot); then the whole log's text again, the dials and the log opened again over the same backdrop (script 917 `[4212288, 50]`) and `meslayer_close [28]`.
- **Remove Favourite** (the slot's star, or op 2 on it): the slot's varbit and bit back to 0 and the same refresh, with no message. The other favourites keep their slots; the next one added fills the gap.
- In the log, a favourite's code is blank in the list of used codes (it shows only in its slot). A slot shows the code's log text (`fave_<n>`) and the code spaced ("A K R", `fave_code_<n>`).
- At login the favourite varbits and `fairyrings_favourite_opvis` are sent with the last destination's.
- The ring's op 4 "Favourites" takes a favourite from a sub-menu (a sub-op) and plays the usual fairy teleport there. Chosen without one, it sends "You will need to select a favourite from the sub-menu." Our client and server have no sub-ops for locs, so only that line is implemented; no client script reads the favourite varbits (they drive the sub-menu).

## DIQ: the ring in the player's own house

The cache gives DIQ (destination id 103, index 19) no destination and no travel log text. Two recorded trips, both from Zanaris' ring:

- **A ring in the house** (rsprox 230/02879, Confirm at tick 6479-6481): the last destination, the closed dials and the flowers as for any code. On tick 4 (6485) the animation resets and the house's loading screen opens with its jingle; no appear animation follows. On tick 6 the screen is gone and the player stands at 1965,5700, the tile east of the 2x2 ring at 1963,5699, on its north row.
- **No ring in the house** (237/01098, Confirm at tick 16204, a house at Aldarin): the same start, then the appear animation on the player's own ring on tick 4 and, on tick 5, the mesbox "No suitable ring could be found at the destination." The code is the last destination all the same.
- **The travel log** names the town of the house's portal: "<br>Asgarnia: Rimmington house portal", "<br>Kharidian Desert: Pollnivneach house portal", "<br>Kandarin: Rellekka house portal" (live's own region), "<br>Karamja: Brimhaven house portal", "<br>Kandarin: Yanille house portal", "<br>Varlamore: Aldarin house portal". For a player who owned no house (234/03275, ticks 1422-26727) it read "<br>Unknown POH portal".

How ours works: Construction answers `construction:fairy-ring` (the house's town, whether a Fairy ring or a Spiritual fairy tree is built, its portal's tile) and loads the house on `construction:fairy-ring-travel`, as a house teleport does: its default building mode, and its refusal while guests keep it from opening in building mode. The staff, permission, Wilderness (level 20) and teleblock checks are any code's; content that locks areas is asked about the house's portal. From another player's house it goes to the player's own. The league fairy mushroom dials it too, and its Last-destination goes through the portal's tile into the house.

Not recorded, so ours: no house at all gives the same line as no ring; DIQ used without a ring stays in the travel log (234/03275 shows it there for a player with no house); the regions of Taverley (Asgarnia), Hosidius (Great Kourend) and Prifddinas (Tirannwn); DIQ at the ring in the player's own house is the ring they stand at ("I hardly moved at all!"); the landing is on the same side however the garden is turned.

## Stowaway creatures

The Wiki (Fairy ring, citing Mod Ash, 24 February 2021) gives seven special rings a 1/6 chance
of bringing a creature through with the player when teleporting away from them: AJS a penguin,
AKQ a grey chinchompa, BIQ and DLQ a jackal, DIP an unattackable Abyssal Sire spawn, CLR an
unattackable small ninja monkey, DLR a badger and DIQ a servant. The chance is rolled even for
the same destination or an invalid code from a world ring, and for a locked code (or DIQ with
no ring) refused back onto the ring the player stands at (the same teleport-back; ours, not
recorded). An invalid code at the player's own-house DIQ ring returns "The fairy ring
combination is not a valid destination." without rolling or spawning a creature (pre-existing
path, not recorded).

- **Recorded (rsprox.com `d53c688b`, rev 242, normal world 547):** DLR to AJS lands at tick 3650
  and badger 2126 is added on the landing tile at 3651, facing south. It walks away on 3652-3654
  (`2499,3895`, `2499,3894`, `2499,3893`, the south-west tiles being blocked), facing the player
  each step; on 3658 it stops facing the player, on 3659 it steps east (ordinary wandering), and
  it is deleted on 3661, ten ticks after it appeared. A second badger (3701-3711) and the return
  trip AJS to DLR (landing 3731, penguin 2063 added at 3732, walking south-west on 3733-3735 to
  `2210,3096`, gone on 3742) follow the same timing. `e4097f31` (rev 243, normal world 371) shows
  badger 2126 after the no-trip code DJQ from DLR: added at 4259, moving south-west on 4260-4262,
  facing reset at 4266 and gone at 4269.
- **Our implementation:** on landing the source ring is looked up from the ring the teleport left
  (or the player's own-house ring landing for DIQ), the 1/6 roll is made, and the creature spawns
  on the next tick on the landing tile facing south, in the area the player landed in: the house
  instance for a DIQ destination, and the world (no private area) when leaving an own-house ring
  for a world ring. It walks three tiles away over the next three
  ticks (diagonal, then vertical, then horizontal, respecting collision), faces the player through
  tick 6, stops facing on tick 7, and is removed on tick 10; from tick 8 it may wander within 3 tiles
  as the recorded badger's east step shows. A cancelled trip or dead/logged-out player does not
  spawn. The DIQ servant copy is marked as a stowaway and Talk-to on it opens no dialogue, so it
  cannot greet or be hired as a Servants' Guild servant (ours, not recorded).
- **Evidence gaps / our choices:** no public recording shows the creatures of AKQ, BIQ, DLQ, DIP,
  CLR or DIQ. Their cache ids are 2910 (`hunting_chinchompa`, grey chinchompa), 4185 for both
  BIQ and DLQ (jackal; 11583 is its duplicate), 5917 (`abyssalsire_spawn_dying`, the unattackable Spawn without options),
  1462 (`mm_transmogrification_small_ninja_monkey`) and 221/223/225/227/229 (the five POH servants).
  The DIQ servant is the player's hired servant from Construction's `construction:fairy-ring`
  reply; with no servant hired, no stowaway appears (ours, not recorded: we do not invent a
  default servant). A guest using another player's house ring is not recognised as DIQ's source
  (ours, not recorded).

## Implementation

- A player not on the ring's tile steps onto it first, for every option, and the flowers follow a tick later: the capture shows that for Confirm, so Last-destination and Zanaris from beside the ring do the same. The ring is solid in the cache (clip type 1), so the step bypasses collision, as agility's forced walks do.
- **Locked codes** (the Wiki's per-code requirements): AJQ, BJS, CIP, CLR and DLS need their quest done; AIS, AJP and CKQ need a visit to Varlamore (`varlamore_visited`, set by the quetzals' first Fortis landing — or at creation, by `AreaUnlocks.LeagueMode`, for a league character whose starting areas include Varlamore, i.e. Demonic Pacts); AKP, BLQ and BJR need a quest stage. Only the Varlamore line is recorded (226/01695); the rest are TSPS wording in its style.
- Closing the dials by any route runs `meslayer_close [28]`, so Close and Escape close the search box too.
- A click on the dials or the log counts only while the dials are open, and closing them forgets the ring they were opened at. A walk click handled before a Confirm in the same tick closes them, so the walk wins.
- Moving a player (`moveTo`) closes neither the dials nor AJQ's warning. Confirm and the warning's Yes therefore check that the player is still at the ring: on its tile, beside it, or on the tile they opened the dials from (a house's ring covers 2x2 tiles). If not, the interface closes and nothing else happens. Yes also repeats Confirm's checks on the player and the trip. This is our safeguard, not recorded behaviour.

- The table is read at startup; the Wiki-based `fairy-rings.json` it replaces is gone.
- Saved per player: the last code (its varp and varbits are sent again on login), the codes used (the travel log shows those) and 10 favourite slots (as a comma list, empty slots blank).
- The warning's "Don't ask me this again" (578:20) toggles varbit 3865 between 1 and 2, and 2 skips it; the capture doesn't show the toggle. What counts as a light source is what counts in the dark areas (`Darkness.plugin.js`, from the Wiki's Light sources table).
- The dial letters are 12 models (16237, 16243-16283) that script 398 rotates with `if_setmodelangle`; the selected letter sits at the bottom, behind a window in the wooden bar (component 18, model 16236). The window's faces are translucent (alpha 192). OSRS draws widget models straight into the frame, so the letter shows through. The client draws each widget model into its own texture, so `client/ui/model/Model2DRenderer.ts` now keeps each pixel's coverage, and a translucent face stays translucent instead of blending with black (`client/tests/widget-model-translucency.test.ts`).
- The Confirm button's destination name ("Slayer cave" for AJR) is not OSRS: the cache's text is "Teleport to this location" and the capture sends nothing for it. It is RuneLite's Fairy Rings plugin, ported as a client plugin (`client/game/plugins/fairyring`) with RuneLite's names; it renames the button after each run of script 398, the dials' varbit listener (`client/tests/fairy-ring-plugin.test.ts`).
- `server/tests/fairy-rings.test.cjs` checks the table, the dial order, the staff rule, Configure, the dials, the Confirm teleport tick by tick (from the ring's tile and from beside it), a Confirm after the dials closed or after the player was moved, AJQ's warning, Last-destination, the favourites and the special rings' creature ids. `server/tests/fairy-ring-stowaway-creatures.test.cjs` checks the stowaway spawn, walk, facing reset, despawn and miss through real ring clicks and world ticks, plus own-house DIQ as a source to a world landing (world area), DIQ into the house (house area), no hired servant, a same-destination trip, an invalid code, a locked-code refusal and a no-ring DIQ refusal back onto DLR.
