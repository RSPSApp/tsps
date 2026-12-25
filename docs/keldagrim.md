# Keldagrim

`server/plugins/areas/Keldagrim.plugin.js`: the entrance cave's exits, the city's house stairs,
the Dwarven Ferrymen across the river, the boatman who ships gold ore
(`server/plugins/areas/keldagrim/OreBoatman.Keldagrim.js`) and the Keldagrim tasks
(`server/plugins/areas/keldagrim/Tasks.Keldagrim.js`, data in
`server/plugins/areas/data/keldagrim-tasks.json`).

## Ferrymen

- Fare 2 coins; one coin is the transcript's exception and none gets the refusal line.
- Travel (op3) and the Talk-to crossing both send "The dwarf ferries you across the river." and
  move the player the tick they reach the ferryman, with no fade (rsprox captures: local 1002261
  ticks 145, 182, 205, 477).
- Landing tiles (rsprox captures: local 1000187, 1000363, 1002261):

  | Ferryman | Landings seen |
  |---|---|
  | `dwarfrock_ferryman1` (south bank) | 2837,10143 x6; 2836,10143 x2 |
  | `dwarfrock_ferryman2` (north bank) | 2863,10134 x4; 2863,10133 x2 |

  The tile does not follow where the player stood. Ours: one of the two is picked at random.

- Each ferryman has a longer talk until the player has crossed with him, by his talk or by Travel. South:
  "Hello there, want a ride?" to "It's just 2 gold pieces! Want to go?" (rsprox captures: 930021 ticks 99-145,
  970631 ticks 694-716), which the Wiki files as historical. North: "Hello, want to cross the river?" (970631 tick
  893). After that both open with "Want to cross the river? It's just 2 gold pieces!" (930021 tick 1479).

Not done yet: live keeps this in `dwarfrock_ferryman1_beenbefore` (varbit 310, south) and
`dwarfrock_ferryman2_beenbefore` (311, north), set on the first crossing (rsprox captures: local 1002261 ticks
145, 182). tsps saves it with the player and does not send the varbits.

## The ore boatman

The Dwarven Boatman at 2873,10166, east of Dondakan, who is there once Between a Rock... is done, takes gold ore to
the bank (Wiki, Dwarven Boatman (ore hauler) and its transcript; no recording was found).

- He keeps 20% of the ore carried, rounded down, plus one. The transcript's [Charm] option, there with a Ring of
  Charos(a) worn, brings that down to 10%, rounded down, plus one.
- He turns down a single ore, and asks an Ultimate Ironman, or a player whose bank has no room for what he would ship,
  whether they have enough space.

Ours: the ore is in the bank as soon as the player agrees, though he speaks of his next shipment, with the sound of a bank deposit; noted ore does not
count; the [Charm] option also ends in his question about the space when there is no room, which the transcript has for
the other option only; he ships nothing if, when the player agrees, he is gone, the player is dead or they are more than 11 tiles apart.

## Tasks

Sources: the Wiki's Keldagrim tasks page (revid 15392311) and the transcripts of the seven givers
(Agmundi 15030856, Gunslik 15030857, Hervi 15030861, Rowdy dwarf 15029502, Santiri 15337077, Saro
15337085, Tati 15030863). No recording of a task exists.

- One of Agmundi, Gunslik, Hervi, Santiri, Saro, Tati and the rowdy dwarf is the giver. Talk-to
  plays the "keldagrim-tasks-*" variant of the giver's transcript; the others answer as usual.
- The giver picks a theme by their own rates from the Wiki, any item of it at equal chance and an
  amount. Ores allow 10 minutes plus 1 an item; bars 15 plus 1; armour, weapons, Tati's pickaxes and
  clothing 5 an item; general items 5 plus 3; wacky items 15 to 20.
- Bringing that many unnoted items in time pays coins or XP per item at the Wiki's values.
  Gunslik's wacky items pay 950 to 1,099 coins and the rowdy dwarf's 1,000 to 1,099.
