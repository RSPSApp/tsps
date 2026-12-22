# Deep sea trawling

Shoals of fish swim fixed routes at sea, and a boat near one catches from it
([Wiki: Deep sea trawling](https://oldschool.runescape.wiki/w/Deep_sea_trawling), revision
15435465).

Plugin: `server/plugins/skills/sailing/Trawling.Sailing.js`, with its units in `trawling/` and its
data in `data/shoals.json` and `data/shoal-routes.json`. It runs while the `Sailing` plugin is on.
A world's action speeds ([world-configuration.md](world-configuration.md#skilling-action-speed)) apply: Sailing's to the
rolls of players and crewmates at the nets, a crewmate's at most every two ticks, Fishing's to rod fishing and Cooking's
to cutting fish with a knife or at a chum station.

## Sources

- **rsprox** recordings from <https://rsprox.net/database>, revisions 235 to 238: 48 of them show a
  shoal, 207 times in all.
- **The Wiki**, each shoal's page: giant krill 15357661, haddock 15369366, yellowfin 15357663,
  halibut 15357664, bluefin 15357668, marlin 15436518, shimmering 15357659, glistening 15357658 and
  vibrant 15357660.
- **Videos**, by id, for what no recording shows, such as a player at a net. Times are seconds into
  the video: `w-AbsPku-TM` (20 July 2026), `OzvQgErl4Gg` (23 May 2026), `x0dNC52h7k8` (30 November
  2025), `m1A05FDq4qM` (14 February 2026), `jQSgW57nehw` and `OSLATcYwtg8` (28 November 2025),
  `_sWbT4kc-DU` (12 May 2026), `W1Qb5fZe0TY` (8 October 2026), `EMqawMDrDiY` (26 January 2026),
  `AF-0a3ZmlOE` (4 January 2026), `BGE2sEDJqII` (10 December 2025) and `P27vxnrrLTI` (5 April 2026).
  Others are dated where they are cited. A video from before an update does not count for what the update changed.
- **The cache** for ids, options, sequences and varbits.

## Shoals

Sixteen shoals: four of giant krill, three of haddock, three of yellowfin, two each of halibut,
bluefin and marlin. Code: `Shoals.Trawling.js` and `Routes.Trawling.js`. Tests:
`server/tests/sailing-shoals.test.cjs`.

- **Entity.** A shoal is a public world entity of type 4, 8x8 tiles, whose scene is its own zone of
  map square 15457. On it are the ripples (NPC 15382), ten wandering fish (NPC 15383) and the loc
  the Rod-fish option is on (59734 to 59742). A client is sent a shoal from 32 tiles, as any boat, and
  its NPCs with it, as live does. A client is sent at most eight world entities, its own boat and then the
  nearest, so seven other boats nearer than a shoal hide it.
- **The fish.** The first stays in the middle. Each of the others sets off one tick in eight (7,686 rests in
  the recordings) and crawls, a tile every two ticks from then on, to a tile within three of the middle on
  either axis, cut off at the edge of the 5x5 tiles around it. That target is inferred: it fits how often they
  rest in a corner, at an edge and inside (30, 49 and 21%).
- **The clock.** A live shoal keeps time by the server's tick count (`map_clock`): the same tick of
  a lap finds most of them on the same spot in different worlds and weeks. Here its position is worked out
  from `World.getProcessCycle()` alone, so lag cannot shift a shoal, and after a restart all start
  their laps again.
- **Routes** (`data/shoal-routes.json`). Where a recording shows the shoal, the track is the recorded
  one, exact to the quarter tile and the heading (3,779 positions on 10 routes); in between it follows
  the Wiki's line at the pace the recorded stops leave for it, and turns by a sixteenth of a circle a
  tick at most, as every recorded shoal does. Full speed is 2 tiles a tick for giant krill
  and haddock, 2.5 for yellowfin and halibut, 3 for bluefin and 3.5 for marlin.
- **Laps.** The recorded laps are shorter than the Wiki's by about a tick a stop (Sunset Bay 1,243
  against 1,250, Brittle Isle 846 against 854), and the recorded one is used. Some need a word:
  - The Wiki gives Buccaneers' Haven 1,151 ticks and Rainbow Reef 1,337. Recordings give 1,324 and
    about 1,150, so the two look swapped there.
  - Port Roberts, Sea of Shells and Sea of Souls run later against live's clock as it goes on, for a
    reason no source gives. They have their best measured lap here, 1,190, 1,664 and 1,751 ticks, and do
    not run late. The least certain laps are Sea of Souls' (1,751 to 1,756) and the Crown Jewel's 1,193,
    which rests on one standing position in one recording.
  - Weissmere was rerouted on 25 November 2026 and no recording is newer. It follows the Wiki's line
    at the pace of Brittle Isle's shoal: a lap of 732 ticks, against the Wiki's 735.
