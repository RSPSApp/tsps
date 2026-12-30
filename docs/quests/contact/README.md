---
quest: Contact!
key: contact
status: passed-with-issues
tested: 2026-12-09
tester: agent
model: claude-opus-5-5
commit: 1698afd539
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to (walks skipped from Lumbridge; ::tele for two legs, see the 2026-12-09 run)
---

# Contact!

Capture/source audit of archive recording **101** (revision 227.1, Leagues V). The recording has
its own start and completion messages. A full native route was not replayed in this pass; the
login mirrors for the city/dungeon visibility bits were fixed and checked against a completion
fixture.

The 2026-12-09 pass rebuilt the three cut-scenes and the Giant Scarab fight from archive
recording **106029** (revision 242.1, a full main-game run) and played the quest from a fresh
start to completion through the agent MCP.

## Maisa and Osman, 2026-12-29

On [normal world 307, revision 242](https://rsprox.com/recordings/7539c31931d0430dbba4779a72d1d18c/?from=1580&to=1763#t1600),
the quiz answers lead to Maisa asking for a meeting. Contact stays at 50 until the player agrees
to go to Al Kharid (tick 1600). Choosing the wedge argument at 1751 leaves it at 60 until Osman
agrees to meet outside Sophanem (1762). The earlier playthrough below describes the old timing.

These two talks stop if the player leaves or another window replaces them. That rule and using
the same timing on a retry are local choices. No public recording of those interruptions was
used. The test in <code>server/tests/contact-talks.test.cjs</code> checks the outgoing stage and
line together. Head animations, busy timing and the extra exit option at 1639 remain open.

## Findings

- **fixed (2026-12-09)** Cut-scene 1, the bridge (capture ticks 942-986), now plays in a private
  copy of the bridge (chunk 402,342): Coenus, the High Priest, two priests and six archers, the
  barricade, the camera, the four volleys (gfx 22, anim 426, projectile 13, synth 1461) after
  "Fire!", the silence track and jingle 88. Contact 20 lands on the fade-out after the last volley,
  as captured. Before, it was a camera pan over the live map with no actors.
- **fixed** Cut-scene 2, Osman and Jex (ticks 2089-2131), now plays in a copy of the temple
  (chunk 408,344): Jex walks over, "Psst!" / "Huh?", Osman knocks him out (anims 401/838, gfx
  245, synth 1842) and carries him off. Contact 90 at the fade-out, then the player is back at
  3288,2818 facing south, yawns (2111) and says "Osman's been gone for hours...".
- **fixed** Cut-scene 3, the cave-in (ticks 2393-2421), now plays in a copy of the cavern
  (chunk 280,536): Osman and Maisa, the shakes and synths on "Hang on..." and "Get out of here
  quick!", Maisa leaving, the cracks, the three swarms gathering, the dummy boss (798) rising
  (5452, gfx 988), Osman's slash and fall, and the player running in. Contact 100 when the
  fight begins on "Uh oh...".
- **fixed** The Giant Scarab (797) has its captured attacks: melee stab (5457, synth 741) when
  the player is square beside it, otherwise the ranged spit (projectile 2081). It summons a
  scarab mage (799, varbit 3281), a locust bowman (801, 3283) and a locust lancer (800) on a 30-tick
  cycle. The mage casts projectile 986 (gfx 984/985, synths 178/1460). On death the minions die
  with it (836/5449, gfx 990-992), the swarms scatter, contact 110 a tick later and Osman fades in
  (12216) four ticks after that. "Osman leaves the cavern." sets contact 120 three ticks in.
- **fixed** Only one Keris drops. The `giant_scarab` drop table already has an "Always" Keris and
  the quest added another one; the quest now moves the table's Keris to the scarab's centre tile
  (2270,4317, capture tick 2537) instead of adding a second.
- **fixed** Stage timing: contact 30 is set on the High Priest's "In fact, now that I think about
  it..." line (tick 1106), not on the menu option; 40 on Jex's "Oh, it's also very dark down
  there." (tick 1194, before his menu); 50 on reading the parchment (tick 1478). Searching the body
  only sets found_kaleef and shows the parchment in an item box. The progress varbits
  discussed_menaphos, met_maisa, osman_told, osman_met and told_priest (13866-13871) are set on the
  lines that set them live.
- **fixed** The temple ladder, the cellar trapdoor and the chasm ladder play the climb (827) a tick
  before the move. On [world 307](https://rsprox.com/recordings/7539c31931d0430dbba4779a72d1d18c/?from=1194&to=1478#t1227)
  the guard starts the full warning at 1227. On the
  [return](https://rsprox.com/recordings/7539c31931d0430dbba4779a72d1d18c/?from=2195&to=2199#t2195)
  only the first line plays. Both count toward warning 2. The journal and Jex distinguish
  hearing the directions from actually entering the tunnels.
- The [Wiki](https://oldschool.runescape.wiki/w/Parchment_(Contact!)) rules out replacing the
  parchment after reading. As a recovery safeguard, a player at stage 40 can search again
  if neither the backpack nor the bank holds the unread orders. Read them before Maisa's quiz.
- **fixed** After the quest the temple ladder lands beside the Sophanem bank, at 2799,5160 (rsprox.net 331,
  rev 230, a normal world, ticks 15010 and 15165), not in the quest's cellar, which has no bank
  (`server/tests/sophanem-temple-ladder.test.cjs`).
- **fixed** The cellar's own ladder up (20280 at 2765,5130) did nothing. It leads to the temple, at
  3315,2796, where the bank's ladder lands.
- **fixed** The bank served anyone who came up the dungeon's ladder during the quest. Its booths, bankers
  and deposit box are shut until the quest is complete (Wiki, Sophanem Dungeon: "access to the bank
  itself requiring full completion of the quest"). An item used on a booth or a banker
  there is refused too, and nothing is taken or exchanged. The refusal's words are ours.
- **open** Where the dungeon's ladder up (20281) leads during the quest. The recordings that climb it are of
  players who had finished the quest, and the Wiki and Quest Helper don't say. It still leads to the bank's
  room, whose ladder goes on to the temple.
- **fixed** The opening "Yes." set the "menu seen" bit, so after the bridge the High Priest
  skipped "starting-out-talking-to-high-priest-after-the-cutscene" and opened with "Hello again".
  Only the after-the-cut-scene menu sets it now (found in the playthrough;
  `remaining-desert-parity` covers it).
- **ours** The lancer's spawn tile (2277,4314) and continuing the summon cycle after the third
  summon are not in the capture (the recorded kill ended first). Climbing down at contact 100
  goes straight into a fight copy at the landing; at 110 the real-map Osman is used.
- **fixed** The cavern's Climb-up ladder (20286) did nothing inside the fight copy: LocTeleports
  keys it by its real tile, so a player at contact 100-120 could only leave by teleport or death.
  The quest now ends the copy and climbs to 2116,4364,2 (`contact-cavern-ladder` covers it;
  found in review). No recording climbs out of the copy; the landing is the real ladder's.
  Leaving the copy (ladder or teleport) while "Osman leaves the cavern." holds the screen dimmed
  closes the dim: its fade in went with the scene's tasks (found in review 2).
- **not done** The Wiki's mystical poison when out of melee range, the darkness overlay, `bcs_excavation_status`
  (13843), the `cws_warning_2` counter and `finished_cutscene` (3285). The dummy 798 becomes 797
  by a remove and spawn, not a transform packet.

- **fixed** `contact_people_vis` (3275) was only sent after completion, but capture 101 sets it
  when Osman sends the player back at stage 120, before the quest completes. Login now sends it
  from stage 120.
- **fixed** Login never restored `contact_bankers_vis` (3276), `contact_been_downstairs` (3279),
  the post-quest Menaphos/Osman flags (13866-13871), and it cleared `contact_maisa_invis` (3284)
  at stage 120 although the capture leaves it **1** through completion. All are now mirrored.
- **fixed** Osman leaving the cavern (stage 110 → 120) also sent `contact_maisa_invis` = 0, so
  Maisa's state flipped on the next relog. The boss attack and Osman's exit now both send 3284
  through the same visibility sync as login, so it stays **1** from the boss onwards.
- After the fix, a completed MCP fixture relogged to varp 964 = **1057497986**, the exact value
  recorded at completion in capture 101 (with the lamp-unused state).
- Covered by `server/tests/remaining-desert-parity.test.cjs`.
- **fixed** The dungeon traps (`server/plugins/quests/contact/Traps.Contact.js`, test
  `server/tests/contact-traps.test.cjs`). Four floor-spike traps (`contact_spiketrap_floor` 20271,
  Evade) and six spear traps (`contact_speartrap` 20272, Disable), four locs each (`yarn dump:loc
  20271,20272`). The spike locs cover the 2x2 floor that sets them off. The spear locs line both
  walls, and the 2x2 between them is that floor. Before the fix, walking on a trap did nothing,
  and Evade/Disable printed a random line. From rsprox captures (rec 3015, rev 231; rec 101,
  rev 227, a Leagues V world):
  - Stepping onto the floor sets the trap off the tick after. The player gets "You accidentally
    set off a trap!" and says "Ouch!", and the four locs play their release: spikes
    `agilityarena_floorspikes_activate` (1111) with synth 1383, spears `speartrap_release` (459)
    with synth 1394. The hit lands a tick later even during a run
    ([world 307](https://rsprox.com/recordings/7539c31931d0430dbba4779a72d1d18c/?from=1290&to=1375#t1310),
    ticks 1310-1312). An Evade crossing delays it until the crossing ends (3015, 2338-2341). Damage is 10% of
    current hitpoints, rounded down, plus 10
    (Wiki, Contact!/Quick guide). Rec 3015's five hits fit this exactly: 19 at 97 HP (set off at
    tick 1253), 18 at 87 (2128), 16 at 69 (2137), 15 at 55 (2338, the hit at 2341) and 18 at 80
    (4714). Rec 101's two hits were 2 below it (17 at 99, 15 at 77), perhaps a Leagues
    effect; the Wiki formula is kept.
  - Evade/Disable gives "You successfully evade the trap." / "You successfully disable the
    trap." with synth 2387, then a walk (walk pace) across to the tile beyond, without setting it
    off (ticks 2252, 3027, 3347, 4993, 5924, 5985). If the player is already on the floor, they
    leave towards the clicked loc (tick 2339), or by the nearer edge when level with it (tick
    4815). The click acts two ticks after it is sent: clicked as the player stepped on (2337),
    it comes the tick after the set-off (2339) and the hit waits for its walk (2341); clicked on
    the set-off tick itself (rec 101 7978), the hit comes first (7979), then the line and the
    walk (7980).
  - A Disable can fail (rec 101 tick 7904): "You fail to disable the trap!", "Ouch!", the four
    spear locs' release and synth 1394 (no 2387), the same walk across, and the hit the tick after
    the last step (tick 7907, three steps on), at Thieving 53. This is the only failure in the
    eleven recorded attempts, and it is from Leagues V; the main-game recording (rec 3015, 99
    Agility and Thieving) has 8/8 successes.
  - At 84 Agility (Evade) or 84 Thieving (Disable) the trap can no longer go off (Wiki, Contact!,
    Traps, citing Mod Ash on 15 July 2020).
  - Ours: below level 84 the failure chance is 1 in 10 (no source gives one), checked against the
    current (boosted) level. The spike trap's failure line, "You
    fail to evade the trap!", is by analogy (no spike failure recorded). A walk that keeps going
    for 30 ticks still gets the hit. The spike trap at 2138,4408 is crossed east-west, like the
    three recorded ones.
- **fixed (#7978)** The dungeon's other hazards (`server/plugins/quests/contact/Hazards.Contact.js`, test
  `server/tests/contact-hazards.test.cjs`). Each acts on its loc's own tile when a player's tick ends there; a tile a run
  only passes over does nothing. Before the fix, all three did nothing. From rsprox captures:
  - **Wall crushers** (`deserttreasure_wall_crusher` 6629; `server/plugins/quests/QuestWallCrushers.js`, shared with
    Klenter's Pyramid). The tick after the step: "You run into a wall crusher!", an exact move (10 to 30 cycles) back to the
    tile the crusher faces, looking at it, sequence 9439 (delay 10) and synth 1181; 8 damage a tick later; a click works
    again from the tick after the hit (rec 3015, rev 231, ticks 3360, 4138, 4347, 4353, 4663-4675, 6009 and 6013; rec 3016, rev
    231, tick 1360; the pyramid: local 1002681, rev 242, ticks 1003 and 2249, and local 1003078, rev 243, tick 288). Rec
    1788's hits of 7 are from a Leagues world. Its run over 2138,4379 (tick 6904) set nothing off, as the Wiki's note says.
  - **Sand pits** (`contact_floor_trap` 20335, four). The tick after the step: "You've disturbed a swarm of scarabs!",
    synth 1478 and a Scarab Swarm (4192) two or three tiles off with sequence 1949 and the ground cracking under it (spotanim
    356), which first moves or bites four ticks
    later (rec 3016 ticks 17-21; local 1002026, rev 242, ticks 2288-2292). Stepping on it again 22 to 47 ticks after the
    swarm did nothing, at 50 ticks it did (rec 3016 ticks 39-68). The swarm goes a tick after it gives up on a player who is
    away (local 1002026 tick 2298). It is aggressive only to that player (Wiki, Scarab Swarm).
  - **Scarab traps** (`quest_contact_scarab` 20336, eight wall symbols). Ticks after the arrival, the same both times (rec
    3015 arrivals 5871 and 6074): 1 "You accidentally trigger a trap..."; 2 sequence 2311, the pitfall (6521) opening (1939),
    synth 2478; 6 spotanim 354 and synth 2476; 7 the fade out; 8 the minimap off; 9 the pitfall gone; 10 the cavern below
    (256 east, 128 south, plane 0); 12 the fade in, the light source out (synth 2412) and 5 damage. The Wiki does not
    mention the damage.
  - Ours: the swarm's tile among those the pit reaches in two or three steps, and one swarm a player at a time; the player
    held for the whole fall, unable to attack or hit back; the minimap back on with the fade in, as this dungeon has no
    darkness here; how far away a player must be for the swarm to give up (15 tiles, or once it is five from where it
    came up and not beside them).
  - Not covered: the darkness itself (`darkness_level`), the scarab mages' "Your lights have been magically
    extinguished." (rec 3015 tick 5862), and two swarms in rec 101 (Leagues V, ticks 7855 and 7952) that came up with no
    message and away from any pit.

## Runs

### 2026-12-09 — full playthrough after the cut-scene and fight rebuild

- **Capture:** RSProx 106029, revision 242.1, `rsprox-106029.bin` size 7,021,779, SHA-256
  `0BB2A6AF3DB1BFF77FC51A26F20FF65F9AD9186B7E4A46D1DC934E8DD8C1D1A2`. Start at tick 938
  (line 13136), completion message at tick 2946 (line 37136). Stages captured:
  `10, 20, 30, 40, 50, 60, 70, 90, 100, 110, 120, 130`.
- **Setup:** fresh account, `::master`, Prince Ali Rescue and Icthlarin's Little Helper set
  complete with `::quest`, a lit torch, tinderbox, sharks and `::infhp`. `::tele` to the High
  Priest; baseline contact 0, quest points 5.
- **Route:** High Priest, bridge cut-scene, High Priest (30), Jex (40), temple ladder, trapdoor
  (full guard warning), maze (`travel_to`, four traps set off), chasm ladder, Kaleef's body
  (found_kaleef 1, still 40), parchment (50), Maisa's quiz (60), home teleport, Osman in Al
  Kharid (70 on "It could drive a wedge..."), Osman outside Sophanem, spy cut-scene (90), temple
  ladder and trapdoor again (short warning), chasm ladder, cave-in cut-scene (100), fight (mage,
  bowman and lancer all summoned and attacking; abyssal whip, `::infhp`), boss death (110),
  Osman's talk and exit (120), High Priest (130).
- **Travel:** `travel_to` with walks skipped. Two legs used `::tele`: Al Kharid to Osman outside
  Sophanem, because `travel_to` kept stopping at 3193,2842 with a Shantay interface open (not a
  Contact! problem), and out of the finished cavern, because home teleport was on cooldown.
- **End checks:** quest points 5 → 6, 7,000 Thieving XP, one Combat lamp whose two wishes gave
  7,000 Attack and 7,000 Strength XP and set varbit 3287 = 2, then the lamp was gone. A repeat talk
  gave the post-quest "How are things going here?" chat. After a relog: contact 130,
  people_vis, bankers_vis, been_downstairs, maisa_invis 1, osman_vis 0, 13866-13871 = 1,
  13872 = 0, the same as the capture at completion.
- **Keris:** the first run (before the fix) dropped two. After the fix, a second account set to
  contact 100 re-entered by the chasm ladder (the fight copy at the landing), killed the scarab
  and got one Keris on 2270,4317 with "Untradeable drop: Keris", and took it.
- **Tests:** `contact-scenes` 5/5, `remaining-desert-parity` 59/59, `remaining-contact-range`
  13/13, `contact-traps` 15/15.
- **Not checked:** visuals and audio in a real client (headless only), full-bag lamp/Keris
  recovery, death in the fight, logout during a cut-scene in game (covered by tests only).

### 2026-11-03 — capture/source audit

- **Capture:** [RSProx 101](https://rsprox.net/download/101), revision 227.1, Leagues V,
  `rsprox-101.bin` size 9,262,945, SHA-256
  `4C6BA8BDEF146CFE63A2CDF645A1F31BED50B69F510EBC65803A2C599A40413D`.
  Start `RunClientScript` at tick 7612, line 136056; stage first set at tick 7614, line 136091.
  Completion message at tick 8611, line 157432. Relied on lines ~136050-157440.
- **Wire:** varbit 3274 `contact` in varp 964 bits 0-7. Captured stages:
  `10, 20, 30, 40, 50, 60, 70, 90, 100, 110, 120, 130`.
- **Auxiliary bits at completion (capture):** `people_vis=1`, `bankers_vis=1`,
  `been_downstairs=1`, `maisa_invis=1`, `lamp=2` (both lamp wishes used), and
  `13866-13871=1` except `13872` (baker) `0`. The fixture reproduced every bit except the lamp
  count because it did not use the reward lamp.
- **Rewards observed by the fixture:** 1 quest point, 7,000 Thieving XP, one Combat lamp
  (item 10586), no duplicate on repeat completion. Lamp wishes and Keris reclaim were not
  replayed.
- **Not checked:** a full native playthrough, the Sophanem cutscenes, the Giant
  Scarab fight, full-bag/lamp recovery, post-quest NPC dialogue, visuals and audio/jingle parity.
- **Quest Helper:** bridge unavailable. Pinned source uses `CONTACT >= 50` for the parchment and
  does not define the visibility bits tested here.
