---
quest: Defender of Varrock
key: defender_of_varrock
status: passed-with-issues
tested: 2026-12-08
tester: agent
model: claude-opus-5-5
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

- **fixed, automated checks only** [#7614](https://github.com/RSPSApp/tsps/issues/7614): Elias refuses an occupied follower slot without hiding his waiting spawn, runs with the player and returns to walking; inspecting trail clues plays cache sequence 5216. The base is multicombat and hides its combat zombies per player until the first balcony is finished (existing cutscene views remain visible). Gates use the captured open-leaf swap, a real crossing and two-tick restore; the first mist admission waits for the crossing before starting Arrav's existing dialogue. Dialogue resumes are refused through the full fade-out/fade-in transition. Chaos golems reset the rubble's awakening sequence on changing form. The invaded guards and combat Arrav fight the invasion zombies through NPC rivalries. Reading the list opens interface 203 with the captured elder names.
- **deferred by request** [#7614](https://github.com/RSPSApp/tsps/issues/7614): cutscene choreography, actor population, camera placement/control, dream staging, Dimintheis's shield activation and the finale remain unchanged. This includes the missing zombie formation during the third view. No new real-client visual acceptance was performed.
- **evidence** The attached `DefenderOfVarrock.bin` (revision 243) was transcribed locally. Inspect: sequence 5216; Elias: two-step run updates; gates: closed 50149/50150, opened 50147, inviswall 38848, sound 71 and a two-tick restore; golem: type 10690 to 10689 with sequence -1; elders: interface 203 component 2. The supplied capture has no occupied-pet refusal; its new plain refusal message is a fallback, not a claimed retail transcript quote.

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
- **open** Death's Office: after the player died during the run (before `infhp`), every topic of
  Death's tutorial was struck but leaving still said there were "more topics to cover", and the
  portal (39549) did nothing. The player was teleported out. This isn't quest code and wasn't
  investigated.
- **open** Cutscenes run on the real map with owner-only actors at the recording's tiles, not in
  instances. The monk of Zamorak's arrival chatter isn't shown.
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

## Runs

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
