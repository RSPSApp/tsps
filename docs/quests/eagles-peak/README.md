---
quest: Eagles' Peak
key: eagles_peak
status: passed-with-issues
tested: 2026-11-27
tester: agent
model: claude-opus-5-5
commit: d6618ab39
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Eagles' Peak

Rebuilt from the user's RSProx capture of the whole quest and every eagle route (EaglesPeak+AllUnlocks, revision 243.1,
eaglepeak_quest 0 -> 40 at ticks 86-2438). The saved stage is the cache's own eaglepeak_quest (2780), and the side state
is the cache's own varbits, so the client draws the camp, the cliff, both Nickolauses, the eagle door, the gold room's
levers and the silver room's footprints itself. Ticks below are that recording's.

## Findings

- **fixed** The gold room's birds and wings did not match live, and six feeders "solved" it. The birds, wings and levers now follow the capture. #6881
- **fixed** No footprints after inspecting the silver room's pedestal. They are the map's multilocs on 3099, which is now sent. #6881
- **fixed** Two eagles at the nest, and Walk-past did nothing: the plugin spawned its own eagle over the map's one. It now uses the map's one, and Walk-past walks the player through it. #6881
- **fixed** Nickolaus's ferret-offer option answered nothing: the Wiki transcript has no lines for it. osrsreboxed-db#151 adds live's.
- **fixed** The climbs faced away from the mountain going down; the kebbit's escape took it out of view; Walk-past walked normally between the sidesteps; in the ferret lesson the player stood, did not walk to the trap, and the ferret turned round on arriving. The walk follows live's route round the blocked tiles (t2239-2244; local captures 1002123, 1002312), and the climb down its recording (1002123). #6943
- **fixed** A gold room bird vanished before its flight: the flight sent only its landing spotanim, not the takeoff on the bird's own tile (delay 20, t1526, t1627) that covers the loc going a tick on until the projectile sets off at cycle 60. #6943
- **fixed** The kebbit's jump left the player two tiles back. Live puts them on 1971,4880, beside it, with the stumble's exactmove drawing only the first two tiles (t1257), and their next run starts from there (t1301); the kebbit appears with the camera's reset four ticks on (t1261). #6943
- **fixed** The desert boulder was a squeeze past it, either way. From the cave side it is now live's push: the player slides five tiles north with eaglepeak_desert_boulder_push and the boulder rolls a tile a tick (t3186-3193); from the eagles' side it is "Pushing the boulder from this side will just make it harder to get out." (t2942). The eyries' big openings give the player's "big drop" line (t2855, t2934, t2977), and the caves their "You enter/exit the cave." with no fade. #6943
- **fixed** The Feldip cave's Enter led straight into the eyrie before the vine was tall. It now shares the young vine's climb gate (Wiki Cave (Feldip Hills eagle transport), oldid 15202716); the cave Exit still leads down at any stage (Wiki Eagle transport system, oldid 15440720). The refusal reuses the unrecorded vineNotReady line; no capture shows it.
- **fixed** A feather put in the eagle door said "engravings", the Wiki's word. Live says "...feather-shaped indentations in the engraving." (t1194, t1936; rsprox.com d9ad5cd6 t7467, t7472; c0a13f5c t18382, t18389; 2a5cc979 t2299, t2309; 6df563b3 t755, t763).
- **fixed** The kebbit stood still until taunted, and fled and dropped the feather a tick late. It now wanders until the stare's box, turns to the player with it and flees with its line (recordings under Capture facts).
- **fixed** A fight with the kebbit went on after the stare and "Try something else.". It now ends there: the kebbit turns away and wanders (rsprox 243/930060, under Capture facts).
- **fixed** A kebbit killed as it fled dropped two feathers, its own and the escape's. Now only its death drops one.
- **fixed** A winch, eagle lever, bird feeder or silver room rock acted a tick early for a player who had just walked up, and the opening's search a tick late for one already standing there. They now follow live's arrive delay (table below).
- **fixed** The opening searched twice a tick apart for a lost silver feather gave two. It gives one, with a full inventory too.
- **open** The feathered journal's ground spawn in ground-items.json is on plane 0. Live has it on the eyrie's plane 3 (2004,4983,3). It is a legacy importer row with no export row behind it.

## Capture facts

- **Start (t83-86):** Charlie's start is live's prompt, "Start the Eagles' Peak quest?" Yes./No., in place of the transcript's two options. The stage is 5 with the start message as he answers. Under 27 Hunter (boostable, Wiki) he turns the player away.
- **Camp-site:** the camping equipment (19788), books (19787) and campfire (19785) are map multilocs on 2780, with Inspect only at 5-20.
  - Books: the bird book's box and the book at once (t238).
  - Read: at 5, the box first with the stage at 10 and the metal feather (t245), then the book (680, human_readbook) on its continue (t247). The pages are the capture's, bird models included.
