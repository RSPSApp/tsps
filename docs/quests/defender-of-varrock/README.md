---
quest: Defender of Varrock
key: defender_of_varrock
status: passed-with-issues
tested: 2026-12-09
tester: agent
model: claude-fable-5-2
commit: 2e8fafc024
cache: osrs-241_2026-10-20
start: fresh
travel: travel_to
---

# Defender of Varrock

One account played the whole quest from Elias White's offer to completion with `travel_to`, against a
revision 243 RSProx recording of a full live run, and the run matched it. Some of the run was
test-only setup: prerequisites and levels were granted by command, zombies' hitpoints were set to 1,
and infinite hitpoints were on. Two `::tele`s were also needed after the start (see Runs).

## Findings

- **open** Roald, Prysin and Aeonisig, asked a second time, say short recorded lines (ticks 3921, 3946,
  3949) that aren't in `npc-dialogues.json`. They play their Wiki invasion talk instead until those
  lines are added through osrsreboxed-db.
- **open** Roald, Prysin, Aeonisig, Reldo and the queen walk around in the recording; their copy
  rows stand still (`wanderRadius: 0`).
- **fixed** (review 1) A cutscene's chat closed early left the player stuck in it: untargetable,
  the camera set, and the balcony unclickable. Scenes now block movement, hide the side tabs and
  minimap as live does, and wind back when their chat closes, so they can be played again. The
  dream returns to the forge with the barronite, and the finale to Dimintheis.
- **fixed** (review 1) An Arrav scene cut short left the quest stuck at 22. The gates now set 20 and
  26 as they take the mist (tick 1612), and gate 1 plays Arrav again below 24.
- **fixed** (review 1) A briefing cut short at 30 replayed only Rovin's first line, so 32 was out of
  reach. It now plays the whole briefing again from that line.
- **fixed** (review 1) A dream cut short lost the barronite. It's spent at 36 now, and a logout in
  the Dream Theatre comes back at the forge.
- **fixed** (review 1) Old saves at 26 that had watched the second balcony migrate to 28.
- **fixed** (review 1) The key was in the third clue. Both recordings have it in the fourth
  (3293,3463, tick 322), with only the plant message at the third (tick 302).
- **fixed** (review 1) An asked candidate replayed the shield conversation. Each is marked on their
  last line (ticks 3868-4136). Then Romeo, Horvik and Haig talk as usual (tick 4101), and the
  palace three as in the first open finding.
- **fixed** (review 1) Minor:
  - a login at 36 in the invaded palace now arrives (38);
  - Elias stops following once the player leaves the base before 18;
  - 12 is set with the unlock box (tick 402);
  - the census "Previous page" turns back (ticks 3776, 3784-3790).
- **fixed** (review 2, b59a5422f8; unit tests only, not run in game) Notes:
  - World clicks are refused while a scene plays (`player:world-input`). An object click, such as
    gate 1 again, used to close the scene's chat and wind it back.
  - A death in a scene is waited out. A respawned player outside the theatre or the finale area is
    released where they are, not moved to the forge or Dimintheis.
  - The gate's callback does nothing if a second toggle already started Arrav's scene.
  - `holdForScene` no longer swallows `setCutsceneInterface` errors.
