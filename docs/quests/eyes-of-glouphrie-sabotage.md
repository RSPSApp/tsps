# The Eyes of Glouphrie: the sabotage

While the player tells Brimstail Hazelmere's story, a hidden gnome walks past them and breaks Oaknock's machine. From four public
rsprox.com recordings on normal worlds, revision 243. They have the same steps with the same ticks between them; only the
player's own continues, and now and then a tick beside one, differ.

| Recording | Date | From "Right. Well it starts" to the controls |
| --- | --- | --- |
| [dcbee996](https://rsprox.com/recordings/dcbee9961a27437eb608e8d6c704ae2d/?from=1476&to=1580#t1479) | 2026-12-13 | 1479-1578 |
| [458c9b60](https://rsprox.com/recordings/458c9b602c4a40a78af79014de361bfd/?from=1945&to=2055#t1949) | 2026-12-14 | 1949-2053 |
| [7b489d53](https://rsprox.com/recordings/7b489d53e9a2432c9959269992f2f5fb/?from=13028&to=13140#t13032) | 2026-12-18 | 13032-13137 |
| [0854cee5](https://rsprox.com/recordings/0854cee583594b4780c42e46a87c517e/?from=1878&to=2010#t1881) | 2026-12-02 | 1881-2005 |

In dcbee996:

| Tick | What happens |
| --- | --- |
| 1479 | "Right. Well it starts during the Great Migration..." without a continue |
| 1482 | The box about the notes, also without one; the screen goes dark |
| 1486 | The minimap, the tabs and the menus go; jingle 221 |
| 1490 | A copy of the cave: Brimstail (4914) at 2410,9818, the player at 2409,9817, the hidden gnome (1426) at 2411,9815 |
| 1493-1496 | Camera, light, and the first line |
| 1498-1526 | The gnome walks round them in three stretches, each on a continue: to 2412,9817, 2412,9819 and 2411,9823 |
| 1532 | Everyone is at the machine: the player 2390,9822, Brimstail 2391,9822, the gnome 2390,9823. The player is not seen (npc 716) until 1551 |
| 1538 | The gnome's animation 4579, sounds 2934 and 2937 |
| 1546 | `eyeglo_machine_broken` (varbit 2502) goes to 1 and the gnome leaves east |
| 1552-1559 | The player and Brimstail walk up to the machine |
| 1566 | Jingle 222; the player and then Brimstail walk back |
| 1572 | `eyeglo_quest` 20; the screen goes dark |
| 1574, 1578 | The player is back where they stood; the controls and the light come back |

- The gnome has no model and no name in the cache: what the player sees of him is the animation at the machine.
- "He told me quite a story. You may want to take notes..." and "Excellent! I like a good story." come before this in every recording
  and are not in the transcript.
- What live sends on those ticks and is not sent here: the draw distance and area-sound overrides of a cutscene, and the hidden location
  menus (`hidelocops`), which the shared scenes leave out; the `busy` varbit (12393), on through the whole scene (dcbee996 1460-1578, 458c9b60
  to 2053, 0854cee5 to 2005); and the recent-quest varp 6230, twice as the stage moves (dcbee996 1572, 458c9b60 2047, 0854cee5 1999).
- **Ours:** a chatbox the player closes comes back; a tablet or a teleport spell is refused while the scene plays
  (no public recording shows one tried); being moved by the server, a death or a logout stops it,
  and the player can tell the story again.
