# Larry's boat

The boat north-east of Rellekka gains Iceberg and Weiss options after the first trip to Weiss.
The map places a multi-loc, so the click can name its parent while the visible child supplies the
option. The same boat definition also occurs at the coast near Weiss.

## Evidence

In rsprox recordings 3282 and 3285 (revision 234, event worlds), Weiss starts with a message box
and fade, places the player on a temporary ship at +2 ticks, lands at (2849, 3968, 0) at +11, and
shows the message again at +12. The temporary ship uses the `my2arm_boatride` overlay and
`journey_number` varp. Recording 1768 (revision 227, Leagues) shows Larry speaking for the
Iceberg option; after continuing, a fade precedes the `peng_ship_journey` interface and the
landing at (2660, 3989, 1). Recordings 1767 and 1768 show three of Larry’s opening lines; their selection weights are not established.
These recordings establish the observed positive trips; they do not establish the first unlock.

The return is recorded once: rsprox 227/910597 (the same trip as local 1000564), revision 227, a
Leagues world, the click at tick 21746. Counted from the click on boat 21177 at (2843, 3967, 0):

- +1: the message box "You navigate Larry's boat back to Rellekka...", song 203 (My Arm's Journey)
  and the fade out;
- +2: the temporary ship at (3064, 3208, 1), `journey_number` -2, `my2arm_boatride` open and the
  side tabs closed;
- +11: the landing at (2706, 3735, 0), `journey_number` back to 0 and the side tabs again;
- +12: the message box once more, with its Continue, and the fade back in.

No sound is sent at any of these ticks, where the way out sends 717 and 2841. The `larry-rellekka`
route plays this in the `larry_weiss` style, with its own message, direction and landing, and
`"sounds": false`. The trip does not depend on the game mode; no recording of it from a normal world,
or from a later revision, was found.

A death on the way, in either direction, ends the trip: the overlay and message box close, the side tabs
and controls come back, and the respawn decides where the player is. The other ferries do the same. This
is ours: no recording shows a death on a ferry.

The [Rellekka Wiki page](https://oldschool.runescape.wiki/w/Rellekka) describes this boat below
Weiss as a route to the dock north-east of Rellekka. The return handoff is independent of Cold
War progression and goes through `ferries:travel`, including its travel guards and safe logout.

The [Rellekka Wiki page](https://oldschool.runescape.wiki/w/Rellekka) also identifies the boat
east of the village as the route to the Iceberg. Before the multi-loc changes, its Travel option
uses the existing Iceberg landing. No normal-world recording of this particular option was found.
