---
quest: X Marks the Spot
key: x_marks_the_spot
status: passed
tested: 2026-11-29
tester: agent
model: claude-sonnet-5-5
commit: 338157756 (working tree)
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# X Marks the Spot

Compared line by line with three full playthroughs captured with RSProx (revisions 240 and 241) and replayed live on a
fresh account to completion. Journal, dialogue, item boxes, orb readings, vars and rewards match; the points below are
what differed.

## Findings

- **fixed** The journal was paraphrased. It now sends the captured rows, with the shorter intro for a player who had
  already visited Kourend and the journal open from "Yes.", before the scroll.
- **fixed** Retaking a scroll that was never handed over ("Ready to help with this treasure hunt?") replayed the
  "Can I help?" menu; it now hands the scroll over. Closing the chat after "Yes." now reaches this talk too.
- **fixed** Dialogue differed from the captures: the visited start had no Yes/No prompt; the unvisited closing menu and
  the mid-quest "Let's talk about my quest." menu were missing; the first-clue help and casket lines were worded
  differently; "You show the ... to Veos." had no item box. Text comes from osrsreboxed-db.
- **fixed** A player who had not started the quest got the quest's start at Port Sarim instead of the sailing talk.
- **fixed** The casket could not be used on Veos.
- **fixed** Veos wore the amulet from completion; live keeps him plain until he next sails the player.
- **fixed** (review of [#7047](https://github.com/RSPSApp/tsps/pull/7047)) A visited player got the amulet at the first
  relog after completing, and a save already under way from before this showed the longer, unvisited journal intro.
- **fixed** Quest digs played no synth 1470, the orb played no temperature synth, chat heads had no captured
  animations, the third dig refused 3108,3262, the third item box and the reward order differed.
- **open** After the quest, a player who has not visited Kourend should hear "Can you take me to Great Kourend?" and an
  arrival line from Veos. This server plays the Wiki's docks menu instead, which still sails.
- **fixed** Login re-sent varbit 8063 and cleared the sibling reward bit 8065; a completed
  account logged in with the coin reward unset. Login now restores 8065 with 8066 and 8258.
  Regression: `X Marks login restores the captured coin, lamp and clue-box reward flags`.
- **verified** The earlier report that Veos could not take the player to Kourend after
  completion did not reproduce: post-quest Veos offers `Can you take me somewhere?` and took
  the player to Port Piscarilius, setting `zeah_playerhasvisited` (4897) to 1.
  [#1257](https://github.com/RSPSApp/tsps/issues/1257)

## Runs

### 2026-11-30 · agent · claude-sonnet-5-5 (relog and sail only)

- **Source:** the review fixes on top of `42d2c9fb6`.
- **Setup:** fresh account made "visited" by a relog on Kourend; stages set with `::quest`, casket spawned.
- **Result:** at stage 3 a relog sent 12152=1 and the shorter journal intro. After handing the casket to Veos (`cluequest`
  8), two relogs left him plain (`veos_amulet` 0, 12148=4); the Port Piscarilius sail set `veos_amulet` 1, 12148=2 and
  12146=1, kept through a relog.
- **Not checked:** the rest of the quest was not replayed; a completion saved before the amulet was kept is covered by
  `veos-piscarilius-visibility`, not played.

### 2026-11-29 · agent · claude-sonnet-5-5

- **Source:** working tree on `338157756`; dialogue imported from osrsreboxed-db. Captures: RSProx
  20260815T221841-59bcb26 (rev 240), 20261016T092607-df49f48 and 20261022T184907-d0ad0dc (rev 241).
- **Start:** fresh account, placed in The Sheared Ram with `::tele` before the first interaction; one spade as supplies.
- **Route:** "Who are you?" → "Can I help?" → "Yes.", chat closed before the scroll → journal → retake → first-clue
  help → `travel_to` each dig (3230,3209; 3203,3212; 3108,3262; 3078,3259), map and cipher read, orb felt twice →
  casket Open refusal → `travel_to` Port Sarim, casket used on Veos → completion scroll closed → lamp → relog → boat to
  Port Piscarilius.
- **Result:** `cluequest` 0→8; quest points 0→1; antique lamp, beginner scroll box and 200 coins; flags 8065=1, 8258=1,
  8066=1 after the lamp (300 Attack XP). Orb read cold 95 and hot 47 as captured. 12151 went 2→0 at the casket; 12148
  stayed 3 through completion and relog, then became 2 with `veos_amulet` 1 and 12146=1 after the sail.
- **Other accounts:** unvisited and visited players heard Port Sarim's own talk before starting; a visited player got
  the Yes/No prompt, `cluequest_veos_already_met` and the short journal; "I'm still working on it." in Lumbridge; a
  spade dig off the spot said "Nothing interesting happens."
- **Not checked:** visuals and sounds in a client; losing and replacing a clue or the casket live; full-inventory
  branches live (covered by tests); orb bands and the two journal rows no capture shows (see
  [f2p-coastal-parity.md](../../f2p-coastal-parity.md#x-marks-the-spot)).

### 2026-11-03 · agent · DeepSeek V4.1 Flash

- **Source:** working tree on `ee56b90ad`; the only quest change in the run is the login
  reward-flag restore above. Capture route: issue #600 F2P archive
  `20260815T221841-59bcb26.bin` (rev 240, 15 August 2026), as summarised in
  [f2p-coastal-parity.md](../../f2p-coastal-parity.md#x-marks-the-spot).
- **Start:** fresh account, stage 0, placed in The Sheared Ram with `::tele` before the first
  interaction. Ordinary supplies: one spade (`item 952 1`).
- **Route:** Veos start menu (native Yes/No) → `cluequest` 1 on accepting, 2 on the scroll
  line → read scroll 203, dig 3230,3210 → scroll 23068 → read map 267, dig 3203,3212 → orb
  23069, `Feel` at that tile returned cold 95 with 8064=95 → dig 3108,3264 → scroll 23070 →
  dig 3077,3260 → casket 23071 and its whisper → `travel_to` Port Sarim, hand the casket to
  Veos (8063=7) → completion (8063=8).
- **Result:** Quest points 1→2; 200 coins, antique lamp 23072 and beginner scroll box 24361;
  flags 8065=1, 8066=0, 8258=1; Lumbridge visibility 12151=0 and Port Sarim 12148=1;
  Veos id changed 8484→10723. Relog preserved stage 8, the three reward items and
  8065/8258 (after the fix). Post-quest Veos travel worked.
- **Not checked:** Live close of the completion scroll (the MCP `close_interface` does not
  reproduce the client's scroll-close event; the existing scroll-close regression covers the
  follow-up dialogue). Orb bands other than cold 95 and full-bag clue-box pending were not
  re-run live. Free-to-play-world travel refusal, lamp XP and alternate hint branches were
  not checked.
