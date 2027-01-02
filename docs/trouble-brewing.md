# Trouble Brewing

Code: `server/plugins/minigames/TroubleBrewing.plugin.js` and `server/plugins/minigames/troublebrewing/`.

## Waiting rooms

The two rooms are the halves of the building south of the lobby: Fancy Dan's red one in the west (x 3803-3812), San Fan's
blue one in the east (x 3813-3822), both y 3010-3019, each with a door on its outer wall.

- Joining the blue team puts the player on 3820,3016 (rsprox recording 1849 tick 399, by Honest Jimmy's Join-Team).
- Ours: the red team's tile is the mirror image, 3805,3016. No recording of it was found.
- Ours: the door gives up the place and leads to the lobby at 3812,3027.
- Ours: a player who leaves the room another way, as by a teleport, gives up their place too.
- Ours: whoever is about to leave as a round starts isn't in it: by a teleport that can't be broken off any more, a death or a
  lost connection. If that leaves a team empty, the others wait on and the 30 seconds begin again. Somebody who presses Logout
  in the last tick is in the round and out of it at once, and it goes on.
- No random events in the rooms or the arena (Wiki, [Random
  events](https://oldschool.runescape.wiki/w/Random_events#Locations_without_random_events)). One that follows a player into a
  room ends there, also when they have just agreed to its teleport.
- Ours: a member of the round who isn't in the arena, on any of its floors, is out of it. The exit portals lead anybody out.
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
- The watering hole on the middle island (loc 15935) fills only the bucket used on it, one a click (Wiki). Ours: it has the
  pump's animation, sound and message, as no recording of it was found.

Your own team's bucket goes on to `plugins/world/WaterSources.plugin.js`, which fills every
water source this way; Trouble Brewing claims the pump only to refuse a bowl or the other team.

## Hoppers

The five hoppers on the top floor of a base take the ingredients. From rsprox recording 1849 (Leagues V, ticks 542-1666), a
blue player's round:

- An ingredient normally goes in the tick after the click when standing at the hopper (ticks 854-855; once two, 856-858), with `brew_use_barley` (4238) and the spam message "You store
  the scrapey tree bark in the hopper." (also "sweetgrubs", "bitternut", "water", "blue water"). The first one in the pack goes,
  whichever was used, and an emptied bucket or bowl takes the first free slot (tick 918: water from slot 15, the bucket in slot 1).
- Water goes on by itself: every bucket from one click, one each two ticks (ticks 1091-1096). The others go in one a click.
- The wrong hopper: "This is not the scrapey bark hopper.", naming the item's own hopper (also "water").
- Something that is no ingredient: "Nothing interesting happens.", at the other team's hopper too.
- Cooking XP is the Wiki's: 200 for a bitternut, 100 for bark, sweetgrubs and coloured water, none for water. The recording is
  from before the cut of 15 January 2025 and has 16 times the 640 and 320 of then, with the league's rate. The Wiki's Hopper page gives 100 for water; the recording has none.
- Ours: the names "sweetgrub", "bitternut", "red water" and "blue water" in the wrong-hopper message.
- Ours: a new click on the hopper starts again a tick later, so clicking pours faster than waiting.
- Ours: walking away or another click ends the pouring, and the other team's hopper takes no ingredient and says nothing.

## Bottles

- A bottle takes 63 ticks (38 seconds on the Wiki; rsprox recording 1849 ticks 2003-2066). It starts on the tick the last thing
  it needs goes in, a log in the recording.
- After a bottle, the next one starts by itself about 34 seconds later (58 ticks). An ingredient or a log starts it at once
  (Wiki), also while the last bottle is still on the belt. Lighting a boiler does not, as the Wiki names only those two.
- A bottle nobody takes breaks when the next one arrives, or after about 34 seconds when none is brewing (Wiki).
- Taking a bottle needs a share in the brewing. What one bottle needs of an ingredient is a share: a bitternut, sweetgrubs, a
  piece of bark, three bowls of coloured water or five buckets of water (varbit 2301 in recording 1849, ticks 849-1666).
- A bottle costs one share, and one more of water when there is any. The Wiki: 25 buckets are three bottles, the first two
  costing ten each, and each bitternut is one.
- Ours: with water and other shares, a bottle costs one of each. The sources disagree: the Brewin' guide says five buckets
  and five bitternuts are six bottles, but in the recording 11 shares, one of them water, are 9 after a bottle. One goes as
  the bottle is stored (tick 2082) and one three ticks later, as varbit 2287 goes back from 2 to 1 (tick 2085). Two for any
  bottle would fit that too, but not the Wiki's and the guide's bitternuts.
- Ours: a player without a share still sees the bottle, and Take does nothing. On live they don't see it (Wiki).

## Rum

Drink on red (8940) or blue (8941) rum, the reward shop's bottles, takes the player back to the lobby: `Rum.TroubleBrewing.js`.
From the Wiki, [Rum (red)](https://oldschool.runescape.wiki/w/Rum_(red)?oldid=15376419) and [Rum
(blue)](https://oldschool.runescape.wiki/w/Rum_(blue)?oldid=15376418). No recording of a rum being drunk was found.

- It needs Cabin Fever, uses one bottle, works up to level 20 Wilderness, and is refused around the minigame.
- The player drinks (`human_drink_red_rum` 4329, `human_drink_blue_rum` 4330), says the colour's line, collapses and wakes up
  outside the lobby. The blue line is "My liver! My liver is melting!", as the game shows it in the page's animation; the page
  types it with other capitals.
- A PvP world asks first, since 3 June 2026. So does a boat at sea, as for any teleport. The bottle goes on the last yes.
- The round's cleanup leaves a player's own rum alone.

The fall and the ticks are inferred from the pages' two animations
([red](https://oldschool.runescape.wiki/w/File:Consuming_rum_(red).gif),
[blue](https://oldschool.runescape.wiki/w/File:Consuming_rum_(blue).gif)), read frame by frame. Seconds are from the first
frame of the drink; where the two differ ours follows the red one, which is newer and has an even frame rate.

| | Red | Blue | Ours |
| --- | --- | --- | --- |
| The fall, with the line | 1.8 s | 1.6 s | tick 3 |
| The screen starts to go black | 3.1 s | 3.0 s | tick 5 |
| It starts to open, the player still lying | 6.1 s | 5.4 s | tick 10 |
| The player stands | 7.9 s | 6.9 s | tick 13 |

- The fall is `human_death` (836): its frames match the red animation's, and it holds the last one for 20,000 client cycles.
- Ours: the landing, unseen in the black, is on tick 8, three ticks after the fade starts, as at a Magic Mushtree.
- Ours: the fades are the Magic Mushtrees' (`fade_overlay` 174, 50 client cycles). Whatever lay over the screen gives way.
- Ours: the player can't walk or be attacked until they stand. A death or another move ends the collapse, and its black, at once.
  After a push on the way they still land in the lobby, standing. A push after the landing gets them up at once, unless it has an
  animation the client shows over the fall.
- Ours: a logout, a lost connection or a server stop on the way leaves the player in the lobby.
- Ours: the landing tile, 3816,3024, is the grouping teleport's.
- Ours: the sound is the standard teleport's.
- Ours: "around the minigame" is the arena, the waiting rooms and the lobby, x 3802-3823, y 3010-3031.
- Ours: the wording of the PvP question, "Teleport to Trouble Brewing on a PvP world?".
- Ours: Telekinetic Grab can't take the bottle on the conveyor belt.

## End of the round

- 10 pieces of eight for each of the team's bottles, and one for each thing put in the hoppers, up to 100.
- 100 Crafting, 250 Cooking and 150 Firemaking XP for a player who put in a whole share of something other than water: a
  bitternut, sweetgrubs, a piece of bark or three bowls of coloured water (Wiki; recording 1849 tick 2425). Winning or taking
  bottles makes no difference.

## Brewin' guides

Eight guides lie around the minigame, six by the lobby and two in the arena. They are display copies (item 8990): the
real guide (8989) is never on the ground in the recordings. From rsprox recording 1849 (ticks 432-434):

- Take gives a real guide with `human_pickupfloor` (827) and synth 2582 at delay 30, and the copy stays.
- A second Take during the two ticks of the pickup animation does nothing, as with the Brine Rat Cavern's rope. No recording shows
  two guides taken that close together, so the pause is ours.
- Telekinetic Grab is refused. The Wiki says grabbing one was a short-lived bug in March 2022; it gives no message, so
  ours has none.

The spawns come from `server/scripts/import-osrs-ground-spawns.mjs`.

## The bot

`trouble_brewing` (`server/plugins/bots/bot-scripts/minigames/TroubleBrewing.BotScripts.js`) walks to Mos Le'Harmless empty-handed, joins the smaller crew with Honest Jimmy, and works a base alone: tools from the bench, logs on and under all three boilers, then water, coloured water, a sweetgrub, bark and a bitternut for one brew after another, up the ladder to the hoppers, and the bottle off the conveyor before it goes stale. No screen shows what is in the hoppers or on the fires, so it counts what it put there itself. Several in one crew each make brews of their own.

- `trouble_brewing_solo`: one player, who waits in a crew until the other side has somebody too.
- `trouble-brewing`: 2 to 16 players in two crews; you can join either.

Where everything is, is `sdk.data.server.bossFight("Trouble Brewing")` (`Facts.TroubleBrewing.js`). Test: `server/tests/trouble-brewing-bot.test.cjs`, a whole game of one against one on three seeds: each collects at least four bottles of the five it brews.
