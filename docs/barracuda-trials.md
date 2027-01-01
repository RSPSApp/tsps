# Barracuda Trials

Sailing's three timed courses: the **Tempor Tantrum** (30 Sailing, Rum-dashed Ralph, the Storm
Tempor), the **Jubbly Jive** (55, Gurtob and Ros, Backwater) and the **Gwenith Glide** (72, Gwyna,
the crystal-flecked waters, after Regicide). Each has Unranked, Swordfish, Shark and Marlin ranks,
lost supplies to collect, its own objective, hazards, XP, a reward for each rank's first time,
personal bests and a scoreboard.

Plugin: `server/plugins/skills/sailing/BarracudaTrials.Sailing.js`, with its units in
`barracudatrials/` and its data in `data/barracuda-trials.json`. Tests:
`server/tests/barracuda-trials.test.cjs`.

## Sources

- rsprox captures from https://rsprox.net/database (rev 235). Tempor Tantrum: recordings 856,
  3457, 3461, 3467 (intro), 3578, 3579 and 3834. Jubbly Jive: 907 (intro) and 908. Gwenith Glide:
  936 (intro), 948, 1030, 1031 and 1032.
- The Wiki's chest pages (Chest (Pandemonium Cave), Chest (Anglers' Retreat), Chest (Laguna
  Aurorae)) and key pages (Stormy key, Fetid key, Serrated key) for the key chests.
