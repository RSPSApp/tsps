---
quest: Children of the Sun
key: children_of_the_sun
status: passed
tested: 2026-12-09
tester: agent
model: claude-opus-5-5
commit: 4a014cef42
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Children of the Sun

A fresh account finished the Wiki route from Alina through the tail, the eavesdrop, the
four marked bandits, the arrest and the palace-roof interrogation. Scenes now fade out and
in as live does (RSProx 1637), stage 14 is set at the arrest, the guard varbits follow
live, the scene tracks unlock where they play, and Alina and Noah leave once the tail is
done. Rewards, a repeat talk and a relog held, as did a logout in the fade after the cell.

## Findings

- **fixed** Completion left varbit 9652 (`vmq2_first_travel`) at 0. Live completion sets it
  to 1 (Quest Helper capture, 2025-08-05). Login and bootstrap now send 1 when a finished
  save is still at 0, and leave 2 or above alone.
- **fixed** After completion, Alina (12644) and Noah (12646) still played the quest-start
  dialogue. They now leave the square at stage 8, once the tail is done.
- **open** The tail fails only by distance: spotted at 1 tile or closer, too far past 14.
  There is no line of sight or look-back. Recording 1637 has no failed tail, so the
  rules are unchanged.
- **fixed** The delegation, the bag guard and the eavesdrop were camera moves plus chat,
  with scene directions as game messages. They are now fades with the captured actors and
  shots, the eavesdrop starts without a door click, and speakers the Wiki names by
  description get live's "Bandit"/"Guard" name and chathead.
- **fixed** Stage 14 was set on the fourth mark and the guard varbits only used 0 and 2.
  Live keeps 12 through the marks and sets 14 at the arrest; the varbits are 3 at 10,
  1 at 12, 2 when marked, and 0/3 after the arrest.
- **open** The escort to the palace roof is a fade and a move to (3203, 3474, 2), as live
  shows it; the stairs are not walked.
- **fixed** Leaving the cell flashed through (10172, 3399, 2). It now moves straight to
  (3203, 3474, 2), and a logout in that fade wakes there.
- **fixed** "Children of the Sun", "Plots and Plans" and "The Burning Sun" unlocked together
  at completion. They now unlock and play at the delegation, the tail and the cell.
- **open** Itzla's word is spelled "Kuaini" as the Wiki has it; recording 1637 shows "Kuani".

## Runs

### 2026-12-09 · agent · claude-opus-5-5

- **Start:** fresh account. Quest points (varp 101) 0, varbit 9632 = 0, varp 4075 = 0,
  guard varbits 9633–9644 = 0, 9645 = 0, 9646 = 0, 9652 = 0. Empty inventory and
  equipment, all skills 1. Placed at (3222, 3428) with `::tele` (the only teleport).
- **Route:** Talk-to Alina: 9646 → 1, Yes → stage 2, "When will this delegation arrive?".
  The delegation scene faded out and in with the transcript held, then the bag guard
  walked out to Tobyn and past Alina, and the tail began behind a fade at stage 6. Two
  tails failed by standing still ("You failed to stay close enough to the guard."), and
  Alina restarted the tail each time. The third stayed 2–6 tiles behind for 86 steps to
  the door, and stage 8 began the eavesdrop at once. No door click was needed, and the
  speakers showed as "Bandit". Stage 10 set all ten guard varbits to 3, and seven plain
  guards stood in the square. Alina and Noah were gone. `travel_to` Tobyn walked 46 tiles
  with no blocked leg. His briefing reached stage 12 with every post at 1 (Mark). Marking
  real guard 12680 at (3224, 3427) set its varbit to 2 and Unmark put it back to 1. Marking the
  four bandit posts gave `2222111111` at stage 12. Tobyn's hand-in faded to the arrest:
  stage 14 with `0000333333`. The escort faded to the roof at stage 16 and went straight
  on to "Ah, nilsal, sergeant.". The interrogation reached 18 in the cell and 20 leaving it.
  A logout in the leaving fade and a login woke at (3203, 3474, 2). Talking to Tobyn
  resumed at "I think we got what we needed there.". The exit faded at 22, and the
  closing talk finished at 24.
