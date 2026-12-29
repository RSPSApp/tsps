# Wilderness obelisks

Plugin: `server/plugins/areas/WildernessObelisks.plugin.js`, data
`server/plugins/areas/data/wilderness-obelisks.json`.

## The six Wilderness obelisks

Activate sends everyone on the central 3x3 pad to a random obelisk. Teleport to Destination
uses the first activator's saved choice. Each traveller must still be on the pad at landing,
alive, outside another teleport or forced move and free of Tele Block.

After claiming the hard Wilderness Diary reward, Set Destination opens menu 187. Busy turns on
one tick later and clears on selection (RSProx 3930, ticks 304-306). The saved choice remains
the one-based menu row. The client varbit `wilderness_portal_choice` instead follows the stone
numbers. Levels 13, 19 and 50 send 4, 5 and 6 (3889 tick 75, 464 tick 51, 3886 tick 2492).
Levels 27, 35 and 44 use 2, 3 and 1 by inference from the cache stone order.

In 3931, ticks 596-609 and 2239-2252, the stones glow and four sounds play on activation.
The stones return at +10. At +11 the nine tiles show graphic 661 and the traveller gets
animation 3945 and busy. Both clear on arrival at +13. Smoke and sound 1930 in 3886 at
tick 2501 coincide with a random event NPC on that tile and are absent from the other
recorded trips, so the obelisk no longer produces them.

## The house obelisk (superior garden)

`poh_wilderness_obelisk` (31554), from rsprox captures (recording 2884, rev 230, ticks
5582-6180) and the Wiki (Obelisk_(Construction)):

- Its options are lower case: Activate, Teleport to destination, Set destination.
- It takes only its user (the Wiki says it "individually teleports players"). There's no stone
  animation and the destination's stones don't change.
- Every option that teleports first shows the Wilderness warning screen (475). The server sets
  varbit `cws_warning_id` to 7, hides the "Don't ask me this again" toggle (475:13) and sets
  the text on 475:10. "Enter Wilderness" resumes 475:1 with sub 1 and "Don't go" with sub 0
  (clientscript 1437).
- Enter Wilderness: `human_wilderness_portal` (3945) plays at once. Two ticks later the player
  gets the spam line "Ancient magic teleports you to a place within the wilderness!" (for
  Activate too), lands on a tile of the destination's pad, and the animation resets.
- Activate picks a random obelisk: the recording landed on level 44's pad (2980,3867).
  Teleport to destination uses the choice saved by Set destination, the same
  one the Wilderness obelisks use; the recording landed on level 13's pad (3157,3619).
- Set destination and Teleport to destination need the hard Wilderness Diary, as at the
  Wilderness obelisks.

Leaving the house goes through `construction:exit-house` (House.Construction.js), which uses the
house's own `exitHouse`, as the portal nexus does.

Ours (no capture): the refusals without the diary or without a destination reuse the Wilderness
obelisks' lines. Teleport checks (busy, Tele Block) run on the click and again on Enter. The two-tick passage also ends if the player is
blocked, displaced or interrupted. These interruption rules are local safeguards.
