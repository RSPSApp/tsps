# Cooking

`server/plugins/skills/Cooking.plugin.js` registers its units in `server/plugins/skills/cooking/`:

- `Common.Cooking.js` – the data, level and cape checks, message helpers and the keyed step runner.
- `Cookers.Cooking.js` – fires, ranges and ovens: one loop for every cooker.
- `Recipes.Cooking.js` – one item used on another: doughs, pie shells, pie fillings, the pizza
  steps and toppings, the chocolate cake, the baked potato toppings and the bowl foods chopped with
  a knife.
- `Wine.Cooking.js` – unfermented wine and its fermenting.
- `Churn.Cooking.js` – dairy churns: cream, butter and cheese.

Brewing (the fermenting vats, ales, cider and calquat kegs) is its own members plugin: [brewing.md](brewing.md).

Every food, dough, recipe and wine is in `server/plugins/skills/data/cooking.json`, by cache
gameval. Cookable fish carry `fish: true`, also used by Robert's Port to recognize cooked
fish without maintaining a separate item-name list. The Gauntlet's range is `server/plugins/minigames/gauntlet/Prep.Gauntlet.js`. Tests:
`server/tests/cooking.test.cjs`, `server/tests/cooking-gauntlets.test.cjs`,
`server/tests/cooking-burn-chances.test.cjs`, `server/tests/cooking-dairy-churn.test.cjs`,
`server/tests/cooking-fire-foods.test.cjs`.

## Burn chances

Each food's `chance` is the Wiki's cooking chart from its page: a low and a high value out of 256
for each cooker (`fire`, `range`, `lumbridge` for the Lumbridge Castle range, `gauntlets` for
worn cooking gauntlets at a fire or range). The chance of cooking it at level L is the Wiki's
skilling success function (Module:Skilling success chart, `interp`):

    (floor(low * (99 - L) / 98 + high * (L - 1) / 98 + 0.5) + 1) / 256, between 0 and 1

`Common.successChance` computes it, for the cookers, the Gauntlet's range (paddlefish, low 155,
high 368) and the Mess's clay oven. L is the current Cooking level with any boost, and the line
keeps rising past 99: a food that still burns at 99, such as a shark on a fire, stops burning at
a higher level (shark: 109 on a range, 125 on a fire; moonlight antelope: 126 and 137, the
highest). Every charted food stops burning by 150 on every cooker.

- **Hosidius Kitchen.** Its two ranges (clay ovens, object 21302, at 1677,3622 and 1680,3622)
  add 12 to both values, 25 with the elite Kourend & Kebos Diary (Wiki: Hosidius Kitchen). The
  clay oven in the mess next door, and the ones at Neitiznot and Nardah, add nothing. The easy
  diary the Wiki requires to use the kitchen's ranges is checked; the refusal line is ours.
- **A roll of 0 burns** anything that can still burn, and a roll at or above the burn chance
  cooks it, as before.
- **Foods without a chart** (seaweed, swamp weed and swamp paste, which never fail; the Ruins of
  Camdozaal fish; the lava eel; the Chambers of Xeric fish and bats except the kyren fish)
  keep a `stopBurn` level and the old straight line from a 42% burn chance at their level to none
  at `stopBurn`.
- **Hunters' Rumours.** Graahk, kyatt and pyre fox need 25 rumours, the sunlight and moonlight
  antelope and the dashing kebbit 50 (Wiki: Hunters' Rumours, its rewards table). The refusal
  line is ours; the Wiki gives none. Bots pick their food through `canCookFood`, so they skip
  meat their rumours, or a quest gate such as karambwanji's, don't allow.
- **The Mess's clay oven** cooks ordinary food as well as servery food (Wiki: Clay oven, which
  "acts like a regular range"); only servery food is limited to it.

## Sources

