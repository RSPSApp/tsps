---
quest: Olaf's Quest
key: olafs_quest
status: passed
tested: 2026-10-23
tester: agent
model:
commit:
cache: osrs-241_2026-10-20
start: fresh
travel:
---

# Olaf's Quest

Fresh natural route to completion; rewards were not duplicated on repeat or relog.

## Findings

- **fixed** The steps from the windswept tree to the treasure chest did not follow live. They now use the ids, order and ticks of three rev 243 recordings: `5c233a3a07df4e2fa5e7d38ec2bddf4c`, `262fc23ac5d74db8bb3016c683aefb16` and `9834b296c050474f88565f5f718f2e42`. The code cites each by tick, and `server/tests/olafs-quest-capture.test.cjs` replays them.
- **fixed** The two-fall limit is removed. Players can fall at the rusty gate after both repairs. In [rev 242](https://rsprox.com/recordings/b2614bb21a4d4a9c917e44aaf5e3671b/?from=21923&to=21954#t21944) the player repairs the sections at t21925 and t21937, the fall counter rises at t21944 and the player slips from (2725,10168) to (2725,10170) at t21945. Logging out in the water sends the player to the coast.
- **fixed** The gate shows the selected key's own model. In the same recording the player picks up key 11041 at t21801 and sees [model 24147 at t22187](https://rsprox.com/recordings/b2614bb21a4d4a9c917e44aaf5e3671b/?from=22178&to=22188#t22187). The tests check all five keys against their cache models.
- **fixed** Skeletons can still drop keys after the gate opens and after completion. [Recording 1858](https://rsprox.net/download/1858) (Leagues V) starts at stage 80 and shows drops at t29737, t29744 and t29746. The player picks up a key at t29772 and gets none at t29797.
- **fixed** The three rope piles in the cavern had an ordinary rope lying on them as well, taken instead of the pile. [Recordings](https://rsprox.com/recordings/a2400302a3fb4b8f892795cd970ce45d) show only the pile (item 11046) there. Telekinetic Grab on a pile or a barrel is refused with the line on the Wiki's "Rope (Olaf's Quest)" page; the barrel using the same line is ours.
- **open** The 50% fall chance and logout rescue are ours. The Leagues recording does not establish the normal-world drop rate. Players can still cross broken sections without repairing them. No recording checked shows that attempt.
- **open** The cave exit tile, a wrong lock or wrong picture doing nothing, and the messages for missing tools were not recorded and are ours.
- **open** Ulfric stays until his owner logs out, also when the owner walks away or dies.
- **open** The changes were not run on official RuneLite.

## Runs

### 2026-12-22 · agent · web client, step by step

- **Source:** branch `fix/recorded-olafs-quest`, issue [#784](https://github.com/RSPSApp/tsps/issues/784).
- **Start:** a new account for each step, with stage, items, position and combat levels set by command. Not a start-to-finish run.
- **Checked:** digging into the cavern, the picture wall and the gate with mouse clicks on the levers and locks, a wrong lock, the fall and the coast, the chest scene, Ulfric killed in combat, the treasure and the completion scroll (varbit 3534 = 80, 3540 = 1).
- **Not checked:** walking through the wall once it is solved and the talking steps were only replayed in tests, not on the client.

### 2026-10-23 · agent · model not recorded

- **Source:** issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q085); moved here from its ledger on 2026-10-29. Proven against plugin hashes, not a commit, so a later plugin change is not flagged automatically.
- **Start:** fresh.
- **Result:** varbit 3534 = 80; QP 3->4, coins +20,000, four rubies, parchment.
- **Checked:** repeat dialogue, relog, logout/offline.
- **Not checked:** infhp used after the Ulfric encounter began; Full-bag, destroyed-barrel recovery, fall chance and overlay unchecked.
- **PRs:** [#1149](https://github.com/RSPSApp/tsps/pull/1149).
