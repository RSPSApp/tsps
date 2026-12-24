# The Eyes of Glouphrie: Oaknock's panels

The lock (interface 145), the control panel (189) and the exchanger (111), from five public rsprox.com recordings on
normal worlds, revision 243. How an exchange is drawn is in [oaknock-exchanger.md](oaknock-exchanger.md).

| Recording | Date | Lock | Panel | Machine starts | Its four numbers |
| --- | --- | --- | --- | --- | --- |
| [dcbee996](https://rsprox.com/recordings/dcbee9961a27437eb608e8d6c704ae2d/?from=1888&to=1904#t1901) | 2026-12-13 | 1889-1901 | 2234 | 2286 | 5; 6, 10, 21 |
| [458c9b60](https://rsprox.com/recordings/458c9b602c4a40a78af79014de361bfd/?from=2250&to=2266#t2263) | 2026-12-14 | 2251-2263 | 2565 | 2617 | 24; 6, 31, 12 |
| [7b489d53](https://rsprox.com/recordings/7b489d53e9a2432c9959269992f2f5fb/?from=13398&to=13446#t13444) | 2026-12-18 | 13432-13444 | 13997 | 14054 | 15; 21, 10, 44 |
| [0854cee5](https://rsprox.com/recordings/0854cee583594b4780c42e46a87c517e/?from=2357&to=2370#t2368) | 2026-12-02 | 2358-2368 | 2660 | 2708 | 18; 6, 10, 11 |
| [7f956b11](https://rsprox.com/recordings/7f956b11db934176b73f133eb84d4960/?from=12410&to=12460#t12457) | 2026-12-08 | | 12410 | 12457 | 9; 5, 25, 22 |

- **The numbers** (`eyeglo_coin_value_1` to `_4`, varbits 2510-2513) are each player's own. They come with the repaired
  machine (7b489d53 tick 13211) and go with the quest (14712).
- **Inferred:** how they are drawn. Each is the value of discs drawn at random, one for the lock and one, two and three for
  the panel, within the 63 its varbit holds. The five recorded sets are all such values; they are too few to show the odds.
- **The unlocking disc** stays in the machine (7b489d53 tick 13444), like the panel's six (14054).
- **Opening** plays animation 4581; the control panel adds sound 2400. The side panel holds the discs alone, and a disc put in
  leaves its cell. The hand (`eyeglo_hand`, varbit 9629) has the player's skin colour: 7 in dcbee996, 6 in 0854cee5, 2 in 7f956b11.
- **Sounds:** 10 for a disc put in and for Exchange, 2114 for discs coming out, 2419 for the lock and the machine.
- **The exchanger** says "You hear the machine make some whirring noises." for Exchange and "The discs you put into the slot, clunk
  out into your hand." for Cancel, and closes on Accept (7b489d53 tick 13427).
- **Brimstail's discs.** Asked at the locked or the unlocked machine, he finds three more each time: 31 of 36 talks, among them
  7b489d53's at ticks 13306 and 13348, one after the other. In 5 (0854cee5 2217, 2299; 7f956b11 10054, 10454, 11659) the talk ends
  without them. Those players held 99 to 119 points of discs, but so did players he gave more to (7b489d53 13348 with 100,
  13727 with 117), so what makes him stop is not known, and here he never does.
- What live sends on those ticks and is not sent here: the `busy` varbit (12393), the recent-quest varps 6230 to 6234 (dcbee996 1901 and
  2286, 458c9b60 2263 and 2617, 0854cee5 2368 and 2708), the working varps of the exchange's draw, and the coin
  model in the hand being cleared by the server (the client's own script follows varp 856 here).
- No public recording shows a wrong disc, an empty slot or a button pressed without a disc; those stay as they were.
