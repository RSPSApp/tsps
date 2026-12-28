---
quest: King's Ransom
key: kings_ransom
status: passed-with-issues
tested: 2026-12-24
tester: agent
model: claude-opus-5-6
commit: 963c8bbd91
cache: osrs-243
start: fresh
travel: travel_to
---

# King's Ransom

Rebuilt from a whole-quest recording (revision 243, `local 1003265`, ticks 143 to 3990). What it lacks comes from the
OSRS Wiki: the [quest page](https://oldschool.runescape.wiki/w/King%27s_Ransom), its
[transcript](https://oldschool.runescape.wiki/w/Transcript:King%27s_Ransom) and the pages of its items. Anything with
neither source is marked **Ours** below and in the code. The training ground it unlocks is
[knight-waves.md](../../knight-waves.md).

## State

`kr_quest` (varbit 3888, varp 1049), with the tick of each change in the recording:

| Value | From | Value | From |
|---|---|---|---|
| 5 | Gossip's errand (t174) | 50 | Merlin's "What do we do now?" (t2100) |
| 10 | the guard heard out (t237) | 55, 60 | the knights lift Merlin out of the vent (t2182, t2185) |
| 15 | his talk after the third piece of evidence (t925) | 65 | the cell's lock picked (t2552) |
| 20 | Gossip's topics open (t946) | 70 | the eighth box (t3300) |
| 25 | Gossip on Anna heard out (t971) | 75 | Wizard Cromperty heard out (t3388) |
| 30 | Anna's offer taken (t1190) | 80 | King Arthur freed (t3663) |
| 35 | not guilty (t1796) | 85 | he has his disguise (t3710) |
| 40 | Anna's directions heard out (t1921) | 90 | complete (t3819) |
| 45 | knocked out by Morgan (t2019) | | |

The save keeps 85 for a finished quest and sends 90; the disguised King is stage 80 with a saved flag, sent as 85.
The evidence shown (3890-3892), the broken window (3889), the emptied pockets (3917-3922) and Cromperty's scroll (3893)
are saved too, and live clears them on completion (the window goes to 2). The trial's varbits are not saved.

## What the recording settled

- **Mansion.** Both front doors are locked for the whole quest. The window breaks with `kr_human_smashing_glass` and is
  climbed under a fade. The helmet is in the upstairs bookcase, the address form upstairs and the scrap of paper
  downstairs, an ordinary spawn that is back at once (rsprox.com, rev 243, normal world,
  98d1c65b50e24623ad49bce42a1a5eff@1552-1609). After Murder Mystery the study's dagger and pot stay for the guards (t381, t386).
- **Trial.** The courtroom is the player's own copy, argued from 1821,4271. Three witnesses are on each page of
  the menu. A good answer has the jury nod, a bad one has it shake its heads (`kr_court_good`,
  `kr_court_bad`); three good ones and the thread acquit her. The camera cuts, the gavel and the jingle are the recording's.
- **Capture.** Pulling the statue's arm opens the way down to the Sinclairs, and Morgan's staff ends it in the cell at
  1905,4278. While she hunts the player she sends them back from the statue, Camelot's gate and the keep's front door.
- **Escape.** Six knights empty their pockets. A guard's hair clip comes through the bars with Telekinetic Grab. The lock is
  interface 588: four tumblers of six heights (0-5). Each guess fills a row of its chart with a pick per tumbler: green for
  the right height, blue for a height that is another tumbler's, red for neither (t2509, t2543).
- **Keep.** Stairs, ladder, Mordred, and nine boxes (interface 390): 1, 4 and 7 are empty, 3 and 6 hold junk, 8 is the
  Grail, and 2, 5 and 9 throw the player to 2589,3231 for five damage and a quarter of one skill's current level (73 to 55,
  58 to 44, 59 to 45, 46 to 35).
- **King.** The fortress wall opens inwards only for full black armour (on
  permanent Deadman a black wizard hat and priest gown too, as on the Wiki's Deadman Mode page). The scene costs the scroll, the Grail and one piece of granite.

## Not in the recording

- From the Wiki: the wall's refusals, "Why would you want to go back to jail?" on the keep's ladder, a ring of stone
  in place of the granite, trimmed and elite black armour, Kay's pockets, and a scroll in the bank not being doubled.
- **Ours:** the gardener in court only answers for the thread; "The tumbler can't go any
  higher."; the messages for a second hair clip and a full pack; the lock's
  chart redrawn when it is opened again, and started over after ten guesses; the journal at values 0, 30, 45, 50, 80 and 85.
- **Open:** a guilty verdict. Neither source has one, so three bad answers change nothing but the jury.

## Findings

- **fixed** Camelot's gate (26081/26082 at 2757-2758,3482) passes the player through and closes behind them, from
  capture242/911979 (ticks 16536-16541, 17415-17419, 17539-17543): inviswall 38848 on both tiles, the open leaves on the
  tiles north, sound 69, and the closed leaves two ticks later. It alone opens before the walking step
  (`operateBeforeMovement`). Test: `server/tests/camelot-gate.test.cjs`.
- **fixed** The jail's ladder (25663) climbs to the keep's ground floor, not the empty plane above the jail. Test:
  `server/tests/loc-teleports.test.cjs`.
- **fixed** The cell door used to open for a carried lockpick, and its puzzle was skipped. The recording shows the lock,
  and the door fades to the keep at 1696,4263.
- **fixed** [#8835](https://github.com/RSPSApp/tsps/issues/8835): the study window, and the trial's staging, camera and testimony.
- **fixed** The first run below found: no picks in the lock's chart, the first witness of a trial unseen, no start message, the
  riddle open before it was asked for, the mansion's gate (26130) letting a hunted player in, the fortress guards without
  their news, Kay's thanks one stage late, and Louisa's and Donovan's questions split over several menus.
- **open** The gardener has no name and occupation to give in court; no source has his testimony.

## Runs

Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) (q064).

### 2026-12-24 · agent · claude-opus-5-6

- **Start:** fresh account by the mansion, its skills and five finished quests from setup; nothing set after Gossip.
- **Route:** mansion, Gossip and Anna, the trial (left once and started over), the statue, the cell, the vent, the lock, the keep,
  Cromperty, the fortress, Camelot.
- **Result:** every stage in order to 90. One quest point, 33,000 Defence and 5,000 Magic XP and the lamp, once; the same
  after a relog. Relogs at 10, 45, 65 and 75 and in the middle of the lock kept their place.
- **Afterwards:** the lock's chart, the first witness, the boxes, the mansion's gate and the knights' entrances were looked at again
  on the fixed code. The lock itself was solved in the run from its varbits, before the chart was there.
- **Not checked:** the ring of stone, trimmed and elite armour, dying to Mordred, junk with a full pack, the gate at 75 and 80.
