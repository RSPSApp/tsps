# The Eyes of Glouphrie: the machine starts

The six discs start Oaknock's machine, and Brimstail's pet Izzie shows her true form. From five public rsprox.com recordings on normal
worlds, revision 243, with the same steps and the same ticks between them; the player's own continues, and the wait for the
new area (one to three ticks), differ.

| Recording | Date | From the press to the controls |
| --- | --- | --- |
| [dcbee996](https://rsprox.com/recordings/dcbee9961a27437eb608e8d6c704ae2d/?from=2284&to=2338#t2286) | 2026-12-13 | 2286-2336 |
| [458c9b60](https://rsprox.com/recordings/458c9b602c4a40a78af79014de361bfd/?from=2615&to=2675#t2617) | 2026-12-14 | 2617-2669 |
| [7b489d53](https://rsprox.com/recordings/7b489d53e9a2432c9959269992f2f5fb/?from=14052&to=14106#t14054) | 2026-12-18 | 14054-14104 |
| [0854cee5](https://rsprox.com/recordings/0854cee583594b4780c42e46a87c517e/?from=2706&to=2765#t2708) | 2026-12-02 | 2708-2761 |
| [7f956b11](https://rsprox.com/recordings/7f956b11db934176b73f133eb84d4960/?from=12455&to=12522#t12457) | 2026-12-08 | 12457-12518 |

In 7b489d53:

| Tick | What happens |
| --- | --- |
| 14054 | The discs are paid, the message, `eyeglo_quest` 35; the screen goes dark |
| 14058 | The minimap, the tabs and the menus go; jingle 218 |
| 14062 | A copy of the cave |
| 14064 | The player by the machine at 2391,9825, Brimstail (4914) at 2405,9817 and Izzie, cute (1240), at 2405,9818; camera and light |
| 14065 | "Huzzah!" overhead and "Huzzah! It's working!" |
| 14068-14070 | The player walks off east |
| 14072-14074 | They come in at 2406,9821 and walk up; Brimstail jumps for joy (animation 3862) |
| 14081 | Izzie is gone: location 13113 with animation 4477, spotanim 776 over it, sound 2943 |
| 14084 | `eyeglo_killed_eye_1` (varbit 2504) 1, and Izzie is back as 1239, evil |
| 14090 | Jingle 219; the camera sinks towards her |
| 14098 | `eyeglo_quest` 36; the screen goes dark |
| 14100, 14104 | The player is back at the machine; the controls and the light come back |

- "Wait... What's happening... Eek!" is one line in the transcript; live says "Eek!" three ticks later, as Izzie changes.
- What live sends on those ticks and is not sent here: the draw distance and area-sound overrides of a cutscene, and the hidden location
  menus (`hidelocops`), which the shared scenes leave out; the `busy` varbit (12393), on through the whole scene (dcbee996 2235-2336,
  458c9b60 2566-2669, 7f956b11 12412-12518); and the recent-quest varps, 6230 to 6234 on the press (dcbee996 2286, 458c9b60 2617,
  0854cee5 2708) and 6230 again with 36 (dcbee996 2330, 458c9b60 2663).
- **Ours:** the machine works from the press on. A tablet or a teleport spell is refused while the scene plays (no
  public recording shows one tried); being moved by the server, a death or a logout stops it, and it is not played again.