- **Stops** last 150 ticks for giant krill, 120 haddock, 100 yellowfin, 80 halibut, 70 bluefin and
  50 marlin (Wiki and rsprox). Headbar 73 over the ripples is sent every two ticks from the tick
  after the shoal stops: `ceil(89 * (stop - ticks stood) / stop)`.
- **Depth.** Giant krill and haddock are always shallow. The others travel at moderate depth. A tick
  after they stop, yellowfin and halibut come up to shallow and bluefin and marlin swim to shallow or
  deep, as often one as the other whatever the last stop was (`W1Qb5fZe0TY`, five hours at a marlin shoal:
  147 deep and 130 shallow over 277 stops; bluefin is taken to follow it); halfway through the stop plus a
  tick they are back at moderate depth. Each change plays sequence 13430, 13431 or 13432 on the ripples, its
  silent twin on the fish and area sound 2163.
  Whoever comes into view later sees the shallow look until the next change, since live sends no sequence with a
  shoal, not even with one at a stop (1037 tick 641).
- **Mixed shoals.** On the last tick of a stop one shoal in ten turns into the mixed kind of its
  species for the next two stops: giant krill and haddock shimmering, yellowfin and halibut
  glistening, bluefin and marlin vibrant. The fish get a second model at once, the loc changes on
  the ripples' next two-tick turn. Route, stops and depths stay the original's.

## Nets

Rope, linen, hemp and cotton, on the skiff's one net hotspot and the sloop's two. Code:
`Operate.Trawling.js` (the work), `Nets.Trawling.js` (kinds and depth), `Catch.Trawling.js` (a roll),
`Storage.Trawling.js` (the fish), `Access.Trawling.js` (who may) and `Lines.Trawling.js`. Tests:
`server/tests/sailing-trawling.test.cjs`.

| Net | Depths | Most fish | Sailing XP a roll |
| --- | --- | --- | --- |
| Rope | shallow | 2 | 7 |
| Linen | and moderate | 3 | 9 |
| Hemp | and deep | 4 | 11 |
| Cotton | and deep | 5 | 15 |

- **Working one.** Operate starts it, until the player walks off, takes another facility or leaves
  the boat. With a shoal in range and the net down it rolls every three ticks (since 20 May 2026); a click
  on Operate rolls at once when two ticks have passed, so a click every tick makes it every two (Wiki;
  `OzvQgErl4Gg`). Each roll gives the net's Sailing XP, caught or not, and half of it at the wrong depth.
- **Range.** A shoal is in reach with its middle within eight tiles of the net's own tile along either axis, by
  where both were a tick earlier. The recordings leave a gap: crewmates' nets catch at 7.5 tiles (941 tick 98, 907
  tick 3881) and not at 10 (907 tick 3880), and `E6_TMkNIGV0` (16 March 2026, 340 to 364) shows one catching at
  about 8.75. That it is a square, and that it is eight tiles, is inferred: a circle does not fit the video, and
  no distance from the middle of the boat fits the recordings. Each net checks for itself.
- **Idling.** Five minutes without any input to the client end the work, with "Your hands grow numb from
  holding the net in place for a long time without moving." Jagex's news post of 15 July 2026 and the Wiki's
  Sailing page (15438212) say no interaction with the client; its Deep sea trawling page says with the net. Any click
  or key counts here (`Player.lastInputCycle`). Live also counts mouse and camera movement, which this client does not send.
