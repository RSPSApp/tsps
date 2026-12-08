---
quest: Haunted Mine
key: haunted_mine
status: passed-with-issues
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
Zealot and his key all match the captures. The Treus Dayth kill could not be played (see
findings), so stage 9 was set by command.

## Findings

- **open** Treus Dayth can't be attacked: from every tile, including the capture's (2780,4456),
  melee, ranged and magic all give "I can't reach that!". He spawns at 2788,4458 inside walls
  15789 and inviswalls 38848. That encounter is unchanged here; follow-up needed.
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

## Runs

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
- **Not checked:** the Treus fight itself, the inactive-lever blink as seen in a client, and
  dying below with the levers needed again.
