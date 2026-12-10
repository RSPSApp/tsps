---
quest: Haunted Mine
key: haunted_mine
status: passed
tested: 2026-12-07
tester: agent
model: claude-opus-5-5
commit: 704d91c1e3
cache: osrs-242_2026-11-03
start: checkpoint
travel: manual
---

# Haunted Mine

Played from the Zealot to completion against a full rev 243 RSProx run and captures 1768 and
1846. The levers, the points-panel cart runs (success, sinking, back to the start), the valve
and ghost, the first lift descent, the key scene, the crystal door and outcrop, the post-quest
Zealot and his key all match the captures. Treus Dayth was killed in game with a magic
shortbow.

## Findings

- **fixed** Treus Dayth couldn't be attacked: "I can't reach that!" from every tile. He spawns at
  2788,4458 inside walls 15789 and inviswalls 38848 and only glided away once hit. The capture
  (ticks 1484-1497) has him fade out 7 ticks after the summon and glide to open floor unprompted.
- **fixed** At low HP no ranged or magic hit could land on Treus. His visible window fell to
  2 ticks, and hits landing on the fade-out tick were dropped. The capture's windows never go
  below 5 ticks (7, 5, 5 at 14, 10, 6 of 30 health bar), and its hits on the fade-out tick
  (1611, 1632, 1653) count.
- **fixed** (review) The crystal door stood open after a stage-9 player's opening, so a second
  stage-9 player could walk through without setting stage 10 and couldn't cut the outcrop. It
  is now a pass-through gate (ticks 1791-1796) and a stage-9 player with the key can cut anyway.
- **fixed** (review) The ghost came back after the first descent, and a running player could
  step over its one-row trigger. It now stays away once the lift has been used (Wiki, capture
  3063) and the trigger is two rows deep.
- **fixed** (review) Turning the open valve opened it again; it now says "The valve is already
  open." (3063). Searching an empty cart says "The cart is empty." (1768).
- **fixed** (review) A cart run went on after its player teleported away or started dying.
- **open** Only one derailment (H, sink 37_47) is captured. The other sinks are placed by the
  Wiki track diagram, and the run back to the start uses the Wiki's message.
- **fixed** Start on the points panel showed no carts moving (issue 6075 item 1).
- **fixed** Searching the moved cart played "I wonder if that cart is anywhere useful now?"
  before the choice (issue 6075 item 2).
- **fixed** The cart by the tunnel could never be climbed: the handler threw on every click
  (issue 6075 item 4).
- **fixed** Stage 3 came from any entrance, stage 7 never set (the stairs went through the ladder
  hook), stage 10 came from taking the key instead of opening the crystal door.
- **fixed** The Zealot's key was used up on the valve; the ghost ran on a timer instead of
  waiting for the corridor; lever pulls printed twice; the key scene printed its stage
  directions and showed the voice line as a chat message.
- **fixed** No post-quest Zealot dialogue, key return or pickpocket refusals; later shard cuts
  repeated the completion message.

- **fixed** (issue 7610) The cart level's four mine carts stood still. They patrol their recorded
  runs (2727,4491-4509; 2697-2711,4498; 2715,4516-4530; 2739,4528-4531: rsprox 3062, 3063, 1846
  and the rev 243 run) a tile a tick with a 2-tick stand at each end (3 at 2739,4528), and shove a
  player they roll onto down the route: exact move cycles 25 to 45, the stumble, a hit of 0-2 on
  about two shoves in three with `cart_hit` (ticks 714-731 and 988-991). The Wiki says only
  "periodically taking minor damage": the chance and the 0-2 range are ours, from 14 hits in 22
  recorded shoves.
- **fixed** (issue 7610) The mischievous ghost was drawn on its spawn tick only, as it was
  teleported each tick. It now moves without the jump flag and fades out at +3, +11, +16 and +26
  and in at +9, +13 and +18 of its spawn; the valve shuts at +24 and the ghost is gone at +28.
- **fixed** (issue 7610) Reaching for the innocent-looking key plays human_pickuptable and
  ghast_appear, and the key hops a tile north and back (ticks 1475-1476). Its spawn row has
  `wanderRadius` 0 like the carts and cranes around it.
- **fixed** (issue 7610) Treus's chamber: carts shove, cranes miss their corners, the arrow
  follows his glide (see [the encounter notes](../../haunted-mine-treus-dayth.md)).

## Runs

### 2026-12-09 · agent · claude-fable-5-2 · issue 7610