- The cache. DB table 143, rows 7243 to 7245, gives each rank's time limit, objectives, crate
  count, XP and first-rank bonus (column 22) and the rewards (columns 23 to 25). The map gives
  the crates (collectable locs, objective k = the trial's first collectable + k), the rapids, the
  fetid pools, the portals and the motes. Interfaces: 931 (HUD, script 8605), 932 (selection),
  933 (statistics).
- The masters' Wiki transcripts in `npc-dialogues.json`, played by the transcript engine. Their
  variants and conditions are answered in `Master.BarracudaTrials.js`.

## Units

| Unit | Does |
|---|---|
| `Common` | Data, DB-143 ranks, the saved `barracuda-trials:progress` attribute and the variables sent from it at login, time formatting, map loc lookups. |
| `Ships` | The masters' and the trials' NPC boats (world entity config 10), the masters, Ros and the rats on their decks. |
| `Master` | Talk-to through the transcripts; Start-trial and Start-previous-rank; the helm and crew refusals; Gwyna's full-screen-effects question; lost rewards; Ralph's whirlpool surprise. |
| `Cutscene` | The three intros' tours of their course. |
| `Views` | Tracks the mounted windows and dialogue pages, redraws local prompts after Play and rejects interrupted interactions. |
| `Selection` | The rank selection (932). |
| `Run` | Start, the per-tick HUD, out of bounds, completion, the reset button. |
| `Supplies` | Lost supplies, picked up by sailing past (projectile 3497, sound 10703, XP). |
| `StormClouds` | The Storm Tempor's 61 lightning clouds. |
| `Tempor` | Rum: collect from the south boat, deliver to Ralph's. |
| `Jubbly` | Balloon toads, outcrops and the jubblies' hops. |
| `Gwenith` | Portals, crystals and crystal motes. |
| `Resonance` | Resonance crystals and the crystallised helm. |
| `Chests` | The three key chests (Pandemonium Cave, Anglers' Retreat, Laguna Aurorae): the Swordfish key opens its trial's chest once; after that it opens without one. |
| `Scoreboard` | Server-wide statistics in `data/saves/barracuda-trials.json`, shown on 933. |
| `Dev` | `::bt start <trial> <rank>`, `::bt complete`, `::bt intro <trial>`, `::bt go <trial>`, `::bt npcs` (developers). |

## Core changes

- `BoatManager.teleport` moves a boat with a new heading. `WorldEntitySync` sends it as update
  type 3 once per teleport, as live does for portals, starts and completions.
- Boat speed as live (`BoatMovement`, docs/sailing.md): the speed ramps toward its target by the
  sails' acceleration; `Boat.speedBonuses` push the sails up to the hull's cap (rapids) or take
  off (lightning), `burstBonuses` and a trim go a half-tile step past it, `speedLimits` hold it
  back (fetid pools). `Boat.lastStep` and the previous position give the path for pickups.
- Boats' hitpoints: the parts' maximum less the damage taken (`OwnedBoat.damage`), cleared when a
  shipwright recovers the boat. Before, every boat had 0 and the first hit sank it.
- Deck locs can be removed (`BoatManager.removeDeckLoc`), for the rum crate and the toads on deck.
- Locs on an NPC ship's deck can be used from 12 tiles away (the rum boats; a click from further
  waits up to 10 ticks for the boats to close in), and its NPCs spoken
  to from your own boat or the shore within 16 tiles, "I can't reach that!" further away (the
  masters). Another player's boat stays out of reach. Main-world locs can be given a reach of their
  own from a deck (`api.setDeckReach`: the outcrops, 18 tiles).
- A hint arrow on a world entity (type 4) and a camera target on an NPC, a world entity, or a tile
  glided to over client cycles. The client draws and follows all of them.

## Behaviour (rsprox)

The units' header comments list the captured details: messages, ticks, sounds, graphics,
varbits and interface packets. In short:

- **Start** (rank chosen at T): T fade; T+1 timer varps, rank, crates, the master's form,
  "Test Your Sails" (the first time), "You prepare to begin the X..." and the timer message, the
  boat teleported and moored (move mode 4), the hint arrow, the track; T+2 the HUD. Every fade of
  a run (start, restart, exit, completion) keeps the minimap shown and hides the HP bar overlay.
  Busy (varbit 12393) is on while the rank window is open and from a run's fade out to its fade in
  (1030 t20-23 and t668-669;
  [abbde8cd](https://rsprox.com/recordings/abbde8cdc9d8490abb20892c39cdb62c/?from=3805&to=4176#t3805)
  t3805-3808 and t4175-4176). An exit follows the same rule.
  The timer starts on the tick the player sets the sails (1 to 188 ticks after the start in the
  recordings). Start-trial, Start-previous-rank and
  the scoreboards stop the boat on the click.
- **Completion** (last objective at F): HUD updates to F+2; F+2 HUD closed and fade; F+3 the
  count, PB and first rank (only within the limit, `<=`), the messages, the trial's XP whatever the
  time, the first rank's bonus XP and reward, the boat moored back at the start with its sails
  lowered (sound 10833 from full, 10835 from half, none when reversing) and sound 2655, "Test Your
  Sails" then the area's track; F+4 the boat stopped and the fade closed, with sound 10837 only if
  an untrimmed gust was waiting (3578 t471, 936 t1498; not in the other 41 recorded finishes). An
  exit closes the HUD and fades out on the answer, clears and fades in a tick later, and closes the
  fade the tick after that (3579 t234-236).
- **Tempor Tantrum**: rum shipments from the south boat to Ralph's, one at a time. 61 storm clouds
  grow, charge and strike twice ("A lightning strike reduces the speed of the boat!", 3-5 damage,
  none to sails of full storm resistance,
  sound 10700 on the strike) and walk 1-4 tiles 19 ticks after growing.
- **Jubbly Jive**: toads by rank (4/4/12/9); outcrop states 0 to 3; a jubbly moves one outcrop at
  a time, at least 11 ticks after its last hop and 2 after the toad lands, checked every 2 ticks; a
  lure at outcrop 7. The birds land and leave a tick after a hop.
- **Gwenith Glide**: each clan's pair of portals sends the boat to one place; that clan's return
  portal sends it back beside the other portal of the pair it left through (after another clan's
  pair, its own side), and imbues the crystal. The portals work out of a trial too. The last of
  three crystals goes to the start, and the completion counts from that portal's tick. The HUD's
  crystal string is in the fixed clan order. Every 20 ticks all 35 resonance crystals fire; a boat
  in a field gets its helm crystallised (59597, headbar 82), which hurts its holder every 4 ticks
  (up to 5) until three Break-crystals.
- **Intros**: on the first talk the course lines play over a camera tour of the course, with the
  demo's crates, outcrops or crystals and the HUD. The master's Start-trial form follows the tour.

- **Key chests** (rsprox 3461, 936): Open on a trial's chest with its key: human_openchest (delay 10) and sounds 2419 and 52 (delay 10), the key taken; a tick later sound
  51 (delay 45), the open chest (`locked_chest_*_open`), the outfit and the noted gems, varbit
  `sailing_bt_<key>_key_used` 1 and "You unlock the chest with the key you're carrying and find
  some treasure inside." between the hat and the top (objectbox_double); two ticks later the chest
  closes. Without the key: sound 2402 and "The chest is securely locked. It looks like it needs a
  key to open it." in a message box. The used key is saved with the trial's progress and its varbit
  sent at login, and the master no longer hands it back once used (its transcript: "If the player
  lost the stormy key before opening its chest:").

## Part 1 packet audit

All links below are revision 235 recordings on normal world 367. Ticks are local to each recording.

- [856](https://rsprox.net/download/856) t115-120 shows the rank window, Marlin choice, blank
  fade caption (174:4), hint reset before the boat arrow, generated clock 4986, then running
  clock 4987 and HUD flags OP1 and OP2 for both slots. At t606 the board sends the title,
  personal times, total, rank counts, server times and icon in that order.
- [907](https://rsprox.net/download/907) t7236-7405 and [936](https://rsprox.net/download/936)
  t547-689 switch helm clicks to walking during the tour and hide NPC, loc and ground item
  operations. Steering returns afterwards. The HUD mask also appears at 907 t7520. Keep
  handling OP3 because 936 t9502 sends it and opens the exit question.
- [3579](https://rsprox.net/download/3579) t216-223 shows restart. The exit at t232-236
  closes the HUD at t234, clears the generated clock at t235 and closes the fade at t236.
  At t390 the Swordfish PB and Stormy key accompany sounds 10833 and 2655. That player already had
  all three ranks and had used the key, so live gave it a second time. None of the recorded repeats of
  Marlin gives its reward again. The rule is not known; here a reward comes with a rank's first time.
  [907](https://rsprox.net/download/907) t8456 and t8890 show bonus XP and Jubbly rewards.
- [3567](https://rsprox.net/download/3567) t37-49 and t198 and [3568](https://rsprox.net/download/3568)
  t24-25 and t82 show requested logout with and without a running clock. Active trial variables
  clear in both cases. Reconnect and abrupt disconnect still need coverage.

Local safeguards in `server/tests/barracuda-trials.test.cjs` cover replaced mounts, Play,
moves and deaths during a start, and capped stacks. A window opened during a start, finish, exit,
portal, tour or chest does not stop it, and a question stays up under one. A start, exit or finish
shows its fade over the one boarding leaves mounted, but not over another display. A finish keeps its result through a death, a teleport or leaving the boat.
A full bag leaves the earned rank intact.
The master can hand over the missing reward later, and a line says so at the finish. The reward line and log require an actual
handoff. A full bag or a saturated coupon stack still allows supply credit, and a line says there was no room for the coupon.
These edge cases have no live verification.

## Ours (not captured)

- **A restart or exit question from before the last objective**, answered during the finish, changes nothing: the
  result, the rank and its reward stay.
- Key chests: a reopen's box (the first piece given, in an objectbox), and the full-inventory line
  "You don't have enough inventory space." (the Wiki says only that the key isn't used up then).
  "Room" means the whole loot fits: a carried stack that can't take its full amount counts as no
  room; the check runs again on the loot tick, and if the bag filled up nothing happens.
  The anim and sounds of a reopen are the first open's. Timing: the unlock plays on the
  interaction's tick and the loot a tick later, as the other key chests do; 3461 has them 2 and 3
  ticks after the last step. The key is taken with the loot, a tick after 3461 takes it, so a save
  or logout in between never holds one without the other. The ownership check counts worn,
  carried and banked pieces; a bank placeholder isn't owned.

- Level, Regicide and skiff refusals, and the boat-part requirements: Tempor needs storm resistance
  (sails) and an oak helm's rapid resistance, Jubbly a mahogany helm's and an inoculation station (Wiki), Gwenith the keel's
  crystal-flecked resistance. Ralph and Ros name the parts in their tips; the refusal texts are ours.
- A locked rank's message in the selection.
- Out of bounds: the captured warning, then the run ends after 17 ticks (10 seconds) outside.
- Rapids: deadly rapids' four stacks of speed, and the 15 powerful and deadly rapids take off a
  boat whose helm is too weak (only gentle and strong are captured). The rapids and pools are the
  whole sea's (`Rapids.Sailing.js`, [sailing.md](sailing.md)).
- Storm clouds: a hit within 3 tiles of the boat's centre (live's hits were 2-7 tiles off it, the
  hull), the slow's length (5 ticks; half a tile a tick, live's most).
- Portal reach (1 tile around the portal), the return exits never captured (the other portal of
  the pair, mirrored), the portal colours of the five clans never seen with effects on (Ithell's),
  the bursts after portals, motes and crystal clearing.
- A crystal mote can be taken again 6 ticks later. Its wind mote goes into a switched-on wind or
  gale catcher with room (`WindCatcher.Helm.js`).
- Resonance crystals: each shot's direction (random) and distance (6), and what's caught (the
  boat's centre within 3 tiles of the field's middle; live caught boats 0.5-4.5 tiles off).
- A crate's pickup range (4 tiles along the path; live's look measured from the hull, 1-5.5).
- Intros: the camera glides along a tile target instead of following the roaming camera NPC,
  because our NPC updates only reach 127 tiles and the tours go further. NPCs near a far stop
  (storm clouds, birds) aren't shown. Lines with a camera move hold Continue for three ticks. Closing the conversation ends the tour.
- The Gwenith Glide's full-screen-effects question is asked before every attempt while the effects
  are on and nobody has said not to ask again. Live also asks it in Gwyna's first talk, after "Oh!
  Sorry, sailor... nice to meet you."; the transcript engine can't put a menu in the middle of a
  transcript, so that one is left out.

## Not done (captured)

- The Gwenith Glide's out-of-bounds area isn't the rectangle used here: live warned at spots well
  inside it (near (2064, 3532), (2073, 3456), (2114, 3300), (2207, 3611)). Seven warnings aren't
  enough to draw its edge.
- The whirlpool surprise shown in an `objectbox_double` with the two glasses (the message plays as
  a plain box).
- Projectile ends on the boats' deck tiles (the rum, the toads): they go from and to the boats'
  centres.
- The intro hides NPC and ground item options. The packet sender lacks a matching loc option toggle.

## Wiki and capture differences

- Key chests: the Wiki's chest pages add coins to the first open (10,000, 20,000 and 35,000) and
  give 8 noted uncut emeralds (Anglers' Retreat) and 8 noted uncut rubies (Laguna Aurorae); rsprox
  3461 (rev 235) gave the outfit and 10 noted uncut sapphires with no coins. The Wiki's coins are
  given. The Wiki's later opens (no key, the missing pieces, "You open the chest and find some
  treasure inside." / "You open the chest, but find nothing of note inside.") aren't recorded.

- The Gwenith Glide's Marlin XP changed between builds (14,800 in 936, 16,050 later); the cache's
  value is used.
- The portal message changed from "sent someplace else" (936) to "sent somewhere else" (later);
  the later one is used.
- Ralph's tips: the capture says "at least an oak helm", the Wiki transcript (which plays) "at least
  an iron helm"; Ros's say "mahogany" live and "mithril" in the transcript. The requirements follow
  the captures. The transcripts are generated from the Wiki, so the text stays as the Wiki has it.
- Gwyna's transcript has only her first talk. Her later Talk-to plays the captured greeting and
  her menu, with the answers from the first talk.
