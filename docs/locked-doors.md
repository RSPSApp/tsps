# Doors that never open

`server/plugins/objects/LockedDoors.plugin.js` answers Open on these doors with their recorded
locked line (a chat message, a message box, or an NPC's chathead line); the door stays shut. The table is `server/plugins/objects/data/locked-doors.json`.

The Doors plugin pairs a closed "Open" loc with closed id + 1 when that is a same-model
"Close" loc. Two locked doors fit the rule (`prisonbarsdoor_locked` 9563 -> `prisonbarsdoor_open`
9564, `frisb_abode_door_locked` 21341 -> `frisb_abode_door_open` 21342), so they swung open, and
`fortis_door_l_locked` (55096) opened as well. LockedDoors claims them through Doors'
`door:toggle` request before any pair is looked up.

From rsprox captures:

| Loc | Where | Live | Recordings |
| --- | --- | --- | --- |
| `prisonbarsdoor_locked` (Cell door) | Port Sarim jail cells, 3012,3189 / 3012,3192 / 3012,3195 | chat "The door is securely locked.", synth 2402, the player turns to the door. Answered from either side, the wall's end tiles too: idle at 3012,3196 the reply comes on the click tick (face south); from 3012,3187 one step to 3012,3188, the reply the next tick (face north) | rec 323 (rev 230) ticks 4202, 4897, 4900 |
| `fortis_door_l_locked` (Door) | Civitas illa Fortis, 1500,3223 | the player walks to 1500,3222; the tick after arrival a message box "The door is locked." with synth 2402 | rec 1695 (rev 226) tick 2556 |
| `frisb_abode_door_locked` (Door) | Neitiznot houses, 2345,3807 / 2347,3801 / 2352,3801 | chat "The door is locked.", no sound. From 2349,3801 the player steps to 2348,3801 (the wall's end), then the reply, facing west | local 1000321 (rev 227, a Leagues world) tick 11928 |
| `hos_grape_odddoor` (Door) | Outhouses at the Fossil Island Museum Camp, 3722,3816, and the Hosidius vinery, 1817,3537 | walking up from the south the player stops at 3722,3815 and turns north; the tick after, the man inside (`hosidius_man_on_toilet`, 6776) says "Occupied!" in his chathead (chat_left 231, head animation chatang1 614) with synth 2402. The loc has no open leaf (11764 is the outhouse roof) | rec 3040 (rev 231) tick 5736; local 1000187 (rev 227) tick 4946 |
| `fai_varrock_resting_broken_door` (Door) | West Varrock, 3152,3403, a broken door resting against a wall | chat "It looks about as open as it's ever going to be.", no sound, the tick after the player arrives on 3152,3403 | rec 3219 (rev 232) tick 11200 |
| `vmq1_prisondoor` (Gate) | The cell on Varrock Palace's roof, 3205,3471,2 | a message box "The gate is securely locked." with synth 2402, the tick after the player arrives on 3205,3472 | rec 3220 (rev 232) tick 11400 |
| `contact_barricade` (Gate) | Sophanem's boarded-up west gate, 3265,2784 (two tiles, 3265,2784-2785) | the player runs up to 3266,2784 and stops, turns to the gate the tick after, and the tick after that a message box says "The gates are securely boarded up. There's no way through.", no sound. Recorded after Contact! only; ours answers the same at every stage of it. From outside, the map's own wall leaves (44037, 44039) keep the player out of reach. Live turns the player to the gate's centre (angle 663); ours, as for every loc, to its own tile 3265,2784 (angle 512) | rec 331 (rev 230, normal world) ticks 14796-14798 |

Without a recording: `mm_bamboo_door` (Bamboo Door, 4807), Marim's western building 2744,2767 and 2769,2748. LostCity's 2004
rebuild (quest_mm.rs2) answers its Open with the chat line "The door is locked." and never opens it. Ours: no sound. The way
out of the western building is its ladders and the roof bridges. `mm_eastern_warehouse_trapdoor` (Trapdoor, 4712), beside the
ropes in Marim's eastern and western buildings: the player reaches down (827), and a tick later the chat says "The trapdoor
seems locked from the inside." (the same script). Doors would swing it open onto 4713, and the general rule for trapdoors
then took a player in the eastern building down to the mould room.

Doors routes a closed wall door across its face only, which walked the player onto the door's
tile; LockedDoors gives these doors ordinary wall reach (an object route hook added at startup,
after Doors' own) so the player stops on the recorded tile.

The same locs are also placed with no recording: `prisonbarsdoor_locked` at 2573,9705 / 9708 /
9711 and `fortis_door_l_locked` at 1375,2927 and 1397,2972; they answer the same way.
The Hosidius outhouse (the man spawned inside at 1816,3537) is unrecorded; it is the same loc and
answers the same way, as the generated npc-dialogues.json lists "Occupied!" for "Man (Hosidius)"
attempting to open the door. `fortis_door_r_locked` (55097) is not placed in the revision 242 map, so it is not listed. The
Wiki gives no locked-door line for any of them.
