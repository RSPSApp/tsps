---
quest: Grim Tales
key: grim_tales
status: untested
tested:
tester:
model:
commit:
cache:
start:
travel:
---

# Grim Tales

No native playthrough recorded; natural completion pending.

## Findings

- **closed** Shrink-me-quick is drunk only in the room with the mouse hole (2901-2903, 3466-3467, between its two doors) and with no cat following. Otherwise the player keeps it and gets the Wiki's lines. Drunk or used on the beanstalk it leaves its vial: rsprox.com fa746e61c0834004a78ca44d04ed3a17, revision 243, normal world 512, ticks 11022 and 12295.
- **open** Live's fades, camera and shrinking animation on the way into the hole (the same recording, ticks 11022-11053) are not built. Neither are two of its chat lines: "You sense a strange magical aura around you as you enter this room." on entering the room with the mouse hole (tick 11019; also rsprox.net 3246, revision 233, normal world 367, ticks 5480 and 5879), whose words are in `npc-dialogues.json` but which no plugin plays, and "The potion appears to have worn off." on teleporting out of the hole (tick 11170).

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q053); PRs: [#1128](https://github.com/RSPSApp/tsps/pull/1128).
