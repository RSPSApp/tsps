# Deep sea trawling

Shoals of fish swim fixed routes at sea, and a boat near one catches from it
([Wiki: Deep sea trawling](https://oldschool.runescape.wiki/w/Deep_sea_trawling), revision
15435465).

Plugin: `server/plugins/skills/sailing/Trawling.Sailing.js`, with its units in `trawling/` and its
data in `data/shoals.json` and `data/shoal-routes.json`. It runs while the `Sailing` plugin is on.

## Sources

- **rsprox** recordings from <https://rsprox.net/database>, revisions 235 to 238: 48 of them show a
  shoal, 207 times in all.
- **The Wiki**, each shoal's page: giant krill 15357661, haddock 15369366, yellowfin 15357663,
  halibut 15357664, bluefin 15357668, marlin 15436518, shimmering 15357659, glistening 15357658 and
  vibrant 15357660.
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
  after they stop, yellowfin and halibut come up to shallow and bluefin and marlin swim to shallow
  or deep; halfway through the stop plus a tick they are back at moderate depth. Each change plays
  sequence 13430, 13431 or 13432 on the ripples, its silent twin on the fish and area sound 2163.
  Whoever comes into view later sees the shallow look until the next change, since live sends no sequence with a
  shoal, not even with one at a stop (1037 tick 641).
- **Mixed shoals.** On the last tick of a stop one shoal in ten turns into the mixed kind of its
  species for the next two stops: giant krill and haddock shimmering, yellowfin and halibut
  glistening, bluefin and marlin vibrant. The fish get a second model at once, the loc changes on
  the ripples' next two-tick turn. Route, stops and depths stay the original's.

Ours, where no source has it:

- A bluefin, marlin or vibrant shoal dives as often as it comes up; the Wiki says only "either".
