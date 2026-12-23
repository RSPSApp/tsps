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
- **correct** The dump's wood transcript ends with "Ok! I'll see you later!". An earlier run found no capture showing it; five of the six recordings below do, e.g. [35a6a565 t808](https://rsprox.com/recordings/35a6a5651a824063a17fb1a434cc158e/?from=795&to=815#t808). In the sixth, 29dea326, the player closes the chat a line earlier.
- **fixed** (2026-12-22) Stages and hand-overs came early: at the menu choice, the item box or the start of a talk. They now come at the line where live has them (table below), so leaving before that line changes nothing.

- **fixed** Normal-rune payment came too late (after the party).
- **fixed** Named Monk dialogue variants were unreachable.
- **fixed** (2026-12-22) The cave's ladder moved the player at once with no animation, and the circle's ladder played 827. Live plays 828 for both and moves the player a tick later.

## Ladder timing

Ticks from the player's last step (or, standing beside it, from the click) in public rsprox.com recordings on normal worlds. Down lands on 2561,9621 and up on 2561,3221.

| Recording | Down (16680): animation, move | Up (17385): animation, move |
|---|---|---|
| [29dea326](https://rsprox.com/recordings/29dea3267cbf4eecba1aada91edf2acd/?from=575&to=625#t579) (rev 241) | t579: +2, +3 | t618: +2, +3 |
| [0dba39ab](https://rsprox.com/recordings/0dba39ab814c4739a04638b69b08c918/?from=3280&to=3345#t3289) (rev 241) | t3289: +2, +3 | t3337: +2, +3 |
| [2eb3dce4](https://rsprox.com/recordings/2eb3dce4281d41f5bdb5b7a54ad9d273/?from=1840&to=1900#t1849) (rev 241) | standing, t1849: +1, +2 | t1895: +2, +3 |
| [2ffabf3c](https://rsprox.com/recordings/2ffabf3c62dd482587cd002761c781e9/?from=27630&to=27690#t27637) (rev 242) | standing, t27637: 0, +1 | t27685: +2, +3 |
| [35a6a565](https://rsprox.com/recordings/35a6a5651a824063a17fb1a434cc158e/?from=525&to=580#t531) (rev 243) | standing, t531: +1, +2 | t572: +2, +3 |
| [64d3e30e](https://rsprox.com/recordings/64d3e30e43ad471484756cf1939fcdfe/?from=360&to=415#t367) (rev 243) | standing, t367: +1, +2 | t411: +2, +3 |

A click is logged when the client sends it, so a standing climb starts on the first tick that reads it.

## When the stage changes

The tick of each change of varp 30 in six public rsprox.com recordings, normal worlds. An item leaves on the same tick as its change.

| varp 30 | As | [29dea326](https://rsprox.com/recordings/29dea3267cbf4eecba1aada91edf2acd/) | [0dba39ab](https://rsprox.com/recordings/0dba39ab814c4739a04638b69b08c918/) | [2eb3dce4](https://rsprox.com/recordings/2eb3dce4281d41f5bdb5b7a54ad9d273/) | [2ffabf3c](https://rsprox.com/recordings/2ffabf3c62dd482587cd002761c781e9/) | [35a6a565](https://rsprox.com/recordings/35a6a5651a824063a17fb1a434cc158e/) | [64d3e30e](https://rsprox.com/recordings/64d3e30e43ad471484756cf1939fcdfe/) |
|---|---|---|---|---|---|---|---|
| 10 | "They hide in a secret cave..." shows | 542 | 3242 | 1801 | 27587 | 480 | 330 |
| 20 | "*yawn*..I'm off to bed!..." is continued; blanket | 742 | 3411 | 1967 | 27755 | 632 | 479 |
| 30 | "Ok, I'll go and find him." is continued | 771 | 3488 | 2035 | 27826 | 690 | 539 |
| 40 | "Pleashhh, find me a jug of water..." shows | 895 | 3541 | 2088 | 27881 | 733 | 583 |
| 50 | the water's box is continued; jug, "Gulp... gulp!" overhead, sound 2401 and "Aah! That's better!" | 915 | 3573 | 2122 | 27914 | 762 | 614 |
| 60 | "Excellent, I just need some wood..." shows | 926 | 3592 | 2139 | 27929 | 778 | 631 |
| 70 | "Well done! Now I'll fix this cart..." shows; logs | 937 | 3621 | 2168 | 27955 | 804 | 657 |

No public recording found hands over a plank; it follows the logs.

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