- **Cliff:** the metal feather on the outcrop (19790) gives two boxes, with 15 on the first's continue (t277-280); the feather is kept. Enter: "You enter the tunnel." (filterable) and 1994,4983,3 (t284).
- **Meeting Nickolaus (t308-317):** stepping on to 2006,4973 at 15 sets eaglepeak_nickolaus_chat (3110) to 1, moves the camera (2013,4966 h825 looking at 2006,4971, then 2006,4964), walks the player to 2004,4967 and the map's Nickolaus (2023) to 2006,4961.
  - "Hello? Er... excuse me?" shows without a continue for 8 ticks; he waves and the camera comes back.
  - 3110 goes to 2 as the first menu opens (t334) and to 3 on "That's a good idea..." (t491).
- **Asyff:** 3110 goes to 4 on "I'll see what I can do." (t778) and to 5 as he makes the costumes (t818): 10 feathers, tar, dye and 50 coins for two capes and two beaks.
- **Bronze room (t1115-1170):** a copy of the map per visit, as live's rebuild_region. The tunnel sets 3113. Take-from on the net trap (19980) runs the trap sequence; 3105 is 1 five ticks on.
  - Each winch (19976-19979) sets its bit of 3100 with its line, but only once the trap is sprung.
  - The fourth winch clears 3105 and drops the trap; the stone pedestal (19984) appears two ticks later.
- **Silver room (t1211-1326):** in a copy. The pedestal sets 3099 to 1, the first rock (19458) to 2, the second (19461) to 3. The opening at 3 sets 4 and plays the kebbit's jump: camera, shake, its projanim 965 and spotanim 966, and the player stumbles back saying "Er...".
  - Threaten: "Hey, give me that!" said and in the chatbox, the stare's box, then Taunt / Try something else.
  - Taunt: the two lines, then it walks a tile a tick into the tunnel and drops the feather (owner only) with 3099 = 5.
  - Six public recordings of normal worlds agree on how it moves (rsprox.com):

    | Recording | Out | Seen walking | Stare's box | "Scurries away", first step | Last step | Feather, gone |
    |---|---|---|---|---|---|---|
    | d9ad5cd6 (rev 243) | t6773 | t6779-6797 | t6798 | t6815 | t6821 | t6822 |
    | c0a13f5c (rev 243) | t17742 | t17746-17747 | t17750 | t17764 | t17769 | t17770 |
    | 2a5cc979 (rev 242) | t1654 | no (5 ticks) | t1662 | t1672 | t1675 | t1676 |
    | 6df563b3 (rev 242) | t81 | no (3 ticks) | t91 | t109 | t112 | t113 |
    | ca4bb6bb (rev 242) | t10904 | t10907-10926 | t10930 | t10944 | t10948 | t10949 |
    | 19639f2a (rev 242) | t9533 | t9542-9553 | t9556 | t9564 | t9568 | t9569 |

    On "Hey, give me that!" only the player turns; the kebbit turns to the player with the stare's box (d9ad5cd6 t6794 and t6798, c0a13f5c t17747 and t17750) and stands still from then until it flees. It was seen up to three tiles from 1971,4881.
  - "Try something else." in a fight, t1273-1285 of rsprox 243/930060, as read by the reviewer of #9396 (it is not on the public sites, and we have not read it):

    | Tick | What happens |
    |---|---|
    | t1273 | the kebbit's last attack; the player then threatens it |
    | t1275 | the stare's box; no attack while it or the menu is open |
    | t1280 | "Try something else." |
    | t1281-1285 | it turns away on t1281 and wanders: 1972,4881, then 1973,4880 and 1974,4879. It never attacks again |
- **Gold room (t1376-1903):** in a copy. 3089 holds gates 1-4 (1, 2, 4, 8) and mechbirds 1-5 (16-256).
  - Levers: lever1 turns wings A and C over, lever2 C, lever3 B and D, lever4 E. At 0, C and D are open.
  - A seed in a feeder calls the bird whose rail ends there: projanim 961 out or 964 back, a landing spotanim, the camera over it, and the bird moved after its flight.
  - A shut wing turns the bird back (t1621), and the feeder's other bird comes instead (t1627).
  - The reset lever outside sets 3089 to 0.
