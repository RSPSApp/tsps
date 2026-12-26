# Forthos Dungeon

Code: `server/plugins/areas/ForthosDungeon.plugin.js`, with the Temple Doors' pass-through
entries in `server/plugins/objects/Doors.plugin.js`.

## Temple Doors

Two `Temple Door`s: `hosdun_west_door` (34842, 1802,9957) and `hosdun_east_door` (34843,
1825,9973, a face-0 wall on the west edge of its tile).

Wiki (Temple Door): "Upon first visiting the dungeon, only the eastern door can be opened and
only in one direction: east." Using the temple key on the doors unlocks them for good.

rsprox captures, recording 3926 (rev 236), Open on the east door from 1824,9973:

| tick | what |
|---:|---|
| 613 | click; the player arrives on 1824,9973 |
| 614 | the player steps to 1825,9973; `inviswall` (38848) on the doorway, `hosdun_grubby_door_open` (34841, face 1) on 1824,9973; sound 62 |
| 615 | game message "The door slams shut and locks behind you." |
| 616 | `hosdun_east_door` back, the open leaf removed |

Implemented: the east door from the west side, as above. The opener takes one ordinary walk step across
(`walkOver`), and the inviswall keeps anyone else out while it stands open.

The temple key (`server/plugins/areas/ForthosTempleKey.plugin.js`) unlocks each door for good. Wiki
(Temple key): it "only needs to be in the inventory when entering each door for the first time, after
which the doors will be permanently unlocked". It is not used up. Using it on a door does the same. An
unlocked door opens from both sides. Each door is saved by itself (`forthos:west-door-unlocked`,
`forthos:east-door-unlocked`) and sent as live's `hosdun_west_door_status` (8397) and
`hosdun_east_door_status` (8398), which are 1 at login for a player who has unlocked them (rsprox 1374).

Ours, since no recording shows them: a locked click and the unlocking send no message, an unlocked east
door does not say that it locks behind the player, and the west door swings as the east one does.