- **Depth.** Lower and Raise, on the net or the side panel, move it a step at once. A net's depth is
  the net's: everyone at it shares it, and a boat's two nets are apart.
- **Levels.** The net's Sailing level counts on every roll, so a boost has to last; the shoal's
  Fishing level is its own, a mixed shoal's 69, 76 or 86 included.
- **The catch.** The chance is the shoal page's chart by Fishing level; the net does not change it. It
  brings up one fish to the net's most, each as likely. At the wrong depth that is halved, an odd one
  kept half the time. On a baited shoal each fish adds a fifth to the chance of one more, and a keg of
  trawler's trust gives one more 5% of the time. Fishing XP is per catch, however many fish.
- **A live bug, kept.** A catch of one at the wrong depth can round down to none. The game then says the
  nets are full and gives no Fishing XP, no paint and no pet roll (Mod Ash, 24 June 2026, quoted on the
  Wiki). The line is a full net's, "Your net has no more space for any raw yellowfin.", as `x0dNC52h7k8` 12 shows it
  at the wrong depth with 17 fish in the nets; "Your nets are too full to hold any more" fish is how the player who
  asked Mod Ash put it.
- **Collecting.** The dialog names small numbers in words ("There are six fish across the two nets on the boat.") and
  17 and 43 in digits (`x0dNC52h7k8` 20, `W1Qb5fZe0TY`). What fits goes, with a line for all of it and one for a part,
  into the inventory or the hold.
- **The store.** 250 fish a player over the boat's nets, so two at one net have 250 each. Collect-from on
  either net asks where they should go. Disembarking, teleporting, sinking, dying, every logout and a
  server crash lose them; the logout button first puts them into the hold as far as there is room, once nothing
  refuses the logout or holds it back. The Wiki's two pages differ on that button: this is its Deep sea trawling
  (15435465), while its Trawling net (15434851) has a warning first.
- **The cargo hold** refuses whoever works a net, on their own boat or another's: "You cannot do that while operating a
  boat facility." It is filmed on opening the hold (`w-AbsPku-TM` 309). That it comes on the click, for Open and for
  Deposit-all, and that the work goes on is inferred from the same line at the helm (rsprox 948 tick 1800, 1004 tick 5593).
- **Ironmen.** An Ironman works a boat's nets only after building the best kind on it themselves, except on the
  boats of their Group Ironman group; an ordinary group shares nothing. Others' fish stay out of an Ironman's
  hold. An Ironman aboard someone else's boat is asked before their fish go into that hold.
- **Sequences.** Nobody recorded a player at a net, so they play what crewmates do: the raised net's idle
  (13452 or 13475) and the pull of a lowered one (13451 or 13474) every tick, and at a shoal the pull on two
  ticks a roll. What the player starts on a tick, such as eating or cutting a fish, shows in its place. Fishing
  enhancers such as Rada's blessing do nothing at the nets (Wiki, Fishing enhancers 15335618).

### Crewmates

Code: `crew/Trawl.Crew.js`; tests: `server/tests/sailing-trawling-crew.test.cjs`.

- A crewmate with the net's Deckhandiness (rope 1 to cotton 4) rolls every five ticks at a flat 4% (Wiki, Deep sea
  trawling/Strategies 15418031). The captain gets a share of the net's Sailing XP a roll, with "You gain some experience by watching your crew
  work." every 25 ticks (`w-AbsPku-TM`): 70% at Deckhandiness 4, which is the Wiki's 10.5 and 5.2 with a cotton net.
- What they catch goes into the captain's nets, rare fish and all, with the captain's bait and the boat's keg. It
  gives no Fishing XP, paint, pets or clue bottles. A rare fish of theirs fills the captain's Collection Log.
