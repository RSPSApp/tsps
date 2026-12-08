---
quest: Defender of Varrock
key: defender_of_varrock
status: passed-with-issues
tested: 2026-12-07
tester: agent
model: claude-opus-5-5
commit: 79c0190f76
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

- **open** Death's Office: after the player died during the run (before `infhp`), every topic of
  Death's tutorial was struck but leaving still said there were "more topics to cover", and the
  portal (39549) did nothing. The player was teleported out. This isn't quest code and wasn't
  investigated.
- **open** Cutscenes run on the real map with owner-only actors at the recording's tiles, not in
  instances. The monk of Zamorak's arrival chatter and the scrolls' interface 203 page aren't shown.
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
