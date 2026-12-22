---
quest: Crab Quest
key: crab_quest
status: passed-with-issues
tested: 2026-12-22
tester: agent
model: claude-opus-5-6
commit: feat/quest-crab-quest
cache: osrs-243
start: fresh
travel: walk_to
---

# Crab Quest

The whole quest follows a full recording of it (rsprox local 1003242, revision 243, ticks
637-5073); an older one (20261103T014803, revision 241) covers "A disaster.", "Let me show you!"
and "Wait for leaders to turn up.".

## What live does

Ticks are 1003242's unless a line says otherwise.

- **The real map** has one quest loc: the bottle, `crab_bottle_multi` 62438 at 3055,2639.
- **The sip** (637-653): a spam message and `human_drink_charting_bottle` 14510; two ticks later
  "...and immediately black out.", `human_death` 836 and the fade; two more to the dream; five to
  the fade-in with spotanim 245; four to `human_death_reverse` 7330; then `sequence -1`,
  "Urrrrrgh!", `crab_main` 5 and the first line. 7330 blocks the client's movement, so that reset is
  what lets the player walk.
- **The dream** is a `rebuild_region` instance: 12x12 zones copied unturned from 3008,2592. The
  player keeps the tile they drank on. `crab_put_back_in_instance` 15868 is 1 inside;
  `crab_net` 15888 is 1 when they brought a big net of their own.
- **Inside it, for the owner only:** the crab at 3056,2637 (wandering up to two tiles), one flotsam,
  the shell, bass and drum multilocs, the hiding places from stage 47, and the shells and net: shell
  1 3059,2648, 2 3044,2652, 3 3051,2634, 4 3036,2643, 5 3050,2655, 6 3063,2642, 7 3040,2636, bad 1
  3048,2645, bad 2 3055,2654, net 3061,2646.
- **Shells wash up again** at 20-tick checks: a good one only when the player holds none and has not
  handed it in, a bad one always.
- **Drinking inside** asks first ("A second dose of drink..."), then wakes the player on the tile
  they first drank on. Boats, teleports and the rusty chest are refused in the dream.
- **The hand-in** goes one shell at a time in inventory order: the item box, then on its Continue
  the shell, its `crab_seashell_N` and the crab's reaction. Bad shells are tossed. A shell he has is
  left with the player. The seventh gives stage 30 and takes the bad shells left.
- **The flotsam** drifts between 3048, 3051 and 3053,2632 and 3057,2633, with two splashes. One cast
  gives the bowstring, barrel and plank 3/6/6 ticks apart (`crab_floatsam_hidden` 15852 1/2/3), 1
  Fishing XP each. A lost instrument brings it back.
- **The instrument** changes claws behind a fade (stage 45), is named (`crab_bassname` 15843: 1 a
  disaster, 2 a bass, 3 unknown) and tuned (stage 47). `crab_bass` 15887 is `crab_main` + 64 x
  `crab_bassname`.
- **The band practises** in the dream: each crab animates every five ticks from when it arrived.
- **The Sit coax:** "And now, you wait...", then the crab after 4, 8 or 12 ticks; the magic tree's
  after 20. Another emote or a step cancels it.
- **Recruits** come out by their hiding place and stay out until they join; a crab that has not
  agreed can be talked to again. The join is a message box behind a short fade, its bits one tick
  later.
- **Enough leaders** (`crab_partial_complete` 15881) needs six recruits, the penguin kicked and the
  shy crab gone; **every leader** (`crab_total_complete` 15884) needs all eleven. The crab mentions
  the commotion (15882) and girl leaders (15883) while those two are missing.
- **"Wait for leaders to turn up."** (20261103T014803, ticks 6539-6544): the fade starts on the
  answer, and four ticks later the band is whole at stage 50.
- **The penguin** (3527-3540): kicked into the sea with `human_unarmedkick` 423, 4022 flying 20 tiles
  north; the crab appears 11 ticks after the kick.
- **The dance** (stage 55, 4408-4543): under skybox 61359 on 3062,2642, a sand circle a line, the
  penguin's visit, the spin onto the crab and back; stage 60 at the end.
- **The ceremony** (4543-4888): a second instance whose scene waits for the player at six boxes. The
  player walks to the crabs, to the penguin and on to the couple (4562-4787); the boy crab goes over
  by in-view teleports (4747-4780) and both crabs blush (4791). After the last Continue: the beach
  two ticks later, `crab_main` 63 and `quest_lunar_stand_from_face_down` 4191 two after that, the
  scroll two after that.
- **Closing the scroll** gives the shell collection and the waking lines. The empty bottle gives
  another to a player without one.
- **The shell collection** unpacks into seven shells (34591-34597), each with a note and an
  animation, and packs up again.

