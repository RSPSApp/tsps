# Mage Training Arena

The Mage Training Arena is a members' Magic minigame north of the Emir's Arena. This page
records the sources and the parts that are implemented; the code is
`server/plugins/minigames/MageTrainingArena.plugin.js` with one unit per room in
`server/plugins/minigames/magetrainingarena/`, its data in
`plugins/minigames/data/mage-training-arena.json`, and its tests in
`server/tests/mage-training-arena.test.cjs` and, with every plugin loaded,
`server/tests/mage-training-arena-plugins.test.cjs` and
`server/tests/mage-training-arena-rewards.test.cjs`.

## Sources

- [Mage Training Arena](https://oldschool.runescape.wiki/w/Mage_Training_Arena), its room pages,
  [Pizazz points](https://oldschool.runescape.wiki/w/Pizazz_points),
  [Maze Guardian](https://oldschool.runescape.wiki/w/Maze_Guardian),
  [Progress hat](https://oldschool.runescape.wiki/w/Progress_hat),
  [Entrance Guardian](https://oldschool.runescape.wiki/w/Entrance_Guardian) and
  [Rewards Guardian](https://oldschool.runescape.wiki/w/Rewards_Guardian_\(Mage_Training_Arena\)).
- rsprox recording **1757** (1 December 2024, revision 227, Leagues V): a full visit to all four
  rooms. Its Telekinetic section covers five solved mazes, the fifth-maze bonus, the Reset and
  Observe options, the statue's slide, the completion graphics and sounds, and the room HUD; the
  other rooms' sections give their messages, message boxes and sounds (ticks 17466-18251, cited
  in the data file). It is a Leagues V world, so its point and XP messages carry the league
  multiplier (8 times the points, 32 times the XP); the base values below are the Wiki's. Where
  1757 differs from the Wiki otherwise (the Alchemists' reward coins), the Wiki's value is used,
  since a recording from another mode ranks below it (`server/docs/agents/sources.md`).
- The Wiki's ten [Telekinetic Theatre solution maps](https://oldschool.runescape.wiki/w/Mage_Training_Arena/Telekinetic_Theatre)
  and their tile markers supplied the start/goal/player-position data for the five mazes the
  capture does not visit.

## Rooms

| Room | Entry | Scoring | Status |
| --- | --- | --- | --- |
| Telekinetic Theatre | Magic 33 | 2 Telekinetic points + 250 XP per maze; every fifth: 8 points, 1,000 XP, 10 law runes, full run energy | Implemented |
| Enchanting Chamber | Magic 7 | Enchantment points by spell level, doubled on every tenth shape and for dragonstones; orbs pay runes on leaving | Implemented |
| Alchemists' Playground | Magic 21, no coins or coin pouches carried | Alchemist points per 100 arena coins and 2 XP per coin; 10 real coins per 100 deposited over the trip, paid on leaving | Implemented |
| Creature Graveyard | Magic 15, no fruit or bones the spells turn into fruit | Graveyard points per 16 fruit; a rune per point on leaving | Implemented |

No room lets a clue scroll or casket in (Wiki), nor a scroll box, which is clue scrolls in a box.

## Entrance hall and Rewards Guardian

- The four totals show inside the walls, on both levels: 1757 opens them on the first tile past
  the door (t16778), and a normal-world player who walks past the door and round the building
  never gets them (rsprox.com e71d17421bb2438c9afb093e934aac93, t2335-2352). The inner edges are
  the map's collision.
- An Exit Teleport leads to the tile before its own room's portal (1757, five exits, all four
  rooms).
- The guardian's shop opens from Trade-with and from "Can I trade my Pizazz Points please?". The
  hall's totals are not sent under the open shop; the new ones come as it closes. Live sends
  them on a 5-tick timer that an open window holds back (1757 t18268, t18276, t18281), so it may
  be up to 4 ticks later.
- Trade-with before the player has had the hat is a talk, "Have you spoken to my fellow guardian
  downstairs?" (1757 t16829-16836), a little different from the Wiki's Talk-to.

## Telekinetic Theatre

The room has ten fixed mazes across planes 0-2. Each maze has a wall box, a statue start, a
pitfall goal and an arrival tile. `Telekinetic.MageTrainingArena.js` spawns a private Maze
Guardian for the player and slides it with the world's own collision map:

- the cast side is the side of the maze the player stands on (the four sides exclude the
  corners, as on the Wiki);
- a cast slides the statue away from the player until the next tile is blocked; a corner cast
  spends its runes and moves nothing. The guardian waits for Telekinetic Grab's impact graphic
  (80 client cycles after the cast) before it starts moving;
- the statue turns into the moving form and glides at two tiles per game tick (15 client cycles
  per tile), so short and long slides keep the same speed. It then becomes the completed guardian
  at the goal or a statue again;
- recording 1757 sends guardian sound 1666 for each slide (44 times) and sound 1665 for each
  completed maze (five times). The complete sound plays when the statue reaches the goal;
- New-maze is the completed guardian's default action and starts the next arena; Reset returns the
  statue to its start; Observe toggles the overhead camera. All three are used from the room,
  outside the maze, so a guardian-scoped route reaches it across the walls instead of walking the
  player into them;
- leaving or logging out removes the private guardian and resets the maze, but the five-maze
  streak is saved. The streak is what the Wiki says is retained when leaving the arena.

The room HUD is cache interface 198: component 6 is the Telekinetic point total and component
11 is the current streak.

## Enchanting Chamber

- The piles give their shape with the pick sound (2581), one in 32 a dragonstone; a full pack
  gets "You have no space left in your inventory." as a filtered line (chat type 105).
- Any Lvl-1 to Lvl-7 Enchant turns a shape or dragonstone into an orb with the spell's own runes
  and XP. The points are the spell's level, doubled on every tenth shape and for a dragonstone;
  the bonus shape's 2 more come with their own filtered line, "You get 2 bonus points!" (1757
  shows 16, the league's eight times). An enchant on an orb costs nothing: "You cannot convert
  the orbs."
- The hole takes every orb for 20 XP each with sound 1664 and no line of its own; the deposit
  that reaches 20 orbs, and each 20 after, says "You've deposited enough orbs to be rewarded
  additional runes when you leave."
- Leaving gives 3 blood, death or cosmic runes for every 20 orbs, and a message box sums the
  trip: "In this trip you offered 26 orbs and earned 2,528 Enchantment Pizazz Points!", then
  "You've also been awarded 3 death runes!" on a line of its own.

## Alchemists' Playground

- Search takes one item and Take-5 up to five; each item taken is a "You found: Emerald" game
  line. A full pack gets "You have no free space to hold any more items." (105).
- The Coin Collector takes every arena coin with coins_jingle_1 (2114): an Alchemist point per
  100 (the rest a chance of one more) and 2 Magic XP a coin. Its message box gives the points,
  the XP and the reward so far: the Wiki's 10 real coins per 100 deposited, counted over the
  trip. 1757 promises a coin per 10 instead, 57 for 572 coins and then 160 after 1,033 more,
  where the Wiki's rule gives 50 and then 160 for the trip's 1,605.
- Leaving pays the arena coins in without the box, takes the room's items and coins without a
  word, and pays the reward: "You've been awarded 160 coins straight into your bank as a
  reward!" An Ultimate Ironman gets them in the pack (Wiki), with no line.

## Creature Graveyard

- Every bone taken from a pile plays the pick sound (2581).
- The food chute's deposit is a message box, "Congratulations - you've been awarded a rune and
  extra magic XP." (or "2 runes"), as is an empty-handed one: "You don't have any bananas or
  peaches to deposit."
- Every point earns a rune, given on leaving in turn from water, earth, nature, death and blood:
  1757's 16 points gave 4 water runes and 3 of each other kind. Two ticks after the exit a
  message box sums the trip (not sent to a player who has logged out by then): "In this trip you gave 260 fruit portions and you earned 128
  Graveyard Pizazz Points! You have been awarded 3 blood runes, 3 death runes, 3 nature runes,
  4 water runes and 3 earth runes."
- The falling bones: every 10 ticks 40 open-floor tiles show a bone, and a player still on one 3
  ticks later takes 2 damage with human_hit_1 or _2 (518, 519; delay 20). A player with the
  message box (229) still open takes none: the Wiki's break of "leaving open the dialogue box
  that appears when depositing fruit". Other chatboxes don't shelter.

## Shared behaviour

- Pizazz points are saved per player in `mage-training-arena:<type>-points`, capped at the
  post-8-May-2024 values (Telekinetic/Graveyard 8,000, Alchemist 16,000, Enchantment 32,000).
  A player already at a room's cap still goes in, warned first with the cap's line (Wiki:
  Pizazz points).
- The Progress hat brightens at 300 of every type and is full at 600.
- Death in a room keeps real items and Hardcore status, removes room-only items and returns the
  player to the hall. A Creature Graveyard death also costs 10 Graveyard points (down to zero).
- Enchanting, Alchemy and Graveyard keep their room items and progress over a logout; the
  Telekinetic Theatre does not, and a player who logs out there wakes in the entrance hall (Wiki).
  So does a player found there without a maze: one saved inside before this rule, or by an
  autosave before a crash.
- Teleports out of the four rooms are refused (Wiki), without a line, as in the other minigames
  that refuse them; the exit portals are the way out.
- The rooms' entry lines are 1757's: the Telekinetic Theatre's and the Alchemists' Playground's
  are game lines, the Enchantment Chamber's and the Creature Graveyard's filtered ones.

## Not established

No capture or Wiki transcript gives these, so they are best guesses:

- the wording of the clue, coin and fruit refusals, the Graveyard's full-pack line, an empty
  Coin Collector or cupboard, the points cap, and the guardians' lines; a refused teleport (none
  was tried in 1757); the warning on going in at the cap, which may be a question rather than a
  line (rsprox.net has "Pizazz" only in 1757);
- the Graveyard's rune order after the first water rune (16 points give the same split for any
  order of the other four), the Enchanting summary with more than one kind of rune, and the
  reward line for an Ultimate Ironman;
- Bones to Bananas' sound (the Wiki's list gives 114 for both spells) and the female hit sounds;
- whether a clue bottle, nest or geode keeps a player out (the Wiki names clue scrolls and
  caskets, and these aren't one until opened, so they are let in);
- live's reward coins in a normal world: the Wiki gives 10 per 100 and 1757, a Leagues V world,
  promised a coin per 10. We follow the Wiki, counted over the trip: the Wiki doesn't say whether
  a deposit's remainder carries over, and 1757's final 160 matches the trip count (per deposit it
  would be 150);
- whether a chatbox other than the deposit's message box holds off the bones (the Wiki names
  only that one, so here none does).