- **The OSRS Wiki:** levels, XP and cooking charts from each food's page; the stop-burn levels
  they give agree with [Cooking/Burn level](https://oldschool.runescape.wiki/w/Cooking/Burn_level)
  to within a level (the Wiki notes that page predates a change to the success roll). The burnt items come from the
  [Burnt fish](https://oldschool.runescape.wiki/w/Burnt_fish) pages (herring and mackerel burn
  to 357, trout, cod, pike and salmon to 343, tuna and bass to 367, sardine to 369, anchovies to
  323), [Cooked rabbit](https://oldschool.runescape.wiki/w/Cooked_rabbit) (burnt meat), and
  [Cooked meat](https://oldschool.runescape.wiki/w/Cooked_meat) and
  [Burnt chicken](https://oldschool.runescape.wiki/w/Burnt_chicken) for burning them on purpose.
  The pie, pizza and dough recipes come from each item's page, the wine timer and
  success chances from [Jug of wine](https://oldschool.runescape.wiki/w/Jug_of_wine),
  [Unfermented wine](https://oldschool.runescape.wiki/w/Unfermented_wine) and
  [Wine of Zamorak](https://oldschool.runescape.wiki/w/Wine_of_Zamorak).
- **rsprox captures** ([rsprox.net database](https://rsprox.net/database)): recordings 269, 1087,
  1098, 1102, 1718, 1723, 3270, 4103 and 4283 for fires, ranges and ovens (4103 for the Sailing
  fish); 75, 564 and 1858 for doughs, pies and pizza; 91 and 1105 for wine; 1158, 3276 and 3285
  for the Gauntlet.
- **Own rev 243 recordings** (not in the database), December 2026: seven for swamp paste, spit
  roasts and oomlie.

## What the captures show

### Fires, ranges and ovens

- **The menu.** Using a raw food on a cooker, or "Cook" on a range or oven, opens `skillmulti`
  (clientscript argument 6). One kind of food: "How many would you like to cook?" with the raw
  item, offering as many as are carried. Several kinds ("Cook" only): "What would you like to
  cook?" with what each cooks into. A single raw item cooks without a menu.
- **Timing.** The first food is 2 ticks after the choice (or after item-on-object admission with a
  single item), the second 3 ticks after that, then every 4. `busy` is 1 from the choice to the
  first food.
- **House ovens and ranges.** Use raw food directly on a small oven, large oven, steel range
  or fancy range, even when the only available action is Remove or Take-kettle.
- **Single-item Cook clicks.** [Wiki 2-tick cooking](https://oldschool.runescape.wiki/w/Cooking#2-tick_cooking)
  alternates ground pickup and left-clicking the range. With exactly one raw food and no
  food-specific delay, the Cook action skips the menu and cooks in that interaction turn.
  Item-on-object and menu choices retain the captured delays above.
- **Animation.** Fires and a house's firepits and stoves, ovens included, play
  `human_firecooking`; every other range and oven (`range`, `cooksquestrange`, `fortis_stove`
  "Oven") plays `human_cooking`. Each food plays `synth_sound 2577`. Pies and pizzas bake the
  same way, on a range only.
- **Fireplaces.** A lit fireplace cooks as a fire (Wiki: Fireplace: "carries the same burn rate
  as a regular fire", and no range food). rsprox capture 1001621 (rev 241) uses raw shrimps on
  the Draynor Village fireplace (`fireplace` 24969, 3100,3256) at tick 627: the how-many menu,
  then `human_firecooking`, sound 2577 and the usual shrimp lines and burn. The ids are the
  Wiki infobox's lit ones (4618, 4650, 5165, 7185, 8712, 10058, 10824, 17640-17643, 21795,
  24969, 24970, 26179, 30138); Misthalin Mystery's riddle fireplace (30136/30137) is not one.
  Other locs named "Fireplace" (unlit, quest props, house fireplaces) are not cookers. The
  op-less "Cooking pot" over the Lumbridge farmhouse fireplace (`fireplacecookingpot` 26180,
  3225,3290) is a fire too: rsprox captures 911358 (tick 1197-1201) and local 1001342 (rev 240,
  tick 1197-1231) show the menu, `human_firecooking`, "You cook some chicken.", and one raw beef
  cooking at once with no Sinew choice. The other op-less pots (12969, 7483) are not captured and
  are not cookers.
- **Sulphur vents.** The Mor Ul Rek and Tzhaar Fight Cave vents (`tzhaar_sulphar_vent` 11851)
  "can be used as permanent fires for Cooking" (Wiki: Sulphur vent); the Wiki's second id for
  them, `sos_death_sulphar_vent` (23725), is the same cache object and is accepted too (it has no
  map placements in this cache). They have no Cook option, so raw food is used on them directly;
  they cook as a fire with `human_firecooking` and take no range food (no pies, bread or
  pizzas). No recording was found, so the Wiki is the only source. Mount Karuulm's
  `brimstone_lava_crater` (34335, "Sulphur Vent") powers bottled dragonbreath and is not a
  cooker.
- **Lines** (spam channel). "You successfully cook a shark." / "an anglerfish" / "some shrimps"
  for most fish; "You cook a bass.", "You roast a lobster."
  ([`d1b4ac36` t503](https://rsprox.com/recordings/d1b4ac363f014e87bfe3a96ee29a6fde/?from=502&to=504#t503)), "You manage to cook a tuna.", "You cook the rabbit.", "You
  cook a piece of meat.", "You cook the thin snail.", "You successfully bake some bread.", and for
  a karambwan before Tai Bwo Wannai Trio "You cook the karambwan. It looks very dodgy." The
  Sailing fish: "You successfully cook the giant krill." (and the haddock, yellowfin, halibut,
  bluefin, marlin), "You successfully cook a swordtip squid." / "a jumbo squid". Baking: "You
  successfully bake a traditional apple pie.", "You successfully bake a delicious redberry pie.",
  "You successfully bake a pizza." A burn is "You accidentally burn the herring." Cooked meat on
  a cooker: "You deliberately burn the nicely cooked meat." Cooked chicken (Wiki): "You deliberately burn
  the nicely cooked chicken."
- **`cooking_success_count`** goes up one for each food cooked and back to 0 on a burn, the
  Gauntlet's paddlefish included. It is saved with the player.
- **Refusals** are message boxes: "You need a Cooking level of 80 to cook a shark.", "You haven't
  got anything to cook." ("Cook" with no raw food, also at the Gauntlet), and "You can't cook
  that." (anything else used on a cooker that no other content takes).
- **The Gauntlet.** "Cook" cooks without a menu; the first paddlefish is 2 ticks after reaching
  the range, with the same sound and spam-channel line.

### Doughs, pies and pizza

- **Dough.** A pot of flour on a bucket of water (or the other way round) opens `skillmulti`
  (argument 0) "What sort of dough do you wish to make?" with bread dough, pastry dough, pizza
  base and pitta dough, even for one pot of flour. The first dough is a tick after the choice,
  the second a tick later, then every 2, each with "You mix the water and flour to make some
  pastry dough." / "...to make a pizza base." The pot and bucket come back. With a full
  inventory: "You don't have enough inventory space to make any dough." (game message).
- **Pie shells and fillings.** "How many do you wish to make?" (argument 0) with the product,
  the first a tick after the choice, then every 2, with no line, animation or sound.
- **Pizza.** "You add the tomato to the pizza." and "You add the cheese to the pizza." One item
  is made without a menu.

### Wine

- Grapes on a jug of water open "How many do you wish to make?" with unfermented wine. Each jug
  is 2 ticks apart, starting 2 ticks after the choice; `human_make_wine`, the
  `cooking_make_wine_spotanim` graphic and `synth_sound 2489` (2-tick delay) start each jug, the
  first as the menu closes. "You squeeze the grapes into the jug. The wine begins to ferment."
  comes once, with the last jug.
- **Fermenting.** 20 ticks after the last jug, every unfermented wine the player has ferments at
  once, in the inventory and the bank: the bank's unfermented stack goes and its wine stack
  grows. All the Cooking XP comes on that tick.

### Sinew

rsprox captures 89 (tick 1061) and 1749 (ticks 2644-2677), both rev 227 Leagues V worlds at the
Lumbridge Castle range, and the Wiki ([Sinew](https://oldschool.runescape.wiki/w/Sinew)):

- Raw beef on a range opens `skillmulti` (argument 6) "What would you like to cook?" with Cooked
  meat and Sinew, even with one piece (89). Raw bear, boar and impaler meat dry the same (Wiki).
  The Sinew entry dries every sinew meat carried, like the Cooked meat entry cooks them.
- Each piece: "You dry a piece of meat and extract the sinew." (spam), `human_cooking`,
  `synth_sound 2577`, the sinew in the meat's slot and Cooking XP (3, Wiki).
  `cooking_success_count` does not move.
- The first sinew is on the tick the choice is handled, then 3 ticks, then every 4 (1749; Wiki:
  "Make-all is 0, 3, then 4 ticks"). One piece is the same. The server's own writes for the
  choice, `skillmulti_previousselection` 0→1 and `busy` 1→0, come in the same tick as the first
  sinew in both recordings: tick 2666 in 1749, and tick 1066 in 89, where the client's
  `resume_pausebutton` is listed under 1065. A transcript shows when a client packet was read,
  not which tick handled it.
- One meat whose range refuses it (Cook's Assistant, the Hosidius diary) is refused before the
  menu opens, as it was before Sinew was offered. Ours: no capture shows a refusal.
- It can fail on the Wiki's "Sinew cooking chance" chart (range 128/512, the Hosidius Kitchen's
  +12 as for other food), the meat's curve: certain from level 34. Both recordings are at 87+,
  so a failure is not captured. Ours: it gives burnt meat with "You accidentally burn the meat."
  and resets `cooking_success_count` like any burn.
- Members only and range only (Wiki): fires and free worlds keep the plain meat menu.

### Dairy churn

rsprox captures 90 (rev 227, ticks 8637-8685) and 1105 (rev 237, ticks 14296-14331), both on
Leagues worlds:

- Churn on `dairy_churn` with milk opens skillmulti (mode 0) "What would you like to make?" with
  Cream, Butter and Cheese (`pot_of_cream`, `pot_of_butter`, `cheese`), on the number of buckets
  carried (1 and 2), even for one bucket.
- On the choice, `player_churns_milk_medium` (seq 2794) plays for milk to butter. The butter comes
  18 ticks after the choice and the next 19 ticks after that, the animation starting again with
  it. No sound and no loc animation.
- Each butter: "You churn your milk to make butter." (spam). The butter takes the milk's slot and
  the empty bucket a free one. The XP was 486, which is the Wiki's 40.5 under the Leagues
  multiplier.

### Nettle tea

rsprox capture 1001702 (rev 242, the user's own recording, Edgeville house stove
`100_dave_stove`), the Ghosts Ahoy capture 20261112T092603 (ticks 373-383, the porcelain cup) and
the Wiki ([Nettle tea](https://oldschool.runescape.wiki/w/Nettle_tea),
[Nettle-water](https://oldschool.runescape.wiki/w/Nettle-water),
[Cup of tea (nettle)](https://oldschool.runescape.wiki/w/Cup_of_tea_(nettle)),
[Porcelain cup](https://oldschool.runescape.wiki/w/Porcelain_cup)):

- A bowl of water used on nettles (or the other way round): a tick later "You place the nettles
  into the bowl of water." (spam), the nettles' slot empties and the bowl's slot holds the
  nettle-water (1001702, ticks 15606-15607). No XP; 20 Cooking (Wiki); it is a `cooking.json`
  recipe (`productSlot` keeps the bowl's slot), so more than one opens the make menu.
- Nettle-water on the stove: `human_cooking`, `synth_sound fry` (2577), "You boil the water and make
  nettle tea." (spam), the tea in the first free slot, 52 Cooking XP and `cooking_success_count` up one,
  two ticks after the player arrived (1001702, ticks 15648-15651). It is a `cooking.json` cookable,
  so fires, ranges and the cook menu all take it.
- The water can boil over, leaving the empty bowl, on the Wiki's "Nettle tea cooking chance"
  chart (fire or range 78/412, the Hosidius Kitchen's +12 as for other food): certain from 53.
  The Wiki's prose says it stops at 54; the chart's values give 53. Ours: the line "The water
  boils over." (no capture or Wiki text for a boil-over).
- The tea (plain or milky) into an empty cup or a porcelain cup, and a bucket of milk into the tea
  in a bowl or either cup: a tick after the use, no line, no XP, sound 2401, the brew in the cup's
  slot (the tea's, for milk) and the emptied bowl or bucket in the other slot (Ghosts Ahoy capture
  20261112T092603: tea into the porcelain cup at 373, response 374; milk at 382, response 383; no
  Cooking stat update). The Wiki: the porcelain cup "works like a normal teacup", so the plain
  cup pours the same. The Wiki's Cup of tea (nettle) recipe box lists 20 Cooking and 52 XP, the
  boiling's values; the recording shows neither for a pour (recorded difference).

### Spit roasts, swamp paste and oomlie

Wiki pages: [Iron spit](https://oldschool.runescape.wiki/w/Iron_spit),
[Roast bird meat](https://oldschool.runescape.wiki/w/Roast_bird_meat),
[Roast rabbit](https://oldschool.runescape.wiki/w/Roast_rabbit),
[Roast beast meat](https://oldschool.runescape.wiki/w/Roast_beast_meat),
[Cooked chompy](https://oldschool.runescape.wiki/w/Cooked_chompy),
[Swamp paste](https://oldschool.runescape.wiki/w/Swamp_paste),
[Raw oomlie](https://oldschool.runescape.wiki/w/Raw_oomlie). The recordings are the seven of December
2026 under Sources; "in game" is a check on OSRS without a recording.

- **Skewering** (recorded). An iron spit used on the meat: on the same tick, a
  spam line, "You skewer the rabbit meat." / "the bird meat." / "the beast meat." / "the chompy bird
  meat.", with no XP, animation or sound. The skewer goes in the first iron spit's slot, whichever spit was used. It needs
  Firemaking 20 (in game) and **no Cooking level**: a rabbit was skewered at 4 Cooking, where the
  Wiki's recipe boxes list a level. One per use, with no menu (in game).
- **Roasting** needs a fire, Cooking 11 (bird), 16 (rabbit), 21 (beast) or 30 (chompy) and Firemaking
  20, for 62.5, 72.5, 82.5 or 100 XP (Wiki and recorded). Below the Cooking level a
  message box says, with the periods as recorded: "You need a Cooking level of 16 to spit-roast a
  rabbit..", "... 11 to spit-roast a bird..", "... 21 to spit-roast a beast.." and "... 30 to
  spit-roast a chompy bird.". Below Firemaking 20, skewering or roasting: "You need a Firemaking level
  of 20 to use an iron spit." in chat, and it comes before the Cooking box (recorded).
- **The cook menu** works as for other food: one skewered meat roasts at once, two or more of a kind
  open "How many would you like to cook?", and the roasts follow the usual cooking timing (menu
  recorded with two birds, and two and three chompies).
- **A roast** (recorded: all four cooked, rabbit and chompy burnt too) plays `spit_end_anim_player`,
  sound 2578 and the meat's effect on the fire (`spitroast_bird`, `_rabbit`, `_beast`, `_chompy`), and
  no animation reset follows, also when you walk away on the next tick, mid-batch or after the last
  (recorded); walking stops the rest of the batch. One of the twelve recorded roasts played
  `spit_anim_player` instead, for no reason the recording shows; not copied.
- **Results:** "You spit-roast the bird." / "the rabbit." / "the beast meat." / "the chompy bird."
  (recorded). Burnt: "You accidentally burn the rabbit." / "the chompy bird." (recorded); "the
  bird." / "the beast meat." (in game). The spit comes back from both. With a full inventory the roast
  or burnt meat takes the skewer's slot and the spit drops to the ground (in game).
- **Refusals,** each a message box (recorded). Raw bird or beast meat on a fire or a range: "You need
  to cook that as a spit roast." (recorded with bird meat). Raw chompy on a fire: "This is too big; you
  need a spit roast for this big bird." (recorded on a fire and a range). A skewer on a range: "You need to
  cook that on a fire, rather than a range." A raw rabbit still cooks to cooked rabbit.
- **Recipe for Disaster's chompy** is skewered and roasted this way (the subquest asks for the same
  Firemaking 20); a roast on the Karamja side brings the boat.
- **Mixing raw swamp paste** (recorded): one per use with no menu, from the first pot of flour carried.
  Flour used on the tar says "You mix the flour with the swamp tar" and "It mixes into a paste"; tar
  used on the flour says "You mix the flour with the swamp tar.<br>It mixes into a paste.". With no
  room the paste drops to the ground and the empty pot takes the flour's slot.
- **Swamp paste** cooks on a fire only, members only, level 1, 2 XP: "You warm the paste over the fire.
  It thickens into a sticky goo." On a range, a box: "You need to warm that over a fire." With no free
  slot the cooked paste drops to the ground while raw paste stays in its stack. All recorded.
- **Swamp paste never burns here**, against the Wiki's "It is possible to burn the paste", which gives no burn rate to use: 40 of 40
  recorded cooks succeeded, 22 of them at levels 1 and 2 (an account drained from 99; drained levels do
  affect burning, seen in game with spit roasts).
- **Raw oomlie** (recorded on a fire and a range, at 99): one at a time with no menu. "You cook the
  Oomlie Meat on the fire..." at once, `human_cooking` and sound 2577 delayed by 2, and 3 ticks later
  the burnt oomlie with an item box: "The meat is far too delicate to cook like this. Perhaps you
  should wrap it up to protect it from the heat." No XP, and `cooking_success_count` is left alone
  (it was at its cap of 30). It burns at every level, a Cooking cape included (Wiki). Below 50
  Cooking, a box: "You need a Cooking level of 50 to cook Oomlie Meat." (recorded).
- **Wrapping** a raw oomlie in a palm leaf (recorded): one per use, 10 XP, three spam lines ("You cut
  the delicate meat from the Oomlie Bird carcass.", "You carefully construct a small parcel out of the
  palm leaf.", "You place the delicate oomlie meat inside. ") and the game message "The palm leaf should
  protect the meat from being burnt.". Below 50 Cooking, in chat: "You need a cooking level of 50 to
  prepare this food.".
- **Wrapped oomlie:** "You cook the wrapped oomlie meat." (recorded).
- **Eating** (recorded; heals in plugins/items/data/food.json): "You eat the cooked chompy; it tastes
  kind of slimy." (heals 10, no heal line), "You eat the wrapped oomlie meat; it tastes very gamy."
  (14, no heal line). Roasts add "It heals some health.": "You eat the roasted rabbit." (7), "You eat
  the roasted bird." (6) and "You eat the roasted beast meat." (8).

## From the Wiki only

- Ordinary wine production stops at 60,000 unfermented jugs across the inventory and real
  bank tabs ([Jug of wine](https://oldschool.runescape.wiki/w/Jug_of_wine), 10 January 2024
  change). The limit is checked when starting a queued action and before each jug, including
  submission of an already-open quantity menu. A refused jug consumes no ingredients and
  does not reset fermentation. Once the pending jugs ferment, production can resume.
  The limit lives on the ordinary wine recipe; the Wine of Zamorak page does not establish
  an equivalent cap.
- Wine's success chance: about 60% at 35 Cooking and sure at 68 (low 48, high 352); Zamorak's
  wine about 50% at 65 and sure at 98 (low -125, high 260). A stack rolls as 15 equal batches,
  plus one roll for each jug left over. A failed jug is a jug of bad wine, with no XP.
- The pizza toppings' XP (meat 26, anchovies 39, pineapple 45) and every recipe's level.
- Baked potato toppings, from each potato's page ([Potato with butter](https://oldschool.runescape.wiki/w/Potato_with_butter),
  [Potato with cheese](https://oldschool.runescape.wiki/w/Potato_with_cheese),
  [Chilli potato](https://oldschool.runescape.wiki/w/Chilli_potato),
  [Egg potato](https://oldschool.runescape.wiki/w/Egg_potato),
  [Mushroom potato](https://oldschool.runescape.wiki/w/Mushroom_potato),
  [Tuna potato](https://oldschool.runescape.wiki/w/Tuna_potato)): butter (or not garlic butter)
  on a baked potato at 39 (40 XP), then on the potato with butter cheese at 47 (40), chilli con
  carne at 41 (15), egg and tomato at 51 (45), mushroom & onion at 64 (55) or tuna and corn at
  68 (10). Every step is 2 ticks. The chilli and tuna bowls come back empty.
- A free world bakes no potato: a potato is free, but a
  [baked potato](https://oldschool.runescape.wiki/w/Baked_potato) is members' (Wiki). Used on a range there it says "To use this
  item please login to a members' server.", as members' raw food does. Ours: no recording shows a free world refusing one.
- Chocolate cake ([Chocolate cake](https://oldschool.runescape.wiki/w/Chocolate_cake),
  [Money making guide/Making chocolate cake](https://oldschool.runescape.wiki/w/Money_making_guide/Making_chocolate_cake)):
  a chocolate bar or chocolate dust on a cake at 50 (30 XP); both are used up, and it is
  free-to-play. The guide uses either item on the other and gets a menu for several cakes; the
  recipe box gives 2 ticks a cake. No capture shows a chocolate cake made, so the first comes a
  tick after the use, with no animation or sound, as on the captured pineapple topping (rsprox
  1858).
- Bowl foods, from each item's recipe box ([Chopped onion](https://oldschool.runescape.wiki/w/Chopped_onion),
  [Sliced mushrooms](https://oldschool.runescape.wiki/w/Sliced_mushrooms),
  [Chopped tomato](https://oldschool.runescape.wiki/w/Chopped_tomato),
  [Chopped garlic](https://oldschool.runescape.wiki/w/Chopped_garlic),
  [Chopped tuna](https://oldschool.runescape.wiki/w/Chopped_tuna),
  [Minced meat](https://oldschool.runescape.wiki/w/Minced_meat),
  [Chopped ugthanki](https://oldschool.runescape.wiki/w/Chopped_ugthanki),
  [Sweetcorn (bowl)](https://oldschool.runescape.wiki/w/Sweetcorn_(bowl)),
  [Spicy sauce](https://oldschool.runescape.wiki/w/Spicy_sauce),
  [Chilli con carne](https://oldschool.runescape.wiki/w/Chilli_con_carne),
  [Egg and tomato](https://oldschool.runescape.wiki/w/Egg_and_tomato),
  [Mushroom & onion](https://oldschool.runescape.wiki/w/Mushroom_%26_onion),
  [Tuna and corn](https://oldschool.runescape.wiki/w/Tuna_and_corn),
  [Onion & tomato](https://oldschool.runescape.wiki/w/Onion_%26_tomato),
  [Ugthanki & onion](https://oldschool.runescape.wiki/w/Ugthanki_%26_onion),
  [Ugthanki & tomato](https://oldschool.runescape.wiki/w/Ugthanki_%26_tomato),
  [Kebab mix](https://oldschool.runescape.wiki/w/Kebab_mix)), all members-only, 2 ticks each
  unless noted:
  - with a knife carried (a recipe's `tools`), an onion, mushroom, tomato, garlic, tuna, cooked
    meat or ugthanki meat goes into an empty bowl: no level, no XP, the knife stays. Cooked
    sweetcorn goes into a bowl without one. Tuna and corn from raw tuna and a bowl of sweetcorn
    also takes a worn Fletching knife (a row's `wornTools`; the Wiki page names it only there);
  - with a knife, onion, tomato and ugthanki meat combine two at a time into onion & tomato,
    ugthanki & onion and ugthanki & tomato, and the third makes kebab mix (all level 1, no XP);
  - kebab mix and pitta bread make an [ugthanki kebab](https://oldschool.runescape.wiki/w/Ugthanki_kebab): level 1,
    40 XP. Below Cooking 37 it can come out as the smelling
    [one](https://oldschool.runescape.wiki/w/Ugthanki_kebab_(bad)) instead (item 1883, a row's `failed`), for no XP:
    the Wiki's chart runs from 118 at level 1 to 492 at 99, out of 256, and quotes Mod Ash for it ("46% at level 1,
    193% at level 99"). The Wiki's recipe lists no bowl back, so none is given;
  - spice or gnome spice on a chopped tomato or minced meat makes the spicy one that baits chinchompa
    traps: level 1, no XP, at once, and the spice is kept ([Spicy
    tomato](https://oldschool.runescape.wiki/w/Spicy_tomato), [Spicy minced
    meat](https://oldschool.runescape.wiki/w/Spicy_minced_meat)). The first bowl carried is seasoned;
  - spicy sauce: chopped garlic and gnome spice, 9 (25 XP). Chilli con carne at 11: spicy sauce
    and cooked meat with a knife, or spicy sauce and minced meat (one bowl back), 1 tick each.
    Egg and tomato at 23: scrambled egg and a tomato, no knife. Mushroom & onion at 57: fried
    mushrooms and fried onions. Tuna and corn at 67: a bowl of sweetcorn and tuna with a knife,
    a bowl of sweetcorn and chopped tuna (one bowl back), or cooked sweetcorn and chopped tuna.
    None of these mixes gives XP but spicy sauce;
  - without the knife the pair gets the usual "Nothing interesting happens.". The Wiki quotes no line
    for any of them, so they are made silently.
- Leaping fish (`server/plugins/skills/cooking/LeapingFish.Cooking.js`), the only source of roe
  and caviar for Barbarian Herblore, cut with a knife at any Cooking level, Mod Ash's rates:
  - every cut uses one fish. A successful cut gives roe (caviar from sturgeon), the static
    Cooking XP and, on a second roll, one fish offcuts; a failed cut gives nothing;
  - trout: roe at level/150 (1/150 at 1, 99/150 at 99), offcuts 1/2, 10 XP; salmon: roe at
    level/80 (certain from 80), offcuts 3/4, 10 XP; sturgeon: caviar at the salmon's rates,
    offcuts 5/6, 15 XP;
  - the knife use cuts at once and the same kind of fish is then cut every 3 ticks until none are
    left (changelog 16 November 2022). Using the knife again cuts at once, one fish a tick at most,
    which is why manual cutting is faster.
- Raw fish (`server/plugins/skills/cooking/RawFish.Cooking.js`), cut with a knife or a fletching knife
  ([Fish offcuts](https://oldschool.runescape.wiki/w/Fish_offcuts), [Fine fish
  offcuts](https://oldschool.runescape.wiki/w/Fine_fish_offcuts)). The fish and the rates are in
  `cooking.json` ("fishOffcuts"):
  - each fish gives one plain or fine offcut and 2 Cooking XP, at any level. Members only;
  - one fish every 3 ticks, going on with the same kind. Using the knife again does not cut faster;
  - a haddock, yellowfin or marlin can also give a haddock eye, 3 yellow fin or 3 marlin scales, from
    51/256 at level 1 to every time at 99; a swordtip squid a beak 1 time in 1,024, a jumbo squid 1 in 512.
    With a full inventory that item takes the fish's place and the offcuts fall to the floor;
  - a boat's chum station cuts the same fish faster ([deep-sea-trawling.md](deep-sea-trawling.md)).

- Trapped crabs (`server/plugins/skills/cooking/CrabMeat.Cooking.js`), cut into raw meat with a knife or a fletching
  knife ([Raw red crab meat](https://oldschool.runescape.wiki/w/Raw_red_crab_meat) and its blue and rainbow pages). The
  rows are in `cooking.json` ("crabMeat"):
  - red at Cooking 21 for 5 XP, blue at 48 for 8, rainbow at 77 for 12, boosts included. Members only;
  - the knife use cuts at once and the rest follow every 3 ticks. Using the knife again cuts at once, one crab a tick at most;
  - ours, as no recording has a crab cut: the animation (raw fish's), the level message, and one run for all three
    rainbow crabs, as when they are crushed.

### Infernal eels

`server/plugins/skills/cooking/InfernalEel.Cooking.js`, from rsprox.net recording 543 (rev 227, ticks 1032 to
1149, 113 eels broken by the recording player) and the Wiki's [Infernal
eel](https://oldschool.runescape.wiki/w/Infernal_eel):

- a hammer or Imcando hammer on an eel breaks the first eel carried, on the same tick, whichever eel was
  clicked. Each use breaks one. Left alone, the rest follow every 3 ticks (another player in recording 1437,
  ticks 3889 to 3949);
- out of 35 eels, 29 give 14 to 20 TokKul, 4 give 1 to 5 lava scale shards and 2 an onyx bolt tip. The
  recording's 96, 11 and 6 fit that. The loot takes the eel's slot;
- the spam lines "You break open the infernal eel and extract some TokKul." / "some Lava scale shards." /
  "an Onyx bolt tip.", animation 7553 (8969 with an Imcando hammer), no sound, XP or level;
- Eat says it is too hard to eat (Wiki).

- The churn's other rows ([Dairy churn](https://oldschool.runescape.wiki/w/Dairy_churn),
  [Pot of cream](https://oldschool.runescape.wiki/w/Pot_of_cream),
  [Pat of butter](https://oldschool.runescape.wiki/w/Pat_of_butter),
  [Cheese](https://oldschool.runescape.wiki/w/Cheese)): milk to cream (21, 18 XP, 10 ticks),
  butter (38, 40.5, 19) or cheese (48, 64, 26); cream to butter (38, 22.5, 10) or cheese (48, 46,
  19); butter or not garlic butter to cheese (48, 23.5, 10). With a full inventory the product
  drops to the ground. Cream needs no empty pot. Churning is members-only.
- A [bottomless milk bucket](https://oldschool.runescape.wiki/w/Bottomless_milk_bucket) of regular milk churns as a bucket
  of milk does, one use for each, and keeps its slot; no empty bucket comes back. One choice makes 28 at most, the menu's
  own limit: the Wiki gives its cheese "an AFK timer of 7 minutes", and 28 at 26 ticks are 7 minutes 17 seconds. One
  used on the churn is the only one churned; for Churn, buckets of milk go first (ours). A teleport stops any churning.

### Baked potato toppings

- Butter on a baked potato (rsprox.net recording 1105, rev 237, Leagues VI, tick 14341): no menu
  for one potato, no animation or sound, and two ticks after the use the potato and the butter
  become a potato with butter, with the Cooking XP and the spam line "You add the butter to the
  potato.".

## Not captured

- The level refusals for doughs, pies, pizza and wine ("You need a Cooking level of 35 to make a
  pizza base.") follow the cooker's refusal.
- The baking lines of the other pies, pitta bread and the burn lines of pies and pizza; the
  bread and pitta dough lines; the topping lines ("You add the meat to the pizza."); the mud,
  garden, fish, admiral, wild and summer part pies' lines (none are sent for the captured
  fillings).
- The exact message at the 60,000-jug limit: no recording or Wiki wording was found, so
  reaching the limit stops the action without adding a new refusal line. The cap is
  Wiki evidence, independent of the mixing recordings cited above.
- What happens to wine still fermenting at logout: it ferments 20 ticks after the next login.
- A full bank: the banked jugs' wine and bad wine join stacks the bank holds, or take the
  unfermented stack's slot or a free one. When they would not fit, the banked jugs stay
  unfermented (the carried ones still ferment) until the next jug made or the next login.
- The lean and fat snail lines follow the captured thin snail; beef and rat meat follow the
  captured impaler and mystery meat.
- Cutting leaping fish: the recordings show leaping fish caught and dropped, never cut, and the
  Wiki gives no message, animation or sound, so a cut sends and plays none. With a full inventory
  and no offcuts stack, the offcuts fall to the floor (unconfirmed).
- Cutting raw fish: the Wiki gives no message or sound, so none is sent. The animation, `human_cut_food`, is
  inferred: in two videos where the raw fish being cut can be seen (`QWWRnVCkE3Q`, 22 May 2026, 1072 s, and
  `_sWbT4kc-DU`, 12 May 2026, 223 s) the player makes two strokes in 1.8 seconds, which are its 91 client cycles.
  The barbarian fish cut, `brut_human_knifeuse`, has three. A player in recording 3944 (ticks 125 to 170) plays
  that one every 3 ticks, but what they cut cannot be seen.

- Churns other than milk to butter: the 10- and 26-tick rows play `player_churns_milk_short` and
  `_long` (the medium one fits the 19-tick rows), the first item a tick short of the cycle like
  the captured butter, and their lines follow it ("You churn your cream to make cheese.").
- Churning cream or butter gives no empty pot back, and only the inputs carried decide the menu:
  each product uses the most processed one (butter, then cream, then milk), then the next once
  it runs out. Used on the churn,
  an input offers only its own products.
- The level refusal ("You need a Cooking level of 48 to make a cheese.") follows the recipes';
  Churn with nothing to churn says "You need some milk, cream or butter to use in the churn." On a free world Churn says "To
  use this item please login to a members' world." and an item used on a churn gets the usual
  fallback. Only the empty Churn is captured (local 1003265, t323).

## Not covered

- Where Sinew sits in a range's menu among other foods (ours: after them all); no capture mixes
  them. Sinew on a player-owned house range plays its `human_firecooking`, unconfirmed.
- The bowl foods' lines: the Wiki gives none and nothing is captured, so they are made silently.
  Ours: mushroom & onion gives one of its two bowls back (the Wiki's text uses two bowls, its
  recipe box lists none back). Elsewhere only a plain knife carried counts as the knife; the
  Wiki lets a worn Fletching knife stand in only on the Tuna and corn page.
- The potato topping lines other than butter's: no capture or Wiki text gives them, so cheese,
  chilli, egg, mushroom and tuna potatoes are made without a line. The egg and mushroom bowls
  come back like the chilli and tuna ones (ours: their Wiki recipes list no bowl). The toppings'
  2-tick first item follows the captured butter.
- The Ogre spit-roast for jubbly and chompy is not covered here (Big Chompy Bird Hunting and Recipe
  for Disaster have their own).
- Gnome cuisine beyond the tutorial products (worm hole, veg ball, tangled toad's legs, the other
  battas and crunchies, the cocktails' drunk dragon), the stuffed snake, fresh monkfish, undead
  meat and chicken, and giant seaweed's six soda ash.

- The chocolate cake's line: no OSRS source or recording gives one, so "You make a chocolate
  cake." follows Lost City's 2004 content. Its level refusal is the recipes' template. Chocolate on
  a 2/3 cake or a slice does nothing (no source adds it). With both bars and dust carried, a use
  makes cakes from the clicked chocolate only (no source covers a mixed inventory).

## Pending wine limit regression coverage

The boundary checks cover a batch crossing 60,000, a single jug attempted at the cap,
submission of a quantity menu after the total changes, unchanged ingredients and timer on
refusal, and making wine again after fermentation. All three boundary regressions fail
against the previous implementation. Live validation with a 59,999-jug bank fixture and
three ingredient pairs made one pending jug, preserved two pairs, fermented all 60,000 for
12,000,000 Cooking XP, and then made the two remaining jugs normally. Existing cooking
regressions also cover the two-tick mixing cadence, 20-tick fermentation, levels, success
and failure XP, and bank capacity handling.
