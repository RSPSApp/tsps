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

The quest follows three public normal-world recordings of revision 243, tick by tick. Treus Dayth's fight has
[its own page](../../haunted-mine-treus-dayth.md).

## Recordings

| | Recording | Date | What it shows |
| --- | --- | --- | --- |
| 73c0ea1a | [73c0ea1a269647479dd50a5ad3b60340](https://rsprox.com/recordings/73c0ea1a269647479dd50a5ad3b60340/?from=632&to=2012) | 2026-12-14 | the whole quest, t632-2012 |
| ade3a5a1 | [ade3a5a12aca403ab74dbdf39e8e4061](https://rsprox.com/recordings/ade3a5a12aca403ab74dbdf39e8e4061/?from=495&to=1590) | 2026-12-13 | the start to Treus's fight, left by a teleport, t495-1585 |
| 8904ca58 | [8904ca5819b044e3a71bbc038469772a](https://rsprox.com/recordings/8904ca5819b044e3a71bbc038469772a/?from=2800&to=21840) | 2026-12-14 | fourteen trips to Treus and the end of the quest, t2804-21840 |

Earlier work also used rsprox.net 1768 and 1846 (both Leagues V), 3062, 3063 and 3064, and 923562, 923328, 923508 and 930069 for the
crane-room door.

## As recorded

- **The Zealot.** The first talk opens with "Hello there." and has the recorded head on every line. The quest starts as the
  line that ends the mines' history is continued (73c0ea1a t711, ade3a5a1 t587). `hauntedmine_heardaboutkey` (2397) is set as
  his line about the key is continued (t726, t604), and his pocket can be picked from then on.
- **Ladders** lead from the tile they are climbed on to the same tile of the next level (t793-1301).
- **The points panel** draws the way the cart went when it comes back, one hidden layer of the interface for each outcome,
  and hides it on Start and on every close (t1002-1021, ade3a5a1 t853-873). The player is held during a run.
- **The level's carts** hit for 0 to 2 on 116 of 139 shoves in these runs. Normal-world 3062 adds 23 of 32,
  bringing the total to 139 of 171 (81.3%).
- **The valve and the ghost.** The key opens the valve and stays. The ghost comes in the corridor and shuts the valve 24
  ticks later, 25 and unheard for a player who has caught the lift (t1349-1374, ade3a5a1 t1208-1233).
- **The lift.** Each descent swims the player ashore: 2725,4456 to 2725,4452, landing at +5. The second line comes at +2.
  Later descents say "The lift descends further into the mines..." (8904ca58 t2843).
- **The key.** The player reaches for it, it hops off the crate, the camera turns to it, and four ticks later comes
  "What the... ?" (t1430-1451). The player is held from the reach until the camera comes back. With Treus gone the key is
  taken with 832 and an item box a tick later, while the crate is empty for a tick (t1895-1897).
- **The fungus** turns to ashes on the tick its player lands outside (t2019, 8904ca58 t3217, ade3a5a1 t1585).
- **The end:** the first cut now gives the shard and completes the quest on the same tick, without another Continue.
  Main (#10516) supplies jingle 152 (6,325 ms) and the salve amulet (4081) at zoom 400 at 78,128.
  The scroll lists 2 Quest Points, 22,000 Strength XP and "Access to
  Tarn's Lair" (t2008, 8904ca58 t21840).

Normal-world 3063 (revision 231.1, after completion) shows the missing chisel and full pack messages at t110,
t197 and t4513, lift descents without fungus at t2488, t2780 and t3261, and the Zealot's heads at t5798-6480.
The head table covers the lines present in the transcript. Two lines from the lost-key exchange are absent.

## From the Wiki, or ours

These details include estimates and cases without normal-world evidence.

- Priest in Peril is asked for at the start; 35 Crafting only at the outcrop (Wiki).
- Unrecorded Zealot branches use the Wiki and default heads. His pocket is refused before he has
  told of the key, and after it went back to him (Wiki).
- Cart runs other than the one that gets across. The panel's layers draw where each goes; the sink at 37_47 appears in
  rsprox.net 1846 (Leagues V, t5033-5048). A cart that comes to a junction from one of its legs goes through, however it is set: that is
  how the layers draw it, and the Wiki has the cart plunge there. The line for the run back to the start is the Wiki's.
- A run ends, with nothing moved, when its player dies, is moved, teleports or opens another window (ours).
- The Zealot's key and the crystal-mine key count as lost only when they are nowhere (ours). The crystal-mine key is taken
  from the crate again, also after the quest (Wiki).
- The soaked tinderbox and warning text follow the Wiki. The warning belongs at stairs 4971
  (1846, Leagues V, t5393, t5465 and t5543). The water requirement before the first descent remains unverified.
- Fungus that is dropped, or carried out by a tunnel, also leaves its ashes in the pack (ours).
  We apply the same daylight rule on bank withdrawal and grave or Death's Office reclaim.
- The chance of a hit from the level's carts, 5 in 6 (ours).

## Not built

- `busy` (varbit 12393) during ordinary talks, ladders, tunnels and the crystal-mine key pickup.
- Live sends script 4871 at start and completion, plus 917 (here 2524), 5931 and the varp 456 pulse at completion.
- The older post-quest light-source message in 3063 is absent in the newer runs.
- The delay of 20 cycles on the tunnel's crawl animation (844): `LocTeleports` has no setting for it.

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

## Crane-room door

Door 4962 (`hauntedmine_boss_door`) at 2799,4453 opens like the mine's other walk-through
doors: on Open the opener walks up, and the tick after arriving the doorway gets inviswall 38848,
`inactivepoordoor` (1539, rotation 1) appears a tile west at 2798,4453, `door_open` (62) plays and
the player steps across (2799→2798 from the east, 2798→2799 from the west). The closed door is back
two ticks later, so nobody else walks through an opening. The crystal doors 4963/4964 are unchanged.

Source: rev 243 normal-world recordings 923562 ticks 1413–1418 (Open from the east, crossing west) and 1918–1922 (Open from the west,
crossing east), 923328 ticks 1268–1272 (from the east); 923508 and 930069 show the same swap. The earlier Leagues V
recording 1768 (Leagues V, no swap) no longer decides it. Checks in
`server/tests/haunted-mine-crystal-door.test.cjs` send real ClientConnection Open packets and cover
approach timing in both directions, the swap and restore, a blocked opener, another player, a
replayed Open and the borrowed-permission lifecycle.