- **fixed** (#7614) Player reports after the rebuild, each against the recording:
  - the trail clues play the inspect animation (5216) and answer 2 ticks later (ticks 258-260 and 276-278);
  - the armoured zombies at the base's entry ladder were the real map's spawns: the copy has the
    recording's 17 wanderers and the 18 in formation below the second balcony (tick 429);
  - Elias runs with the player;
  - the base is multi-combat;
  - the first balcony, Arrav's gate and the second balcony have their actors, walks and camera;
  - the mist gates open and shut (inviswall 38848 and open leaf 50147 for 2 ticks, ticks
    1613-1615 and 1938-1940) rather than moving the player across;
  - "You head upstairs with Elias." and "Elias departs." hold their box while the screen fades;
  - the dream shows Arrav, then Zemouregal alone, in the Dream Theatre copy with the player in it;
  - the list of elders can be read (interface 203, and 44 the first time);
  - Dimintheis's shield spotanim (2656) and sound (6847);
  - the finale's three cuts, the lightning, the single queen and the wall scene.
- **fixed** (#7614, found by the reworked tests) In the copies:
  - the exit ladder climbs out below 28 too (the base's zone hook used to open a new copy under
    the climb);
  - a copy's bottles are taken away with it and don't respawn afterwards;
  - closing a cutscene's chat is refused, like a world click;
  - a death in the dream or the finale leaves the player where they respawned;
  - a finale cut short comes back at Dimintheis (3279,3404), who plays it again;
  - a cancel of the player's tasks during a clue inspection doesn't leave Inspect dead;
  - Dimintheis's spotanim needed the NPC talked to passed into the dialogue (self-review);
  - after the quest the gates open without mist, as the Wiki says.
- **open** Captain Rovin finishes the quest from 50, so a finale left by logout can be skipped by
  walking to him. Main does the same.
- **fixed** (#7614, PR #7619) Elias refuses an occupied pet slot and retires safely if a pet
  takes it; awakened chaos golems clear the rubble sequence; invasion zombies and Arrav fight
  the palace guards, not each other. These extend the private-copy/captured-scene rewrite
  without replacing its scenes, gates, inspection animation, follower cadence or elders list.
  Automated checks cover follower-slot ownership, the golem reset and both rivalry sides;
  rendered golem playback and invasion combat still need a real-client acceptance pass.
- **open** Dimintheis at 50 with Family Pest completed: "I need your help with the zombie
  invasion." is a "same as above" jump with no target in `npc-dialogues.json`, and the dialogue
  runner's page-wide lookup of that question lands in Haig Halen's shield conversation (seen in
  game on 2026-12-09 with a save placed at 50 by command). So with Family Pest done, a finale cut
  short can't be played again and Rovin finishes the quest. Without Family Pest the option starts
  the finale. Needs the jump's target in the dump, or a narrower lookup in the shared runner.
- **open** Death's Office: after the player died during the run (before `infhp`), every topic of
  Death's tutorial was struck but leaving still said there were "more topics to cover", and the
  portal (39549) did nothing. The player was teleported out. This isn't quest code and wasn't
  investigated.
- **fixed** (#7614) Cutscenes ran on the real map. The base is now a private copy while the quest
  needs it (below 28), and the dream and the finale each play in their own copy, with the
  recording's actors, walks, cameras and fades (see Scenes below). The scrolls' list opens
  interface 203 on Read.
- **fixed** The invaded palace's Monk of Zamorak (dov_chaosmonk, 12618) never shouted. He now
  shouts one of his six "upon arrival" lines overhead every 12 ticks, as rsprox recording 1636
  (rev 226, ticks 3647-3707) shows.
- **fixed** The base exit ladder dropped the player on (3345,3514), which is blocked. The recording
  lands on (3342,3515), and so does the plugin now (checked in game).
- **fixed** Zombie hits closed the finale cutscene's dialogue. The player is untargetable during
  quest cutscenes and the dream now.
- **fixed** Item hand-outs (the base key 28803, Rovin's shield 28807, the document fragment 28808,
  passing the shield) were plain messages. They're item boxes now, as in the recording.
- **fixed** At stage 48 the candidates (Roald, Aeonisig, Prysin, Romeo, Horvik, Haig) stopped
  talking. The recording has them talking until the finale (ticks 4021, 4097, 4136).
- **fixed** The invasion trigger area covered the road from Horvik to the museum, which the
  recording walks without entering. It's now the palace road from (3213,3442) north, and the copy is
  left only by its south exit.
- **fixed** The tracking trail zone missed the recording's later clues (bushes at (3325,3470) and
  (3349,3495)), so clicking them said the player was leaving the trail.
- **fixed** A zombie hit during the base entry could leave Elias without his entry dialogue. He now
  replays it at stage 14.
- **fixed** Rebuilt against the recording: stage values 2-56 at the recording's points, the Elias
  multi-NPC (varbit 9658) and follower (12754, varp 447), the invaded palace copy at (+704,+1472) with
  its NPCs in `npc-spawns.json`, the journal pages, and cache map locs for the forge, scrolls and
  census. These replace the startup objects.
- **fixed** 2026-11-05: the Varrock Census (50116) opens interface 245 and walks `dov_censuspage`
  1-5 (RSProx 1636).

## Scenes

Facts the scene code relies on, all from the revision 243 recording unless marked:

- **Copies.** The base is entered at (3560,4552) and its copy is built from chunks (440,568)
  12 by 8; the dream from (256,664) 8 by 8 on level 1; the finale from (484,612) 13 by 13. The
  Wiki says "Looking over the second balcony ends the instance", so the copy ends behind that
  cutscene's closing fade and the player stands on the real map's same tile, (3562,4592). The
  recording rebuilds the base again there (tick 2019) and leaves by teleport at 2043 (recorded
  difference). Seen in game on 2026-12-10: 28, no area, (3562,4592), then the real map's ladder
  to (3342,3515).
- **Fades.** Script 948 on interface 174: out `0,255 -> 0,0` and in `0,0 -> 0,255` over 50
  cycles; the dream's tint is colour 5461 at 180 over 110 cycles, the finale's colour 40 at 180.
- **Statement boxes over a fade.** The box stays for 4 ticks: fade out, the move 3 ticks later,
  fade in on the 4th.
- **Gates.** Loc 50149/50150 (`GATE_290`/`GATE_291`), open leaf 50147, sound 2419 as the mist is
  taken and 71 as the gate opens.
- **Ours:** the wanderers' walk radius (4), no message when a formation zombie is attacked (the
  recording never tries), and decoy clues using the same inspect animation as correct ones.

## Runs

### 2026-12-09 · agent · claude-fable-5-2 (#7614)

- **Start:** fixture accounts with stages set by `::quest defender_of_varrock <n>` and placed with
  `::tele`; `::infhp` and `::master` on. Not a playthrough.
- **Result (agent MCP):**
  - Trapdoor at 14: the player is in the base copy at source (3560,4552) with Elias by the ladder;
    his follower appears after the entry talk and keeps up with a running player (18 tiles in 10
    ticks). Multi-combat varbit 4605 is 1.
  - First balcony: Zemouregal, Sharathteerk and Arrav are added 2 ticks into the fade, Zemouregal
    walks to (3570,4572) and Arrav to (3569,4570); 14 lines; 18 at the end, actors gone.
  - Gate 1 with three bottles of mist: the mist is taken, the gate opens for 2 ticks, the player
    walks through, and Arrav's scene plays (8 lines, 24).
  - A zombie kill leaves the red mist (50690); Collect fills a bottle; the zombie is back within
    45 ticks.
  - Gate 2, then the second balcony with the 18 in formation: 28 at the end. A formation zombie
    can't be attacked, a wanderer can.
  - The ladder leaves the copy to (3342,3515). A logout inside the copy comes back there too.
  - Dream at 34: Arrav's 10 lines, then Zemouregal alone; back at the forge, Ramarno's talk, 36.
  - Finale from Dimintheis at 48 with the shield: three cuts, the wall scene, Rovin's talk
    upstairs, "Elias departs." and completion at 56.
  - List of elders at 42: Read opens interface 203 and sets 44.
- **Result (clips from the vision client):** the first balcony (camera on the hall, Zemouregal and
  Sharathteerk, Arrav walking up, then Elias and the player on the balcony with no second Elias)
  and the dream (the dark theatre, the player facing Arrav, then Zemouregal in his place) look as
  in the recording's video.
  - The ladder at 16 leaves the copy to (3342,3515). `interface_close` during the first balcony
    is refused and the scene plays on to 18.
  - Clue at 4: the first plant answers 2 ticks after Inspect and gives 6; a click inside those
    ticks is ignored.
  - Elias at 28: "You head upstairs with Elias." stays for 4 ticks with continue pressed each
    tick, the player is at (3203,3495,2) on the third, and Rovin's talk follows.
  - Dimintheis's NPC reaches the shield action that plays spotanim 2656 (read from a temporary
    log line; the agent MCP doesn't report spotanims). After the quest, gate 1 opens without mist.
- **Not checked:** "Elias departs." and the gate's open leaf on screen (packets and unit tests only).

### 2026-12-08 · agent · claude-opus-5-5 (review 1 checks)

- **Start:** a fresh account (`dovtest2`), stages set with `::quest defender_of_varrock <n>` and
  placed with `::tele` at each check: a fixture, not a playthrough.
- **Result:**
  - Walking during the first balcony was refused. `interface_close` ended the scene: movement
    free, actors gone, stage 16. The balcony then played again to 18.
  - At 22 with the gate passed, gate 1 played Arrav again and finished at 24.
  - At 30, Rovin played the briefing from "About time, adventurer." to "Not quite...", giving 32.
  - `interface_close` in the dream returned the player to (2958,5809) with the barronite at 34. A
    logout in the theatre came back at the forge too. A full dream reached 36 and spent the
    barronite.
  - The trail at 4 with Elias following: the third clue gave only the plant message, and the
    fourth gave the key box and 8.
  - `interface_close` in the finale returned the player to (3279,3404) at 50.
  - Horvik at 46: after his conversation, a second talk opened his ordinary menu with no shield
    option.
- **Not checked:** a second full playthrough; the palace three's second talk in game (unit test
  only).

### 2026-12-07 · agent · claude-opus-5-5

- **Capture:** a revision 243 RSProx recording of a full run (not in the public database). The
  invasion entry is at tick 3240 ((3213,3442) → (3917,4914)) and the exit at 3977. Candidate talks
  are at ticks 4021-4136.
- **Start:** a fresh account placed at the Jolly Boar Inn with `::tele`. Prerequisite quests were
  completed with `::quest ... complete` and Smithing 55 and Hunter 52 set with `::setlevel`.
  Ramarno's Below Ice Mountain intro was played by hand, because completing that quest by command
  skips it and leaves varbit 12068 at 0.
- **Route:** Elias's offer, the six trail clues, the trapdoor and base, both balconies, the bottles
  and both mist gates, Arrav, the palace briefing and Ramarno. Item 28806 was spawned for the
  forge; the dream followed. Then the invaded palace, Rovin, Reldo, the scrolls, the census, every
  candidate, Dimintheis and the finale. All by `travel_to`; the MCP planner sometimes tries the
  Wilderness ditch, so some legs went through (3311,3472).
- **Test-only steps:** armoured zombies were set to 1 hitpoint before being attacked (they're
  aggressive and respawn quickly), and `::infhp` was on for the second half.
- **Two `::tele`s after the start:**
  - out of the old blocked exit landing, before the ladder fix;
  - out of Death's Office after a death at stage 50 (see Findings).
- **Result:**
  - Stages 4, 8, 10, 12, 14→16, 18 … 56 were set as in the recording.
  - Every candidate varbit (9669-9673, 9676) was 1 before Dimintheis.
  - The finale played through: Dimintheis, the monks, the queen, Zemouregal and Sharathteerk, then
    Rovin upstairs at (3203,3495,2), Elias's departure and the completion message.
  - Rewards: Smithing +15,000 (166,636 → 181,636) and Hunter +15,000 (123,660 → 138,660).
  - After a relog the stage was still 56 and the XP had kept.
  - After the quest, the base exit ladder lands on (3342,3515), which isn't blocked.
- **Not checked:**
  - Family Pest's Dimintheis branches.
  - A dialogue left halfway through a cutscene by logging out.
  - The other candidates as the rolled descendant (only one roll was played).

### 2026-11-05 · agent · DeepSeek V4.1 Flash

- **Capture:** [RSProx 1636](https://rsprox.net/download/1636), revision 226.1. Census click at tick
  3623, book at line 54959, five "Next page" clicks (245:9) at ticks 3627-3630.
- **Not checked:** a full playthrough (done in the run above).