- **Start:** an account at stage 7 placed with `::tele`; web client clips for the ghost.
- **Checked:** stood on 2727,4500: shoved to 2727,4490 by the cart with hits of 1-2. Opened the
  valve and walked the corridor: the ghost is drawn along its run. Took the key, clicked through
  to Treus, stood on 2784,4462: the cart set off, reached the tile 2 ticks into its run and
  shoved the player to 2796,4462 with a hit each tick. Three salve shards and five balls of
  wool: the string menu, then three amulets 2 ticks apart.
- **Checked 2026-12-10 (review of PR 7620):** in the Treus fight, stepped onto 2794,4462 and
  off again within a tick: the cart stayed on 2781,4462. Stood on the run until the cart was
  rolling and stepped off to 2794,4461: it rolled on a tile a tick to 2795,4462 and rested there.
- **Not checked in game:** the RuneLite gateway client the reporter used; the arrow while Treus
  is faded was checked in the tests only.

### 2026-12-07 · agent · claude-opus-5-5

- **Start:** fresh account with 99 skills and Priest in Peril set complete, placed at the Zealot
  with `::tele`. Inside the mine the account was placed on the capture's ladder landings
  (2783,4569 and 2774,4539), since `travel_to` can't route through the mine's same-plane ladders.
- **Route:** pickpocket refused before the quest, then talk and start (stage 1, varp 383 bit 21),
  pickpocket the key, climb the cart, crawl through tunnel 4913 (stage 3), ladders 4969 and 4967,
  pick the fungus, place it in the start cart, set the Wiki levers, Start (fungus moved to the end
  cart), search the end cart (straight to the choice), ladders 4968 and 4967, valve locked, key
  on the valve (key kept, varp 383 = 2098791 as captured), let the ghost close it once, reopen,
  race to lift 4937 (stage 5), stairs 4971 (stage 7), key scene (stage 8), stage 9 by command,
  take the key (stays 9), crystal door 4964 (stage 10), cut the outcrop (stage 11).
- **Result:** quest complete, +22,000 Strength XP, salve shard; a second cut is silent and gives
  another shard. The shortcut tunnels and the cart climb work after the quest. Returning the key
  sets varp 383 = 615 as captured, the Zealot's returned-key branch plays, and pickpocketing
  him is refused. After a relog: stage 11, varp 383 = 615, journal as captured.
  A second account checked the sinking run (37_47), the run back to the start, the panel
  reopening after the cart line, and the first lift descent.
- **Not checked:** the inactive-lever blink as seen in a client, and
  dying below with the levers needed again.

### 2026-12-07 · agent · claude-opus-5-5 · Treus Dayth

- **Start:** the second account at stage 5 below the lift, walked to the Treus room by
  `travel_to` (stage 7). Rune scimitar, then magic shortbow and rune arrows, from `::item`.
- **Route:** take the key and continue the voice line (stage 8). Treus faded out on his own 7 ticks
  after the summon and glided from 2788,4458 to 2786,4446 without being attacked. Melee and then
  ranged hit him in each visible window. One attempt ended in death to the possessed pickaxes,
  after `::infhp` was lost on a relog; on return the key scene played again.
- **Result:** Treus killed by ranged at low HP: "As you make the killing strike, the machinery
  within the room falls silent.", stage 9. Taking the key then gave "You take the key. It
  doesn't resist anymore." and the Crystal-mine key, stage still 9.

## Crane-room door · issue 6075 partial repair

Door 4962 at 2799,4453 now carries its opener one ordinary step across the west edge,
2799↔2798 at y4453, while keeping the closed wall registered. It plays `door_open` (62).
This replaces the quest override that deleted the door without moving the player.
The existing Doors passage helper borrows clipping permission only for that opener's step
and retains its normal movement, death, logout and saved-flag cleanup. Other players and
later ordinary walking still meet the closed wall. The crystal doors 4963/4964 are unchanged.

Source: [public RSProx recording 1768](https://rsprox.net/download/1768), revision 227.1,
Leagues V, ticks 5897–5900 and 6027–6034. Both Open clicks lead to a one-tile walk with
sound 62 and no door replacement/removal/animation packet. The current revision-242 cache
independently places 4962 as a 1×1 type-0, face-0 wall with Open at that same tile.
There is no invented open leaf or auto-close timer. Focused checks in
`server/tests/haunted-mine-crystal-door.test.cjs` exercise actual ClientConnection/World Open
packets, approach timing, both directions, blocked/replayed input, other-player isolation
and existing borrowed-permission lifecycle. This is a door-only repair, not a new full-quest,
rendered-client or current-retail capture verification; the broader issue 6075 stays open.
