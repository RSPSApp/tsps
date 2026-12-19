---
quest: Doric's Quest
key: dorics_quest
status: passed
tested: 2026-12-07
tester: agent
model: claude-opus-5-5
commit: 2fa1943825
cache: osrs-242_2026-11-03
start: fresh
travel: walk_to
---

# Doric's Quest

Played start to finish on two fresh accounts and compared with live captures
rsprox captures 105413 (full run) and 105373 (exact-materials shortcut). Start,
journal, hand-in, rewards, scroll, post-quest dialogue, anvil access and relog all match.

## Findings

- **fixed** A full inventory refused the start; live starts the quest and drops the bronze
  pickaxe under the player (105413 tick 631).
- **fixed** Journal wording while started and after completion differed from live (105413
  ticks 926 and 969).
- **fixed** Smith on Doric's anvil mid-quest played the before-quest refusal; live opens
  "Have you got my materials yet, traveller?" (105413 tick 955).
- **fixed** Journal lines for items not yet collected lacked live's "- I need N more." count,
  and the full-pack pickaxe drop turned public after 100 ticks instead of staying owner-only for
  200 (review of #7481).
- **fixed** Completion scroll lacked "180 Coins" and wrote "anvils" in lower case (105413 tick 959).
- **fixed** Coin reward raised from 180 to 400: 921392 (rev 243, normal world 603, tick 2245) shows
  `tracking_coins_gained` +400, 400 coins in the inventory and the scroll line "400 Coins". 911386
  (rev 241, normal world 662, tick 5347) still paid 180, so the amount changed between those
  revisions. The Wiki's Doric's Quest page says 180 coins and lists no update for it; the recording
  wins (sources.md). The 2026-12-07 run below predates it.

## Runs

### 2026-12-07 · agent · claude-opus-5-5

- **Start:** fresh accounts placed outside Doric's house with `::tele` (the only teleport);
  Mining 1, empty inventory, varp 31 = 0.
- **Route:** run 1 filled the pack with 28 logs, talked to Doric (low-skill warning shown),
  accepted: varp 31 = 10 and the pickaxe landed on the floor. Smith on his anvil opened the
  in-progress chat; journal checked. Clay, copper and iron were supplied as declared setup
  (`::item`), then handed in through Talk-to. Run 2 carried the exact materials before the
  start and took the "funny you should require those exact things" shortcut.
- **Result:** varp 31 = 100, 1 quest point, 1,300 Mining XP (level 10), 180 coins; scroll
  "1 Quest Point / 1,300 Mining XP / 180 Coins / Use of Doric's Anvils". Repeat talk gives
  the post-quest chat; Smith opens the smithing interface; state survived logout/login.
- **Review fixes (commit 2fa1943825):** the missing-item journal count, the owner-only pickaxe
  drop and the scroll model position were checked with server tests, not replayed in game.
- **Not checked:** mining the ores in the Dwarven Mine (supplied instead); the "Where can I
  find those?" low-Mining branch; the whetstone, which no capture shows a reply for.

### 2026-11-02 — agent — DeepSeek V4.1 Flash

- **Skipped:** No rsprox database capture covers the quest. The Doric NPC search returns
  only post-quest sightings and unrelated content; there is no captured start, hand-in or
  journal. Not replayed.

### 2026-10-25 · community (thehardcorenoobs1234) · model not recorded

- **Source:** community report ([#1257](https://github.com/RSPSApp/tsps/issues/1257)); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Not checked:** Single account/run report; no full Quest Helper, recovery, multiplayer, dialogue, event or cutscene parity claim.