- **Arrive delay:** ticks from the player's last step to the loc acting, in seven public recordings of normal worlds (rsprox.com d9ad5cd6, c0a13f5c, 2a5cc979, 6df563b3, ca4bb6bb, 19639f2a, 7a913a61; revisions 242-243). 6df563b3 starts after the bronze room and the first rock. 7a913a61 has only those: winches t16294-16296, t16304-16306, t16313-16315 and t16321-16323, rock 19458 t16415-16417.

  | Loc | Walked up | Already there |
  |---|---|---|
  | Winches 19976-19979 | 2 (d9ad5cd6 t6543-6547) | not recorded |
  | Eagle levers 19946-19949 | 2 (d9ad5cd6 t6945-6948) | not recorded |
  | Bird feeders | 2 (d9ad5cd6 t6987-6991) | at once (c0a13f5c t17918, t18064) |
  | Rocks 19458, 19461 | 2 (d9ad5cd6 t6697-6700) | not recorded |
  | Opening 19456 at 3, the kebbit due | camera 1, search 2 (d9ad5cd6 t6764-6766) | both at once (c0a13f5c t17735) |
  | Opening 19456 before the second rock, or after the feather | 2, inferred | at once, inferred |
  | Tunnels, pedestals, seed holder | 1, no delay | at once |

  The net trap (19980) is its own case, not changed: live moves the camera on the walk's last step and starts the take two ticks on (d9ad5cd6 t6527-6529), a tick earlier than ours.
- **Eagle door:** the bronze feather sets 3106 bit 2, the gold one bit 1, the silver one 3099 = 6; the last of the three sets 20 (t1941). Open swaps the leaf for its open loc over an invisible wall for two ticks while the player steps across (t1947, t2061).
- **The eagle (1490):** without the disguise, the swipe; hits of 2 (t1994) and 0 (t2805) were recorded. With it, Walk-past is a four-tile walk through the eagle with the sidestep animations (t2002-2006).
- **Disguise:** the box on Nickolaus's talk; on its continue the spare goes and the stage is 25 (t2025). Out of the cave is 30 a tick later (t2094).
- **Ferret lesson (t2204-2259):** in a copy of the camp, with the cutscene state, minimap off and tabs shut. The trap catches a ferret; the player dismantles it for 35, the box trap and the ferret.
- **Hand-in (t2427-2442):** the ferret used on Charlie gives 40. The scroll reads "2 Quest Points", "2,500 Hunter XP", "Eagle Transport Access", "Ability to use Box Traps", with the ferret model at 76,128.

## Recorded differences (Wiki wording kept)

- Asyff's "Errr...what are you saying exactly?" (live: "Errr... what").

## Not capture-verified (Wiki or Ours)

- The silver pedestal's low-Hunter box; a rock out of order; reclaiming the silver feather; a second bronze or golden feather; a feeder whose bird is already there; the reset lever with nothing to reset. These are from Transcript:Eagles' Peak.
- Ours:
  - The arrive delay for the rocks that hold no tracks and for the opening's searches that bring no kebbit out, and no delay for a winch or feeder that does nothing.
  - "The winch doesn't seem to turn any further." for a winch before the trap is sprung (the Wiki has no line).
  - The swipe's 0-2 damage range.
  - The Feldip cave Enter's refusal line before the vine is tall (the Wiki gives no line; it reuses the vine's unrecorded vineNotReady line).
  - The lower door leaf's open rotation.
  - Bird2's turn-back tile.
  - The cameras of the feeders the capture did not use.
  - The kebbit coming out again on a revisit while 3099 is 4.
  - The kebbit's wander radius of 3 (inferred from the furthest recorded tile), and its starting a new walk while "Hey, give me that!" is open (inferred: only the end of one is recorded).
  - What ends the stare by Escape, by walking away or by an attack. Ours: Escape and walking away end the fight as "Try something else." does. An Attack clicked after the stare began closes it on that tick, the kebbit is let go on the next, and the hit then starts a new fight.
  - The journal at 10, 30, 35 and 40.

## Runs

### 2026-11-27 · agent · claude-opus-5-5

- **Start:** a fresh account (all skills 99 from `::master`, coins, tar, dye, rope, runes), placed at Charlie with the only `::tele`.
- **Route:** `travel_to` (walks skipped) and Varrock Teleport between legs; every climb, cave, tunnel, door, room puzzle and the kebbit fight with normal clicks; the gold room by Quest Helper.
- **Result:** eaglepeak_quest 0, 5, 10, 15, 20, 25, 35, 40; 2 QP and 2,500 Hunter XP once; the repeat hand-in gave nothing; a relog kept stage, points, XP and the worn disguise. The ferret lesson's box trap caught a second ferret. A Desert eagle flight with a rope landed in the desert eyrie.
- **Found:** a kill's feather was dropped twice (the drop table's and the plugin's, the plugin's at a plain tile that broke `observe`). Fixed: the kill only moves the trail on.
- **Clips:** the meeting, net trap, kebbit, door, walk-past and lesson looked right (no black screen, camera back). A gold room bird's flight was not visible in its clip.
- **Not checked:** Threaten/Taunt in that run (tested), Asyff's spare costume, a full inventory, sounds and animations by eye.
