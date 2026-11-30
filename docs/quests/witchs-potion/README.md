---
quest: Witch's Potion
key: witchs_potion
status: passed
tested: 2026-11-29
tester: agent
model: claude-sonnet-5-5
commit: 338157756
cache: osrs-241_2026-10-20
start: fresh
travel: travel_to
---

# Witch's Potion

Fresh stage-0 run to completion with the journal, dialogue and rat drops compared against RSProx
`20260815T221841-59bcb26` and `20261014T020026-df49f48`. Chat-head animations were checked by test,
not on screen.

## Findings

- **fixed** The journal showed its own short summary at every stage; it now sends the captured lines.
- **fixed** No second rat's tail dropped while one was carried; live drops one (`20261014T020026-df49f48` ticks 680-682).
- **fixed** Hetty's and the player's lines used the default chat head; the captured animations now play.
- **fixed** The cauldron's refusal line was built apart from the transcript, so it kept the default head.

## Runs

### 2026-11-29 · agent · claude-sonnet-5-5

- **Start:** fresh account, placed by Hetty with `::tele` (the only teleport). Declared supplies:
  3 raw beef (2 dropped unused) and 10 coins.
- **Route:** cauldron refusal; started through Hetty; talked with none of the ingredients; walked
  to the neighbouring house's range, cooked the beef and burnt the cooked meat; killed two
  rats (a second tail dropped while one was carried); talked with some ingredients; picked an onion
  north of Rimmington; bought an eye of newt from Betty in Port Sarim (3 coins); handed in; talked
  before drinking; drank and closed the statement; drank again and continued.
- **Result:** varp 67 went 0, 1, 2, 3, staying 2 after the closed statement; 1 quest point and
  325 Magic XP, once. Journal read at stage 1 (none, two and all held), stage 2 and complete.
  Repeat drink gave the refusal; post-quest dialogue played; a rat killed afterwards left no new
  tail; stage, XP, quest point and journal survived a relog. A second account played the witch and
  "No." branches and closed the start prompt; all left varp 67 at 0.
- **Not checked:** nothing on a rendered client (chat heads, scroll, journal look); a full
  inventory (the hand-in only removes items).

### 2026-11-03 · agent · DeepSeek V4.1 Flash

- **Source:** `ee56b90ad`; capture route from issue #600's F2P archive
  `20260815T221841-59bcb26.bin` (rev 240, 15 August 2026), as summarised in
  [f2p-coastal-parity.md](../../f2p-coastal-parity.md#witchs-potion).
- **Start:** fresh account, stage 0, placed in Rimmington with `::tele` before the first
  interaction. Ordinary supplies: eye of newt, onion and burnt meat supplied by `item`; the
  rat's tail was earned normally.
- **Route:** Hetty start menu (native Yes/No) → the ingredient line set varp 67=1 and the
  start message → killed a level-1 rat and picked up its quest-only tail (300) → returned with
  all four ingredients → hand-over statement, then `Ok, now drink from the cauldron.` removed
  the four items and set 67=2 → `Drink-from` the cauldron showed its statement, then 67=3.
- **Result:** 1 quest point and 325 Magic XP; repeat `Drink-from` gave the refusal line and no
  duplicate reward; relog kept 67=3 and the XP; post-quest Hetty dialogue worked.
- **Not checked:** Partial-ingredient dialogue conditions, a full inventory at hand-in, and
  the alternative witch dialogue branch were not replayed live. The rat drop was observed
  once; its "only while in progress / only without a tail" guards are source-reviewed.