## Ours (no recording, no exact Wiki text)

- A conversation closed halfway goes on from its stage; the dance comes back on its last line.
- Logging out or dying in the dream wakes the player on the real beach.
- "Beside a bank" for the Unpack refusal is a bank within one tile.
- The full-inventory Unpack message, and journal wording at the stages the recording never opened it.
- The north-eastern tree crab's tile.

- A big net the player brings into another dream, or picks up there and carries out, counts as their own.
- The journal at stage 47 once enough leaders are found: "I should see how the practice is going."

## Findings

- **open** Three ceremony shots (4579, 4608, 4678) look up steeply enough to show only sky. The
  recording holds the camera's target, not the picture, so whether live's tilt stops sooner is unknown.
- **fixed** The ceremony left the player standing still: a held player refused the scene's own steps.
- **fixed** The crabs vanished late in the ceremony: the WebGL client dropped the NPCs of an instance
  scene that starts on a map square's corner whenever it rebuilt the scene.
- **fixed** The dream's mooring point ignored Board; investigating elsewhere while the penguin flew
  off mixed up two crabs; netting into a full inventory lost the catch.
- **fixed** The scroll closed with Escape or by walking off gave no shell collection.
- **fixed** The new recording's hand-in, respawns, drifting flotsam, leader rules, dance pacing,
  ceremony waits, waking and shell collection replace the older approximations.
- **fixed** (issue 6670) The player stood frozen after the first sip; the shy crabs never came out.
- **fixed** (issue 6916) A crab at practice asked "Start Crab Quest?"; the crab had no instrument.

## Runs

### 2026-12-22 · agent · claude-opus-5-6

- **Start:** fresh account placed by the bottle with Pandemonium complete, 40 Sailing and 30 Fishing;
  played through by an agent that had not written the code, following Quest Helper.
- **Route:** the bottle, seven shells, the flotsam, the instrument, all eleven leaders and the shy
  crab, the dance and the ceremony, with clips of each scene; then relogs and an offline save.
- **Result:** no blocker; stages 5-63 as recorded, rewards given once, and all 382 lines are live's or
  the Wiki's. It found the ceremony, mooring and walk-up faults above. After the fixes the ceremony
  was replayed from stage 60: the player walks, both crabs stay in view and blush, and the beach,
  the camera and the panels come back.
- **Not checked:** the three sky shots against live, music volume and fades by ear, the WebGPU
  renderer, a mouse click on the destroy box, and a full inventory at the reward (tests cover it).

### 2026-11-28 · agent · claude-opus-5-5 (issue 6916)

- **Start:** fresh account, `::master`, Pandemonium completed, `::quest crab quest 45`, into the
  dream by the bottle (re-entered after each `::quest`, which does not rebuild it).
- **Result:** `crab_bass` 45 at stage 45, 47 and 50 after; the western-most palm crab recruited
  and, at practice, played its "The crab viciously attacks your foot." lines; at stage 50 the
  crab at 3054,2637 played "The whole band is complete! Thanks for your help." and on, as
  captured. A vision screenshot shows the instrument loc beside the practising crab.
- **Not checked:** naming the instrument in game (the hand-in needs the fished materials; the
  tests cover 109/111 and the bass/banjo values).

### 2026-11-09 · agent · claude-opus-5-5 (cache 242 check)

- **Start:** fresh account set to stage 30 with `::quest`, the big net given, placed by the bottle.
- **Result:** no Flotsam on the real beach; the bottle blacks out into the dream; the dream's
  `crab_flotsam_multi` 16820 shows as Flotsam 16819 with Net; one cast gives the bowstring, barrel
  and plank, 15852 = 3, stage 37.
- **Not checked:** the rest of the quest on 242 (the 241 run below covers it).

### 2026-11-09 · agent · claude-opus-5-5

- **Start:** fresh account, `::master`, Pandemonium completed with `::quest`, placed by the
  bottle with `::tele` (the only teleport).
- **Route:** the bottle, all shells (re-entering the dream once), the floatsam, the instrument
  (named "A bass."), six recruits (penguin palm, plant, three palms, eastern bush), "Wait for
  leaders to turn up.", the dance and the ceremony.
- **Result:** stages 5/25/30/35/37/40/47/50/55/60/63 as captured; 15852 1-3, 15880 64 to 1118,
  15881 1 on the sixth, 15864 2047; reward: the shell collection, Fishing +3,000 XP and the
  Sailing XP. Relog from inside the dream and a server restart both came back on the beach.
- **Not checked:** the skybox and instance rendering on screen (web client or RuneLite), the
  sit-coax recruits in game (covered by tests), death inside the dream.
