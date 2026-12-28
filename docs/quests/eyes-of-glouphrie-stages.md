# The Eyes of Glouphrie: varbits and Oaknock's machine

What `eyeglo_quest` (varbit 2497) and `eyeglo_machine_broken` (2502) hold at each step, from five public
rsprox.com recordings on normal worlds, revision 243. All five agree wherever they show the same step.

| Recording | Date | Ticks of the quest |
| --- | --- | --- |
| [dcbee996](https://rsprox.com/recordings/dcbee9961a27437eb608e8d6c704ae2d/?from=455&to=655#t460) | 2026-12-13 | 460-2729, whole |
| [458c9b60](https://rsprox.com/recordings/458c9b602c4a40a78af79014de361bfd/?from=750&to=950#t757) | 2026-12-14 | 757-3091, whole |
| [7b489d53](https://rsprox.com/recordings/7b489d53e9a2432c9959269992f2f5fb/?from=11680&to=11870#t11683) | 2026-12-18 | 11683-14712, whole |
| [0854cee5](https://rsprox.com/recordings/0854cee583594b4780c42e46a87c517e/?from=590&to=780#t593) | 2026-12-02 | 593-2755, up to the working machine |
| [7f956b11](https://rsprox.com/recordings/7f956b11db934176b73f133eb84d4960/?from=12450&to=12560#t12457) | 2026-12-08 | 9953-13126, from the control panel on |

| Step | 2497 | 2502, the machine's option | dcbee996 tick |
| --- | --- | --- | --- |
| "Of course!" is continued | 1 | 0, Unlock | 460 |
| The bowl and the machine have been looked at | 2 | 0 | 515 |
| "Of course, I'd love to!" is picked | 5 | 0 | 613 |
| Hazelmere's disc | 15 | 0 | 1316 |
| Back from the sabotage | 20 | 1, Repair | 1572 |
| The damage has been looked at | 23 | 1 | 1612 |
| Repaired | 25 | 0, Unlock | 1648 |
| Brimstail's talk about the discs ends | 27 | 0 | 1709 |
| The front panel is unlocked | 30 | 2, Operate | 1901 |
| The machine works | 36 | 2 | 2330 |
| "Phew! I've got that machine working now." is picked | 40 | 2 | 2360 |
| All six creatures are dead | 50 | 2 | 2644 |
| Complete | 60 | 0 | 2729 |

- **The look around.** Clicking the machine before it is broken opens a box, and `eyeglo_machine_seen` (2516) is set when
  the box is continued (dcbee996 tick 515). The bowl's `eyeglo_bowl_seen` (2515) is set as its box opens (487). None of the
  recordings inspects the machine panel on the wall, and Brimstail is content without it.
- **Brimstail's bowl of water** (Take-bowl on the table by the entrance, 17235) is not that bowl, and changes nothing. It opens the message
  box "You reach over to pick up the bowl of water..." once the player is beside the table, and clicking the table again closes the
  box and opens it anew ([0854cee5](https://rsprox.com/recordings/0854cee583594b4780c42e46a87c517e/?from=2279&to=2309#t2284) ticks 2286 and
  2287, at 27). That player never continues the box, so what Brimstail says next is the Wiki's (Transcript:Brimstail) and has the default chat
  head; that it is the same at every stage is inferred.
- **Inferred:** the machine first and the bowl second make 2 as well (every recording takes the bowl first); a look before the
  quest starts shows the same box and is not kept; after "Actually, I'm a bit busy right now." the quest stays at 2.
- The values live passes through for a few ticks are sent too: 9 in the [mind link](eyes-of-glouphrie-mind-link.md), 10 to 12 in Hazelmere's
  story ([battle](eyes-of-glouphrie-battle.md), [banishment](eyes-of-glouphrie-banishment.md)) and 35 while
  [the machine starts](eyes-of-glouphrie-activation.md). Of these only 9 is kept over a login.
- Brimstail's talk between the sabotage and the first look at the damage is in no public recording; it keeps 20.
- **Also on those ticks in dcbee996 and not sent here:** the `busy` varbit (12393; 488-495, 507-515, 533-647, 1613-1626, 1637-1648, 1665-1709,
  1890-1901 and 2666-2731); the recent-quest varps (6230 twice at 515, 1648 and 1901, with 6231 to 6234 at 1901; 6230, 6231, 6237 and
  6238 at 2729); and at 2729 varps 3992 and 904 and the saw's charges (varbit 2514, 28). The machine's numbers and panels on 1648 and 1901 (varps 844, 845, 848 and 849, sound 2419) are in
  [their own page](eyes-of-glouphrie-panel.md).