- The captain lowers and raises their net from the side panel, which says "Cabin Boy Jenkins lowers the net...".
- Whose roll meets a shoal's new depth first decides the lines. This is inferred, and one video does not fit it: in
  `milPBoWij0E` (26 November 2025) at 48 a blue line comes with nobody but the crew at a net. The captain's own gets
  the blue line. A crewmate's gets the red one at once, or the blue one with their name when the shoal came to their
  net's depth (`w-AbsPku-TM` 155, 273 and 285, `OzvQgErl4Gg` 89).
- They pull the net on the tick a shoal comes into reach, and on the next pull again and roll. At the wrong depth
  they call out with each roll (907 ticks 1548 to 1584, `E6_TMkNIGV0` 361): "This net doesn't look like it's at
  the right depth, Captain." Jolly Jim has two more lines in his transcript, at work and on a catch.
- A player who takes a net a crewmate works sends them off it. A net a player works is refused to them: "A player is
  already working at that facility."

### Rare rolls

What a player's own roll can bring besides the fish:

| Roll | When | Chance |
| --- | --- | --- |
| Rare fish | a catch | giant krill and haddock 1/2,000, yellowfin and halibut 1/4,000, bluefin and marlin 1/6,000; shimmering 1/1,000, glistening 1/2,000 and vibrant 1/3,000, then its species by the shoal's table |
| Angler's paint | a catch | 1/18,000, or 1/16,200 at a mixed shoal |
| Heron | a catch | 1 in the fish's base less 25 a Fishing level |
| Clue bottles | a catch | by the same base (`ClueBottles.Fishing.js`, asked over `fishing:clue-bottles`) |
| Soup | every roll | 1/360,000 |

- A rare fish comes in place of the others, alone, whatever the net or its depth. The keg can double it. It
  goes into the nets, and into the Collection Log at once, for one even when there are two.
- Its Fishing XP is its own, read off the videos: giant blue krill 40 (`EMqawMDrDiY` 464), golden haddock 45,
  orangefin 50, purplefin 60 and swift marlin 65 (`AF-0a3ZmlOE` 754, 910, 1138 and 1059). Nobody filmed a huge
  halibut's; 55 follows from the others.
- Paint goes to the inventory. The lines come in the order of `EMqawMDrDiY` 466 and `x0dNC52h7k8` 8: the keg's, the
  Collection Log's, the paint's and then the catch.

### Lines

Word for word from the videos. Green is `229628`, red `ff3045` and blue `3366ff`, the colours of
Sailing's other lines in the recordings. Catches are on the spam channel, since they are missing where
Game is set to Filtered.

- "You begin operating the trawling net...", then the net's depth in green or red, or that it "will need
  lowering to begin catching fish from any nearby shoals.", or nothing without a shoal.
- The shoal's change of depth is blue and comes with the player's next roll; the red line follows on a
  later one if the net is still at the wrong depth, once (`w-AbsPku-TM` 155 to 157).
- "You catch a orangefin!" has no "an": the Wiki marks it as the game's own.

Ours, where no source has it:

- Crewmates' share of the XP at Deckhandiness 1, 2 and 3 is 40, 50 and 60%, as when they trim the sails; the Wiki
  says only that it grows with Deckhandiness.
- Crewmates fish only what the captain has the Fishing level for, as they salvage only what the captain can. That
  the captain needs the net's Sailing level is Jagex's (news of 7 January 2026).
- Everyone at a net at the wrong depth gets the red line with a roll of their own, whoever moved it, and the captain
  gets it for a crewmate's: the rolls of all of them are halved.
- A boat boarded again, or logged in on again at sea, has its nets raised, since it is a new boat every time. Crewmates go
  back to theirs but catch nothing until the captain lowers them.
- Jolly Jim talks at work on one roll in 72, as often as a crewmate at a salvaging hook. At the wrong depth he calls
  that out instead, as the others do, since one line at a time shows over a head.
- Paint caught with a full inventory lands on the deck, as other rare finds without room do here.
- The order after a success: the wrong depth halves the catch first, then bait, then the keg. Bait before the keg gives
  the Wiki's table of a baited catch, and halving first leaves what the two add a whole fish.
