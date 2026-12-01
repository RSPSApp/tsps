---
quest: Secrets of the North
key: secrets_of_the_north
status: passed-with-issues
tested: 2026-12-01
tester: agent
model: claude-sonnet-5-5
commit: e6966ec8a4de
cache: osrs-242_2026-11-03
start: fresh
travel: travel_to
---

# Secrets of the North

Played from the guard to the reward on the capture-parity branch (live stage values on varbit 14722,
2 to 90). The route had to be repaired and resumed several times, and deaths and rechecks used
`::tele`, so it is not one clean unbroken run.

## Findings

- **open** The exported dialogue plays both Hazeel Cult sides' lines in the first talk with Hazeel,
  and shows the wrong chathead for "Big Fish (Hazeel)" and "Dead Wolf (General Khazard)". The fix is
  in the dialogue dumper (osrsreboxed-db) and needs a merge and an import.
- **open** The exported report menu to the guard lists options twice; the server builds live's menu
  from the transcript's options instead.
- **open** A line the guard says in the capture ("If you wish to ask some questions...") is not in
  the export; it is sent by the plugin.
- **fixed** Stairs and doors inside the crime-scene instance could not be used.
- **fixed** Hazeel Cult respawned a living Sir Ceril after the murder.
- **fixed** Hazeel's and Khazard's arrival animations threw and never played.
- **fixed** The hidden chest took its "no inventory space" branch with free slots.
- **fixed** The dungeon's second metal gate opened the assassin arena's gate instead.

## Runs

### 2026-12-01 · agent · claude-sonnet-5-5

- **Start:** a test account with the four required quests completed by command, placed by the
  mansion with `::tele`. The server's agent MCP drove the client headlessly.
- **Route:** the guard and crime scene, the Fight Arena bar and trail, Evelot, the sewer valves and
  Hazeel Cult hideout, the family, the hidden room and lock, Weiss, the salt mine, the assassin, the
  Ghorrock puzzles, the Strange Creature, Jhallan, the vision, Hazeel's teleport and the guard.
- **Result:** stage 90; 2 quest points, 60,000 Agility, 50,000 Thieving and 40,000 Hunter XP, once.
  Stage and XP survived a relog; the guard, Philipe, the cave and the hideout showed their
  post-quest state.
- **Help used:** `::master` and spawned gear, food and an Icy basalt for the fights and travel. The
  lock's random combination and the assassin's smoke tiles were read from temporary server logging
  that was removed afterwards. The character died once to Evelot and once to the assassin (the test
  script did not fight back or move) and was brought back with `::tele`. The first Hazeel talk was replayed
  once with `::quest` to check regenerated dialogue.
- **Not checked:** cutscene cameras and interfaces on screen (no screenshots), the Hazeel-side
  branches, failing the requirements in game, and migrating a save from the old stage numbers (unit
  tests only).

Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728); earlier PRs:
[#1164](https://github.com/RSPSApp/tsps/pull/1164), [#715](https://github.com/RSPSApp/tsps/pull/715).
Capture: https://rsprox.net/database (recording 1694).
