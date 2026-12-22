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

- **open** The player can move and click during the party. An earlier run took that for live's behaviour, but live keeps the player busy (varbit 12393) and ignores clicks: a balloon at [29dea326 t1011](https://rsprox.com/recordings/29dea3267cbf4eecba1aada91edf2acd/?from=978&to=1034#t1011), Talk-to Omad at [35a6a565 t880](https://rsprox.com/recordings/35a6a5651a824063a17fb1a434cc158e/?from=868&to=908#t880).
- **fixed** The 8 law runes were paid at Omad's item box; all four live captures add them at completion (varp 30 = 80).
- **fixed** Blanket, water and wood hand-overs sent game messages ("You help Cedric repair the cart." has no live source); live shows item boxes only.
- **fixed** The party played as a 2-tick dialogue cutscene; live is up to twelve overheads 3 ticks apart with dance 818 and party balloons in the monastery yard.
- **fixed** (2026-12-22) The player could walk (also with the keyboard), click and open the journal during the party. Live keeps the player busy (varbit 12393) until the completion scroll closes. Clicks it ignores: a balloon ([29dea326](https://rsprox.com/recordings/29dea3267cbf4eecba1aada91edf2acd/?from=978&to=1034#t1011) t1011, popped after another click at t1024), the quest list's Read journal (29dea326 t989) and Talk-to Omad ([35a6a565](https://rsprox.com/recordings/35a6a5651a824063a17fb1a434cc158e/?from=868&to=908#t880) t880, 884, 889, 894, 899, 904; [64d3e30e](https://rsprox.com/recordings/64d3e30e43ad471484756cf1939fcdfe/?from=700&to=745#t730) t730, 736, 740). A side tab still answers (29dea326 t988). Walks by click or keyboard, item clicks and spells on a target are held too; nobody tries one in the six recordings, so that is inferred, as is letting go of a player who teleports, dies, leaves or is moved.
- **correct** The dump's wood transcript ends with "Ok! I'll see you later!". An earlier run found no capture showing it; five of the six recordings below do, e.g. [35a6a565 t808](https://rsprox.com/recordings/35a6a5651a824063a17fb1a434cc158e/?from=795&to=815#t808). In the sixth, 29dea326, the player closes the chat a line earlier.
- **fixed** (2026-12-22) Stages and hand-overs came early: at the menu choice, the item box or the start of a talk. They now come at the line where live has them (table below), so leaving before that line changes nothing.
- **fixed** (2026-12-22) The party always took 36 ticks and any monk nearby spoke. Live leaves lines out (next section).

- **fixed** Normal-rune payment came too late (after the party).
- **fixed** Named Monk dialogue variants were unreachable.
- **fixed** (2026-12-22) The cave's ladder moved the player at once with no animation, and the circle's ladder played 827. Live plays 828 for both and moves the player a tick later.
- **fixed** (2026-12-22) The circle's ladder appeared two tiles too early and a tick too soon, went as soon as the player left, and announced itself again on the way back up.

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

## The stone circle

27 crossings in 25 public recordings on normal worlds: 23 from rsprox.com (revisions 241-243; six play the quest, in seventeen a player only walks past) and rsprox.net 1694 and 1698 (revision 226, both walking past). In all of them the ladder (16680) and "A ladder mysteriously appears." come one tick after the player first ends a tick within two tiles of 2561,3222.

| Edge | Still outside | Brings it up |
|---|---|---|
| East | 2564,3222: [9d2729d2](https://rsprox.com/recordings/9d2729d2b4e6440a9ecc7e8781d5c267/?from=1828&to=1840#t1836) stands there t1830-1834 | 2563,3222: [5cef1b92](https://rsprox.com/recordings/5cef1b92efc746609b15d4991b8d0d8d/?from=403&to=415#t407) t406, line t407 |
| South | 2563,3219: [35a6a565](https://rsprox.com/recordings/35a6a5651a824063a17fb1a434cc158e/?from=525&to=535#t529) t527 | 2563,3220: the same, t528, line t529 |
| North | 2559,3225: [c526cb23](https://rsprox.com/recordings/c526cb2390354bd5854b3d1e4a3718ce/?from=5033&to=5040#t5037) t5035 | 2560,3224: rsprox.net 1698 t1092, line t1093 |

- How far the area reaches west is not recorded: that it is even on all sides is inferred.
- It appears even if the player has run out again by then (9d2729d2 t1835-1836).
- It stays after the player has gone. All six quest runs come back up to it 42 to 55 ticks after it appeared; it is sent again with the scene, with no second line. Three land on tick 55 exactly: [0dba39ab](https://rsprox.com/recordings/0dba39ab814c4739a04638b69b08c918/?from=3338&to=3346#t3340) t3340, [2eb3dce4](https://rsprox.com/recordings/2eb3dce4281d41f5bdb5b7a54ad9d273/?from=1896&to=1904#t1898) t1898 and [2ffabf3c](https://rsprox.com/recordings/2ffabf3c62dd482587cd002761c781e9/?from=27686&to=27694#t27688) t27688.
- How long it stands: in rsprox.net 1694 it appears at t6210. The player comes back within sight of it at t6353 (+143), is sent it again without a line, and gets no removal before leaving at t6380 (+170). At t6558 (+348) they are within sight of its tile again and are not sent it. No public recording we found shows the removal itself.
- **Ours:** it goes 200 ticks after it appeared, or when the last player leaves the circle if that is later. 200 is our choice and not live's number; 1694 only places the removal after 169 ticks and by 348. That the ladder at +143 is still the first one, not one another player brought up, is inferred.
- **Inferred:** a player who walks in while it stands gets no line.
- **Ours:** when two players step in on the same tick, the first gets the line; if they have logged out a tick later, the other does. None of these recordings shows two at once.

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

## How long the party takes

From "Party!" to varp 30 = 80 in the six recordings:

| Recording | Ticks | Length | Left out |
|---|---|---|---|
| [29dea326](https://rsprox.com/recordings/29dea3267cbf4eecba1aada91edf2acd/?from=978&to=1034#t984) | 984-1020 | 36 | nothing |
| [35a6a565](https://rsprox.com/recordings/35a6a5651a824063a17fb1a434cc158e/?from=868&to=908#t870) | 870-906 | 36 | nothing |
| [2ffabf3c](https://rsprox.com/recordings/2ffabf3c62dd482587cd002761c781e9/?from=28015&to=28060#t28019) | 28019-28055 | 36 | nothing |
| [0dba39ab](https://rsprox.com/recordings/0dba39ab814c4739a04638b69b08c918/?from=3699&to=3735#t3702) | 3702-3732 | 30 | "Yeah!", "GO!"; "Dance!" and "You go!" are silent |
| [2eb3dce4](https://rsprox.com/recordings/2eb3dce4281d41f5bdb5b7a54ad9d273/?from=2234&to=2270#t2237) | 2237-2267 | 30 | "Yeah!", "GO!" |
| [64d3e30e](https://rsprox.com/recordings/64d3e30e43ad471484756cf1939fcdfe/?from=718&to=745#t721) | 721-742 | 21 | "Yeah!", "Let's boogie!", "GO!", "Get down!", "Oh my!"; "Dance!" and "You go!" are silent |

The rule below is inferred, from where everyone stands. Replayed on the recorded tiles and our map, it gives every line, speaker, tick and length in all six:

- A monk's line, and each of Omad's after "Party!", is said only if the player sees the speaker: a clear line of sight from the player, and at most 7 tiles for a monk (8 fits too; one in plain sight at 9 is silent, 2eb3dce4 t2249). In 64d3e30e a pillar stands between the player and Omad.
- A line left out takes no time, except "Dance!" and "You go!", whose three ticks always pass.
- The monk who says "Yeah!" stands still, facing the player, until "You go!" (29dea326, 35a6a565; in 2ffabf3c after one more step). One first seen at "Dance!" walks on (2eb3dce4). Omad stands still from "Woop!" to "Oh my!".

Ours: with several monks in sight the nearest speaks, and Omad is held to the same 7 tiles; no recording shows either case.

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

## Chat heads

The heads of Omad, Cedric and the player (2026-12-22) come from six public rsprox.com recordings of the whole quest, normal worlds. They agree on every line they show; `server/tests/monks-friend-chat-heads.test.cjs` lists all 55.

| Recording | Revision | "Ok! I'll see you later!", head 567 |
|---|---|---|
| [29dea326](https://rsprox.com/recordings/29dea3267cbf4eecba1aada91edf2acd/?from=930&to=945#t940) | 241 | not shown: the player opens the journal at t940, which closes the chat |
| [0dba39ab](https://rsprox.com/recordings/0dba39ab814c4739a04638b69b08c918/?from=3614&to=3632#t3629) | 241 | t3629 |
| [2eb3dce4](https://rsprox.com/recordings/2eb3dce4281d41f5bdb5b7a54ad9d273/?from=2160&to=2180#t2174) | 241 | t2174 |
| [2ffabf3c](https://rsprox.com/recordings/2ffabf3c62dd482587cd002761c781e9/?from=27948&to=27967#t27960) | 242 | t27960 |
| [35a6a565](https://rsprox.com/recordings/35a6a5651a824063a17fb1a434cc158e/?from=795&to=815#t808) | 243 | t808 |
| [64d3e30e](https://rsprox.com/recordings/64d3e30e43ad471484756cf1939fcdfe/?from=650&to=668#t661) | 243 | t661 |
