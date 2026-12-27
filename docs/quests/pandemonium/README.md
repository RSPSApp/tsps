---
quest: Pandemonium
key: pandemonium
status: passed-with-issues
tested: 2026-11-12
tester: agent
model: claude-opus-5-5
commit: fix/4406-pandemonium
cache: osrs-242_2026-11-03
start: fresh
travel: manual
---

# Pandemonium

A fresh account played the whole quest through the agent MCP against the rev 242 capture
`20261104T121356-9573646` (a full live run). Stages, the intro HUD, the crew's lines, Jim's free
cargo hold (#4406), the shipyard and finale now follow that capture. Open items are listed below.

## Findings

- **fixed** Board-previous did nothing on any port's gangplank; live boards the last boat with it
  (rsprox 242, 1002482 tick 3613).
- **fixed** On Will and Anne's ship: Trim and Disembark did nothing, the sails and mast had only some
  of the skiff's animations, and boarding put the camera on the ship instead of the player.
- **fixed** The ship's position wasn't saved, and neither was having left it: a relog put the player
  back aboard, away from the wreck.
- **fixed** Only lowering the sails counted as arriving. Letting go of the helm at the wreck didn't,
  and the hook then said to sail there. Stage 12 was stuck if the explanation was interrupted.
- **fixed** Cutscenes: the fade hid the push and lifted before the player lay on the beach; the beach
  showed again on the way to the pub and the walk there was missing; the sets ended in black; boarding,
  the shipyard trip and Old Grog's exit moved people in view. All on live's ticks now (below).
- **fixed** The client lifted a fade on the old place while the new map was still building ("Loading -
  please wait"). Every faded teleport had this. The fade now waits for the new
  map, as live's does, and so does the server's close of it (for up to 10 seconds).
- **fixed** Walking away during one of Jim's camera shots left the camera there, and so did a move by the server, with the
  narrow view, the hidden menus and the arrow (ours; no public recording).
- **open** The ship can appear a moment after the screen fades in on boarding: the client builds it apart
  from the map. Seen in a slow software-rendered client.
- **open** The client has no packet to hide object menus (live's `hidelocops`) during Jim's shots; NPC
  and item menus are hidden.
- **open** The client draws the deck without its players and NPCs for one frame shortly after the sails
  are set and after the helm is let go. The ship itself stays. Seen in a 10 fps clip; cause not traced.
- **fixed** Most of the recorded lines had the default chat head. All of them have live's now, from
  `server/plugins/quests/data/pandemonium-chatheads.json`. A line no public recording shows keeps the head it had: the
  default, or the one the shared `chathead-animations.json` gives its words.
- **fixed** The old cup came with the box that shows it, not with the landing at the pub.
- **fixed** Steve offered a lost cup to anyone and gave another each time. He now offers one only before Jim has it, to
  a player with none in the pack, the bank or on the ground (ours; no public recording asks him).
- **fixed** Jim's way back from the shipyard played the rest of his talk there, then teleported the player.
- **fixed** The way out of any shipyard visit pulled back a player who had teleported out in the dark or was on a teleport
  out, and Jim spoke to one who was gone from the docks or dying (ours; no public recording leaves in the dark).
- **fixed** A line left on screen by a teleport or a move could be continued elsewhere: it advanced the quest, gave the
  cup, the raft or the log, opened Steve's shop or pulled the player to the shipyard (ours; no public recording).
- **fixed** Jim gave another log to a player who had banked or dropped the first (ours; no public recording).
- **fixed** The docking-point box had no camera.
- **fixed** Jim sent a player who already had a hammer and saw to the crates.
- **fixed** With a full pack the shipyard crates showed the box of a tool they had not given (ours; no public recording).
- **fixed** The helm step waited for the player to continue, and the crew's first heading and two HUD steps came a tick
  early. None of them comes any more to a player who has left the helm or the ship, or is dying (ours; no public
  recording).
- **fixed** Old Grog's stage came with his box, three ticks early.
- **fixed** Stage 44 came a tick after the delivery (ef724086 tick 1702: the same tick), and a logout in between left 42 with
  no port task, for good. Such a save has the task again at its next login (ours).
- **fixed** Escape, the run orb, an emote, a side tab or a walk click broke off the salvage scene; they do nothing while a
  scene holds the player now (ours; no public recording).
- **fixed** A death or a teleport in the dark still carried the player into the pub, aboard, to the shipyard or into the
  shop, and let a dying player walk. Each lets go of the player now (ours; no public recording). The same for a player
  something moves out of the salvage set, who heard its next line; and a ship that stops at the wreck as its player dies
  or teleports away has not arrived, also by the side panel's Stop. Whoever was moved off the ship or out of the set stays
  where they are after a login (ours).
- **fixed** A dialogue, a message or item box or a menu that something else opened was overwritten by the quest's next line,
  went on with the quest from its own Continue, or was closed by it. Any of them ends the talk or scene now and stays up;
  whatever the player was on the way to do doesn't start over it (ours; no public recording).
- **fixed** The completion scroll showed a sawmill coupon and our own wording and order, with another quest jingle.
- **open** Live sends "You trim the sails, ..." on the spam channel; Sailing sends it as a game
  message. General Sailing.
- **open** The dump has "notice boards found *in* various ports" (VOIS_P) where live says "*at*",
  and lacks the stage 12 re-talk's first line "Now that we're here, I think it's time to do some
  salvaging!". Both are osrsreboxed-db corrections.
- **fixed** Boarding the tutorial ship unlocked and played Set Sail and All Aboard, the sea's songs. It has
  its own playlist now (below).
- **fixed** Chartin' Charles hands out the spyglass, as live does, and the completion no longer
  grants it.
- **fixed** Junior Jim didn't provide the cargo hold's materials at stage 28. #4406
- **fixed** The crew only recognised the wreck inside a fixed box north-west of it. They only ever
  said "south", and went quiet south of y 3140. So a boat that came in from the east or overshot
  got no call and no directions, and stopping there didn't arrive.
- **fixed** The crew answered every trim. Rev 243 921850 (t690-691) and 921875 (t683-684) trimmed
  the tick after the gust call and got no reply; every recorded reply (rev 242 900167 (earlier id 1002482), rev 235
  3448 and 3651) came after a trim two or more ticks after the call. Only a spoken reply now
  restarts the heading wait (review of #7527).
- **open** The heading after a gust or trim still doesn't follow every recording. Rev 243 921850
  said it during the boost (t706, 15 ticks after the trim). 921875 said it 5 ticks after the lull
  (t709). 922364 said nothing in the 7 ticks between its untrimmed lull (t4176) and the stop call.
  Rev 235 3651 t519 and 3448 t744 also gave it during the boost. Ours gives it 2 ticks after the
  lull once 35 ticks have passed, which fits rev 242's 1-4 ticks after an untrimmed lull. No rule
  found fits all of them. In 921850 the reminder due at t686 wasn't said, 4 ticks before the gust.
- **open** Rec 3651 tick 511: live showed the stop step without a crew line, two ticks after the
  crew's trim reply. Whether a recent line holds the call back isn't known; ours always calls it.
- **fixed** The journal was our own text (one invented page per stage). It now sends the pages rsprox 235 sends
  (3651 and 3448) at stages 10, 20, 22, 24, 30, 36 and 40, struck parts included, and a recorded page also covers
  the unrecorded stages of its step (8, 26, 32, 34, 38, 42). Stages 2-6, 12-18, 28 and 44 on keep our wording for
  their step after the struck parts live shows later; from 46 on the cargo part is left out, since no recording
  shows its struck words.

## Capture facts (rsprox 242, 20261104T121356-9573646)

Full runs on rsprox.com, all on normal worlds, with the ticks the quest starts and completes on. The first four are read
whole; in the others only what a line below names.

| Recording | Revision | Ticks |
| --- | --- | --- |
| `ef724086e59c45818cc3bb4adb258ec6` | 243 | 460-1860 |
| `a145a237f5f14560ae864201f0964f71` | 243 | 476-1834 |
| `a175222901e649a08d121105f208a899` | 243 | 3885-5608 |
| `969d56336a174496917a0bb9b8be8295` | 242 | 485-2673 |
| `ece7460bb26a43fa997f550bff4bd456` | 242 | 13331-15139 |
| `8019e2417b6b4e9db865a36d8f699471` | 242 | 1270-3408 |
| `794d75e127824e3688e6fb8e62f55fe8` | 242 | 1602-3308 |
| `7923a6abbf9d4a8999700bcbebfd562a` | 242 | 3161-5023 |
| `ebbf322b7f144439b1a7068ad81c0c4a` | 242 | 3190-4591 |

Stages, varbit 18314, and the line each arrives with (Quest Helper's steps agree):

| Stage | When |
| --- | --- |
| 2 | "Start the Pandemonium quest?" Yes |
| 4 | Anne: "Just let us know when you're ready, and we'll hop aboard!" |
| 6 | boarded Will and Anne's ship |
| 8 | Anne: "Over to you, ... Take the helm when ready." |
| 10 | Navigate at the helm |
| 12 | the player stops the boat at the wreck (sidepanel, tick 3300), ~6 tiles short of its root |
| 14 | the explanation's last line, "*sigh*" |
| 16 | washed ashore, with the old cup now in the inventory; Steve greets the player unprompted 4 ticks after the landing |
| 18 | Steve: "Aye! To be sure! This here is the finest establishment ..." |
| 20 | Steve: "... go speak to Ribs instead ..." |
| 22 | Ribs: "You should talk to Steve. He already put out a bounty ..." |
| 24 | Steve (bounty talk): "Jolly Roger!" |
| 26 | player: "Er... I do have this cup I found. ..." |
| 28 | "You give the cup to Junior Jim." (raft granted) |
| 30 | cargo hold built at the shipyard |
| 32/34 | log book given / Jim's request logged (after the portal back to the docks) |
| 36/38/40/42 | raft boarded, docked at Port Sarim, boarded with the crate, docked at the Pandemonium |
| 44 | crate delivered at the ledger table; Old Grog (14976) appears at 3049,2968 |
| 46 | Jim: "Don't mention it, mate." (starter log 31985 becomes 31986 in its slot) |
| 48 | 3 ticks after "Old Grog departs." (a message box held 4 ticks without its continue) |
| 50 | complete |

- **Tutorial ship deck** (rev 242): helm (4,6), mast 29505 (4,4), sails (4,5), hook (3,2) rotation 1;
  under the deck (level 0) the bronze keel 59516 (2,1) and wooden trim 59624 (1,1); the ambient
  sounds 58569 (5,3), 58526 (2,4) and 58568 (5,4) and invisible 32545 at (2,2), (2,3), (5,2), (2,5)
  and (5,5) (all shape 22).
- **Ledger tables** (not in this world's maps; the quest places them): Port Sarim's 60322 at
  3028,3194 rotation 3 and the Pandemonium's 60324 at 3061,2985 rotation 1. Their access mask (27)
  leaves one side open, and live uses them from 3029,3194 (east) and 3060,2985 (west).
- **Start**: the ship starts at 3054.5,3193.5 in every rev 242 recording. The camera stays on the
  player when boarding and moves to the ship when the helm is taken. Boarding plays sound 10754 and
  says "You board the boat."; the sails' at-rest animations play the tick after.
- **Animations**: the ship uses the skiff's set (`boatType` in `static-ships.json`) for its helm, mast,
  sails and trim.
- **Relog on the voyage** (ours; no capture relogs aboard): the ship is where it was left, stopped, with
  the player on deck and the helm free, as an owned boat's login is. Beside the wreck it arrives. A
  stage 12 or 14 save with no position gets one of live's stops, 3032,3039.75.
- **Going ashore** (ours; no capture does it): the crew's "go back" and Disembark at Port Sarim both
  fade to the dock beside Will and Anne, with no teleport animation. Anywhere else Disembark says the
  boat isn't close enough. After that, a teleport or a death, a login stays ashore; Will and Anne
  take the player aboard again, from the start before stage 12 and at the wreck from 12 on.
- **At the wreck** (ours): however the ship stops within the arrival range counts as arriving. At stage
  12 the hook, helm and sails replay the crew's explanation; at 14 the helm and sails give "Time for
  some salvaging".
- **Older decks**: rev 231 had the hook at (3,4) and the sails at (4,4); rev 235 the hook at (3,2).
- **Intro HUD**: interface 345 on overlay_hud, opened on boarding (and at the shipyard), closed at
  Deploy (and at the shipyard portal). Clientscript 627 picks its text: 1 helm (a tick after the
  briefing's last line shows), 2 heading (with the crew's first line, a tick after the helm is taken), 3 stop
  (sails set, and after each lull), 5 trim (gust), 6 boost (trimmed), 12 stop here, 0 a tick after the arrival,
  7 hook, then at the shipyard 8 saws, 9 hammers, 10 gangplank, 11 hotspot, -1 once built.
- **Leaving a scene** (ours; no public recording does it): on the way into the pub and in Old Grog's dark a death, a
  teleport or a logout ends the scene at once with the screen and controls back, and never moves the player or opens a
  talk. What was already set stays: 16 with the cup, 48 once Old Grog has gone; before that he is still there at 46.
- **Leaving a talk** (ours; no public recording does it): every line, menu and box of the quest ends when a teleport, a
  death or another move takes its player away. What was already set stays; whoever comes back asks again. The shipyard
  trip is part of Jim's talk and carries it on.
- **Another chat** (ours; no public recording has one): the quest's talks are `scoped` transcripts, so their chatbox has an
  owner. A talk or held scene whose chatbox is another's (a dialogue, a lone message or item box, a menu) ends on that
  tick with the screen, the camera and the controls back, and leaves the other up. In Old Grog's dark he is then still
  there at 46. Boarding, going ashore, the shipyard trip and Steve's shop don't happen behind one. Will's explanation at
  the wreck waits for it to close. A click closes any chat, so one that is up on arrival was opened on the way: the hook, the
  helm, the sails, the crates, the schematics and the quest's people then do nothing.
- **Hint arrows** (varbit 14192 toggles round each): helm deck (4,5) west 70, sail cloth (4,3)
  south 250, hook (3,2) west 90; shipyard saws 2082,2720 centre 60, hammers 2082,2721 centre 60,
  gangplank 2087,2724 south 30, raft hotspot deck (3,2) centre 30.
- **Crew lines** (npc_say, overhead and in chat; rsprox captures rev 242 local 1001900, 1001910,
  1001955, 1001993, 1002134, 1002185, 1002482 and rev 235 3448, 3651). Will or Anne says each one,
  picked from these:
  - heading, on taking the helm and then every 35 ticks: "We need to be going {dir}." / "You need
    to head {dir}." / "The wreck should be {dir} of here.". {dir} is the 8-way compass bearing from
    the boat to 3030,3036 (all 14 captured lines fit: south, south west, west, north west). A gust
    holds the reminder until 1-4 ticks after the lull (rev 242: 35, then 57-60 ticks). The crew's
    reply to a trim restarts the wait (1002482: reply 3260, then only the stop call at 3293).
    That rule is fitted to the only rev 242 trim. Rev 235 differs: 3651 t519 and 3448 t744 gave
    the heading during the boost, 10-13 ticks after the reply.
  - gust: "...! The sails need trimming! Don't miss out on that wind!" / "The wind's picked up,
    ...! You'll need to trim the sails!" / "You need to trim the sails, ...! We need to catch that
    wind!"
  - trimmed: "Very good!" (rev 242) / "Good work!" / "Nicely done!" (rev 235), only for a trim two
    or more ticks after the gust call (none for a trim the tick after: rev 243 921850, 921875).
  - stop: "Stop here, ...! This is where we want to be!" / "I think this is it! Let's stop here!"
    / "We're here, ...! Bring us to a stop!". The stop call comes on the first tick the boat's tile
    is within 14 tiles, square, of the wreck (loc 58208 at 3031,3035), from any side. Every rev 242
    run came from the north and was called on the first tick at y 3049 or lower (3048 or 3049 at
    two tiles a tick), never at 3050. Rec 3651 came from the east
    and was called at x 3044 (tick 577). At ticks 511-512 it clipped the corner at 3045,3048: HUD
    step 12, then back to 6 at 3046,3047. Stopping inside that range arrives (stage 12).
- **Cargo hold**: at stage 28 the client treats facility row 8462 (the raft's cargo hold) as
  buildable before the quest is done (script 8807) and shows Jim providing its materials
  (scripts 8828, 8839). The build takes nothing from the inventory; "Junior Jim helpfully provides
  the materials required to build the cargo hold." is a game message, then Jim's line.
- **Shipyard visit**: fade, Junior Jim (14973) at 2083,2724. His first line there is "Just use the gangplank over
  there ..." for a player with a hammer and saw, else "You'll want to grab yourself some tools ...". At stage 30 the
  portal's Exit and Jim's "Let's get back to the Pandemonium, shall we?" both fade back to the docks, to a random tile
  within one of where the visit started, and Jim carries on there from "Okay, looks like that's you all sorted, mate"
  (ef724086 ticks 1217-1223).
- **Cutscene ticks** (1001910, 1001955, 1002185, 1002482; fades are `fade_overlay` cycles):
  - boarding: 0 fade out (15), 1 aboard, 2 fade in, 3 Will speaks.
  - Deploy: 0 fade out (50), 2 the set, 3 camera, 4 fade in, 6 "Right then, let's give this a go".
    The player walks up to Will on "What do you make of these?".
  - the push: 0 the push (13083, 13084), 1 fade out and silence, 7 the shore, 8 lying down (10044) and
    the camera, 11 fade in (80), 12 getting up (8328), 14 "Eugh...".
  - to the pub: four steps from tick 0, 2 fade out, 4 the landing at 3049,2970, 6 fade in, two steps to
    3050,2968, then Steve.
  - to the shipyard: 0 fade out (15), 1 there, 2 fade in, 3 Jim speaks.
  - Old Grog: 0 fade out, 1 minimap off, 3 gone, 4 fade in and the box's continue.
  - During the salvage scene and Jim's shots `fov_clamp` (varbit 4606) is 3 and 4, and NPC and item menus
    are hidden.
- **Chat heads**: a line's animation is its mood's first plus one for each row after the first, so the player's name
  can change it ("Don't go getting grumpy on us now, ...": 569 on three rows in ef724086, 568 on two in a145a237).
- **Item boxes**: the cup (shown, given), saw, hammer, log book (31985: given, updated), crate
  (picked up, delivered), and Jim's tutorials: docking point 32914 with camera 3065,2985,360 to 3070,2987,60 and an
  arrow at 3070,2987 west 30, shipwright icon 32916, port task board 32913 with
  camera 3063,2985,640 to 3058,2986,280 and an arrow at 3058,2986 centre 140, log 31986 with camera
  3042,2991,720 to 3046,2998,120 and an arrow at 3046,2997 north 110.
- **Songs** (rsprox.com recordings above): boarding always starts Crest of a Wave, over whatever played on the dock (all
  nine recordings), and unlocks it, High Seas and Jolly R for a player without them. The next song aboard was High Seas
  (ef724086 tick 714, a1752229 tick 4151, 969d5633 tick 774, 794d75e1 tick 1863, 7923a6ab tick 3436, ece7460b tick
  13607), Sea Shanty 2 (a145a237 tick 722, 8019e241 tick 1554) or Jolly R (ebbf322b tick 3426). It goes on in the
  salvage set and stops at the push. The Wiki's list has Sea Shanty, which no recorded boarding unlocks.
- **Completion scroll** (ef724086 tick 1860, the same in the other three read whole): item 31337 at zoom 400 and position
  77,127, then "1 Quest Point", "Access to the Sailing skill", "Access to the Pandemonium", "A raft", "300 Sailing XP",
  "25 Sawmill coupons". Jingle 152 ("quest complete 1") in all nine recordings.
- **Rewards**: Jim puts the two repair kits (31964) in the raft's cargo hold with varbit 18316 when
  he says so (the hold later holds just the kits); the completion adds the 25 sawmill coupons. On live
  the spyglass the Wiki lists comes from Chartin' Charles McAtless ("Charles thrusts a spyglass into
  your hands.", rsprox 242 20261105T101904), not from Jim. Sailing reaches level 2
  at the delivery (100 XP) and level 5 at completion (Wiki: 300 XP).

## Runs

### 2026-12-16 · agent · claude-fable-5-2 (cutscenes)

- **Scope:** the cutscenes, on `fix/pandemonium-cutscenes`, recorded in the vision client at about 4 fps
  and compared with the rev 242 recordings.
- **Result:** Deploy to the pub, the shipyard trip, Old Grog, Jim's two shots and boarding.
- **Not checked:** how smooth the fades are; 4 fps can't show it.

### 2026-12-16 · agent · claude-fable-5-2

- **Scope:** the voyage only, stages 6 to 16, on `fix/pandemonium-voyage`, with test accounts over the
  agent MCP.
- **Result:** Disembark and "go back" to Port Sarim and a relog after each; a relog halfway, at the
  wreck with the explanation unfinished, and at stage 14; Trim; arriving with Stop-navigating; the
  hook replaying the explanation, then Deploy through to Steve. Board-previous boards a boat at the
  Pandemonium and is refused at Port Sarim.
- **Vision client:** the sail and mast at rest, filling and settling match an owned skiff's. See the
  open one-frame flicker above.
- **Not checked:** Board-previous with two boats in game (covered by a test).

### 2026-11-12 · agent · claude-opus-5-5

- **Start:** fresh account at Port Sarim with `::tele` (the only teleport).
- **Route:** the interview, the tutorial voyage steered with `set_heading` to the wreck and stopped
  there, the hook and its cutscene, Steve, Ribs, Steve, Jim, the shipyard (crates, gangplank,
  hotspot Build through the customisation trigger with no materials, portal), the raft to Port
  Sarim and back with the crate, the ledger, Jim, Old Grog and Steve.
- **Result:** stages 2 to 50 on the lines above; cargo hold built free at 28.
- **Not checked:** the vision client, the raft's cargo-hold contents in the interface, relog at
  every stage.