- Numbers in the collecting dialog are words up to ten, since six is one and 17 is not.
- What follows "If you leave, they will be discarded.": a question with two answers, so that a misclick loses nothing.
- The net's own Lower and Raise work for whoever stands by it, working it or not, since the net has the options for
  everyone.
- The lines for a Sailing or Fishing level that is too low, an Ironman's refusals, an empty net, a net that
  goes no deeper, a single fish and a boat with one net are worded after the game's nearest ones.
- The side panel's `sailing_boat_facility_lockedin` (19105) stays 0 at a net. No recording shows its value,
  and the client reads only the helm's and the cannon's.
- The logout button does not put an Ironman's fish into another player's hold: they never go in unasked.
- A captain who goes ashore or logs out takes the boat with them, so the fish in their guests' nets are lost
  too, without a line. No source shows what the game does there.
- The nets rest from the click that takes a player ashore until they land, a castaway's thanks included, or stay aboard after
  all: their own net, or every net of the boat for its captain. What came up then would be lost after the question was asked.
- A server that shuts down first puts everyone's fish into the hold by the logout button's rules, without a line, since
  its players did nothing to lose them. No source shows what the game does at a restart.
- A catch for which the nets have no room gives no Fishing XP, no paint and no pet or clue bottle roll. The Wiki
  has only its line and the lost rare fish; the rest follows the live bug above, which stops at the same line.
- A Group Ironman's group may put their fish into that boat's hold, as the group shares what it owns.

## Chum stations

The chum station, the advanced one and the spreader; a boat has one. Code: `Chum.Trawling.js`,
`ChumCut.Trawling.js` and `crew/Chum.Crew.js`; tests: `server/tests/sailing-chum.test.cjs`.

- **Baiting.** Operate spreads one offcut into the shoal nearby, and whoever did it catches more until the
  shoal next stops: one offcut a stop, and each player for themselves (Wiki, since 15 July 2026). Giant krill,
  haddock and yellowfin take either kind and halibut, bluefin and marlin only fine offcuts; a mixed shoal goes
  by the species it was. The basic station spreads no fine ones. Without a shoal in reach: "There are no nearby
  shoals to bait." (`BGE2sEDJqII` 214).
- **Where the offcut comes from.** The player's inventory first (`milPBoWij0E`, 26 November 2025, 52 to 53: 492 carried, then
  491), then for the captain the hold, at all three stations. Each station's Wiki page says that its offcuts are "stored in a
  cargo hold"; the game's own description says so only of the spreader (cache; Wiki, Transcript:Boat schematics 15230651).
- **Reach.** The same eight tiles as a net's, from the station's own tile: in 907 the crewmate's first bait falls on the
  tick the net beside it first reaches the shoal (3881). That both share the rule is inferred.
- **How long.** A crewmate baits a shoal they meet on its way and again on the tick after it stops (907 ticks 3881 and
  3885), and not as it leaves, so bait is taken to last from one stop to the next. What a player spreads on that tick
  counts for the new stop.
- **Levels.** The station's Sailing level, and Fishing 64 for the basic one and 68 for the advanced (Wiki, their
  pages). The spreader's page names no Fishing level.
- **Cutting.** A raw fish used on the station cuts all of its kind the player carries, two, three or four a tick by the
  station and never more, with one Cooking XP drop for each lot (`60dQi92DAH4`, 4 December 2025, 129; `P27vxnrrLTI`,
  5 April 2026, 425). What each fish gives is the knife's ([cooking.md](cooking.md)). A secondary is rolled once a lot and pays for
  every fish in it (Wiki, Chum station 15369742). It leaves a crewmate at the station to their work (`P27vxnrrLTI`).
  Sequence 13137, restarted each tick, is inferred: it fits the filmed chop best.
- **Crewmates** bait for the captain with offcuts from the hold and choose the kind the shoal takes. Without any they
  ask for them every 11 ticks (`w-AbsPku-TM` 56 to 168). They play 13436 with sound 2444, as recorded (907). The order to
  one names no side, as a net's does: "Jobless Jim, take control of the advanced chum station!" (`6JUnwo6c70g`,
  10 April 2026, 2368).

