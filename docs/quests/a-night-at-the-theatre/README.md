---
quest: A Night at the Theatre
key: a_night_at_the_theatre
status: passed-with-issues
tested: 2026-12-05
tester: agent
model: claude-opus-5-5
commit: 7130e35c7
cache: osrs-241_2026-10-20
start: fresh
travel: travel_to
---

# A Night at the Theatre

Capture/source audit of archive recordings **101** (revision 227, Leagues V) and **1695**
(revision 226.1). Both contain the quest's own start and completion messages, so each is a real
run rather than a completed login. A full native route was not replayed in this pass:
Theatre of Blood, the Hespori fight and the crypt were not played. One login/reward-flag fix
was made and unit-tested.

## Findings

- **fixed** The nest leg needed an optional extra Stranger conversation to reach stage 22.
  Both captures go from the head hand-in (native 20) straight to the spider cave, and the
  cave entry sets 22 (101 tick 24002, 1695 tick 9914). Entering the cave now sets it.
- **fixed** The crypt key went straight into the inventory; captured, it drops on the
  vyrewatch's tile (1695 tick 9718). The gate now says "You unlock the gate." with sounds
  2419 and 69 and holds native stage 12.
- **fixed** Ranis' head was a single game message. It now plays the captured sequence: the
  player's line, the held "You get to work..." box with the fade and saw sounds, the head
  five ticks later, the item box and the three follow-up lines. Coffin repeat and full-bag
  lines follow the transcript.
- **fixed** Skeleton, sticky note, acid, egg sac, stepping stone and hespori messages now
  match the captures: item boxes with their sounds, the note opens interface 291 with the
  captured text, and the native stages 24, 26, 28 and 46 are held.
- **fixed** The Stranger's hand-outs and hand-overs (eggs shown, head, acid, eggs, bark) are
  item boxes, not chat lines.
- **fixed** Lamps opened the XP reward window; captured, Rub opens a two-page chat menu and
  an award box (1695 ticks 11121-11142).
- **fixed** Skipping the Theatre with a completion now goes straight into the final memory,
  as captured (1695 ticks 10954-10961).
- **open** Native stage 14 (head removed) is not sent: the plugin's durable 14 already means
  "handed over" in existing saves.
- **open** The memory cutscenes are dialogue only (no fades or scenes). Post-quest Talk-to
  opens with the lobby greeting, not live's "My master is very impressed...".
- **open (other content)** travel_to routes through a Slepe house whose door is locked from
  inside, and has no route out of Ranis' crypt.
- **unverified** The lamp's under-50 refusal wording is not captured.
- Earlier findings (2026-11-03): the Theatre sibling varbits fix stands.

## Runs

### 2026-12-05 — capture parity and playthrough

- **Captures:** [RSProx 1695](https://rsprox.net/download/1695) ticks 9380-11150 and
  [RSProx 101](https://rsprox.net/download/101) ticks 22600-27545, compared step by step.
- **Setup:** fresh account, 99 combat (`::master`), A Taste of Hope and its chain marked
  complete, saw, Blisterwood flail, ghostspeak amulet, rune axe, sharks.
- **Route:** Stranger (10) → crypt, vyrewatch key on the floor, gate (12), coffin sequence →
  hand-in and memory (20) → spider cave entry (22) → skeleton (24), note (26) → Daer Krand
  (28) → acid on the egg sac (30) → Stranger memories (35) → Nature Spirit (40) → stepping
  stone, hespori fight (41/44, hitpoints lowered with `set_npc_hitpoints`), bark (46) →
  Stranger (56).
- **Not played:** the Theatre of Blood raid (needs a notice-board party). Stage 78 was set as
  a fixture; the final memory then completed the quest with 4 lamps. One lamp rubbed for
  Hitpoints through the menu. Relog kept stage 80 and 3 lamps.
- **Travel:** one `::tele` after the start, out of a locked Slepe house that travel_to
  routed into (see findings).
- **Tests:** `tests/qh728-q083.test.cjs` (17 pass); `tests/quest-plugins.test.cjs` fails
  the same 4 cases as main.

### 2026-11-03 — capture/source audit

- **Capture:** [RSProx 101](https://rsprox.net/download/101), revision 227, Leagues V,
  `rsprox-101.bin` size 9,262,945, SHA-256
  `4C6BA8BDEF146CFE63A2CDF645A1F31BED50B69F510EBC65803A2C599A40413D`.
  Start message line 555715 (tick 22616); completion message line 664696 (tick 27498);
  reward scroll lines 664717-664728. Relied on ticks 22616-27541.
- **Capture:** [RSProx 1695](https://rsprox.net/download/1695), revision 226.1,
  `rsprox-1695.bin` size 2,503,774, SHA-256
  `12A97E68C11480256C828A63B780A04CCDD676066D11F901046D8DD1192DFA80`.
  Start message line 165310 (tick 9616); completion line 191726 (tick 11112). Relied on ticks
  9385-11142.
- **Wire:** varbit 12276 `tobquest` in varp 3055 bits 8-14; cache DB row 104 completes at
  **86**. Captured stage sequence (both runs): `2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, ...,
  84, 86`, i.e. the native even grid. 1695 holds 12972 from login; 101 sets it at 27338.
- **Rewards:** 2 Quest Points and 4 Antique Lamps (scroll `2 Quest Points`, `4 Antique
  Lamps`). Capture 101 used three lamps (`lamps` bits 6-7 = 3) and set the bonus-lamp bit;
  1695 shows the same lamp and bonus-lamp state.
- **Not checked:** a full native playthrough (crypt, Vyrewatch key, Ranis' head, spider cave,
  Daer Krand, Hespori, Theatre of Blood), lamp rub/reclaim on a live account, relog after the
  fix, full-bag behaviour, post-quest Stranger dialogue and crystal shop, visual/cutscene and
  jingle parity, Quest Helper overlay.
