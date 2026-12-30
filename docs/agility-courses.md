# Agility courses added from the Wiki

Courses live in `server/plugins/skills/agility/courses/`, one file each, run by
`Agility.plugin.js`. Levels, XP, pet rates and requirements come from the OSRS Wiki; object ids and
tiles from the rev-241 cache (`yarn dump:loc`); movement from rsprox captures where they exist
(`rsprox_index.py trace`), otherwise it is a guess and says so below.

## The Agility course helper

From rsprox captures (Varrock 339 and 3154, main game; the other courses' Leagues sheets), done by
`Agility.plugin.js` for every course with a `helper` id (the cache's enum 3507):

- A lap's first obstacle sets `helper_agility_highlighted_course` (varbit 13140) to the course's
  id with its first visible step, and runs `helper_agility_start_lap` with a tick clock as it ends.
  A course whose lap starts elsewhere says so with `startsLap` (the Agility Pyramid: the stairs up
  from the ground).
- Every course obstacle runs `helper_agility_add_xp` with the XP it gave, in tenths. A Varrock lap
  sends 135, 230, 190, 280, 100, 245, 45, 35 and 1437: the Wiki's obstacle XP, adding up to 269.7.
- The lap's last obstacle clears the varbit and runs `helper_agility_end_lap` with the clock and
  the extra laps counted (0, or 1 when a lap counts twice).
- The client works out laps an hour from the clock's differences, so the clock counts game ticks
  from 2024 rather than the server's own tick.
- The varbit is not course-only: enum 3507 also lists the Brimhaven Agility Arena (id 2), and the
  arena plugin holds it at 2 while the player is inside (see [Brimhaven Agility Arena](#brimhaven-agility-arena)).

## The loot tracker

Every lap goes in the client's loot tracker with what spawned for it, through
`plugins/interface/LootTracker.plugin.js` ("loot-tracker:add"): cache script 7197
(`loottracker_sourceadd`) with the course's `lootSource` (enum 4976: 22 "Draynor Rooftop Course",
27 "Seers' Village Rooftop Course" ...), the player's next key and category 5, then 7198
(`loottracker_lootadd`) with a mark of grace and 1 when one spawned. From the main-game captures of
rev 241 and 242 (20261109T090342-d73fc6a, 20261108T062407-ae5c1f1, 20261027T185126-57eba26,
20261024T001512-d0ad0dc and more): all 1,976 Seers', Draynor, Falador and Varrock laps sent 7197
after the helper's lap end, and the 427 marks 7198 with it, under the same key. The key counts up
by one an entry, whatever the source (a farming harvest's entry takes the next one), and carries on
across sessions, so it is kept with the player. Only those four courses are captured; the others
use their enum 4976 source with the same category. The Barbarian Outpost has no source in the enum.

## Grace's lap counts (View Laps)

Grace's View Laps opens the longscroll (625) with `longscroll_setup` (418): the title "Agility
Course Lap Counts" and one text, from rsprox captures (233/03247.txt, tick 1985; rec 3247, rev 233).
It lists "Rooftop Agility Laps", the nine rooftops from Draynor Village to Ardougne, then
"Miscellaneous Course:" and fifteen other courses, each row "<course> - N Laps" ("Laps" even for
1; the Brimhaven row has no space before its dash), every row ending in a line break. The counts
are the plugin's per-course lap map (`agility.laps`); the Brimhaven Agility Arena row is the
arena's own tag count (`brimhaven-agility-arena:laps`, the one "Your Agility Arena lap count is: N"
reports). Dorgesh-Kaan, Penguin and Skullball have no lap count here, so their rows read 0 (ours). Toggle Counter only
turns the lap message off; the counts keep going.

`toplevel_mainmodal_open` (2524, [-1, -1]) is sent before the scroll, as in both captures (rec 3247
tick 1985, rec 3248 tick 728). Talk-to's "Can I see how many laps I've completed?" opens the same
scroll on the tick the player continues past their line, closing the chatbox with it (rec 3248
tick 699): its transcript ends in `open_interface` "Agility course counter".

## Grace's Graceful Clothing

`plugins/npcs/GracesGracefulClothing.plugin.js` opens the revision 243 cache's two omnishops, both named
"Grace's Graceful Clothing":

- `rooftops_shop_data`: the six pieces for marks of grace (hood 35, top 55, legs 60, gloves 30,
  boots 40, cape 40) and the amylase pack for 10.
- `rooftops_shop_data_coins`: the same pieces for coins (60,000, 90,000, 100,000, 50,000, 65,000,
  65,000; 430,000 for the outfit) and the amylase pack for marks.

The cache also sets one piece per purchase and makes the pieces unsellable, so Grace no longer buys
them back (Wiki, Graceful outfit, 25 November 2026). The amylase pack still sells, at 80%.

Coins unlock once all six pieces are in the collection log ("green-logged"; Wiki,
[Update:The Graveyard and TFA Tweaks](https://oldschool.runescape.wiki/w/Update:The_Graveyard_and_TFA_Tweaks),
1 December 2026). Until then Trade and Talk-to's "Can I see what you're selling?" open the marks
shop. After that Grace asks "Select an option": "Buy Graceful with Marks." / "Buy Graceful with
Coins." (the live screenshot in issue #7545). The info panel shows the item's examine, as live does
for the hood ("A sign of your grace.").

Not recorded, so ours:
- **Locked coin shop:** no message, Trade opens the marks shop.
- **Unlock varbits:** the per-piece `rooftop_graceful_*_unlocked` varbits (varp `rooftop_general`)
  are not used. No client script reads them; the collection log is the unlock.
  A world with the CollectionLog plugin turned off never unlocks the coin shop.
- **Older purchases:** pieces bought before the collection log counted Grace's shop (PR #7562) are
  not in the log, so those players buy each piece once with marks first.

## Rooftop timing

The captures' patterns, counted from the tick the player arrives (the runner's steps start the
tick after):

- **Which tick is the runner's first:** the server runs an object's op the tick after the player
  arrives, as live does (the captures' `facing` at the loc), so the runner's tick 0 is live's op
  tick. Most rooftop obstacles then wait a tick before their script starts (live's arrive delay,
  where `busy` goes to 1): a leading `{ wait: 1 }`. Varrock's wall shimmy starts on the op tick
  itself (rsprox 20261024T001512-d0ad0dc: `busy` with the run-up, a tick after the last step).
- **The last obstacle of a lap** at Draynor (the crate), Varrock and Falador (the edges) keeps the
  player a tick after the landing, the XP and the lap count; Draynor and Varrock then reset the
  animation, while Falador's landing plays out. Seers' edge ends with the lap (main-game captures
  of rev 241 and 242).

- **Gaps:** the player turns towards the far roof, jumps (2586, sound 2462, both 15 cycles in) two
  ticks after arriving, lands (2588) a tick later and gets the XP the tick after (`gapJump`).
- **Wall gaps:** a jump up the wall (2583 and sound 2468, 20 cycles in) a tick after arriving, the
  grab (2585) a tick later, the pull up the tick after that (`wallScramble`).
- **Hurdles:** sound 1936 with the hurdle (1603, cycles 8-50).
- **Tightropes:** sound 2495 on the first tiles. Draynor's pay on the last tile (the runner's
  `walk` with `arrive: true`); Rellekka's and Shayzien's the tick after.
- **Landings:** a landing on an obstacle's last tick plays out; the runner doesn't reset it.
- **Varrock:** the rough wall's climb (828, 15 cycles in) a tick after arriving, on the roof two
  ticks later with the grab (2585) and sound 2468; three jumps along the clothes line (sound 2461)
  with the line's creak (area sound 413) halfway; the wall's run-up, jump, five holds two ticks
  apart (sound 2459), two side-steps (sound 2451) and the jump onto the roof; the balcony's run-up,
  leap (4789, sound 2461) and grab; the edge's hop (741, sound 2461), jump down and landing with
  the lap.
- **Canifis:** the tree is climbed from 3508,3488 (1765 and sound 1705, 60 cycles in), on the roof
  six ticks later; the first gap has a step's run-up (1995); the pole vault crosses a tile a tick
  from 3482,3481 to 3487,3476, the tiles the captures put the player on, landing on 3489,3476.
- **Rellekka:** the tiles walked in 1885: the first tightrope from 2622,3658, the ledge after the
  second gap to 2639,3653, the last tightrope from 2647,3662 to 2655,3670, and a step west after
  the landing, which comes with the lap.
- **Agility Pyramid** (2932, 1757): the low wall, ledge, plank and gap lines are spam and the
  doorway's is a message box; the low wall (840 and sound 2453, 30 cycles in) a tick after
  arriving, paid three ticks later; the ledge (sound 2451) and the wall gap's hand-holds (sound
  2450, no messages) off six ticks after on; the plank's creak (2470) with its line; the gap jump
  (3067 and sound 2465, 20 cycles in) a tick after arriving, three tiles, paid three ticks later;
  the top's climb (sound 2454) shows the top in an item box a tick later.
  `agility_pyramid_level` follows the floor (1-5) and is 0 again out of the doorway; on floors 1
  and 3 it swaps the static pyramid block for the moving one. Falls set it too, from where they
  land; no fall was captured.
  - **Stairs up** land on a fixed tile per flight, whichever side they were climbed from:
    3355,2833,1; 3356,2835,2; 3358,2837,3; 3041,4695,2; 3043,4697,3. No climb down was captured.
  - **Gaps and low walls** go straight over the loc from the player's side of its footprint (a
    2x2 gap jumped from its corner column still goes over it, 3357,2846 to 3357,2849).
  - **Stone blocks** (Wiki: 12 XP, five a lap) are stepped on, not clicked: an invisible wall
    (`inviswall_serverside`, loc 3550) runs across the middle of each 2x2 block. The tick after
    the player arrives on the near row, `agility_pyramid_tilt_N` (1551-1555) goes to 1, sounds
    1396 and 2455 (25 cycles in) play and the player dives (1115) two tiles on (exact move, 10-30
    cycles); the next tick the varbit is 0 and the XP is paid. A failure, and always a step on
    from the far side, drops the player a floor for 6 (1 backwards) damage (Wiki); neither was
    captured, so the fall's animation (768) and tile are guesses. In the course data these are
    obstacles with `tiles` instead of an `object`, played when a player steps onto one.
  - **Pyramid blocks** (`plugins/areas/AgilityPyramid.plugin.js`) are NPCs 5788 (floor 1, from
    3372,2847 east) and 5787 (floor 3, from 3366,2845 north). They slide out a tile a tick for
    two ticks, with area sound 1395 (range 5) at home, stay out for two more and slide back; every 15 ticks
    on floor 1, every 13 on floor 3. They block players (NPC "full" collision): a walk into one
    waits and goes on once it has gone back, as captured. One that moves onto a player pushes
    them down a floor for 8 damage (Wiki), two tiles on; the push wasn't captured.
  - **Laps** run from the stairs up to the doorway with the floors' obstacles in any order
    (`anyOrder`), so the doorway counts the lap ("Your Agility Pyramid lap count is", as
    captured).
  - **The top's climb** is the Desert diary's medium task "Climb to the summit of the Agility
    Pyramid" (captured).
  - **Checked against the Wiki (2 November 2026):** the doorway's 300 + 8 x level (capped at
    1,000) matches 1757 (948 at 81); the top sells for 10,000 coins flat. The main page's 4-damage
    low wall slip isn't built (no chance, landing or message known). The Pyramid block page says
    both blocks run on 15 ticks; both captures show 13 on floor 3, which is kept.
  - **Simon Templeton** (`plugins/minigames/pyramidplunder/Simon.PyramidPlunder.js`) buys pyramid
    tops for 10,000 coins each (Wiki) through his transcript: his introduction the first time
    (setting `agility_pyramid_simon_named` and `_job`), then the before- and after-sale lines;
    the first sale sets `_job_done`. A top used on him sells them all, or before the
    introduction asks for a chat first (captured).

