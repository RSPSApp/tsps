# Trouble Brewing

Code: `server/plugins/minigames/TroubleBrewing.plugin.js` and `server/plugins/minigames/troublebrewing/`.

## Waiting rooms

The two rooms are the halves of the building south of the lobby: Fancy Dan's red one in the west (x 3803-3812), San Fan's
blue one in the east (x 3813-3822), both y 3010-3019, each with a door on its outer wall.

- Joining the blue team puts the player on 3820,3016 (rsprox recording 1849 tick 399, by Honest Jimmy's Join-Team).
- Ours: the red team's tile is the mirror image, 3805,3016. No recording of it was found.
- Ours: the door gives up the place and leads to the lobby at 3812,3027.
- Ours: a player who leaves the room another way, as by a teleport, gives up their place too.
- A player saved in a room by a server stop has lost their place, so a login there puts them in the lobby too.

## Water pumps

Each team's base has a water pump (`brew_water_pump`, loc 15936): blue at 3807,2954, red at
3806,2997. From rsprox captures (recording 1849, Leagues V, ticks 730, 1041, 1050 and 1362):

- Bucket on the pump: the first bucket fills on the tick the player arrives, with
  `human_pickuptable` (832), synth 2609 and the spam message "You fill the bucket.". Each
  further empty bucket fills one per tick with the same animation and sound but no message,
  until none are left. The filled bucket stays in the empty one's slot.
- Bowl on the pump: "That bowl is too small to hold a useful amount of water, try a bucket
  instead." and nothing changes.
- Ours: the other team's pump does nothing (not captured), like the other team stations.
- Ours: the watering hole still fills every bucket at once (not captured).

Your own team's bucket goes on to `plugins/world/WaterSources.plugin.js`, which fills every
water source this way; Trouble Brewing claims the pump only to refuse a bowl or the other team.

## Brewin' guides

Eight guides lie around the minigame, six by the lobby and two in the arena. They are display copies (item 8990): the
real guide (8989) is never on the ground in the recordings. From rsprox recording 1849 (ticks 432-434):

- Take gives a real guide with `human_pickupfloor` (827) and synth 2582 at delay 30, and the copy stays.
- A second Take during the two ticks of the pickup animation does nothing, as with the Brine Rat Cavern's rope. No recording shows
  two guides taken that close together, so the pause is ours.
- Telekinetic Grab is refused. The Wiki says grabbing one was a short-lived bug in March 2022; it gives no message, so
  ours has none.

The spawns come from `server/scripts/import-osrs-ground-spawns.mjs`.