- **Result:** "Congratulations, you've completed a quest: Children of the Sun". The reward
  scroll listed "1 Quest Point" and "Access to Varlamore". Quest points 0 → 1, 9645 = 2,
  9646 = 1, 9652 = 1. No XP or items. A repeat talk on the roof gave Tobyn's closing
  line and no second reward. After a relog, stage 24 and 1 quest point held, and the
  roof actors were gone. `travel_to` from the roof to the square walked 70 tiles through
  the door with no blocked leg. Tobyn gave his post-quest talk and Alina and Noah were
  absent. A second fresh account replayed the delegation without pressing continue on
  held boxes, and every Wiki line from "There they are" to "Now where might you be
  going with that...?" showed.
- **Not checked:** being spotted by standing on the guard, starting with Noah, the other
  Alina options, the members gate, the first Quetzal trip, and logging out mid-tail,
  mid-marking or mid-cell (the parity tests cover those).

### 2026-10-30 · agent · grok-4.7

- **Start:** fresh account Tester. Quest points (varp 101) 0, stage varbit 9632 = 0, varp
  4075 = 0, guard varbits 9633–9644 = 0, 9645 = 0, 9646 = 0, 9650 = 0, 9652 = 0. Empty
  inventory and equipment. Every skill already 99 (13,034,431 XP). Placed at 3223, 3424
  with `::tele` (the only teleport). No items. The user watched in their own client. The
  route was played on upstream/main `f708f22315dd`; the 9652 login check is on `aae31c4bcf84`.
- **Route:** Talk-to Alina (12644). Varbit 9646 → 1. Yes, then "When will this delegation
  arrive?". Stage 6 and the bag guard (12661) spawned. Two follows lost the guard after a
  pause and returned to stage 2 with "You failed to stay close enough to the guard.";
  talking to Alina restarted the tail. The third follow stayed a few tiles behind and
  reached stage 8 at the door. Open on door 50048 at (3259, 3400) played the eavesdrop and
  reached stage 10. `travel_to` Sergeant Tobyn (12648) at (3211, 3437) walked 46 tiles with
  no blocked leg and no note. His briefing reached stage 12. Mark on the four bandit posts
  (3208, 3422), (3221, 3430), (3246, 3429) and (3237, 3427) set varbits 9633–9636 to 2 and
  left the real-guard varbits at 0. Stage 14. `travel_to` back to Tobyn walked 32 tiles,
  again clear. The report teleported to the roof (3203, 3473, 2) at stage 16. Talking to
  Tobyn ran the interrogation: 16 → 18 on the roof, 18 → 20 through (10172, 3399, 2),
  20 → 22 as Itzla left, 22 → 24 complete.
- **Result:** "Congratulations, you've completed a quest: Children of the Sun". Quest points
  0 → 1. No XP change and no items. Varbit 9632 = 24, 9645 = 2, 9646 = 1, 9650 = 0.
  Varbit 9652 was still 0 on that completion. `travel_to` from the roof back to Alina
  walked 75 tiles (two doors, a ladder and a staircase) with no blocked leg and no note.
  A repeat talk replayed the start and offered Yes/No; No left stage 24. The user logged
  out and back in: stage 24, the four marks, 9645 = 2, 9646 = 1 and 1 quest point all
  held, and 9652 was still 0. After the fix, logging in again left stage 24, 9645 = 2,
  quest points 1, and set 9652 to 1 (varp 4076 = 512). Skills, inventory and equipment
  were unchanged.
- **Not checked:** marking or unmarking a real guard in-game (the parity test covers a
  wrong guard), being spotted by standing on the guard, choosing Yes on the post-quest
  start prompt, starting with Noah, the "What can you tell me about Varlamore?" and
  "How come you know so much?" options, the members gate, the first Quetzal trip
  (9652 from 1 through 2, 3 and 4, and varbit 9650), climbing the palace stairs instead
  of the escort teleport, and logging out mid-tail, mid-marking or mid-cell. The three
  music tracks were already unlocked by completion, so their earlier cue points were not
  replayed.
