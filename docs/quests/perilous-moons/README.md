---
quest: Perilous Moons
key: perilous_moons
status: in-progress
tested: 2026-12-03
tester: agent
model: claude-sonnet-5-5
commit: 6bafb5dadf99
cache: osrs-242_2026-11-03
start: checkpoint
travel: travel_to
---

# Perilous Moons

The 2026-12-03 run played the quest naturally from the start to stage 10 (camps to build) and
matched RSProx capture 1693's story scenes on the way: the gate, Zuma leaving, the first walk
into Cam Torum, the murals and the trio's walk. The forge, the ritual and a Moon kill were then
checked from stages set by command. The camp phase, the Blood and Eclipse kills and the
finishing talks were not played in game this time (the unit tests in
`server/tests/remaining-moons-eye-parity.test.cjs` cover them).

## Findings

Newest first. Issue #5161 items 5-7 were fixed by #5199 and #6948.

- **fixed** Review of #7278: the journal showed no next step at stage 29 once all three Moons were
  down; Attala's murals walk was lost when the first talk closed before her line; the kill
  message now ends "..." as recs 226/01693 and 228/02278 do (it had the Wiki's full stop).

- **fixed** The quest's Zumas (13363, 13364, 13365, shown as 12860) played his own page, his
  post-quest talk, at every stage: the generated dialogue index lists him only as 13347. At the
  murals he said "A lot less stressful up here" instead of "Incredible...".
- **fixed** The scene line handlers acted when the conversation was built, not on their line:
  the messenger guard came and went before Attala's "No! We've more than enough humans".
- **fixed** No builders or messenger guard at the gate, and the guard's lines had no chathead.
  #5161 items 1-2.
- **fixed** No plank carrier or jeering dwarves on the first walk into Cam Torum. #5161 item 3.
- **fixed** Attala stayed at her mural instead of walking over to Zuma. #5161 item 4.
- **fixed** No forge scene at the blacksmith, no monolith or shake at the ritual, and a Moon kill
  opened a conversation; live (1693) has a voice message and Eyatlalli's overhead line.
- **open** The Neypotzli HUD (interface 869) from the glyph line on, and the glyph Eyatlalli
  draws when asked, are not done.
- **open** The jeers come from the Wiki-sourced street guards and citizens, so most are "I'm
  watching you, human."; the capture's jeering NPCs are not spawned.

## Runs

Newest first. A rerun adds an entry; it never rewrites an older one.

### 2026-12-03 · agent · claude-sonnet-5-5

- **Start:** fresh account with `::master` and Twilight's Promise completed by command, placed at
  the Cam Torum gate (1436, 3120, 0) with `::tele`. Baseline `pmoon_quest` (varbit 9819) 0.
- **Route:** Attala's start (the messenger guard walks up from 1435,3128 to 1435,3125 on his
  line and back after "Get back to your post!"), stage 2; the sulphur nagua at the outflow
  spring (travel_to over the Rocks shortcut), stage 4; Attala again: the fade, Zuma and Attala
  gone on the third tick, stage 5, then the builders' "after" and "again" talks; the Entrance:
  the fade, landing at 1439,9509,1 on the third tick, stage 6, the plank carrier walking north;
  jeers three ticks after new street zones (varbit 9827 to 1, then 2); Jessamine, stage 7; the
  Neypotzli Entrance: stage 8 on the second tick in the antechamber copy; Attala's murals talk
  (varbit 9823 to 1 on "Now where is that fool priest?") and her walk to 1446,9631; Zuma's
  murals talk (9823 to 2) and the trio's walk to 1439/1441,9638; the Neypotzli builders;
  Jessamine, stage 10.
- **Checkpoints:** stage 16 set by command with the enchanted talismans, `::tele` to the forge:
  the blacksmith's scene in the player's own copy (12882 at the forge and the anvil), back at
  1448,9582,1, stage 17. Stage 23 with the three ritual items: each placement takes its item;
  stage 28 after the glyph line. `::moon blue` with the Moons dev commands: the kill gave
  "Eyatlalli's voice echoes through the surrounding earth..." and the Blue Moon's line, with no
  conversation. The Eclipse meeting played and set stage 29.
- **Result:** in progress at stage 29. A relog at stage 8 kept the stage and put Attala beside
  Zuma.
- **Not checked:** the camp phase, Locate, the gathering, the Blood and Eclipse kills (their HP
  stops at a phase threshold under the dev commands), the finishing talks (stages 30, 31) and
  completion; chatheads (the agent MCP does not report them; the unit test checks 12872, 12873
  and 13054).