- Clay, copper and tin pay coins with no question, the player saying "Show me the gold!": the
  Wiki page says "Ores below iron do not get an option of an experience reward." (revid 15392311),
  the transcripts' hidden note says "Low level ore requests skip directly to the player asking for
  gold, no options" and two Wiki edits on tin and copper hand-ins say the player "instantly yells
  show me the gold" (revid 14046682) and "instantly yells for gold reward" (revid 14046692).
- Running out of time, logging out, giving up or leaving the offer fails the task. The next giver
  is never the last one.
- The quests' own conversations come first: Santiri and Saro in The Giant Dwarf, the rowdy dwarf
  in Forgettable Tale... The tasks attach in Keldagrim's deferred pass, after the quests,
  so Keldagrim itself loads at its own place and also without the quests.

Ours (no source covers them):

- The rowdy dwarf weighs 1 against a shopkeeper's 4: the Wiki says he is chosen much less often,
  and a quarter of a shopkeeper's chance is clearly rarer and still reachable.
- The first giver is drawn with those weights: there is no previous giver to leave out.
- Amounts and the wacky time are uniform in the Wiki's ranges, which are all it gives.
- The coins are rolled once per task and paid per item: two old Wiki edits report 477 coins for 3
  coal and 453 for 3 clay (revids 14537468, 14537515).
- Choosing the offer's first option accepts the task and starts its time: the lines after it only
  state the request.
- Declining or leaving the offer draws a new giver at once; a left offer is noticed at the next
  Talk-to of a giver or at logout. The Wiki fails a task left before it is accepted.
- Running out of time is silent: the giver keeps the task, tells the player at the next Talk-to
  and only then passes it on, as the Wiki's note says the giver changes once spoken to.
- Time that runs out during the hand-in's conversation fails the task too, with nothing taken: the
  Wiki asks for the items in time, and they change hands at the reward.
- Logging out fails an accepted task the same way and counts an open offer as declined; a login
  after a crash does the same. The Wiki lists logging out and says no more.
- A giver whose Talk-to a quest holds (Santiri and Saro in The Giant Dwarf, the rowdy dwarf in
  Forgettable Tale...) gives the task up at a later Talk-to of another of the seven: the task ends
  silently and a new giver is drawn, so the tasks do not stop while the quest's conversation lasts.
- Death does not fail a task: the Wiki lists only time, world switch, logout, quitting and leaving
  the offer.
- No partial hand-ins: with fewer unnoted items the giver plays the reminder, as the Wiki gives no
  partial delivery.
- Hervi, Santiri, Saro and Tati end after their line when the player brings the items too late:
  the Wiki leaves that branch empty and no words are invented.
- The first reward pair shows when there is a choice and the transcripts' "Alternative" pair
  never: the transcripts mark the second pair only as other wording.
- Gunslik's wacky items take the low ores' way, "Show me the gold!" with no question: the Wiki gives
  wacky items no XP, so there is nothing to choose.
- A shopkeeper's Talk-to plays the task while they are the giver, so its shop route waits until
  the task ends (Trade still opens the shop): the transcripts play the task variant on Talk-to.
- Saro's bar and ore offer declines through a "same as above" with no target: the player says the
  chosen option and Saro answers with his armour offer's decline, the only one above it.
- The item's words in the blanks ("3 iron maces", "bars of iron", "a cabbage") follow the
  transcripts' few examples ("pieces of copper ore", "iron pickaxes", Agmundi's clothing items); a
  bare "[item]" gets the count too, and after "my" or "your" a wacky item drops its article.
- A hand-in whose items have left the inventory takes nothing and ends the conversation, as there
  is nothing left to pay for; one whose coins would not fit keeps the task and the items with "You
  don't have enough inventory space.", the server's usual refusal for a reward that cannot be held.