Ours, where no source has it:

- A guest's offcut comes from their inventory only, since they cannot open the hold.
- Only the captain is told of a crewmate's bait, since it counts for them alone. A guest was told too while bait was the
  whole boat's (`P27vxnrrLTI` 398, before 15 July 2026).
- Baiting leaves a crewmate at the station to their work, since it is a single action that holds nothing. It ends the
  player's own other work, and a refused bait ends nothing.
- The lines for a second offcut, for having none and for levels that are too low, worded after the game's nearest ones.
- Cutting at a station ends the player's work at a net, a hook or a cannon, sorting salvage and a line that is out, and each
  of these ends the cutting: all of them take the player's hands. An attack ends the cutting too, as it does a knife's.
  Baiting and eating do not. A knife does not end the work at a net (`_sWbT4kc-DU` 221 to 236).
- A crewmate on the station needs the captain to have its Fishing level too; the Sailing level is the Wiki's. One on
  the basic station says that there are no offcuts also beside a shoal that wants fine ones, which it cannot spread.
- Jolly Jim, whose transcript has a line for the station, says it about once in 360 ticks by a shoal, as often as one
  at a salvaging hook talks.

## Fish crates

Ten of one deep sea fish in one slot. Code: `Crates.Trawling.js`; tests: `server/tests/sailing-crates.test.cjs`.

- **Icing.** Ice coolers used on camphor crates make up to ten empty fish crates at a use, at once and with no box or
  animation (`QWWRnVCkE3Q`, 22 May 2026, 1118). "You pack some ice into the crates, making them suitable for holding deep
  sea fish." (`jQSgW57nehw` 1242, with Game on) is on the spam channel, since the other video has Game filtered and no line.
- **Packing.** A raw fish used on the empty crates fills one with ten of it (`ZK0lDdHe2es`, 23 May 2026, 73). With
  fewer: "Deep sea fish can only be stored within the crate in sets of 10." (`ZK0lDdHe2es` 108, `jQSgW57nehw` 1230).
  Fish sent from the nets to a hold with empty crates in it are packed by tens, the rest as they are (Wiki, Fish crate
  (empty) 15349966).
- **Emptying.** With the bank open: "You empty 10 raw marlin into the bank." (`_sWbT4kc-DU`, 12 May 2026, 396). Near a
  bank with it closed: "You empty the crate and receive 10 raw bluefin." (`QWWRnVCkE3Q` 1329). Ashore, a crate used
  on a bank booth, a banker or a bank chest is emptied as by its option (Jagex's news of 18 March 2026;
  `BankBooths.plugin.js` asks over `bank:item-used`). Away from a bank: "This
  crate can only be emptied at a bank." (`BGE2sEDJqII`, 10 December 2025, 196), as the Wiki has it too. What has no room
  stays in the crate, and it is one Empty a tick (`sCZ3GxKuYZw`, 8 March 2026).
- **Unlike the Wiki: the camphor crate comes back with the bank closed.** The Wiki says that "if emptying the fish crate
  otherwise, the crate will be lost" (Fish crate (empty) 15349966, Fish crate (marlin) 15209239). That sentence is of
  3 February 2026 (15119426 and 15119446), cites no source and has not been touched since. The videos are newer. The same
  player empties full bluefin crates with the bank closed in two sessions six weeks apart, both on a deck at Deepfin
  Point's dock (`6JUnwo6c70g`, 10 April 2026, 2566, and `QWWRnVCkE3Q`, 22 May 2026, 1329), and has the camphor crate after it
  both times. Another player's full crates, emptied step by step for want of room, all come back too
  (`sCZ3GxKuYZw`, 8 March 2026), which is all that the Wiki's own bug note of 4 March 2026 (15142598) covers. The game may
  have changed since the sentence was written; no update post that was read says so.

Ours, where no source has it:

