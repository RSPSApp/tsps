# The Eyes of Glouphrie: the damage, the glue and the repair

From four public rsprox.com recordings on normal worlds, revision 243, which agree tick for tick.

| Recording | Date | Glue | The damage | The repair |
| --- | --- | --- | --- | --- |
| [dcbee996](https://rsprox.com/recordings/dcbee9961a27437eb608e8d6c704ae2d/?from=1580&to=1650#t1636) | 2026-12-13 | 1582, 1590 | 1612 | 1636-1648 |
| [458c9b60](https://rsprox.com/recordings/458c9b602c4a40a78af79014de361bfd/?from=2054&to=2125#t2111) | 2026-12-14 | 2056, 2062 | 2084 | 2111-2123 |
| [7b489d53](https://rsprox.com/recordings/7b489d53e9a2432c9959269992f2f5fb/?from=13142&to=13213#t13199) | 2026-12-18 | 13144, 13154 | 13179 | 13199-13211 |
| [0854cee5](https://rsprox.com/recordings/0854cee583594b4780c42e46a87c517e/?from=2022&to=2073#t2059) | 2026-12-02 | 2024, 2031 | 2055 | 2059-2071 |

- **The glue.** Grinding the mud rune: a spam line, "You grind the mud runes into a powder.", animation 364 and sound 2608, all on the
  click. Mixing it in: the transcript's line and sound 2611. The powder takes the rune's slot and the glue takes the lower of the two ingredient slots. At tick 2031 in 0854cee5, powder in slot 0 and sap in slot 9 become glue in slot 0. At tick 1590 in dcbee996, powder in slot 8 and sap in slot 6 become glue in slot 6. These changes leave placement with earlier inventory gaps unproven.
- **The damage.** The first click on the broken machine tells the damage in three message boxes, also with every part in the
  inventory (all four players had them). In 0854cee5 that click is on the levers beside it (17280), which share the option.
- **The repair**, counted from the click's message: animation 3676 with sound 938 on ticks 1, 5 and 9, a step east on tick 1
  and back on 4, "You've fixed it!" on 9, and on 12 the logs, the glue and the
  machine's new state. The player is held: walk clicks in dcbee996 and 458c9b60 change nothing.
- **Inferred:** the exchanger, which shows Repair while it is broken, answers like the machine; a teleport is refused while the
  player is held; one rune of a larger stack is ground into the next free slot.
- What live sends on those ticks and is not sent here: the `busy` varbit (12393), set while the player is held. The machine's numbers, in varps 844
  and 845 on 1648, are sent: see [the panels](eyes-of-glouphrie-panel.md).
- What is said when a part or a tool is missing is in no public recording; those lines stay as the Wiki has them.
