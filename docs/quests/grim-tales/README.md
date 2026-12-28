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

- **closed** Shrink-me-quick is drunk only in the room with the mouse hole (2901-2903, 3466-3467, between its two doors) and with no cat following. Otherwise the player keeps it and gets the Wiki's lines. In a game of Barbarian Assault they keep it and animation 6525 plays instead (Wiki; no recording shows it). Drunk or used on the beanstalk it leaves its vial: rsprox.com fa746e61c0834004a78ca44d04ed3a17, revision 243, normal world 512, ticks 11022 and 12295.
- **closed** The drink plays as that recording has it, ticks 11022-11055 (`Shrinking.GrimTales.js`): the vial and the hold at the click, the fades, the copy of the house with the box that has no continue, both cameras, the shrinking animation with its sound and "Nnnngh!", and the hole 31 ticks after the click; each fade takes the health bar off the screen. Not sent, as this server has no packet for it: `hidelocops`. What happens to a player who leaves it on the way is ours; the module's header says what.
- **closed** "You sense a strange magical aura around you as you enter this room." comes a tick after each step into the room with the mouse hole, once per entry: the same recording, tick 11019, with `grim_quest` 10, and rsprox.net 3246 (revision 233, normal world 367, ticks 5480 and 5879) with 60, the quest complete. It doesn't come to players still on Witch's House, who can't have started this quest: rsprox.com ef3ac9a6ee9245f6afdce40dcc6918ac (revision 243, normal world 388, in at ticks 402, 437 and 882) and bbe608fb79bc4b9f86aa8fd4676cd7f4 (revision 243, normal world 506, in at ticks 430 and 466). Ours: it starts with the quest.
- **closed** "The potion appears to have worn off." comes as a teleport out of the hole lands, after the necklace's own line (the same recording, tick 11170). Ours: the hole's own ways out, and a death in it, give no line.

## Runs

No run yet. Tracked in issue [#728](https://github.com/RSPSApp/tsps/issues/728) active (q053); PRs: [#1128](https://github.com/RSPSApp/tsps/pull/1128).
