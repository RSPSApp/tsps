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
- **fixed** The walkway is slipped from as live has it: a roll on each of its twelve tiles, for whoever steps there, with Agility x 0.86 + 32.47 + 2.4 for each earlier fall as the chance in 100 to stay on (Mod Ash, on the Wiki's "Olaf's Quest"). A fifty-fifty roll as the barrel was used or the gate clicked stood in for it. Five recorded falls, from tiles 2720, 2721 (twice), 2722 and 2725, each come the tick after the step: [e8d95320](https://rsprox.com/recordings/e8d95320d9fb458fa9a45d11a81be8ae/?from=8430&to=8446#t8435) t8435 and t8668, `262fc23a` t11354 and t11580, `b2614bb2` t21944. A runner is slowed on any of the tiles, the player swims until they are washed up, the weapon and shield end up in the pack, and what was clicked is out of reach. A player who dies in the water stays there until respawn. Their grave, supply piles and lost items go to the west shore (2720, 10167, 0). This is our choice (no public recording).
- **fixed** The gate locks again behind the player. Opening it sends no varbit in any of the five recordings, and the Wiki's "Brine Rat Cavern" has it need a key each time from the west, also after the quest, and none from the east.
- **fixed** A teleport, death or forced move interrupts a talk, box, puzzle, dig, repair, fire or chest action. Another chatbox, menu, prompt or window ends a talk or puzzle and stays open. A creation menu opens once. A covered lever stops before the disks turn, and a covered lock leaves the key and player in place. These rules are ours (no public recording).
- **fixed** The start message, the damp planks a line later, the spacing of ten lines, the two ticks between the last step and what the player does, and the sounds of skeleton 4491 and Ulfric follow the recordings.
- **fixed** A skeleton leaves one key, the quest's. The drop export also has item 275 for them, another quest item called Key, which the quest takes out of their drops. The export itself is osrsreboxed-db's to correct.
- **fixed** After the quest the windswept tree says "Olaf Hradson has all the logs he needs for now." two ticks after the last step, as [recording 711](https://rsprox.net/download/711) (revision 231, normal world) has it at t8164.
- **fixed** The two-fall limit is removed. Players can fall at the rusty gate after both repairs. In [rev 242](https://rsprox.com/recordings/b2614bb21a4d4a9c917e44aaf5e3671b/?from=21923&to=21954#t21944) the player repairs the sections at t21925 and t21937, the fall counter rises at t21944 and the player slips from (2725,10168) to (2725,10170) at t21945. Logging out in the water sends the player to the coast.
- **fixed** The gate shows the selected key's own model. In the same recording the player picks up key 11041 at t21801 and sees [model 24147 at t22187](https://rsprox.com/recordings/b2614bb21a4d4a9c917e44aaf5e3671b/?from=22178&to=22188#t22187). The tests check all five keys against their cache models.
- **fixed** Skeletons can still drop keys after the gate opens and after completion. [Recording 1858](https://rsprox.net/download/1858) (Leagues V) starts at stage 80 and shows drops at t29737, t29744 and t29746. The player picks up a key at t29772 and gets none at t29797.
- **fixed** The three rope piles in the cavern had an ordinary rope lying on them as well, taken instead of the pile. [Recordings](https://rsprox.com/recordings/a2400302a3fb4b8f892795cd970ce45d) show only the pile (item 11046) there. Telekinetic Grab on a pile or a barrel is refused with the line on the Wiki's "Rope (Olaf's Quest)" page; the barrel using the same line is ours.
- **open** The rescue of a player who logs out in the water is ours. The Leagues recording does not establish the normal-world drop rate. Players can still cross broken sections without repairing them. No recording checked shows that attempt.
- **open** The boulder at the cave's south-west can't be rolled and the cave mouth behind it is open at all times. The Wiki has the player roll it; no public recording shows it. The cave exit tile, a wrong lock or wrong picture doing nothing, and the messages for missing tools were not recorded and are ours.
- **open** Ulfric goes when his player dies, teleports or gets 20 tiles from his grave, and rises again at the next opening. That is ours: no public recording leaves him.
- **open** After the quest a lost parchment is in the chest again (Wiki); the chest's lines for it, and for a player who still has one, are ours.
- **open** Live marks the player busy (varbit 12393) through every talk, chop and fire; only the dig, the fall, the repair, the pick-ups, the open puzzles, Ulfric's rise and the treasure send it here.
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
