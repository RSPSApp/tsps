---
quest: The Ides of Milk
key: the_ides_of_milk
status: passed
tested: 2026-12-05
tester: agent
model: claude-opus-5-5
commit: 6bb4947e9
cache: osrs-242_2026-11-03
start: checkpoint
travel: walk_to
---

# The Ides of Milk

A fresh account completed the full 4153 route from Cassius through Brutus, the post-quest
amulet and lamp, repeat dialogue and a normal relog. The low-combat recommendation box was
missing before the start menu and Gillie's "he'll be happy" line differed from the capture;
both are fixed.

## Findings

- **fixed** (2026-12-05, from captures 105374/105346) After the quest the pen gate asked
  "Release the bull?" and said "The bull enters."; live says "Release Brutus?" and "Brutus
  enters.". Ringing the cowbell while his return is pending now says "...and hear something
  approaching.". Each bull plays and unlocks Boss Moosic. The exit gate's Leave asks "Are you
  sure you want to leave?" (Quick-escape does not). The lamp uses the captured two chat menus and
  Yes/No confirmation instead of the stat-advance interface.

- **fixed** The low-combat recommendation was a transcript message step, so it never blocked
  the start menu. It is now the start-menu warning every other recommended-combat quest uses.
- **fixed** Gillie says "I'm sure he'll **be** happy to share some information with you" in
  4153; the wiki transcript has "he'll he happy". Corrected in the dumper and regenerated.
- **fixed** Added the captured Cassius, Gillie, Seth and Duke chat-head animations from 4153,
  plus Professor Oddenstein's captured post-quest lines from 3209.

## Runs

### 2026-12-05 — agent — claude-opus-5-5

- **Start:** existing test account set to the completed stage with `::quest`, placed at the pen
  with `::tele`; this run checks the post-quest changes only, not the full route.
- **Checked:** the lamp's skill menus, confirmation and wish statement (1,000 Prayer XP);
  "Release Brutus?" and "Brutus enters. The cows scatter."; the Boss Moosic unlock; a ring with
  Brutus alive ("You ring the bell.") and with his return pending ("...and hear something
  approaching."); kill count and fight duration; Leave's "Are you sure you want to leave?" and
  the return outside the field.
- **Not checked:** the quest route itself (unchanged since the 2026-11-02 run).

### 2026-11-02 — agent — DeepSeek V4.1 Flash

- **Start:** fresh account, placed at Cassius with `::tele` (the only teleport).
- **Route:** Cassius start; Gillie and Seth; shelf book; book hand-in and first sample;
  Duke; Gillie and the second sample; the north-east Release gate and Brutus; Gillie's
  report; Cassius' confrontation. `travel_to` handled every leg, including the cow-field
  gate and the castle staircase.
- **Result:** `cowquest` 20106 reached 1, 2, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20, 21 and 22
  in the captured order; 1 Quest point; the first sample dealt one poison-coloured damage
  and the second none; Brutus spawned as 15626 with 58 Hitpoints in the private field;
  Gillie handed over the cowbell amulet (33103) and magic lamp (33117); repeat Gillie and
  Cassius dialogue matched; a normal logout/login kept the stage, Quest point and items.
- **Re-check:** a second level-3 account saw the recommendation box before the start menu and
  Gillie's corrected "he'll be happy" line.
- **Not checked:** alternate refusal/space branches, every special-attack roll, and the
  lamp's exact XP confirmation. The capture covers one route and one fight.
