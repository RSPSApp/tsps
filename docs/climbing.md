# Ladders, stairs and gangplanks

Where a ladder, staircase, trapdoor or gangplank leads is worked out from the cache's own map data. There is no list of coordinates. The code is `server/plugins/objects/Ladders.plugin.js` (the handlers) and `server/plugins/objects/ClimbLinks.js` (where they lead).

## How a destination is found

1. **The other end:** an object with a climb option in the opposite direction. For example, a Climb-up staircase pairs with a Climb-down one above it, and a trapdoor with the ladder below it.
   - **The plane above or below:** it is looked for there first, within a few tiles of the clicked object.
   - **Underground:** ladders and trapdoors on the ground floor lead 6400 tiles north, on plane 0, where OSRS keeps the area below. Going up from underground, the surface is checked first. Lumbridge castle's trapdoor at 3209,3216 opens over the cellar ladder at 3209,9616.
2. **The landing tile:** a walkable tile next to the other end, on a side it can be used from. That's its access mask and rotation, the same reach check object clicks use. Where several qualify, the one nearest the tile the player climbed from is used.
3. **Top-floor / Bottom-floor** (Lumbridge castle's staircases): the chain of staircases is followed to the last floor.
4. **Gangplanks** ("Cross" on both halves): between a dock (plane 0) and the ship's deck beside it (plane 1). The other half is the gangplank of the same name on the other plane. The landing carries on in the direction of travel, onto the deck or back onto the dock.

If the map has nothing at the other end, the click does nothing.

## What is covered

- **Names:** Ladder (and "ladder"), Staircase, Stairs, Steps, Trapdoor, Manhole, Spiral staircase, Vine ladder, Ship's ladder, Bamboo Ladder, Metal/Iron/Rope/Stone/Copper/Tower/Boney/Troll ladder, Kings' ladder, Ladder top, Rope, Climbing rope, Escape rope, Anchor rope, Rope anchor, Stairs up/down, Wooden Stair, Stone/Crystal/Crypt staircase, Broken stairs, Cellar stairs and Stairwell.
- **Options:** Climb (goes the one way it leads, or asks: see below), Climb-up/Climb-down and their spellings (Climb up, Climb Down, Walk-up, Walk-down, Ascend, Descend), Top-floor, Bottom-floor, and a gangplank's Cross.

These come from a survey of every placed object in the cache with a climb option.

## A plain "Climb"

- **With Climb-up and Climb-down beside it** (the middle of a flight, like Lumbridge castle's first floor): the click asks which way. Live asks there too, and only there. `Ladders` asks in live's words:

  | Loc | Question | Options | Recorded |
  | --- | --- | --- | --- |
  | Staircases | Climb up or down the stairs? | Climb up the stairs. / Climb down the stairs. | 16672: rsprox.com 3fb34705@4338 (revision 241, Deadman world 345), 9ec5d04b@221 (revision 242, normal world 443), cc6a4a26@906 (revision 242, normal world 342); the house's 13503: rsprox 3121@4055 (revision 232, normal world 367) |
  | Ladders | Climb up or down the ladder? | Climb Up. / Climb Down. | 16684: rsprox 2818@182 (revision 230, normal world 367); 12965: 3181@1221 (revision 232, normal world 367); 10177: 3433@115 (revision 235, Grid Master world 679) |
  | The Grand Tree's first floor (56233) | as a ladder | and "Climb all the way up." | 1151@89 (revision 237, Leagues VI) |
  | The Wizards' Tower (12537) | Which way do you want to go? | Up / Down | 1693@4406 (revision 226, normal world 367) |
  | The Wilderness' spiral stairs (14736) | Select an option | Climb up / Climb down | 463@3 (revision 233, normal world 367) |
  | The Dark Warriors' Fortress' ladders (14747) | Select an option | Climb up / Climb down | rsprox.com 387b0757@4027 and c16ac862@2212 (both revision 241, Deadman world 345) |
  | The Dark Wizards' Tower (11889) | Select an option | Climb up / Climb down | rsprox.com 6b502198@3585 (revision 243, normal world 591), e0026b10@1505 (revision 243, normal world 425), b85fec74@1655 (revision 241, normal world 662) |
  | The Lighthouse (4569) | Select an option | Climb up. / Climb down. | rsprox.com 1a591ab3@931 (revision 243, normal world 348), in the copy its quest uses |
  | Fortis' wooden stairs (52631) | Climb up or down the stairs? | Climb up. / Climb down. | 1162@8636 (revision 237, Leagues VI) |

  Both sites were searched by loc id on 2026-12-25 for all 180 loc ids with a plain "Climb"; 102 are recorded. The question comes only at locs with the three options, and there are 32 of those:
  - **12 are recorded asking**, in the words above: the ones in the table.
  - **8 are recorded without the question**, as players there took Climb-up or Climb-down: 2609, 11792, 13505, 16676, 22433, 52619, 56232 (the Grand Tree's second floor) and 60021.
  - **12 are in no recording:** 6262, 8745, 8956, 11791, 17027, 17121, 24248, 24249, 31612, 35389, 48042 and 52618.

  Ours: without a recording of its question, a staircase or ladder asks as its kind does. Anything else, a rope, keeps "Which way would you like to climb?".
- **As the only option:** the click goes the one way the stairs lead, without a question, as live does (rsprox 1049, 1702, 2320 and 3013). `ClimbLinks.directions` finds that way. It looks both up and down for the other end, and an end counts only when it leads back to the clicked loc. Otherwise the foot of the next flight, a few tiles off, would look like a second way.
- **Falador Party Room's two staircases** (24248 and 24249) ask as well: up to the bar, or down to the Old School Museum. The museum isn't below them on the map, so `Stairs.PartyRoom.js` claims their Climb and asks the question itself, in live's words: "Climb up or down the stairs?", "Climb up the stairs.", "Climb down the stairs." (rsprox.com 9ec5d04b6f074fdba0f1d55610584e71, revision 242, normal world, tick 221, at other stairs). The museum's own staircase, between its two levels, is a pair in `climb-links.json`: the levels lie 64 tiles apart on the same plane.
- **When neither way or both ways lead somewhere**, the click still asks. Give such a place a row in `loc-teleports.json` or a pair in `climb-links.json` when a source turns up. What is left, and why:
  - The rope at Weiss (33328 at 2854,3962) belongs to Making Friends with My Arm but does nothing after that quest either. Shortest Path's route data has a way up it, from 2855,3964 to 2853,3961.
  - No source found for where they lead, though players come by: the watchtowers of Pest Control (14296) and Last Man Standing (29092), the stairs in the Theatre of Blood's treasure room (32995), the stairs out of Ghorrock's asylum (49101; the way in is recorded) and the second copy of Lithkren's stairs that Dragon Slayer II uses (32113 at 3549,10410).
  - No source either for two flights on the ships of that quest's sea battle (16945). Nothing lies above them on the map.
  - The raid or quest answers the click itself while a player is in it: the first room's steps in the Chambers of Xeric (29778 and 49999) and the ladder in Movario's base (53892).
  - No way in on this server: an unused copy of the Castle Wars map (4417 to 4420), the 2025 Easter event (56253), a second copy of the Curse of Arrav tomb (55786 at 3765,4713) and a cave beside the skavids' (2825).

## Animation and timing

- **Ladders, trapdoors, ropes:** the climb animation (828 up, 827 down) starts a tick after the op, and the player moves on the next tick.
- **Staircases** (any name with "stair" in it: Staircase, Stairs, Spiral staircase, Cellar stairs ...) and Steps (rsprox 3013, 3250 and 331, and 75 from a Leagues V world): no animation. The player moves on the tick a ladder would start climbing. In the [rsprox captures](https://rsprox.net/database) no staircase without its own entry in the loc teleport data sends an animation: Varrock castle's (11798, local 1001607 and 960), Falador's spiral staircases (local 1002048, 1002089), Varrock's (local 1001527, 1001994), and the Civitas, Keldagrim, Paterdomus, Dark Wizards' Tower and Warriors' Guild staircases. Live moves the player 2 ticks after arrival, as here. The [Wiki's Staircase page](https://oldschool.runescape.wiki/w/Staircase) agrees: "All staircases are climbed at the same speed (as they have no animation for climbing them)".
- **Recorded difference:** Serafina's house stairs in Meiyerditch (`myq4_serafina_stairs_*`, 32560/32561) play the climb animation with a sound and a fade in rec 395 (1 attempt each, teleport at +5). They use the generic climb outside the Taste of Hope step, so here they follow the Wiki and climb with no animation.
- A caller can still choose with `animate: false` or `animate: true` on `ladders:climbUp` / `ladders:climbDown`. The staircases that do animate in live (`myq3_lab_stairs_down`, 827, and the Lunar galleon's) come with their captured animation in the loc teleport data.
- Two more optional fields of the same events are for a loc whose recordings differ from the timing above. Without them nothing changes. Port Piscarilius' manhole and the ladder below it (The Queen of Thieves) use them:
  - `arriveDelay: false`: a player who walked up starts to climb a tick sooner, on the tick a player already beside it would.
  - `onStart`: a callback that runs on the tick the climb animation starts, for what live sends then (the ladder's message). A climb without an animation, such as a staircase, never calls it, and neither does one that is refused or ends before it starts. `onArrival` runs as the player lands, and never if they are moved or die first.

## Captured destinations first

Where the [rsprox capture database](https://rsprox.net/database) shows where a ladder or staircase goes, that wins: the LocTeleports plugin answers `ladders:climb` for it, with the captured destination, animation and timing. This fixes ladders the map gets wrong (a cellar ladder that went up a floor underground instead of to the surface) or can't pair, and a "Climb" that goes one way in the game where Ladders would ask. The same data covers caves, holes and tunnels. See [loc-teleports.md](loc-teleports.md).

## Not covered

These lead somewhere content decides, so they belong in area, minigame and quest plugins (issue #119), unless the captures cover them ([loc-teleports.md](loc-teleports.md)):
- "Enter", "Exit", "Leave-area", "Pass", "Jump" and "Squeeze-through" (cave entrances, portals, agility obstacles, minigame objects);
- trapdoors' and manholes' "Open", which swaps in an open object the cache doesn't link to. The captured trapdoors open as in the game ([loc-teleports.md](loc-teleports.md#trapdoors)), and Varrock's manholes in Misthalin.

## When content knows better

- **An explicit destination:** an area, quest or minigame plugin passes it through `ladders:climbUp` / `ladders:climbDown`. Edgeville, the Varrock sewers, the Wizards' Tower basement, Karamja and King Black Dragon do this.
- **Claiming the click:** a plugin claims it outright with `ladders:climb`. Castle Wars does this for its ladders, and Dragon Slayer for the Lady Lumbridge's gangplanks.

Objects that need a quest in OSRS (for example a Troll ladder, Kings' ladder or Crystal Staircase) can now be climbed wherever the map pairs them up. The quest should claim them when it is implemented.
