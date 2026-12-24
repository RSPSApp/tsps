# Sophanem gates

Sophanem's two entrances are pass-through gates: Open lets the player through, and the gate shuts behind
them. They are entries in `PASS_THROUGH_GATES` in `server/plugins/objects/Doors.plugin.js`.

## What live does (rsprox captures)

| Gate | Closed locs | Open swap | Sound | Restored |
|---|---|---|---|---|
| North gate | `sophanem_gate_left` 44036 at 3283,2809 and `sophanem_gate_right` 44038 at 3284,2809, rotation 1 | inviswall 38848 on both gate tiles (rotation 1); `sophanem_gate_left_inactive` 44037 at 3283,2810 rotation 0 and `sophanem_gate_right_inactive` 44039 at 3284,2810 rotation 2 | 69 (`grate_open`) | 2 ticks after opening |
| Small east gate | `sophanem_gate_small` 44040 at 3322,2761, rotation 2 | inviswall on the gate tile (rotation 2); `sophanem_gate_small_inactive` 44041 at 3323,2761 rotation 3 | 69 | 2 ticks after opening |

- The player steps across on the tick the gate opens. That is the first tick after they reach the
  tile next to it.
- The `_inactive` leaves are nameless and have no options, so the gate never stays open.
- Sources:
  - North gate: `rsprox_transcripts/242/912011.txt` (rev 242, world 307, normal world), ticks 2150-2154.
    It is the user's capture earlier called "local 1002026": the index has no 1002026, and 912011 has
    the same revision and the same ticks. Also `rsprox_transcripts/230/00331.txt` (rev 230, normal
    world), ticks 1367-1372, 1680 and 1744.
  - Small east gate: `rsprox_transcripts/230/00331.txt`, ticks 13597-13603, 14086-14089 and 16874;
    `rsprox_transcripts/229/02660.txt` and `rsprox_transcripts/229/02666.txt` (rev 229, normal world).
- Crossing the north gate inward changes the music to City of the Dead. That comes from the
  region music, not from the gate.

## Not covered

- During Icthlarin's Little Helper's quarantine (until the High Priest lets the player come and go, stage 15)
  the gates refuse: the gate priest's "Sorry, but Sophanem is under quarantine. No one may leave or enter."
  (`rsprox_transcripts/243/930074.txt`, rev 243, normal world, ticks 672-694 with the priest line at tick 688;
  open again from tick 2696. The user's capture was earlier cited as "local 1002310"; the index holds no such
  number, so this path is matched by revision and the priest line only.) The quest answers the
  gates' door:toggle (server/plugins/quests/icthlarin/Talk.IcthlarinsLittleHelper.js). The small east gate was
  not recorded during the quarantine; it refuses the same way (Wiki: partial completion needed).