## Shared obstacles

Some courses share obstacles. A course with `sharesWith: { course, through }` continues a lap that
the other course began, through that obstacle index; when a clicked object belongs to more than
one course, the entry that continues the player's lap is used. A full lap's bonus counts the shared
obstacles' XP once. With `progress: true` in `sharesWith` the shared obstacles also set this
course's `progressVarbit`, and either lap's end clears both (the Colossal Wyrm's: rsprox 1106);
Shayzien's shared obstacles leave the advanced varbit alone (1632).

## What every obstacle and lap does

- **Busy:** an obstacle sets the client's `BUSY` varbit (12393) to 1 as it starts and back to 0 as
  it ends (rsprox 1788, 1885).
- **Full stall:** every course obstacle and shortcut (an `agility` run of the runner) holds the
  player in a full stall from its first tick until they land or the fall ends (Wiki: Animation
  stall, "most agility actions, such as the log balance in the Wilderness agility course"). The
  player can't attack, eat, walk or click anything else meanwhile, and those clicks are dropped, not
  run after the landing: in rsprox 241/1001438 the next Draynor tightrope, clicked four times during
  the first (ticks 19815-19818, busy 19814-19823), only starts on a fresh click at 19828. A timed
  stall (an emote's) holds the last click instead. Hits coming in from others are queued and land
  after the obstacle (Wiki: "Hits are usually queued up on the player, and received only after the
  action is complete"); an obstacle's own fall damage has no source and lands as it plays. A held
  hit still starts the 16-tick logout timer as it comes due (`Combat.markHeldHit`), so an attacked
  player can't log out on the obstacle before it lands (ours: the Wiki doesn't say). Issue 6237: an
  Attack click on the Wilderness log used to start the fight mid-crossing.
- **Run energy:** each completed rooftop obstacle restores 1.5% (150 of 10,000), measured in the
  main-game captures 339 (72 Agility) and 3154 (99 Agility); the server keeps whole percent, so the
  half carries to the next obstacle. The Wiki's pages say 1-2% and "around 2%". Varrock's clothes
  line and wall restore a second 1.5% partway through in the captures; that isn't done.
- **Diary XP:** an obstacle's `diaryXp: { diary, tier, xp }` pays more once that tier is done
  (Wiki: Pollnivneach's drying line 666 with hard Desert, Rellekka's pile of fish 615 with hard
  Fremennik). The lap bonus is worked out from the plain `xp`.
- **Other skills:** `lapSkillXp` pays XP in other skills with the lap (Barbarian Outpost: 41.3
  Strength, Wiki).
- **Diary tasks:** a lap's `diaryTask` line comes before the lap count (1788). Every course with a
  "complete a lap" diary task now sends it: Draynor and Al Kharid (Lumbridge), Varrock, Canifis
  (Morytania), Falador, Seers' and Barbarian (Kandarin), Pollnivneach (Desert), Rellekka
  (Fremennik), Ardougne, Gnome Stronghold and Ape Atoll (Western Provinces), Shayzien (Kourend)
  and the Wilderness course.

## Marks of grace

From the Wiki's [Mark of Grace](https://oldschool.runescape.wiki/w/Mark_of_Grace) page ("Spawning
mechanics" and the despawn rules), run by `rollMarkOfGrace` in `Agility.plugin.js` from each
course's `marks` block:

- **When:** completing a lap rolls for a mark, once 3 minutes have passed since the player's last
  mark. The cooldown counts whole clock minutes (a mark in minute 0 allows the next roll from minute
  3) and is saved, so logging out doesn't reset it. Laps during the cooldown don't roll.
- **Chance:** 2/6 a lap, 2/5 at Rellekka, 2/3 at Canifis and Ardougne. With unboosted Agility 20 or
  more over the course's level, a fifth of that, except at Canifis (a coding error in the game).
- **Diaries:** a missed roll is rerolled at 5%, 10% or 15% at Seers' Village for the easy, medium
  or hard Kandarin diary, and at 25% at Ardougne for the elite Ardougne diary. The cooldown is
  2 minutes instead of 3 half the time at Ardougne (elite Ardougne), and 1 time in 3 at
  Pollnivneach (hard Desert) and Rellekka (hard Fremennik). A reroll's chance isn't cut for
  overlevelling (the Wiki: diary boosts apply after the cut).
- **On the floor:** a mark only its player sees, on one of the course's mark tiles, for 10 minutes.
  Marks on one tile stack and restart the 10 minutes. Time logged out doesn't count: the plugin
  pauses the player's course marks on logout and resumes them on login.
- **Tiles:** every rooftop's `marks.tiles` are the Wiki's spawn spots (Template:Mark of grace
  spawns). Captured exactly: Draynor 3098,3281,3 and 3100,3257,3 (1723, 1718); Falador all five
  (108 marks in 20261025T151131-d73fc6a, 20261027T185126-57eba26 and 20261106T135636-57eba26); Varrock 3186,3395,3,
  3220,3402,3 and 3238,3408,3 (1723, 75); Canifis 3506,3495,2, 3501,3505,2 and 3490,3501,2 (90,
  91); Rellekka 2623,3675, 2628,3652, 2629,3653 and 2642,3651 (1864, 1885); Ardougne 2657,3318,3
  (all ten marks in 787). The rest are the Wiki map's pins with the roof's plane, not checked in
  game; Varrock's pins were a tile off where captured, and so were three of Seers' five: its
  marks fall on 2727,3493,3, 2706,3493,2, 2709,3493,2, 2712,3481,2 and 2698,3465,2 (91 marks in
  20261109T090342-d73fc6a, 20261110T020354-d73fc6a and 20261110T221217-d73fc6a), not the Wiki
  map's 2727,3498, 2707,3493 and 2710,3493.
- **Other courses:** the Wiki gives no roll chance for the non-rooftop courses. Ape Atoll uses 2/25,
  which with the cooldown gives the Wiki's 5-6 marks an hour at 95 laps an hour; the Shayzien
  courses and Werewolf use the rooftop 2/6 (Werewolf's one tile, 3540,9888, is the Wiki's). The
  Shayzien marks spawn only before the courses split (Wiki), so both use the same guessed tiles.
  The Gnome Stronghold and Barbarian Outpost courses (since 8 May 2024) use 1/4 (ours; 2/6 would give
  13-16 an hour, over the Wiki's ranges): worked out with the cooldown, about 11.4-12.3 marks an hour on 40-47
  second Gnome laps (the Wiki says 10-12) and 13.6-14.2 on 29-32 second Barbarian ones (13.5-15). Marks left
  on the floor don't change it: the cooldown starts when a mark spawns. Their one tile each is partly ours: the Wiki's Gnome pin, 2486,3422,
  is blocked in the cache, so the mark lies a tile south of it, before the branch down; for the
  Barbarian Outpost it only says "after the Balancing Ledge", so the mark lies on the tile the ledge
  ends on (2532,3547,1). The laps found in recordings (923339 and 923854, one Gnome lap each) spawned no mark.
  Prifddinas and the Wilderness course give none.

## Shayzien Agility Course (basic and advanced)

- **Shared start:** the ladder, monkeybars and first tightrope belong to the basic course
  (`ShayzienBasic.Agility.js`); the advanced course (`ShayzienAdvanced.Agility.js`) shares them through obstacle 3.
- **Levels and XP:** the Wiki since the 2024 rebalance: basic 1 (153.5 a lap), advanced 45 (507.5),
  and no obstacle fails. Both laps add up from the obstacles alone, with no lap bonus.
- **Captured** (rsprox 1632, rev 226; the only recording): the ladder (reach up, on the platform a
  tick later), the monkeybars (on, about 12 tiles along, off, dropping to 1541,3633 on plane 2,
  with sounds 2474, 2470 and 2473) and the first tightrope (sound 2495).
- **From the cache's platform decking** (`shayzien_agility_decking01` and the tightrope and
  monkeybar pieces), not captured: the bar, both basic tightropes, the beams and the edges.
- **Guesses, to check in game:**
  - the beam swing (the cache has no Shayzien swing; `dorgesh_grapple_swing` is used);
  - where the gap's jump lands (1554,3639) and where the zipline lands (1522,3626);
  - the mark of grace tiles.
- **Diary:** a lap of either course is the Kourend & Kebos easy task. Marks spawn only before the
  courses split (Wiki), so both use the ladder top, the monkeybars' end and the first tightrope's
  end (guessed tiles). 1632 starts with `shayzien_agility_up_progress` at 4 and the shared
  obstacles leave it alone; no other capture reaches the advanced obstacles (searched 2 November
  2026).
- **Progress varbit:** the basic course sets `shayzien_agility_low_progress` to the obstacle the
  lap has reached (1 after the ladder, 2 after the monkeybars, 3 after the tightrope, as captured)
  and back to 0 when the lap is done; the reset is not captured. No cache script or loc reads it.
  The advanced course's `shayzien_agility_up_progress` is not sent: nothing captured it changing.
- **Timing** (1632): the ladder's climb a tick after arriving; the monkeybars two ticks after,
  off the tick after the last bar; the tightrope a tile a tick from the tick after arriving, paid
  the tick after the last tile.
- The start ladder is named "Ladder", so the Agility plugin claims it from the Ladders plugin
  (`ladders:climb`).

## Colossal Wyrm Agility Course (basic and advanced)

- **Files:** `ColossalWyrmBasic.Agility.js` and `ColossalWyrmAdvanced.Agility.js`, with their shared steps in
  `ColossalWyrmSteps.Agility.js`. The advanced course shares the start ladder and first tightrope
  (`sharesWith`, through obstacle 2), and both end on the same zipline.
- **Levels and XP:** 50 and 62, never failed. Per obstacle, the course page's tables since the 2026
  rework: basic 601.6 a lap, advanced 1053.6. (The page's text says 633 for basic, which its own
  table doesn't add up to; the obstacle pages still show the older values.)
- **Obstacles that need no click** (the edges after the first tightrope, the edge after the basic
  rope, the rope after the advanced tightrope) run as part of the obstacle before them, and their
  XP goes with it.
- **Tiles:** each obstacle ends on its termite marker (`varlamore_wyrm_agility_*_termites`), which
  sits where the obstacle drops the player.
- **Captured** (rsprox 1106 and 1108, rev 237, a Leagues world, before the August 2026 rework that
  made the basic course about 25% and the advanced about 40% slower): the start ladder, the edge
  jumps after the first tightrope (a run-up, then six hurdles three ticks apart), the advanced edge
  (a step back, a run-up, three long hurdles), the ropes (`wyrm_agility_ledge_*`), the basic rope's
  long jumps and the zipline (2 tiles a tick, the jump off, the fall and getting up). Timing is
  therefore the pre-rework one.
- **Wiki:** the lines said at the pauses on the last rope (one pause on basic, two on advanced).
- **Guesses:** where the tightropes wobble and the ropes pause, and the advanced ladder's top tile
  (1648,2908; the next recorded step starts beside it).
- **Progress varbits** (1106): `varlamore_wyrm_agility_basic_progress` / `_advanced_progress`
  (11292/11293) follow the obstacle index and go to 0 with the lap; the shared ladder and
  tightrope set both.
- **Termites** (1106, 1108, pre-rework; `plugins/areas/ColossalWyrmAgility.plugin.js`): a lap's end
  may set `varlamore_wyrm_agility_termite_obstacle` (11412) to one of that course's markers (basic
  1-5, advanced 1, 2 and 8-10); a new spawn replaces one not collected, a lap without one leaves
  it, and it is kept across logins. Finishing the obstacle that ends there scoops them ("You
  managed to scoop up N termites!", sound 2581), with an 80% chance of 22-38 bone shards ("You also
  find N piles of bone shards they chipped off!"). Scoops (Wiki): 11-14 on basic and shared
  markers, 16-21 on the advanced ones. The Wiki has no spawn rate, only 5.6 termites an advanced
  lap on average; the spawn chance (about 35%) is worked out from that. Where one obstacle here
  plays two live ones (the first tightrope and its edges, the basic rope and its jumps, the
  advanced tightrope and its rope), termites on the first marker are scooped as it ends.
- **Worm Tongue's Wares** is the cache's omnishop `wyrm_agility_rewards_shop` (Shop option, 1106;
  Talk-to's "Would you like to trade?" too): 100/40/650/900 termites. The graceful crafting kit
  also takes one of each plain graceful piece from the inventory and gives the Varlamore set for
  them, logged in the collection log.
- **Worm Tongue** (1106): the start ladder before a talk with him gives his "You there! Over here!
  Let's have a little chat before you head up there!" (varbit 11354 records the talk). Not done.
- **Not given yet:** the lap loot tracker; the giant squirrel rate is unknown on the Wiki since
  its 2026 change, so these courses don't roll it.

## Werewolf Agility Course

- **Files:** the course is `Werewolf.Agility.js`; the trapdoor, the stick throw, the trainers' lines and
  the Talk-To variants are `plugins/areas/WerewolfAgility.plugin.js`, which reacts to the Agility
  plugin's `agility:obstacle-start` event.
- **Access:** the trapdoor east of Canifis opens and is climbed down only with a ring of Charos
  worn (Wiki); otherwise its werewolf guard refuses. Inside, the obstacles don't need the ring,
  but the trainers call you "human" without it (Wiki transcripts).
- **A lap:** five stepping stones (10 XP each), three rows of hurdles (20 each), a pipe (15), the
  skull slope (25) and the deathslide (200), then the stick handed to the Agility Trainer at the
  bottom ("Give-Stick", 380, and the lap count): 730, the Wiki's lap. All sticks carried go when
  one is handed in (Wiki). The hand-in is a course obstacle done on an NPC (`npc` in the course
  data), so the lap, its message and the pet roll work as on any course.
- **The stick:** the Agility Boss throws it when the first stone is jumped onto ("FETCH!!!!!"), or
  asks "Why didn't you hand the stick over?!!?" if one is already carried (Wiki). The projectile is
  captured (338, `waa_stick_travel`); where it lands, beyond the pipes, is a guess.
- **Captured** (rsprox 366, 1849, 1858; rev 227-231, mostly Leagues): the trapdoor (sound 91,
  "The trapdoor opens..."), the guard's two lines on climbing down, the stepping-stone jump
  (`human_jump_stones`), the hurdles, the deathslide (by the teeth, 5 tiles a tick, its two
  messages and sounds) and the hand-in message.
- **The pipe crawl follows capture 1849.** From the map, not captured: the skull slope climb, and the tiles either side
  of the trapdoor and the exit ladder.
- **The deathslide's failure is a guess:** the Wiki says Agility, Strength and carried weight all
  count, with no formula; it fails on Agility alone here (never from 80), partway down onto the
  spikes for 10-30 damage and 160 XP.
- **Helmet refusal** (1858 ticks 15985-15990): the Agility Trainer (5926, `werewolf_trainer_2`)
  says his line in a chathead dialogue, with chathead sequence 6551
  (`LORE_WOLF_CHATHEAD_IDLE`): "You need to take your headgear off before you try the Deathslide,
  otherwise you won't be able to get a good enough grip with your teeth." (with the Ring of
  Charos; the Wiki's without-ring line is "That headgear won't help you here, human! Take it
  off!", played with the same chathead sequence: no capture covers that variant). The dialogue
  opens three ticks after the click, after the walk to the slide's tile; no slide animation or
  sound plays.
- **Lines (1849, 1858):** the deathslide's grip and landing lines and "You give the stick to the
  werewolf." are spam; the player's yell comes with the slide, two ticks after the grip; arriving
  below the trapdoor says "You climb down through the trapdoor..." (spam). The trainer calls out
  at the pipes, slope and slide, not the hurdles, and his line is "...whiskers plucking!!!!" (the
  Wiki's transcript says "perking"). The stick's projectile flies 30 tiles north of the Agility
  Boss wherever the stick lands (captured landings 3538,9912 and 3543,9911).
- **The stick** goes when the player leaves by the ladder or teleports, even to elsewhere on the course ("The
  werewolf trainer removes your stick as you leave.", 1849 and 910371, on the landing tick), or logs out (Wiki).
- **Not done:** the stick trainer's idle shouts; the Skullball course; putting a logged-out
  player back at the entrance (the Wiki's "may").

## Ape Atoll Agility Course

- **Lap tracking:** Ape Atoll totals advance only after canonical Monkey Madness II completion,
  including completion granted by a game mode ([Wiki](https://oldschool.runescape.wiki/w/Ape_Atoll_Agility_Course#Monkey_backpacks)).
  Course experience and lap events still apply before completion. Existing saved totals and owned
  monkey forms remain intact; totals saved by older versions do not identify pre-quest laps, so
  this change does not attempt historical repair.

- **File:** `ApeAtoll.Agility.js`. The player must be a small or medium ninja monkey or Kruk, which
  the course asks the Greegrees plugin through `greegree:form` ([greegrees.md](greegrees.md)).
- **Requirements (Wiki):** 48 Agility, which a boost can't make up ("Your Agility boost won't help
  you here."). Monkey Madness I up to chapter 2 isn't checked: no quest plugin answers for a
  chapter, and the island can't be reached without it.
- **A lap:** stepping stone 40, tropical tree 40, monkeybars 40, skull slope 60, rope 100, then the
  second tropical tree 0 and the 300 lap bonus: 580. Marks of grace since May 2024, 5-6 an hour at
  95 laps an hour, so 2 rolls in 25 a lap with the 3-minute cooldown ([Marks of grace](#marks-of-grace)).
- **Failing (Wiki):** from 75 Agility (boosts count) nothing fails, and the stepping stone and the
  second tree never fail (15 May 2024). A fall from the first tree, the monkeybars or the skull
  slope lands at the course entrance by the signpost; the rope drops a monkey by the first tree.
- **Without the form (Wiki):** a human slips off every obstacle with "...you're not monkey enough
  to try this!" (on the rope, "You lose your grip on the vine! ...you're not monkey enough to try
  this!", and back to the stepping stone) and takes a little damage. Any other monkey is refused
  with "Only the stealthiest and most agile monkey can use this!". A pet can't cross the rope
  ("Your little friend can't make it over the obstacle...").
- **Tiles from the cache:** the obstacle locs (`100_ilm_*`), the bars between 2752 and 2747 on
  plane 2, the slope's pieces (2744-2746), the rope (4x1 from 2752,2731) and the vines from the
  last tree (plane 1, 2758,2735 to their end at 2770,2747). The tiles between them were walked with
  the agent MCP: a lap loops from the vines' end back to the stepping stone.
- **No capture exists.** The movement and its timing come from the monkey animations' lengths
  (`100_ilm_*`, `yarn dump:seq`); the fall damage (1-3), the fail chance below 75 (the engine's
  linear default), the entrance tile (2757,2745) and the mark tiles are guesses.
- **Human slips:** each obstacle has its own line (the obstacles' Wiki pages), e.g. "The rock is
  covered in slime and you slip into the water... ...you're not monkey enough to try this!"; the
  second tree's is "You jump up to seize the vine... ...and lose your grip!". A lap is the Western
  Provinces hard task. Still no capture (searched by loc, seq and message text).
- **Open question:** the engine cuts mark chances to a fifth 20 levels over the course (68 here),
  so a player who never fails (75+) gets about 1.4 marks an hour, not the Wiki's 5-6. The Wiki
  doesn't say whether the cut applies off the rooftops.
- Recipe for Disaster's Awowogei part opens its hole when this course's rope is swung during the
  quest (`agility:obstacle`); it no longer swings the rope or climbs the last tree itself.

## Prifddinas Agility Course

- **Portals** (rsprox 1149, Leagues VI): the six portal locs are 36241-36246, each shown as the
  "Portal" (36240) by varbit 9298 (varp 2340), and a click names the placed loc; before the
  2 November 2026 audit the course listened for 36240, so no portal could be used. The lap's
  portal shows on the tick the obstacle before it is begun. It is crossed from the tile beside it:
  a turn, a step on, and the teleport the next tick with "You find a crystal shard on your way
  through the portal.", a shard and 81.9 XP (the Wiki rounds it to 82).
- **XP:** a lap is the obstacles' 1285.2 (the last dark hole's 1037.1 is the bonus); 1149 pays
  nothing more with the lap count, which says "Prifddinas Agility Course".
- **Not done:** Ystwyth's lap statistics, the "Lap duration" line (1106/1108/1149 are all Leagues
  VI, so it may be a league feature), Song of the Elves (Prifddinas can't be reached without it).
  Fail damage and landings are guesses (no fail captured).

## Rooftops: audit of 2 November 2026

- **XP since the 8 May 2024 rebalance** (Wiki course tables): Al Kharid 12/36/48/48/12/6/18/36
  (216, confirmed by 1858's `helper_agility_add_xp`), Falador
  11/22/61/27/26/61/53/30/14/13/13/14/241 (586; the captures' `helper_agility_add_xp` gives the
  unrounded 10.7/22.7/60.3/26.8/26.8/60.3/53.6/30/13.4/13.4/13.4/13.4/241.2, which are used),
  Seers' 45/20/20/35/15/435 (570, as captured), Ardougne's last
  gap 625 (889; 787's XP is 18.75x the Wiki's on every obstacle). Each adds up to the lap with no
  bonus.
- **Timing from captures:** Al Kharid follows 1858 (one lap, Leagues V), Pollnivneach 1788 (one
  lap: jumps put the player a plane up while crossing), Ardougne 787 (19 laps, a "Grid Master"
  world; the steep roof ends on 2656,3297, where the last gap is jumped from). Seers' and
  Falador follow the main-game captures of rev 241 and 242 (Seers' 20261109T090342-d73fc6a and
  15 others, about 1,000 laps; Falador 20261027T185126-57eba26 and 12 more, about 330 laps), and
  Draynor's and Varrock's Leagues timing was checked against them (551 and 203 laps) and kept.
  - **Seers':** the wall (737) and the grab on the sign (1118) with both lines as spam; the first
    gap is two jumps, onto 2719,3495,2 and on to 2713,3494,2; the tightrope's second step is two
    tiles in one tick (the runner's `walk` with `tilesPerTick: 2`, sent as a run step: live sends the
    two tiles at walk speed, which the encoder can't yet say for a two-tile move); the second
    gap is a wall scramble from wherever along it the player stands (2710 or 2712).
  - **Falador:** the hand holds hang on 3050,3351,2, turn the corner (drawn to 3050,3352, the
    player on 3051,3352), take three holds two ticks apart and drop onto 3050,3357 eleven ticks
    after the jump; the second rope is diagonal from 3034,3361 to 3028,3356; the third is a roll
    (7134) from 3026,3353 to 3021,3353 over three ticks. The ledges after it are jumped from the
    player's own row (ledge 1, ledge 4 and the edge are each taken from two rows). The ledge
    14922 isn't taken in any capture; its hop south is a guess.
- **Failures** (no message, no XP; the player lands below with anim 1332, sounds 2455 and one of
  518-521 20 cycles in, and the damage). The damage in the main-game captures is a function of
  current Hitpoints, `floor(HP x percent / 100) + plus`; `low`/`high` are fitted by maximum
  likelihood to the captured attempts with the Wiki's no-fail level as the endpoint (the captures
  cover only a few levels each, so the curve away from them is less certain):

  | Obstacle | Captured falls | Damage | low/high | No fail from |
  | --- | --- | --- | --- | --- |
  | Seers' gap 1 | 53 of 1,079 at 60-70 | 7% + 3 (5 at 36 HP to 9 at 89) | 182/274 | 79 |
  | Seers' tightrope | 97 of 1,026 at 60-70 | 5% + 3 (4 at 36 HP to 7 at 80-89) | 114/292 | 79 |
  | Falador hand holds | 11 of 336 at 54-59 | 7% + 2 (7 at 80 HP, 8 at 89) | 198/284 | 66 |
  | Varrock clothes line | 14 of 203 at 30-36 | 7% + 3, at most 8 (6 at 50 HP, 7 at 59-64) | 198/322 | 46 |
  | Varrock wall | 16 of 189 at 30-36 | 6% + 2, at most 5 (5 at 51-63 HP, 6 at 70) | 184/338 | 46 |

  - Seers' gap 1: the second jump lands on the ground, 2715,3494,0, on one knee.
  - Seers' tightrope: as far as 2710,3484, a stumble (764, sound 2493) and the ground below the
    tick after.
  - Falador hand holds: the jump, then on the ground below, 3050,3351,0, a tick later.
  - Varrock clothes line (1723, and the main game): a jump, a wobble (764, sound 2493), on
    3212,3414,0 a tick later. Varrock wall: the fourth hold slips (1123), on the ground two ticks
    later. The wall's 6% + 2 and Falador's 7% + 2 rest on few Hitpoints levels; other rules fit them
    too.
  - Where the Wiki gives a damage range, it wins over the recordings: Varrock's falls stop at the
    Wiki's maximum (8 for the clothes line, 5 for the wall), though the wall's recorded 6 at 70
    Hitpoints goes past it. Falador's 7% + 2 reaches the Wiki's 8 only at 99.
  - Canifis gap 3 (90): on 3482,3499,0 the next tick; the Wiki's chart (175/300, never from 64);
    damage 1-8 (the upper bound is an older Wiki revision's).
  - Rellekka first tightrope (1885): two tiles, the fall (764, sound 2493), a tick later straight
    down; damage is 10% of current Hitpoints rounded up (6 at 57; the Wiki says rounded down);
    the chance below 85 is a guess.
- **Failures not built** (no landing, animation or line known): Al Kharid tightrope 1 (the zip
  line's fail was removed on 8 May 2024, though the course page still lists it), Pollnivneach market stall
  (Mod Ash: low 60 / high 300, floor(HP / 17 + 2) damage), Ardougne gaps 1 and 2 (until 95).

## Gnome Stronghold and Barbarian Outpost

- **Gnome Stronghold:** XP since 2024 is 10/10/6.5/10/6.5/10/7.5 and a 50 bonus (110.5); the pipe's
  own page says 10, which the course table doesn't add up to. The second climb-down branch and the
  rope's middle tiles are clickable too. OSRS has no advanced section (that is RuneScape's).
  Capture 3225 shows other players' pipe merges on cycles 30–126. The second squeeze finishes
  at the existing exit tile, matching the continuous emergence in [live footage](https://www.youtube.com/watch?v=L-yCRcCFgkk&t=58s).
  The gnome trainers' lines aren't done.
- **Barbarian Outpost:** the lap is 153.3 Agility (the obstacles' 107 and 46.3) and 41.3 Strength
  (Wiki). The log follows 2875 (spam start line, the creak on the 2nd and 7th tiles). The ropeswing,
  log and ledge can fail until 93 (the Wiki's charts), but no damage, landing or line is known,
  so they don't. The entry pipe uses sequence 749 delayed to cycle 30 and exact movement from
  cycles 30–126 in both directions, as recorded in RSProx 1060, 1061 and 2875. The 10 XP, level
  requirement and ladder route are in `agility-shortcuts.json`. Barcrawl is asked at the
  outpost's gate (2545,3569-3570, `AlfredGrimhandsBarcrawl.Quest.js`), which the Wiki's Barbarian
  Guard page says keeps players out of the outpost until it is done; the pipe is inside it.

## Wilderness Agility Course

- **From rsprox 449 and 450** (rev 233, main game): every line is spam ("You skillfully swing
  across.", "You carefully start crossing the stepping stones..." / "...You safely cross to the
  other side.", "You skillfully edge across the gap.", "You reach the top."); the rope swing, six
  stone jumps two ticks apart, the log with its creaks, and the rocks climbed as a walk (render
  737), not a jump.
- **Levels:** 49 for the pipe, none for the rest; the gate needs 52 (Wiki).
- **Failures** (Wiki and Mod Ash): rope 200/250, stones 180/250, log 200/250, even at 99. The
  stones fail only on the third stone, as captured in 449 (back to 3002,3963 for HP / 5 + 1). The
  rope and log fall into the pit for 3/20 of HP + 1 ("You slip and fall into the pit below." /
  "...onto the spikes below."); their landings (3005,10357 and 3000,10345) and timing are guesses.
- **Entrance and exit** (449, 450): the south door `balancegate52a` and the north gate leaves open as
  a two-tick loc swap, not an animation - an `inviswall` (38848) takes the threshold while the open
  leaf (1548; 1573/1574 for the gates) stands on the tile behind it, then the closed loc returns.
  The start line is spam, "You go through the gate and try to edge over the ridge..."; entering ends
  with "You skillfully balance across the ridge..." and leaving with "...along the ridge...". The
  player passes through both ends. Going in (449 ticks 15-32, 451 ticks 31-47): the door swaps with
  the start line and the first step onto 2998,3917; a tile a tick to 2998,3930; then the north gates
  swap, the end line plays and the player steps onto 2998,3931, all on the same tick. Coming out
  (451 ticks 49-65): the gates swap with the start line and the first step south, and the south
  door opens behind the player as they cross it.
- **Pipe:** sequence 749 (`human_doublepipesqueeze`, both hands empty in the cache) for each crawl;
  the sequence's 30-cycle start delay and the exact-move start are the same cycle, as in the
  native client, so equipped hands render until the crawl begins and the squeeze's empty hands
  take over on the tick it moves into the pipe. Recording 449 sends the sequence twice, on the
  two crawl ticks, with no extra sequence on the unseen middle tick (the unseen tick is a
  teleport, not a third squeeze).
- **Tickets:** a lap only marks the dispenser's ticket as available; the item itself comes from the
  dispenser's Tag, as in 449 ("You received ... a Wilderness agility ticket ...").
- **Leagues:** for Raging Echoes and Demonic Pacts characters the dispenser's Pay costs nothing, and dying on the
  course keeps the reward streak (`wildernessAgilityFree` in `server/plugins/modes/data/leagues.json`; both leagues'
  Areas/Wilderness Wiki pages). After a death they use Pay again and the streak goes on. Walking or teleporting out
  still ends it. That Pay is still a click, and its wording without a fee, are ours: no recording has it.
- **Not done:** the exit prompt after paying, and the warning before a new lap loses an unclaimed
  ticket/reward (shortcut entries).

## Brimhaven Agility Arena

`plugins/minigames/brimhavenagilityarena/`, checked against rsprox 75, 1735, 1738, 1863, 4308
(Leagues V, rev 227) and 1102 (Leagues VI, rev 237), XP divided by the league's multiplier.

- **Obstacles:** one click crosses the whole obstacle between two pillars and pays its XP once, the
  tick after landing, with each kind's captured animations, sounds and timing. Hand holds need 20
  Agility (Wiki).
- **Traps:** floor spikes, pressure pads, spinning blades and darts go off as the player stops on
  their span and jump (darts: walk) them over the whole of it. The darts are in the three
  corridors that join two darts dispensers, not on the dispensers. Blades use their own chart
  (153/255) and darts 131/255 (Wiki); nothing fails at 99.
- **Saw blades:** the three pairs of floor decorations 3568/3569 stand for three ticks, then
  animated scenery 3567 replaces them for four ticks, on one shared seven-tick clock. The native
  scenery owns sequence 1103 and blocks both tiles. On the transition to 3567, an occupant is
  pushed out from their half of the pair with 846 (delay 30, exact move 30–56); damage is
  `floor(currentHP * 5 / 100) + 2` the next tick. The saw message and sounds 1386/1393 are captured;
  cycle sound 1386 reaches five tiles. This obstacle gives zero XP, as the Wiki specifies.
- **Spinning-blade animation:** 3580 has no default sequence. Each attempted crossing sends 1107
  to nearby players one tick after the 1114/1115 launch. Its 24-cycle sequence plays once:
  `frameStep=-1` ends it despite the default `maxLoops=99`.
- **Tags:** ticket 29480 (the 2024 ticket; 2996 is the discontinued one) and a voucher, after the
  lap count line, with the ticket's item box and jingle 71. The first tag is the Karamja medium
  task; the elite Karamja diary doubles a tag 1 time in 10. Karamja gloves 2-4 add 10% to obstacle
  XP (Wiki).
- **Helper highlights:** the arena is a course to the cache's helper too — enum 3507's id 2,
  "Brimhaven Agility Arena", whose obstacle loc types are enum 3997's entry 4000 (3610, 3551, 3553,
  3555, 3557, 3559, 3561, 3564, 3565, 3566, 3570-3572, 3578 and 3583). The Area sets
  `helper_agility_highlighted_course` (varbit 13140) to 2 on entering and back to 0 on leaving
  (rsprox 1735 337/404, 1738, 1863 1969/2771, 4308 1579/1777), so the client runs script 5167 with
  the arena and outlines its obstacles when **Highlight Agility obstacles** is on. The captures also
  re-send 2 as each obstacle starts, and a teleport inside the arena clears it until the next
  obstacle; neither is modelled because the varbit stays 2 for the whole visit. The arena's lap
  clock (`helper_agility_start_lap`/`_end_lap`, sent per tag in 1735 and 1863) is not done.
- **Pirate Jackie:** Trade and "I'd like to trade in my tickets" open the cache's Agility Arena
  Store (omnishop `agilityarena_rewards_newshop`, interface 819 in 75, 1102, 1738, 1863, 4308):
  345 Agility XP a ticket (379.5 with Karamja gloves 2+), Buy N spending N tickets; herbs noted;
  the Graceful recolour swaps the six default pieces for the Agility Arena ones; the captured info
  texts. The old-or-new shop question needs both tickets. Discontinued tickets (2996) used on her
  become vouchers 1:1 (the Wiki gives no rate). The old Ticket Exchange is the shops.json one, at
  its item values and without its tiered XP.
- **Not done:** reverting the Agility Arena graceful at Jackie; broken-plank falls and the climbing ropes back up;
  fail rates for the clickable obstacles (the Wiki has no charts); the re-entry and
  world-hop locks. The north ledge's and west hand holds' animations are mirrored from the
  captured sides.

Blade timing is from [rsprox 1102](https://rsprox.net/database/1102), corroborated by rev 227 captures
1735, 1738 and 4308. In 1102, rebuild 350,1198 at tick 14068 gives scene base 2752,9536; enclosed
zone offsets are tiles. At 2788,9579, ticks 14353/14356/14360 show decoration → animated scenery →
decoration; the player occupies 2788 at 14355, is pushed to 2787 at 14356 and takes four damage at 14357.
These are Leagues recordings: the unrelated Leagues VI transmutation spotanim 3577 is excluded.
The uncaptured second north/south pair uses the same cache geometry and rotation as the captured
one. Earlier occupancy that ended before the transition is not latched. No normal-world visual
recording was available, and the absolute phase of the cycle is recording-relative.

## Penguin Agility Course

Cold War's course under the iceberg (in the penguin suit, from quest stage 100),
built from the user's ColdWar.bin capture (rev 243.1, t2785-3058) in
`server/plugins/quests/coldwar/Course.ColdWar.js`. A lap is four sections counted by
`peng_agility_state` (varbit 3305), saved as `cold-war:penguin-lap-state` so a relog keeps it:

| Section | Capture | Ends with | XP |
| --- | --- | --- | --- |
| The crusher pool: off the ledge, swim to 2629,4057; a crusher landing on you hits 4 | t2864-2897 | state 1 | 55 |
| The jump stones (21126, 21128-21133) | t2899-2914 | state 2 on the last | 80 |
| The icicle pillars (21134, Tread-softly), on either of a pillar's two tiles along the clicked row (recording 1858); a fall hits 2 | t2928-2956 | | 40 each |
| The slippery ice (21148-21156); a slip hits 2 and puts you a tile back | t2957-3011 | state 3 on 21155 | 180 |
| The slide (21156): three jumps to 2657,4042, then on to 2657,4038 | t3014-3038 | | |
| The fence gate (21172), westward with state 3 | t3056-3058 | "Your Penguin Agility lap count is: N." | 65 |

Sounds (the same capture; delays in client cycles): a jump 2461 (10), an icicle crossed 3357 (5), an
icicle's fall 3377 (10), a slip 3371 (2), each slide jump 3370 (10) and 3369, a hit one of 518-521 (20).

The gate is a pass-through gate in `Doors.plugin.js` (inviswall, open leaf 21173, synth 1860); the
quest answers its `door:toggle` (locked before stage 105, "It's locked."; the lap westward). The
count is `cold-war:penguin-laps`; the lap-count scroll above does not read it yet, so its Penguin
row stays 0 (ours).

## Dorgesh-Kaan Agility Course

- **Files:** the obstacles are `DorgeshKaan.Agility.js`; Turgall, the spanner, the old generator's
  parts and the delivery bonus are `plugins/areas/DorgeshKaanAgility.plugin.js`. Tests:
  `server/tests/dorgesh-kaan-agility.test.cjs` (#8335).
- **Obstacles** (70 Agility, Wiki), every one usable both ways: the Agility route's cable (25 XP),
  swing cable (22), fallen ladder (25), second swing cable (22), jutting wall (7.5), tunnel (7.5),
  second cable (25) and second ladder (25); the grapple route's three pylons (18 Agility, 18 Ranged
  and 18 Strength each; 70 Strength and Ranged, a crossbow and a mith grapple worn). XP is the
  Wiki's. The course's lap is a delivery to Turgall, not a run of obstacles, so there is no lap
  count or lap bonus.
- **Captured** (rsprox 1843, rev 227, a Leagues V world, ticks 4949-5146: the Agility route out, the
  grapple route back): every obstacle's tiles, tick timing, animations, exact moves, loc animations
  (the swing cable 3123, the pylon rope 6070 forward and 6072 back), sounds and spam lines, the
  helper's course 16, and the pylon refused at the click with "You need a mithril grapple-tipped
  bolt with a rope to do that." The other direction of each Agility obstacle mirrors the captured
  one (ours); the pylons were captured both ways. The XP drops there are 16 times the Wiki's (the
  league rate); the grapple's Strength/Ranged drops did not match the Wiki and the Wiki is used.
- **Turgall** (Wiki transcript, as in `npc-dialogues.json`): his "[first item]" and "[second item]"
  name a heavy part (powerbox, lever or cog) and a delicate one (capacitor, fuse or meter), picked at
  random (the client keeps one varbit for each, rsprox 911270), heavy first. "Okay!" gets them named
  and a spanner handed over (on the floor when the pack is full). The spanner used on the old
  generator's Boiler gives the heavy part asked for, on its Console the delicate one (Wiki). It
  unscrews one part per request; a second use says "Nothing interesting happens." until he asks again.
  Bringing one back plays his "giving the parts" conversation: he takes it and pays each way across,
  1,216 Agility by the Agility route or 571 Ranged by the grapple route (Wiki: 2,432 Agility both
  ways by Agility, 1,142 Ranged both ways by grapple), then names two new parts. A way counts only
  when the whole route was crossed, every obstacle in order from one end to the other (`WAYS` in the
  course file; any other obstacle breaks it). The way there is the one finished towards the generator
  before the part was taken, the way back the one finished towards Turgall after. Heavy parts "can
  only be taken back via the Agility route" and delicate ones via the grapple route (Wiki). A part
  he did not ask for, used on him, gets his wrong-part line; broken parts are taken with his lines.
- **Parts break** (Wiki, each part's page): any part carried in a teleport, and a delicate one taken through a
  narrow gap: here the tunnel, which every way by the Agility route passes. The part turns into its broken item
  where it lies in the pack. Ours: nothing is said, as no line is recorded or on the Wiki.
- **Marks of grace** (Wiki, Mark of Grace: added 8 May 2024, 10-14 an hour, "regardless of the
  routes taken"): a delivery is the course's lap, so it rolls the mark with the usual cooldown
  and chance and goes in the loot tracker as Dorgesh-Kaan (enum 4976 entry 19). The mark lands on
  the one spawn, 2736,5214 on plane 3, "South of eastern monkey bars" (Template:Mark of grace spawns),
  so grapple-only players get marks they cannot reach, as the Wiki says. The chance is 2/3, derived
  from the Wiki's 10-14 marks an hour: with its 156-second lap and the 3-minute cooldown that gives
  about 11 an hour (the rooftop default 2/6 would give about 6.6), as Canifis and Ardougne derive theirs.
- **Ours:** no message or item box when the spanner or a part changes hands (none recorded); a part
  brought back by the other route is taken but pays nothing (nothing says what happens to it); one
  part per request, with a new request when he is asked again after the part was lost, or when his
  part comes back broken; which way across answers "How did you get across the cavern?" when the
  two ways differ (here the way back); the crossbow refusal line is the repository's grapple
  wording, not recorded here.
- **Not done** (no source for the details): the falls from the cables and ladders (Wiki: about 10
  damage, down to the cavern floor, the part damaged), and with them the fall from a pylon with a heavy part
  (Wiki, Powerbox and Cog); a grapple can break (docs/agility-shortcuts.md); Death to the Dorgeshuun is not checked on the obstacles themselves;
  the part varbits 3453/3454 and the route varbit 3458 are not sent (their values are not mapped
  to parts). The old generator's and the power station's stairs are the shared stairs handling,
  unchanged here (checked by native clicks both ways).

## Courses not built

- **Werewolf Skullball.**
- **Prison of Ræun** (The Graveyard, 65 Agility, after The Graveyard quest; issue #8587). Not
  built: no recording covers the course (no rsprox transcript names a `graveyard_por_*` loc, its
  NPCs, sunken treasure or its messages), so every obstacle's landing tile, animation and timing,
  the charged jumps' input window and the floating debris's safe pallets (varbits
  `por_steppingstone_0`-`27`) would be invented, and The Graveyard quest that gates it is not
  implemented either. The Wiki gives only the section XP (2,340.5 a lap high intensity, 2,960 low)
  and the cache the locs (63476-63936), the player animations (`graveyard_jump_charge`,
  `graveyard_long_jump`, `por_human_land*`, `por_jump_to_sidewall`) and the lap varbits
  (`por_agility_progress`, `por_agility_laptime_best`, `por_agility_chest_opened`,
  `por_agility_fast_routes_completed`). What is built: The Graveyard's mooring point, so the island
  can be reached ([sailing.md](sailing.md)), and the Fremennik graceful ornament kit on a plain
  graceful piece (`server/plugins/items/data/ornament-kits.json`), and the patterns both sail
  fabrics make at a shipyard ([sailing-osrs-reference.md](sailing-osrs-reference.md), Sail
  patterns). Not built with it: the reward chest and sunken treasure, Volf Olafson's exchange
  (post-quest NPC 16983) and the secret chest, so nothing gives either fabric yet, and the
  Fremennik warriors' boat between Rellekka and the island.
