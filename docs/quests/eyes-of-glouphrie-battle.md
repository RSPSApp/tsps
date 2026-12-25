# The Eyes of Glouphrie: the battle of Atarisundri

Hazelmere shows the player a map of the two armies and then the battle. From four public rsprox.com recordings on normal worlds,
revision 243, with the same steps; the ticks between them are the same but for one beside a continue or while the new area loads.

| Recording | Date | The map | The battle, to the controls |
| --- | --- | --- | --- |
| [dcbee996](https://rsprox.com/recordings/dcbee9961a27437eb608e8d6c704ae2d/?from=974&to=1117#t983) | 2026-12-13 | 983-990 | 993-1113 |
| [458c9b60](https://rsprox.com/recordings/458c9b602c4a40a78af79014de361bfd/?from=1411&to=1562#t1421) | 2026-12-14 | 1422-1429 | 1433-1556 |
| [7b489d53](https://rsprox.com/recordings/7b489d53e9a2432c9959269992f2f5fb/?from=12313&to=12496#t12343) | 2026-12-18 | 12343-12350 | 12356-12488 |
| [0854cee5](https://rsprox.com/recordings/0854cee583594b4780c42e46a87c517e/?from=1252&to=1425#t1262) | 2026-12-02 | 1271-1278 | 1283-1415 |

In 7b489d53:

| Tick | What happens |
| --- | --- |
| 12313 | `eyeglo_quest` 10 with "Let us travel back in time..." |
| 12343 | The map, interface 439, for seven ticks |
| 12360 | The screen goes dark; the minimap, tabs and menus go; jingle 207 |
| 12364-12368 | A copy of the battlefield; the player is not seen (npc 716); King Healthorg on his tortoise (4912), Oaknock (4644), Glouphrie (4645) and young Hazelmere (4647); camera, sound 0, light |
| 12374, 12389, 12400, 12409 | The camera goes along the armies |
| 12424-12428 | Jingle 208; Glouphrie's two spells overhead, animation 4583 |
| 12432-12439 | Eight tortoises, location 17208 with animation 4577 and sound 2942, one a tick; the camera pulls back three times |
| 12448 | The two goblins (4902, 4903) in place of the gnomes |
| 12454-12464 | Jingle 209, sound 2; they run |
| 12464-12481 | Two more (4904, 4905) come, shout and run; sound 5 |
| 12484, 12488 | The player is back with Hazelmere; the controls and the light come back |

- The armies are part of the map. The transcript's own telling of the battle is left out once the scene has played.
- 10 is sent as recorded but not kept: after a login the varbit has the stage's own value again. What live does then is in no
  public recording.
- What live sends on those ticks and is not sent here: the draw distance and area-sound overrides of a cutscene, and the hidden location
  menus (`hidelocops`), which the shared scenes leave out; and the `busy` varbit (12393), on through it all (dcbee996 843-1327, 458c9b60
  1324-1789, 0854cee5 1055-1746).
- **Ours:** a walk click does not close the map; closing it (Escape) does, and the story still goes on after the seven ticks;
  a tablet or a teleport spell is refused while the battle plays
  (no public recording shows one tried); being moved by the server, a death or a logout stops it,
  and Hazelmere tells his story again.
