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

The return is also recorded: local 1000564 / rsprox transcript 227/910597.txt, revision 227,
Leagues world 412, ticks 21746-21757 (reported in
[PR #8837's review](https://github.com/RSPSApp/tsps/pull/8837#pullrequestreview-6432270881)).
Travel on boat 21177 at (2843, 3967, 0) produces the message box
"You navigate Larry's boat back to Rellekka...", song 203 (My Arm's Journey) and fade at +1.
At +2 the player boards the temporary ship at (3064, 3208, 1), `journey_number` becomes -2,
and `my2arm_boatride` opens while the side tabs close. At +11 the player lands at
(2706, 3735, 0), the journey varp clears, and the message repeats. The `larry-rellekka`
route reuses the existing `larry_weiss` travel style with the recorded return text, direction,
landing and arrival timing; the outbound route keeps its existing behavior. The recording
is a Leagues capture, not a normal-world re-verification. Departure sounds reuse the existing
Larry style; their return-specific timing is not established by the review transcript excerpt.

The [Rellekka Wiki page](https://oldschool.runescape.wiki/w/Rellekka) describes this boat below
Weiss as a route to the dock north-east of Rellekka. The return handoff is independent of Cold
War progression and goes through `ferries:travel`, including its travel guards and safe logout.

The [Rellekka Wiki page](https://oldschool.runescape.wiki/w/Rellekka) also identifies the boat
east of the village as the route to the Iceberg. Before the multi-loc changes, its Travel option
uses the existing Iceberg landing. No normal-world recording of this particular option was found.
