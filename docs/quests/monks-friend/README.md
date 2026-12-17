---
quest: Monk's Friend
key: monks_friend
status: passed
tested: 2026-12-05
tester: agent
model: claude-opus-5-5
commit: 2a2ac5ec8
cache: osrs-241_2026-10-20
start: fresh
travel: travel_to
---

# Monk's Friend

Fresh natural route to the party and completion with exact rewards once. A later fresh recheck on the revised source (2026-10-22) confirmed the full-bag handover, pickup, repeat and persistence without adding to the count.

## Findings

- **fixed** The 8 law runes were paid at Omad's item box; all four live captures add them at completion (varp 30 = 80).
- **fixed** Blanket, water and wood hand-overs sent game messages ("You help Cedric repair the cart." has no live source); live shows item boxes only.
- **fixed** The party played as a 2-tick dialogue cutscene; live is twelve overheads 3 ticks apart with dance 818, the player free to move, and party balloons in the monastery yard.
- **open** The dump's wood transcript ends with "Ok! I'll see you later!", which the captures do not show (generated data; fix belongs in the dumper).

- **fixed** Normal-rune payment came too late (after the party).
- **fixed** Named Monk dialogue variants were unreachable.

## Runs

### 2026-12-05 · agent · claude-opus-5-5

- **Source:** RSProx 105422, 105626, 105691, 106076 (four full live runs).
- **Start:** fresh account, `::tele` to Brother Omad only; `travel_to` for every leg after.
- **Result:** varp 30 0 → 10 → 20 → 30 → 40 → 50 → 60 → 70 → 80; QP +1, Woodcutting +2,000 XP, 8 law runes at completion.
- **Checked:** stone-circle ladder both ways (2561,9621 / 2561,3221 as captured), blanket pickup, all three item boxes, party cadence and dance, 16 balloons and a burst, relog keeps stage 80 and runes, repeat Omad talk gives the party line.
- **Not checked:** plank branch and full-bag drop in game (covered by tests only); how the party looks on screen.

### date not recorded · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q074); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** fresh.
- **Result:** varp 30 = 80; QP +1, Woodcutting +2,000 XP, 8 law runes.
- **Checked:** full-bag rune drop and pickup, relog after rune handover, repeat dialogue, logout/offline.
- **Not checked:** A Wiki-marked later dialogue and overlay unchecked; Plank-only branch, interrupted pending-box relog and post-window selector unchecked on the newer revision.
- **PRs:** [#1144](https://github.com/RSPSApp/tsps/pull/1144).