- Near a bank is within sixteen tiles of one, the reach a deck has to a banker ashore. `6JUnwo6c70g` is refused off
  Deepfin Point (2557) and empties its crate beside the dock (2566), up to sixteen tiles from the bank chest. The question is
  `league:near-bank`, which the LeagueMode plugin answers: without it Empty needs the bank open, or the crate used on a bank.
- A part-emptied crate does not go into a cargo hold, which keeps only ids and amounts and would lose its fish.
- Emptying or icing without room says "You don't have enough inventory space.", as the nets do here, and emptying
  into a full bank the bank's own "Not enough space in bank.".

## Fathom stone and pearl

Code: `Fathom.Trawling.js`; tests: `server/tests/sailing-fathom.test.cjs`.

- **Locate-shoal** asks which kind of shoal, at the stone, and says where the nearest of it is: "The closest marlin shoal
  is located to the south west." Without one in range: "There are no marlin shoals within range of the fathom stone."
  (`w-AbsPku-TM` 0).
- **Quick-locate** looks for the kind last chosen, or for the nearest of any, from anywhere aboard and without letting go
  of a net or the helm (Wiki, Fathom stone 15287058). For any it says "The closest shoal is a yellowfin shoal. It's located
  to the west.", and the next one "The closest yellowfin shoal is located to the west." (`BGE2sEDJqII` 116 and 119), so the
  kind it found is taken to be the one remembered. The varbit is 19144.
- **The pearl** also shows an arrow on the minimap (Wiki, Fathom pearl 15411020), until its Deactivate.
- **Levels.** Neither takes a Sailing level to use: they are support facilities since the update of 13 May 2026. The
  stone's page still says that a boost has to last.
- Sequences 13438 on the stone and 13439 on the player go with Locate-shoal. That is inferred from their names.

Ours, where no source has it:

- They look 128 tiles far. In `w-AbsPku-TM` a boat on a marlin shoal's route is told that there is none within range, and
  those routes are 227 and 260 tiles across; this is about half.
- The menu is the game's usual list, with the six kinds and the three mixed ones and a title of our own, since nobody
  filmed it.
- The arrow follows the shoal while it is in range, since a fixed one would be wrong within a few ticks. The Wiki says
  only that it shows where the shoal is.
- "There are no shoals within range of the fathom stone." when there is none of any kind: the line for one kind, without
  its name.

## Rod fishing a shoal

Code: `RodFish.Trawling.js`; tests: `server/tests/sailing-rod-fishing.test.cjs`. No recording or video shows it.

- Rod-fish on a shoal takes a fishing rod, the shoal's Fishing level and an offcut its fish take, carried or in the tackle
  box (Wiki, Fish offcuts 15438131). It rolls every five ticks by the rod's chart on the shoal's page. A catch is one
  fish for one offcut and a fifth of a net's Fishing XP (Wiki, 15435465 and the shoals' pages). The angler's outfit does
  nothing for it (Wiki, 15364993), nor do Rada's blessing and spirit flakes (Wiki, Fishing enhancers 15335618).
- Its rolls go by the skilling timer that Fishing, Mining and Woodcutting share, exactly as those of a rod ashore
  ([fishing.md](fishing.md); Wiki, Tick manipulation 15398541, which does not name shoals).
- It rolls the rare fish, the pets and clue bottles as a net does, and never Angler's paint (Wiki, 15435465).
- At a facility: "You can't rod fish from a shoal while locked into a facility." (rsprox 3467 tick 13059).

Ours, where no source has it:

- The other lines, boxes, sequences (622 and 623) and the sound are those of a rod at any fishing spot here.
- Casting ends sorting salvage and cutting at a chum station, which are done with the same hands but lock nobody in.
- A salvaging hook counts as a facility from the cast on, not only once the side panel shows the player at it, since they
  hold it from then on.
- The line is lost when the shoal is more than twelve tiles off, as far as its option can be used from.
- Plain offcuts go before fine ones, as in Barbarian Fishing.
- A rare fish gives a fifth of its Fishing XP too, as the other fish do.
- Catches go into an open fish barrel, as any raw fish does.
