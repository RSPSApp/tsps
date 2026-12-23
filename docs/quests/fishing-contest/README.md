---
quest: Fishing Contest
key: fishing_contest
status: passed
tested:
tester: agent
model:
commit:
cache: osrs-241_2026-10-20
start: checkpoint
travel:
---

# Fishing Contest

Natural route linked across saved checkpoints to the Vestri trophy hand-in. Reward was not duplicated and the post-quest tunnel worked.

## Findings

The contest closes after three successful catches and automatically hands in the
available fish caught during that round. The result uses the existing Bonzo
dialogue; its automatic presentation and exact timing are not captured retail
evidence. After a loss, using Bonzo's existing Pay interaction reopens a round
without charging another fee, as a compatibility recovery policy. Bait and
Talk-to give estimated guidance to that option when the round is closed. A
manual regular-fish hand-in also closes the losing round. Inventory
items of the same id cannot be distinguished if fish are dropped or exchanged;
the hand-in is capped at the round's recorded catches.

## Against live

Six public rsprox.com recordings, all on normal worlds, revision 243, 28 November to 15 December 2026, each playing the whole quest from
Vestri: `4562c610668e49d4937365bd039b972d` (t460-1020), `3c2b27edff574d7d80fbd9f9d85d1f32` (t4592-5367),
`680ffe9f6eb74e66b30e63dae54e657b` (t2975-3462), `8fc558e67cb544009dd0cb5b1fbbb1ec` (t2506-3370),
`ec7fa7d835634213b7c09da477f02713` (t8812-9385) and `05c507c5bc7144168c29b7d8ffd5e6f5` (t12769-13355). Checked by
`server/tests/fishing-contest-capture.test.cjs`.

- The chat box names the dwarf spoken to: "Vestri" (4562c610 t460). "Austri" is recorded
  for the talk after the quest (rsprox.net 3250 t4671, revision 233) and **inferred** during it.
- "You've started a new quest: Fishing Contest" comes with the pass, after varp 11 and before his last line (4562c610 t532).
- The start asks for 10 Fishing without boosts (OSRS Wiki, Fishing Contest; not recorded).
- Varp 12 is the client's view of the contest. Varbit 2052 (paid) is on from the coin box (4562c610 t708) to the winner line
  (t932), 2051 (garlic in the pipe) from the garlic (t750) to the quest's end (t1003), and 2054 (the Stranger's form) from the
  garlic on, also on every later login. Quest Helper reads 2054 to stop asking for garlic. 2053 (passed) stays off in all six; Morris uses it for the whitefish, see below.
- Varp 11 is 2 from the willow box, 14 and 20 ticks after the fee (4562c610 t722, 8fc558e6 t2787), or goes from 1 to 3 on Bonzo's
  line about the pipes when the garlic went in first (3c2b27ed t5118 and three more). Ours, not recorded: Pay without the garlic
  runs on into the same walk and willow box as Talk-to, and a player who left before the box gets 2 at the next Talk-to, Pay or
  Bait. With the garlic in the pipe they never get 2: it stays 1 until a later Pay reaches the line about the pipes.
- Without a pass the gate gets Morris's own talk, not a chat line. "I need to catch a Hemenster Whitefish." is the third answer for
  a player Aggie has told about the fish, and lets them in: varbit 2053 is on with his reply and off on the next tick, when the
  gate opens by itself (rsprox.net 1694 t1458-1480, revision 226). It is still offered after Land of the Goblins (1441 t33549,
  revision 224); that it then also lets the player in is inferred, and the fish only bites during that quest here. His Talk-to
  without a pass is 1441 t33554-33557. The other two answers are from the OSRS Wiki, Transcript:Morris. Ours: once let in, he does
  not ask again until the next login; 2053 stays on for a player who walks off from his reply until that answer opens the gate or they log in.
- Bonzo's Pay after the win gives the Wiki's chat line (Transcript:Bonzo). The Wiki has it under "After Fishing Contest"; using it
  from the trophy on is ours.
- "I shoved some garlic up here." is the player speaking (OSRS Wiki, Transcript:Fishing Contest), not a chat line. Not recorded.
- Leaving by the gate after paying, before the win: Bonzo asks "So you're calling it quits here for now?" and Yes opens it (OSRS
  Wiki, Transcript:Fishing Contest; not recorded). What live does with the fee and the fish is unknown; ours keeps both.
- The 49 recorded lines have their recorded chat heads (`server/plugins/quests/data/fishing-contest-chatheads.json`): 43 from the
  six recordings, and six from rsprox.net: the whitefish answer and reply (1694 t1478-1479), Talk-to Morris (1441 t33554-33556) and
  the dwarves' talk after the quest (3250 t4671-4673, 3251 t1252-1254). **Inferred:** Austri has Vestri's on every other line.
  Another 138 lines of the quest's page and Morris's keep the default 589; no public recording found shows them.

## Runs

### date not recorded · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q041); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** checkpoint: stage 0->1, continued to 4, completed after later restarts.
- **Result:** varp 11 = 5; QP +1, Fishing +2,437.5 XP; trophy consumed.
- **Checked:** repeat (no duplicate), relog/save, post-quest tunnel descent.
- **Not checked:** Recovery, full-bag and overlay unchecked; Later plugin edits and uncovered recovery need rechecks.
- **PRs:** [#1122](https://github.com/RSPSApp/tsps/pull/1122).
