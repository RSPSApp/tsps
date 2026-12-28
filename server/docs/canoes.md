# Canoes

Issue [#799](https://github.com/RSPSApp/tsps/issues/799). The plugin supports the free-to-play
River Lum network and the members River Dougne network introduced on 1 April 2026. These
networks are separate. Canoe state is private to the player, survives walking/teleporting away,
and clears on logout, use, or starting at another station. Axe storage survives logout and
preserves the item's metadata, including charges.
Death or logout during the departure fade clears the recovery marker, so a later login
does not move the player away from their normal respawn or logout position.

## Evidence

- [Canoe](https://oldschool.runescape.wiki/w/Canoe) and
  [Canoe Station](https://oldschool.runescape.wiki/w/Canoe_Station), fetched through the Wiki
  API on 24 October 2026: levels 12/27/42/57; shaping XP 30/60/90/150; ranges one/two/three/all;
  stored or carried/wielded usable axes; single-use canoes; only Wakas enter Ferox or the
  Wilderness pond. A log can leave Ferox for Edgeville. The pond is one-way. Shaping's
  bronze-through-rune probability pairs and the first four tree chopping pairs are published
  on these pages. High-tier tree chopping probabilities are not published; this implementation
  fells the tree on the first attempt for mithril and better axes.
- [RSProx 4005](https://rsprox.net/download/4005), revision 237, 3 April 2026: complete River
  Dougne journeys in both directions. Confirms `canoe_river`, `canoe_startfrom`, player-specific
  station states `0 -> 9 -> 10 -> type -> type+4 -> type+10 -> 0`, shaping widget 416 and map
  952. Log/dugout/stable/waka buttons are 20/18/12/11; map buttons 7/12/17/22/27.
  Carving uses the axe-specific `human_canoeing_carve_*` animation from the tick after the choice and is done 4 ticks later
  (T+1 to T+5 in the table below; no attempt fails here); pushing uses `canoeing_pushing_into_water` and `canoeing_station_animations`, then becomes
  ready after two ticks. Captured landings: Castle Wars 2436,3134; Tree Gnome Village
  2485,3188; zoo 2577,3261; Chaos Druid Tower 2571,3360; stronghold 2523,3408. All five sinking
  object placements come from the same recording.
- [RSProx 4045](https://rsprox.net/download/4045), revision 237, 9 April 2026: Edgeville
  construction, assistant Store-axe (including missing-axe refusal), Waka carving and travel
  to Barbarian Village at 3109,3415, sinking canoe at 3109,3411. Confirms assistant and
  missing-tool messages.
- Arrival feedback, every arrival in 1710, 1723, 3996, 4005 and 4045: the arrival line is a spam
  chat message; sound 2731 plays with the push-in animation on the Float click and 2732 on
  arrival with the sinking canoe, which is removed three ticks later. The sinking canoe is a
  shared world loc: nearby players see it too (1723 shows another player's `canoeing_log_sinking`,
  loc 12159, at Lumbridge 3239,3240 on tick 9317 and removed on tick 9320). The shaping menu opens with
  `toplevel_mainmodal_open` 3612928, 0; the travel maps with -1, -1.
- [RSProx 1710](https://rsprox.net/download/1710), revision 227: Champions' Guild arrival
  3199,3344. [RSProx 1723](https://rsprox.net/download/1723), revision 227: Edgeville arrival
  3128,3503. Their sinking canoes sit at 3197,3342 and 3127,3504; 1723 also shows another
  player's log sinking at Lumbridge, 3239,3240 (all rotation 1). Decode errors later in these older recordings do not affect the canoe sections.
  The league task for the trip to the Champions' Guild (1710) and the Lumbridge Diary's waka (1723) are credited on the tick the
  player is moved to the river, one before the rowing and 27 before the arrival: 1710 6860, 6861 and 6887; 1723 9331, 9332 and
  9358 (both on a Leagues V world; the destinations were chosen on 6858 and 9329). The reviewer of
  [#9426](https://github.com/RSPSApp/tsps/pull/9426) read the same for the league task in two more revision 227 recordings, not
  public: 910223 (959, 960, 986) and 910396 (9008, 9009, 9035).
- Ours, no recording shows it: the Trailblazer Reloaded Dragon axe (or) and both Infernal axes (or) carve with the first
  Trailblazer Dragon axe (or)'s animation. The cache has no ordinary canoe carving (`human_canoeing_carve_*`) with those axes.
  It has them in the carving of the barbarian pyre ships, `brut_human_canoeing_carve_*`: 11818 and 11819 hold the two Infernal
  axes (or), 11820 the Trailblazer Reloaded Dragon axe (or).
- Ours, no recording shows it: a player who dies while rowing dies on the dock the trip left from, with the grave and anything
  dropped there. After the landing, they die at the landing.
- River Lum on [rsprox.com](https://rsprox.com), revision 243, 18-20 December 2026, normal world 498: nine
  trips from Lumbridge and the Champions' Guild. All four recordings are one world and one account, tagged as a bot. T is the tick
  the click takes effect. The ride's ticks are the shortest seen; the trips below differ.

  | Step | Live | Recording and ticks |
  | --- | --- | --- |
  | Chop-down | `canoe_startfrom` on T; walks one tile a tick from T+1 to the chop tile; first swing 3 ticks after reaching it; the tree falls a tick later. Without an axe the walk is the same and the refusal comes 2 ticks after it | [9bb0c6e2](https://rsprox.com/recordings/9bb0c6e286dd4ffaa4dd75ab83f20d05/?from=1113&to=1121#t1113) 1113-1121, [08ff605c](https://rsprox.com/recordings/08ff605c5d6640bbbb4e8e47c744e88b/?from=2056&to=2062#t2056) 2056-2062; without an axe: rsprox.net 4045 50-54 |
  | Shape-Canoe | walks the same way to the shape tile; the menu opens on the last step, or on T from the tile itself | 9bb0c6e2 1126-1129, [2548e99e](https://rsprox.com/recordings/2548e99ed5fc44d0a82776f1de48dede/?from=8712&to=8732#t8731) 8731 |
  | Carving | starts at T+1; done at T+5; each failed attempt adds 6; the animation is sent on every tick of an attempt (the roll's too when it fails) and not on the tick between two | 9bb0c6e2 1130-1141 (1 failed), 08ff605c 2071-2094 (3) and [2787-2828](https://rsprox.com/recordings/08ff605c5d6640bbbb4e8e47c744e88b/?from=2787&to=2828#t2787) (6) |
  | Ride | fade on T; moved to the river, side tabs and XP drops closed, area sounds overridden at T+2; rowing at T+3; fade clears at T+4; black at T+25; moved to the landing, still held, at T+28; arrival line, sinking canoe, side tabs, XP drops and area sounds back and fade-in at T+29 | 9bb0c6e2 1160-1192, [df89a2d4](https://rsprox.com/recordings/df89a2d4ff8d4d1095dd7e0999fc9de3/?from=538&to=570#t538) 538-570 |

  `busy` (12393) goes on at T+1 of every click on a station. It goes off at the shaping menu's choice, when the canoe is afloat (T+2),
  at the arrival and at the refusal without an axe (4045 51-54), and is off while carving. Around the swing it pauses: off the tick
  before the swing, on with it, off as the tree falls (9bb0c6e2 1114-1120, df89a2d4 493-498, 2548e99e 8702-8707, 4005 2152-2159 and
  2740-2743, 4045 128-131). After a walk of exactly one step the pause comes a tick earlier and `busy` ends a tick later, with the
  felled tree (08ff605c 2057-2062, 3996 2894-2899, 4005 1580-1585). Only clientscript 5936 reads it.

  `steam_ride_lumbridge_canoe` (11843) goes from 0 to 1 on the destination's tick of the one recorded trip from Lumbridge
  (08ff605c 2122). It is 1 at login in 3996, 4005 and 4045, so it is kept. Only clientscript 2352 reads it, with the other Steam
  achievement flags. That trips from Lumbridge to the other stations set it too is inference from its name.

  `option_areasounds_override` takes the value of the player's `option_areasounds` (25 at login in 9bb0c6e2 and 08ff605c) for the ride.
  The rsprox.net transcripts don't show either override.

  The recorded carving is a steel axe on the stable dugout (eight times) and the dugout (once) in these four, and a dragon or
  infernal axe on the waka in rsprox.net 3996, 4005 and 4045 (eleven times, none failed). The same ticks for the log, for every
  other axe, and for a failed attempt with any axe but steel are inference.

  Live waits for the client to load the map after each of the ride's two moves, then goes on a tick later: `map_build_complete`
  comes before the rowing and before the arrival in 08ff605c 2124-2126 and 2151-2153. The rsprox.net transcripts don't show
  that packet; that their later arrivals have the same cause is inference. Every trip, by the tick T of the destination:

  | Recording | T | Rowing | Arrival |
  | --- | --- | --- | --- |
  | rsprox.com 9bb0c6e2 | 1160, 2617, 5195 | T+3 | T+29 |
  | rsprox.com 08ff605c | 2122 | T+4 | T+31 |
  | rsprox.com 08ff605c | 2881, 5876 | T+3 | T+29 |
  | rsprox.com 2548e99e | 8782 | T+3 | T+29 |
  | rsprox.com df89a2d4 | 538, 4146 | T+3 | T+29 |
  | rsprox.net 4005 | 1631, 2229, 2770, 3026, 3222, 6154, 6531, 6901, 7251 | T+3 | T+29 |
  | rsprox.net 4045 | 156 | T+3 | T+30 |
  | rsprox.net 3996 | 3177 | T+3 | T+30 |

  This server doesn't receive the client's report, so every river ride here takes the minimum, T+3 and T+29;
  the cave ride below starts at T+3 too and arrives at T+24.

  Chop and shape tiles, and the way the player then faces:

  | Station | Chop | Shape | Faces | Recording and ticks |
  | --- | --- | --- | --- | --- |
  | Lumbridge | 3243,3235 | 3243,3237 | west | 08ff605c 2056-2070 |
  | Champions' Guild | 3204,3343 | 3202,3343 | south | 9bb0c6e2 1113-1129 |
  | Edgeville | 3132,3508 | 3132,3510 | west | 3996 2893-2904, 4045 125-137 |
  | Ferox Enclave | 3154,3632 | 3154,3630 | east | from recordings the reviewer of #9426 read; not public |
  | Castle Wars | 2441,3135 | 2439,3135 | south | 4005 2151-2174 |
  | Tree Gnome Village | 2485,3190 | 2485,3192 | west | 4005 2738-2748, 7229-7239 |
  | Ardougne Zoo | 2579,3260 | 2577,3260 | south | 4005 2998-3010, 6874-6887 |
  | Chaos Druid Tower | 2573,3358 | 2575,3358 | north | 4005 1579-1590, 3197-3209, 6506-6517 |
  | Tree Gnome Stronghold | 2525,3408 | 2527,3408 | north | 4005 5191-5196, 6137-6138 |

  At Ferox Enclave the walk, the swing 3 ticks after it, the menu on the last step and the carving ticks are the same as at the
  other stations, by the same reading. Barbarian Village has no public recording of a chop or shape. The Lumbridge
  landing 3240,3242 and its sinking canoe at 3239,3240: 9bb0c6e2 5223-5224 and df89a2d4 4174-4175.
- Wilderness cave ride (issue [#7630](https://github.com/RSPSApp/tsps/issues/7630)), rsprox captures
  local 1002252, 1002291 and 1002297, revision 242: five Ferox Enclave -> Edgeville Waka rides, all
  the same scene. The copied map is 1832-1855, 4480-4511; the player rows at 1845,4492 facing
  1844,4492, the camera moves to 1838,4492 (height 275) and looks at 1845,4492 (height 100), rates
  100/100, and the paddle loop 2728 plays 10 times. With the rowing start: `canoeing_cave_scenery_1`
  at 1842,4489; +1 `canoeing_cave_scenery_2` at 1846,4489; +2 scenery_1 at 1842,4483; +3 scenery_2 at
  1846,4485; +5 `canoeing_cave_scenery_3` at 1846,4481. Each steps one tile north per tick until the
  ride ends; none is deleted or respawned. The fade clears on +1, fades to black on +12, the player
  is moved to the landing on +15 (held there until the end) and the cutscene ends with the usual arrival on +21.
  From recordings the reviewer of #9426 read, not public, five trips with the destination chosen on T: side tabs, XP drops and area
  sounds taken at T+2, rowing at T+3, fade clears at T+4, black at T+15, moved to the landing at T+18, arrival at T+24.
- Current cache `osrs-241_2026-10-20`: `dump:loc` confirms every tree placement, `Gamevals`
  resolves all loc/varbit/animation/NPC identifiers, and `dump:widget 416`, `952`, `953` plus
  clientscripts 3093/3095/3103–3108/7886/7891 confirm native controls, level filtering and
  destination availability. The obsolete map 57 is deliberately unused. Every axe's carve
  animation is checked against the cache in the focused test.

Raw recordings and decoded account details stay outside the repository.

## Checking

Run `yarn build` in `server`, then `node --test tests/canoes.test.cjs tests/canoes-packets.test.cjs`. Coverage includes all
440 route/type pairs, current-cache identifiers, requirements, construction/XP, duplicate
clicks, interruption, private rowing, shared and overlapping arrival sinking canoes, logout recovery and stored-item metadata.
Live checks on this worktree's agent MCP (49808) completed Edgeville Waka to Barbarian Village
and Castle Wars log to Tree Gnome Village through native object options and widget packets.
Both journeys reset station/type/cutscene/minimap state, released movement and allowed walking
from the landing. Marten stored a rune axe, that stored axe felled Ferox's tree with an empty
inventory, and withdrawal returned the axe. The provisional Ferox tile was live-walked and
checked inside the enclave boundary. That live check passed with the server build and 20
focused/adjacent tests; the focused tests above now total 44 (17 packet + 27 unit) and pass.

## Limits

Ferox and pond arrivals are adjacent cache-bank tiles checked for collision,
not recorded OSRS landing coordinates. Ferox and pond sinking positions are likewise
provisional.
The rowing scene uses the captured source map, camera, west-facing rowing animation, the
`fov_clamp`/`draw_distance_max_override` variables, the river sound (2728, 16 loops) and the
captured scenery: four NPCs stepping north through the map one tile a tick, the three that reach
y 4522 deleted on +7 and replaced further south (scenery_1 at 1821,4500 on +7, bullrush 1820,4501
and leaf 1819,4505 on +10). Every ride in RSProx 4005 is the same 26-tick scene whatever the
distance. Trips that start or end at Ferox Enclave or the Wilderness pond play the cave scene
instead (Evidence above). Only Ferox -> Edgeville is recorded; that trips into Ferox and to the pond
use the cave too comes from the issue's live screenshot and report. The rowing starts a tick after the move to the scene and the arrival 26 ticks later, live's minimum (see the
trips above). The cave ride starts
on the same tick and takes the side tabs, XP drops and area sounds as the river ride does; the reviewer of #9426 read that on trips from
Ferox Enclave (Evidence above), and for trips into Ferox and to the pond it is inference. `busy` and the
fade-in at the landing are recorded for the river ride only; the cave ride does the same by inference. The tree falls
with sound 2734, as captured. The walk to the chop and shape tiles is built for the nine
stations with a recording; at Barbarian Village the player acts where they stand. Every recorded walk is a
straight line of 0 to 4 tiles along one side of the tree. The path search that also leads the player round the tree, from
up to 8 tiles away, is ours. The refusal without an axe is recorded at Edgeville only (4045 48-54); the walk to it at the other
eight stations, and keeping a canoe the player has elsewhere, are inference. Live also hides object options for the ride
(`hidelocops`, 9bb0c6e2 1162 and 1189); the server has no such packet, and the player is held. No public recording shows a failed Chop-down attempt. The Wilderness confirmation uses the existing chatbox prompt with a
one-way warning; the captured native Wilderness warning interface was unavailable.
Assistant right-click storage works; generated NPC teaching transcripts are not rewritten.
Two arrivals at one station within three ticks: the later sinking canoe replaces the earlier one in place and runs its own three ticks; no recording shows overlapping arrivals, so the replacement timer is ours. The in-place replacement uses the shared object slot's missed-removal replay, so a nearby player away for the swap is sent the earlier canoe's removal on return; no overlapping-arrival recording covers that either. Nearby visibility and removal are shown by a Leagues V capture (1723, ticks 9317-9320); normal worlds have no capture or Wiki page recording another player's sinking canoe, so they follow the same shared loc.
