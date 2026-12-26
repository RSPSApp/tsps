---
quest: Current Affairs
key: current_affairs
status: passed-with-issues
tested: 2026-12-08
tester: agent
model: claude-opus-5-5
commit: 4581a2e9f4
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Current Affairs

A full in-game playthrough from stage 0 to completion now follows capture
[RSProx 3467](https://rsprox.net/download/3467): stages and quest flags at the captured lines,
the hand-out item boxes, the audit with a wrong answer re-asked, the duck run and the rewards.
The raft was put beside the duck's release spot with the `::chart go` dev command (see the run).

## Findings

- **fixed** Merlin's Crystal turned every Arhein message box into a plain statement, because
  Arhein is on its Wiki page too ("You show Arhein the mayor." and "Arhein places a small chain in
  the bowl." lost their mayor item boxes). It now leaves an item box another quest set alone, and
  still boxes other quests' lines for its NPCs (King's Ransom's knights).
- **fixed** After the quest Arhein replayed the stage-5 menu ("Where can I find the Council
  Office?"). He now plays his own Wiki page without its pre-quest "What's with the duck?", and its
  "I'm sorry, but I've lost the mayor." option hands out a new mayor; a banked mayor doesn't
  count as lost.
- **open** Two places follow a source other than the Wiki, waiting on a maintainer: the filled-form
  hand-in follows 3467 (no "looks over the form" box, one "Yes, I have it here."), and the
  post-quest Arhein menu leaves out "What's with the duck?" though no recording shows that talk.
- **fixed** Quest flags moved at the wrong time or not at all: 18283 (Arhein met) at "The name's
  Arhein.", 18284 at "Wait... What?", 18285 when the form is taken, stage 15 at "Then I wish you
  a very good day.", 18286 at Harry's price, 18288 at "Very good. In that case, let us begin.",
  18289 with form 7r4-5h, as 3467 sends them. Mid-quest logins catch the stage up.
- **fixed** The first talk to Arhein skipped his introduction ("Hello there!" ... "The name's
  Arhein."); the form answers (18290-18297) only appeared at the end; a filled form showed a
  "looks over" box and a second "Yes, I have it here." that 3467 does not have.
- **fixed** Catherine's audit was a plugin quiz: it now plays the transcript lines, sends each
  correctness bit (18298-18305) as answered, and asks only the wrong questions again.
- **fixed** Hand-outs were plain statements; they are 3467's item boxes (form, kit, mayor, form
  7r4-5h, signed form, duck), and the charcoal refusal is an item box with the form.
- **fixed** The catch landed at once with no animation; it now plays anim 827 and sound 2603 with
  1 Fishing XP, on the tick the click is answered beside the tank and two ticks after the last
  step of a walk to it (3467 t4623-4625). Consult plays anim 13081.
- **fixed** The duck's messages say "the current duck" during the quest, as 3467 does.
- **fixed** The passing audit cleared `current-affairs:form-answers` and sent q1-q8 (18290-18297)
  as unanswered. Capture 3467 keeps the completed answers (`4957` = **16751989**, q bits
  `40309`) after completion, and Quest Helper requires q1-q8 > 0. The answers are now kept and
  re-sent on login.
- **fixed** Login never restored the eight audit-correctness bits (18298-18305); the capture
  leaves all eight at **1** after the passing audit. They are now sent from stage 30 onward.
- **fixed** `current_affairs_form_dialogue` (18284) and `current_affairs_harry_chat` (18286) were
  never mirrored. Login now sends 18284 from the form-given stage and 18286 from the signed-form
  hand-in stage, matching the capture.
- **fixed** A talk's next line could still be continued after the player died, teleported or was
  moved, or once another chatbox, a prompt or the bank had taken its place. The talk now ends there
  (ours: no recording shows it).
- **fixed** An item in the bank, on the ground, in a grave or at Death's Office counted as lost and
  was handed out again, as did a duck at sea or in boat tools and a mayor in the Menagerie.
  A full pack now blocks the hand-out. Two Feed or fish-food clicks in a tick spend one food.
- **fixed** Arhein and Harry keep their shop options during the quest. Harry also offers the
  pet-fish and fishfood choices when the player carries a suitable bowl. Destroying the mayor
  or bowl shows its result on the confirming tick unless another action interrupts it. These cases have no public recording.
- **fixed** The chat heads of 139 lines, the cabinet's sound (2582), and the completion scroll's
  item, line order, wording and jingle (154) follow the recordings below.
- Covered by `server/tests/remaining-sailing-errands-parity.test.cjs` and
  `server/tests/current-affairs-*.test.cjs`.

## Recordings compared

| Recording | Revision, date, world | What it shows |
| --- | --- | --- |
| [a1f3b1ae](https://rsprox.com/recordings/a1f3b1aef1b04ca39ea2dc302b13ceec/?from=551&to=2106) | 243, 2026-12-11, 334 | the whole quest, start t551 to scroll t2106 |
| [ec55f06b](https://rsprox.com/recordings/ec55f06b5f5d4ddb9faddfd49dfc5ff0/?from=3591&to=4409) | 243, 2026-12-12, 334 | start t3591 to the duck's hand-over t4409 |
| [6434f838](https://rsprox.com/recordings/6434f838da9b4050825547ce6a44e95c/?from=1200&to=1581) | 243, 2026-12-12, 334 | the duck's run and the completion t1527 |
| [3467](https://rsprox.net/download/3467) | 235.1, 2025-11-19, 367 | overview t3959, then the quest from t3976 to the scroll t5245 |

- Stage 5 and the start message now arrive on "Thanks for the warning. I'll head over and see
  what I can do." (a1f3b1ae t551, ec55f06b t3591, 3467 t4029). Choosing "Yes." leaves stage 0.
- The journal follows 3467 at t4034, t4089, t4429, t4827, t4882 and t5127, including both
  stage-40 pages. Active text at 20, 25, 30 and 45 is inferred. At 20 the journal directs the
  player to Harry until the mayor is caught.
- The tiny net precedes the bowl (a1f3b1ae t1003, ec55f06b t4037, 3467 t4606). Replacements
  use that order by inference. Fish-in without a suitable bowl after the catch sends spam
  (3467 t4630). A window or another action during the walk's wait cancels the catch (inferred).
- Completion already sends song 147. Scripts 5931 and 4871 and the varp 456 change to -50
  and back are absent (a1f3b1ae t2106, 6434f838 t1527). Only disease clearing sends 456 as 0.
- The stages and flags match the recordings (a1f3b1ae: 18283 t513, stage 5 t551,
  10 t637, 15 t798, 20 t934, 25 t1101, 30 t1241, 35 t1289, 40 t1365, 45 t2106).
- The council office's door opens the tick after the player reaches it with sound 62 (a1f3b1ae
  t585-587) and is the shared door code's; the duck's release, call and collection (t1820-1972)
  are sea charting's. Neither was changed. The quest has no fight.
- **No public recording found:** Arhein's sale, deliveries, lift and leave options, the start turned
  down, the requirements refusal, "Not yet.", an unfilled form, a wrong audit answer, a lost kit,
  form, duck or mayor, too few coins, a full pack, Catherine without a chained mayor, the talks
  after the quest, and destroying the items.

## Runs

### 2026-12-08 · agent · claude-opus-5-5

- **Start:** fresh quest (stage 0), Pandemonium complete, 1,000 coins; placed beside Arhein with
  `::tele` (the only teleport).
- **Route:** `travel_to` between Arhein, the Council Office and Harry's shop. Arhein's
  introduction and "What's with the duck?" started the quest (stage 5, 18283). Catherine handed
  over form cr-4p (18284, stage 10, item box); the cabinet gave charcoal; the eight answers were
  sent one by one (varp 4957 q bits 40309, as captured). The form was taken (18285) and stage 15
  came at her closing line. Arhein: stage 20 at "A wise choice"; Harry: 18286 at his price, 18287
  and the kit box on purchase. The aquarium catch landed a tick later with 1 Fishing XP. Arhein
  chained the mayor (both mayor boxes, stage 25 at "I'll head over there right away."). The audit
  was answered with one wrong answer: only that question came back, then stage 30, all eight
  correctness bits and 18289 with form 7r4-5h. The mayor signed it; Catherine stamped it (stage
  35). Arhein handed over the duck (stage 40).
- **Sailing:** boarded a raft at Catherby's gangplank. The agent tools have no helm, only the
  `::heading`/`::sailmode` dev commands, and the raft jammed on the coast near (2801, 3375), so
  `::chart go current_duck_catherby_bay` put the boat by the release spot. Track-current released
  the duck with the quest wording, the raft followed the route south and the duck stopped at
  (2802, 3322). The first duck's two-minute stopped lifetime ran out before the raft got there;
  Arhein's "About that duck..." handed a new one over and the second run was collected ("The
  duck recognises your boat...", the Catherby current charted, 125 Sailing XP). Docked and
  disembarked at Catherby through the buoy and the gangplank.
- **Result:** "I've charted the currents!" gave the statement box, stage 45, the completion
  message and scroll, 1,400 Sailing XP and 25 oak plank sawmill coupons; the duck and the mayor
  stayed. A relog kept stage 45. Afterwards Arhein offers only sale, deliveries and leave; with
  the mayor gone, "I'm sorry, but I've lost the mayor." gave mayor 28.
- **Tests:** `remaining-sailing-errands-parity` 35/35, `sea-charting` 51/51,
  `merlins-crystal-capture` 53/53.
- **Not checked:** the login varbit burst in game (the agent login reports no client varps; the
  unit test checks it), item box model ids on screen, the release spot reached by sailing alone.

### 2026-11-03 — capture/source audit

- **Capture:** [RSProx 3467](https://rsprox.net/download/3467), revision 235.1, world 367,
  `rsprox-3467.bin` size 7,565,186, SHA-256
  `340E12B0101BA58F2E0B6FC48ECABA637A70551295834202771D50ACDD736FC3`.
  Start `RunClientScript` at tick 4014, line 147336; stage first set at tick 4029, line 147629.
  Completion message at tick 5245, line 172315. Relied on lines ~147330-172320.
- **Wire:** varbit 18282 `current_affairs` in varp 4956 bits 0-6; answers/correctness in varp
  4957. Captured stages: `5, 10, 15, 20, 25, 30, 35, 40, 45`.
- **Auxiliary bits at completion (capture):** form dialogue `1`, form given `1`, kit purchased
  `1`, audit start `1`, form 2 given `1`; q1-q8 `1,1,3,1,1,3,1,2`; correctness c1-c8 all `1`.
  A completion fixture relogged with varp 4957 = **16711680** (all eight correctness bits) and
  18284/18285/18288/18289 set; q1-q8 stayed 0 because the command path did not run the form and
  audit. With the captured answers `40309`, the same login path now reproduces the recorded
  `16751989`.
- **Rewards observed by the fixture:** 1 quest point, 1,400 Sailing XP, 1,000 Fishing XP and 25
  oak sawmill coupons, no duplicate on repeat completion. The duck/current charting route was not
  replayed.
- **Not checked:** a full native playthrough, the form questions, the audit, Catherby current
  charting, duck loss/reclaim, visuals and audio/jingle parity.
- **Quest Helper:** bridge unavailable; pinned source
  `06da90f982518a093f2fe1c9cfac5547fa7053d3` requires `CURRENT_AFFAIRS_FORM_Q1..Q8 > 0`, which is
  why retaining the answers matters.
