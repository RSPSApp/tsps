---
quest: While Guthix Sleeps
key: while_guthix_sleeps
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# While Guthix Sleeps

Deferred on 2026-10-23 as long/complex; no native playthrough recorded.

## Findings

- **open** (2026-11-05, source audit of capture 1698) The plugin sends its internal checkpoint
  values (10, 30, 40, 100, ...) directly as the `wgs` varbit (9653, varp 4092 bits 0-9). Capture
  1698 records the native ladder `2, 3, 4, ..., 44, 410, 420, ..., 780`, so the client and Quest
  Helper read non-native values between checkpoints. A stage-to-native map (as in The Blood Moon
  Rises and Desert Treasure II) is still needed; it was not changed here because the quest has no
  native playthrough to validate the mapping.
- **fixed** (2026-12-01) Movario and Darve were invisible in Dorgesh-Kaan: nothing sent `wgs_movario_vis`
  (varbit 10809, varp 4227 bits 10-12), on which the cache's multis show them (3187/3188 in Dorgesh-Kaan at 1;
  13641/13642 and the cave goblins at the Chasm of Tears rim, and the rim rope 54074/54075, at 2). The plugin now sends
  it at login, on bootstrap and on each Temple of Ikov or While Guthix Sleeps stage change: 1 once Temple of Ikov is
  complete (logins in 1441, 1694, 1698, 1843); 0 on Thaerisk's Fight Arena line (1698 tick 998; stage 40); 2 on "I
  can work with that. I'll head over there right away." (1698 tick 6602; stage 700, a line later); 0 after "Is the
  Stone." (1696: the line at tick 1801, the varbit at 1804; stage 850, after the vision). The first two lines send it
  as they show, the third once the player continues past it. Ours: at login the value comes from those stages, as TSPS's
  stages are its own; 700 and 850 come a line and a scene after live's changes.
  Wiki (Movario): he appears after Temple of Ikov and is gone after While Guthix Sleeps.
- **fixed** (2026-12-01) Movario's and Darve's Talk-to offered "Hey, I'm one of you guys! See this pendant?" and its
  "(Charm)" option to everyone. The plugin answers their conditions (Transcript:Movario, Transcript:Darve): the pendant
  of Lucien worn, and the Ring of Charos(a) worn.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) deferred (q126); PRs: [#1189](https://github.com/RSPSApp/tsps/pull/1189).
