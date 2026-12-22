---
quest: Tribal Totem
key: tribal_totem
status: passed
tested: 2026-11-30
tester: agent
model: claude-sonnet-5-5
commit: 7f81c1d63
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Tribal Totem

Played start to finish against a whole live run (RSProx 20261110T052324-57eba26, revision 242):
start, address label, delivery, both teleport destinations, both mansion doors, the combination
lock, the trap, the chest and the hand-in. Not checked on a rendered client.

## Findings

Newest first.

- **fixed** The totem on the completion scroll was sent without live's zoom. Seven rsprox.com recordings (normal worlds) send it at 400, placed at 78,128: `2276f7ac90cb4a36a739db56c2701ce4` t795, `b3ad9e0e3b004712aa75126a9c0300e8` t837, `5aa13e264b3e400e8ed3e20e2c9578d6` t910, `1b8a7d5f18914ed68a72fe7275a0ca5c` t6123, `b2614bb21a4d4a9c917e44aaf5e3671b` t16586, `76224f498a3f477ba7cd59ff7be580f8` t14440, `c5ebcfaaf93d46f9bb935590bfaf8742` t16652.
- **fixed** Opening the chest always waited a tick between the message and the lid. On live (rsprox.com, normal worlds) only a player who has just walked up waits: `1b8a7d5f18914ed68a72fe7275a0ca5c` t5988-5991, `b2614bb21a4d4a9c917e44aaf5e3671b` t16451-16454, `76224f498a3f477ba7cd59ff7be580f8` t14293-14296, `c5ebcfaaf93d46f9bb935590bfaf8742` t16505-16508, `5aa13e264b3e400e8ed3e20e2c9578d6` t793-796. One already there opens it at once: `2276f7ac90cb4a36a739db56c2701ce4` t681-684, `b3ad9e0e3b004712aa75126a9c0300e8` t721-724.
- **fixed** A death during the teleport cast moved the dying player into the mansion and released the death's movement hold. Found in review of [#7086](https://github.com/RSPSApp/tsps/pull/7086).
- **fixed** The front door opened from outside: the lock let anyone on the door's own tile (2635,3321) through, though the wall is its north edge.
- **fixed** The completion scroll showed a swordfish and played the default jingle; live shows the totem and plays jingle 154.
- **fixed** Cromperty's block teleport was instant, with no cast, and did nothing before delivery; live casts for four ticks and lands at (2638,3321). Before delivery it now goes to the depot (Wiki; the tile is inferred).
- **fixed** Both mansion doors now walk the player through and shut two ticks later, as live does.
- **fixed** Crate, label, stairs, hand-over and chest text are message boxes; the chest opens over two ticks with its animations and shuts itself after the totem is taken.
- **fixed** The delivery is agreed on the employee's reply rather than on the menu click; the quest-started message was missing; Kangai Mau offered the quest again to a player who had started it.
- **fixed** The start prompt, Cromperty's greeting and his essence mine option differed from live (dumper source). Captured chat-head animations added.
- **fixed** The Wiki says 21 Thieving is not needed to start (it is boostable and checked at the stairs trap only); Kangai Mau no longer refuses a player below 21.
- **open** Reading the guide book prints one line instead of opening the book. No capture reads it.
- **open** The journal text is not from live; no capture opens the journal.
- **fixed** The chest needed Tourist Trap's shared object-owner fix. [#1250](https://github.com/RSPSApp/tsps/pull/1250)
- **fixed** Combination lock fix merged after a bounded checkpoint. [#1237](https://github.com/RSPSApp/tsps/pull/1237)

## Runs

### 2026-11-30 · agent · claude-sonnet-5-5

- **Replay:** after merging main 648759f49, a second fresh account played the same route from a script, with every stage, position, reward and relog check passing.
- **Replay after review:** with the teleport's death fix (7f81c1d63), a third fresh account passed the same script. The death itself is covered by a test, not played.
- **Start:** fresh account, 21 Thieving and 5,000 coins as declared setup, placed in Brimhaven with `::tele`. One `::tele` to Cromperty after completion, to check the post-quest talk.
- **Route:** `travel_to` between Brimhaven, East Ardougne and the sewers (Captain Barnaby's ships); doors, stairs, lock and chest clicked by hand.
- **Result:** varp 200 went 0, 1, 2, 3, 4, 5; quest points +1, Thieving +1,775 XP (5,018 to 6,793), five swordfish.
- **Checked:** repeat talk before and after, wrong and right lock code, no code needed on a second visit, climbing before investigating (sewers), front door from both sides, empty chest, teleport before delivery, relog, post-quest Cromperty menu.
- **Not checked:** rendered client (graphics, animations, jingle), full inventory in game, losing the label or totem in game.

### 2026-10-25 · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q118); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** checkpoint: fresh stage-0 prefix, continued across two later server restarts.
- **Result:** varp 200 = 5; QP +1, Thieving +1,775 XP, five swordfish.
- **Checked:** repeat dialogue, relog, logout/offline.
- **Not checked:** Not a fresh single replay; Alternate/recovery and overlay unchecked.
- **PRs:** [#1183](https://github.com/RSPSApp/tsps/pull/1183), [#1237](https://github.com/RSPSApp/tsps/pull/1237).
