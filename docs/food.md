# Food

Eating is `server/plugins/items/Food.plugin.js`. What each food does is
`server/plugins/items/data/food.json`, one food per line, normally keyed by the item's cache name.
An `itemId` row selects an exact same-name item when its effects differ; notes and placeholders
are still excluded. Other same-name foods continue to use the name entry. Tests: `server/tests/food-effects.test.cjs` and `eat-attack-delay.test.cjs`.
The full-plugin decoded Eat tests for same-name cabbage variants, energy restoration from gout tubers and purple sweets, and Prayer restoration from bluefin are in `server/tests/potions-preset.test.cjs`.

## Sources

- **The OSRS Wiki:** heals, bites, eat delays, combo foods, boosts and effects, from
  [Food/All food](https://oldschool.runescape.wiki/w/Food/All_food),
  [Food/Fast foods](https://oldschool.runescape.wiki/w/Food/Fast_foods), the hunter meats section of
  [Food](https://oldschool.runescape.wiki/w/Food) and the item pages (kebab effect tables, pie dishes).
- **rsprox recordings** ([rsprox.net database](https://rsprox.net/database)): the eat messages of
  about 90 foods, "It heals some health." after a heal, and the `tracking_food_eaten` varp (4518)
  that counts every bite of food (not drinks). The animation (`human_eat`) and sound (2393) match them.
- **The cache:** which items can be eaten (an Eat option), their names, and their ids.

- **Haddock and yellowfin:** [Haddock](https://oldschool.runescape.wiki/w/Haddock) heals 18 and may
  lift Hitpoints above the base level by 20% of it or 10, whichever is lower, and not in combat in
  a PvP area; [Yellowfin](https://oldschool.runescape.wiki/w/Yellowfin) heals 19 and restores 20%
  run energy. rsprox recording 4103 shows the yellowfin's "You eat the yellowfin." line, animation,
  sound and bite count; it records no run-energy change.

## How eating works

- **Timers (Wiki: Food):** a bite adds 3 ticks to the attack timer and blocks the next bite for
  the food's eat delay: 3 ticks, or less for fast foods (cakes 2, 2, 3; pies and pizzas 1, 2 or
  1, 1; giant crab meat 2). Combo foods (karambwan, halibut, gnome food, crystal paddlefish) add 2
  to the attack timer and have their own 3-tick timer, so one can follow other food, and a potion,
  in the same tick.
- **Messages (rsprox):** "You eat the <name>." unless the food has its own line, then "It heals
  some health." when it healed (not at full Hitpoints). Multi-bite foods have a line per bite
  ("You eat part of the cake.", "You eat half the Wild pie.", "You eat half of the pineapple
  pizza."). The eat line and every line after it (the heal line, kebab outcomes, drains) are
  spam messages, which the chat's game filter hides: the rsprox.net index has them as type=spam,
  "It heals some health." alone 38,575 times. The exceptions are the Araxyte venom sac's line
  (865 sends, all game messages) and the Bottle of wine's two lines (game messages,
  Bandit-HaxUnit's local rsprox recording 20261111T225402-5ab63b4 (revision 242) tick 26), both marked
  `"messageType": "game"`. Refusals ("You cannot eat here.", the blighted and area lines) stay game messages.
- **Pizzas and baked potatoes (rsprox.net index):** a pizza's first bite is "You eat half of the
  pineapple pizza." (recs 1751, 1827, 1000276-1000352, rev 227) or "You eat half of the meat
  pizza." (rec 1000195), the second "You eat the remaining pineapple pizza.". The topped potatoes
  say "You eat a baked potato with tuna and sweetcorn." (recs 1001400-1001646, rev 241), "... with
  chilli con carne." (recs 1000381, 1000402) and "... with mushroom and onion." (recs 1863,
  1000233, 1000241), each followed by "It heals some health.".
- **Wiki eat lines (no recording eats these):** the monkey bar, monkey nuts and banana stew send
  "You eat the monkey bar." (".. monkey nuts.", ".. banana stew.") as a game message that the
  game filter doesn't hide, and the same line whether or not it heals, with no heal line (Wiki:
  Monkey bar, Monkey nuts, Banana stew). The red banana ("You eat the red banana. It's tastier than
  your average banana."), Tchiki monkey nuts ("You eat the Tchiki monkey nuts. They taste nutty.")
  and stuffed snake ("You eat the stuffed snake—it's quite a meal! It tastes like chicken.") have
  their own eat lines. The Ugthanki kebab makes the player say "Yum!" "if any hitpoints were
  restored when eaten". The bad kebab (id 1883, same cache name) has its own row without it: it
  "will usually heal nothing when eaten, but sometimes heals for 9". Ours: one in four heals, and
  one that doesn't sends only the eat line; the Wiki gives neither. Papaya fruit restores 5% run
  energy (Wiki: Ugthanki kebab, Ugthanki kebab (bad), Papaya fruit).
- **Kebabs at full Hitpoints (Wiki: Kebab, Varlamorian kebab):** the kebab's "It heals some
  health." outcome sends no line when eaten at full Hitpoints. The Varlamorian kebab says "You
  eat the kebab.", and its good and some-health outcomes say "It doesn't seem to do a lot."
  instead at full Hitpoints; its amazing outcome keeps its line (the Wiki notes none for it).
- **Refusals:** "You cannot eat here." where a plugin bars food (`onCanEat`), "You're currently
  stunned!", the blighted foods (any item the cache names "Blighted ...") where blighted items are not
  allowed ("The blighted manta ray can be eaten only in the Wilderness."; the rule is
  `plugins/items/BlightedItems.js`: the Wilderness, Ferox Enclave, the Mage Arena bank, PvP worlds,
  Castle Wars, Clan Wars and Soul Wars), and a whole pineapple ("You can't eat it whole; maybe you should cut it
  up."). An item whose Wiki page gives a reason not to eat or drink it only says that reason (`inedible`). Recorded is the
  shrunk ogleroot, whose reason is a message box (rsprox.net 3249 tick 7591, revision 233, normal world 367). The others
  follow the Wiki's words: "message" is a chat line, "says" the player's own line in the chatbox. Ours: the sacred eel's as
  a chat line and the sulphur and shielding potions' as a line of dialogue, where the Wiki says only "a message" and
  "exclaim".
- **Events:** `food:eating` (`{ player, itemId }`) once a bite is going ahead, before its effects; `food:eaten` (`{ player, itemId, heal }`) after every bite.

## The data

| Field | Meaning |
| --- | --- |
| `name` | The item's cache name. |
| `itemId` | Optional exact cache id for a single-bite food whose effects differ from the same-name entry. |
| `bites` | The bite names, first to last (`["Cake", "2/3 cake", "Slice of cake"]`), or a number when every bite has the same name: that name's ids, lowest first, are the bites (giant crab meat). |
| `heal` | A number, `{ "min", "max" }` (a roll), `{ "flat", "percent" }` of the Hitpoints level (strawberry, sweetcorn, watermelon slice), or `{ "lowestOf": { skill: divisor }, "round"? }`: the lowest of those base levels divided by their numbers, rounded down or `"nearest"` (the Neypotzli foods: cooked bream the lower of Cooking/3 and Fishing/3, to the nearest, as the Wiki's 7 at 20 Fishing shows; cooked moss lizard the lower of Cooking/3 and Hunter/2, down). |
| `eatDelay` | Ticks until the next bite, per bite or for all (default 3). |
| `attackDelay` | Ticks the bite delays the next attack (default 3; the Stymphike tartare 4). |
| `combo` | A combo food. |
| `leaves` | The item left after the last bite (`Pie dish`, `Bowl`). |
| `keeps` | `true`: the bite doesn't use the item up (the corrupted shark). |
| `leavesInFreeSlot` | `true`: that item goes to the first free slot once the food is gone, rather than its slot (the fruit blast and pineapple punch's cocktail glass). |
| `boost`, `drain`, `restore` | Skills by name and amount: a boost to base + amount, a drain from it, a restore up to base. Boost and restore amounts may be `{ "flat", "percent" }` of the base level, and a drain the same of the current one; percent is a fraction (for example, `0.02` for 2%). |
| `refusedIn` | `{ "<area name>": "<message>" }`: refused with that message while the eater is in an area of that name (purple sweets in the Doom of Mokhaiotl, Fortis Colosseum and the Inferno; Wiki: Purple sweets, Inferno line from rsprox 227/00200). |
| `stamina`, `area`, `option` | Apply the shared stamina effect, require a `food:area` scene check (its owner may set the refusal `message`), or consume via a cache action other than Eat. |
| `runEnergyIfHealed` | `true`: `runEnergy` is restored only when the bite healed something (nettle tea, Wiki; damiana tea, rsprox.net 4101). |
| `runEnergy`, `curePoison`, `cureVenom`, `poisonImmunity` | Run energy restored; ordinary poison cured/venom converted to poison; explicit full poison-and-venom cure; seconds of poison immunity. |
| `poisonDose`, `venomDamage` | Seconds started on the shared poison clock unless a longer dose is running (the venom immunity ends on the clock's next 18-second step, with the "venom resistance has worn off" message); damage dealt to the eater once. |
| `then` | A second heal `ticks` later, with its own effects (hunter meats, 7 ticks). A newer one replaces a pending one. |

## Poison treatments

Checked 24 October 2026 against [Guthix rest](https://oldschool.runescape.wiki/w/Guthix_rest),
[cooked moonlight antelope](https://oldschool.runescape.wiki/w/Cooked_moonlight_antelope),
and [Venom](https://oldschool.runescape.wiki/w/Venom):

- Guthix rest converts venom to ordinary poison at the same damage, or reduces
  existing poison damage by one. A conversion does not also reduce damage on
  that dose. It restores 5 run energy and heals 5 HP, allowing a boost up to
  base +5 when already at full HP; it never lowers a higher existing overheal.
- Moonlight antelope's secondary heal, seven task ticks after eating, removes
  poison or converts venom at matching damage. Neither treatment grants or
  replaces immunity. Another hunter meat replaces the pending heal/cure;
  ordinary food and potion effects do not replace it.
- Strange fruit explicitly requests the full venom cure and retains its existing
  short protection and energy restoration.

- Araxyte venom sac ([Wiki](https://oldschool.runescape.wiki/w/Araxyte_venom_sack), rsprox 1094, 2508, 2510): Eat cures venom and poison, deals 4 damage once and starts
  poison immunity for 11.7 minutes (702 seconds, 39 steps; rsprox 2510 shows the `poison` varp at -39).
  The first step is venom immunity too, so the message "Your venom resistance has worn off, but you
  are still resistant to poison." (colour 7f007f in the captured text) arrives 0 to 18 seconds later, whenever the shared
  clock next steps (15 ticks in rsprox 1094). The message follows the sac's dose; a potion drunk
  afterwards is not tracked by it.

The shared `ConsumableEffects.curePoison(player, damageReduction)` defaults to
removing ordinary poison, with an optional reduction in displayed hit damage.
The server represents poison as five severity points per starting damage and
venom as direct damage. Conversion preserves damage through that representation
without submitting or restarting a poison task. The existing explicit
`curePoisonAndVenom` remains a full purge for callers that need it.

Regressions in `tests/food-poison-treatments.test.cjs` use real Player poison
fields and CountdownTask ticks, covering treatment stages, expiry timing,
replacement, death, overheal boundaries and existing immunity. Potion intake,
quest unlocks, broader antidote/anti-venom tiers and orb remedy selection remain
separate audits; this correction does not establish complete food/potion parity.
| `outcomes` | A table of results by `weight`, each with its heal, boosts, drains, `drainRandom` (a random skill but Hitpoints) and messages (kebabs); an outcome's `fullHealthMessage` replaces its line when it heals nothing (`null`: no line). |
| `overheal` | `{ "percent", "max" }`: Hitpoints may rise above the base level by that share of it (rounded down), at most `max` (haddock: 20% or 10, whichever is lower; Wiki: Haddock). Like the anglerfish, not while in combat in a PvP area. |
| `special` | `anglerfish`: its heal from the eater's Hitpoints level (the level levelled up to, not the health left) and its overheal (not in combat in a PvP area). |
| `message`, `messages`, `healMessage`, `afterMessage` | The eat line (or one per bite), the heal line (`null` for none), and a line after it. |
| `crunches` | `true`: a drink that sounds like eaten food (Braindeath 'rum'). |
| `fullHealthMessage` | The line sent in place of the heal line when the bite heals nothing (cooked mystery meat, the wines). |
| `messageType` | `"game"`: the eat line and the lines after it are game messages, not spam (the Araxyte venom sac; the Bottle of wine, Bandit-HaxUnit's local rsprox recording 20261111T225402-5ab63b4 (revision 242) tick 26). |
| `say` | A line the player says overhead as they eat it, on the same tick as the (spam) eat line (the cup of tea). |
| `sayWhenHealed` | `true`: say `say` only when the bite restored Hitpoints (the Ugthanki kebab's "Yum!"). |
| `countsEaten` | `false`: eating it leaves the `tracking_food_eaten` varp alone (the Halloween 2020 candies). A drink (`"option": "Drink"`) never counts. |
| `refuse` | The item can't be eaten; this is the message. |

`inedible`, next to the food rows, maps an item's name to what its Eat option gives, or its `"option": "Drink"`: a chat
`message`, a message `box`, or a line the player `says`. Its items are not food: a looting bag, a loot key or a bot does
not count them as food, as it does a food row with `refuse`.

## Ours, not live

- **Ration amounts:** the Wiki describes prison rations as similar to Scarred scraps without
  giving numerical Hitpoints/Prayer amounts. Their 15 HP and 25% base Prayer follow that
  comparison; calibrate them when a numerical prison capture is available.

- **Inferred messages:** the pies, pizzas and cakes with no recording use the pattern of the
  recorded ones ("You eat half the meat pie.", "You eat the remaining Wild pie."; the plain and
  anchovy pizzas follow the pineapple and meat pizzas' "You eat half of the ... pizza."); the
  capitalised pie names (Garden, Admiral, Summer) follow Wild and Fish pie, the ones recorded
  capitalised.
- **Bowls:** the Wiki says an empty bowl remains for stew, curry and banana stew; the other bowl
  foods ("a bowl of ...") leave one the same way.
- Mackerel's "You eat the cod." is live's own text (recorded).

## Darkmeyer's blood pint and mystery meat

Tests: `server/tests/darkmeyer-blood-pint.test.cjs`.

- **Cooked mystery meat** heals 5 ([Wiki](https://oldschool.runescape.wiki/w/Cooked_mystery_meat)).
  rsprox.net recs 3056 (tick 944) and 3052, both at full Hitpoints, send "You eat the meat." and "It
  tastes concerningly nice." (spam). When it heals, the second line is the Wiki's "It heals some
  health, and tastes concerningly nice." (no recording eats one while hurt).
- **Blood pint** is drunk in `plugins/items/Potions.plugin.js` like the other ales
  ([Wiki](https://oldschool.runescape.wiki/w/Blood_pint)): Attack and Strength +(4% + 2), Magic and
  Prayer -(4% + 2), no heal, a beer glass left. rsprox.net rec 3056 (rev 231) tick 948 at 99s:
  `human_eat`, sound 2401, "You drink the Blood Pint." and "It tastes unsurprisingly awful and makes
  you feel a bit sick." (spam; the Wiki prints them as one), Attack and Strength 104, Prayer and Magic
  94; no `tracking_food_eaten` change. The drain is of the base level: rec 1864 (rev 227) tick 3825
  takes a boosted Magic 103 to 98, where 4% of 103 would take 6.

## Drinks eaten as food

Some drinks use the food rules (`"option": "Drink"`): they heal, share the food timers and
leave their vessel. Checked 7 November 2026 against the Wiki pages
[Jug of wine](https://oldschool.runescape.wiki/w/Jug_of_wine),
[Half full wine jug](https://oldschool.runescape.wiki/w/Half_full_wine_jug),
[Cup of tea](https://oldschool.runescape.wiki/w/Cup_of_tea),
[Fruit blast](https://oldschool.runescape.wiki/w/Fruit_blast),
[Pineapple punch](https://oldschool.runescape.wiki/w/Pineapple_punch),
[Premade fr' blast](https://oldschool.runescape.wiki/w/Premade_fr%27_blast) and
[Premade p' punch](https://oldschool.runescape.wiki/w/Premade_p%27_punch):

- A jug of wine heals 11 and lowers Attack by 2; a half full wine jug heals 7 and lowers Attack
  by 2. Both leave a jug (the Wiki states the leftover only for the cocktails and the tea, so the
  half full jug's follows the full one's).
- Drinking a jug of wine sends two spam lines, "You drink the wine." and "It makes you feel a bit
  dizzy, but it heals some health.", or "It makes you feel a bit dizzy." when it heals nothing
  (rsprox recordings 1000216 ticks 2020, 2023, 2026 and 2029, then 2032 at full Hitpoints; 1000155
  tick 3678; 1000359 tick 692; all revision 227, Leagues V worlds. The Wiki gives no lines). The
  bottle of wine's recorded "It makes you feel a bit dizzy." was at full Hitpoints too (recording
  20261111T225402-5ab63b4 tick 26). Ours: the bottle's line when it heals, and both of the half
  full jug's, follow the full jug's, as no recording has them.
- Drinks don't raise the `tracking_food_eaten` varp; food does. No jug or bottle of wine, tea, fruit
  blast or pineapple punch drunk in these recordings raises it, and wherever they also have food
  eaten, every bite does: 948, 4101 and 1002587 (normal worlds; the last two have no food eaten),
  1104 (Leagues VI), 1001438 (Deadman), 1000155, 1000216 and 1000359 (Leagues V).
- A standard cup of tea (the two ids with only Drink and Drop; the ones with an Empty option are
  other teas) heals 3, boosts Attack by 2 + 2% of the level and leaves an empty cup. Drinking it
  sends "You drink the tea." as a spam message and the player says "Aaah, nothing like a nice
  cuppa tea!" overhead, on the same tick (rsprox 237/01104.txt tick 1286, 237/04101.txt:114871;
  the Wiki quotes the exclamation).
- The Halloween 2020 candies (black, blue, brown, green, orange, pink, purple, red and white candy)
  heal nothing (Wiki: Blue candy, Purple candy). Eating one sends "You eat the candy. Yum!" as a spam
  message, the player says "Ooh piece of candy." overhead (the Wiki quotes it), with human_eat and
  sound 2393 on the same tick, and the `tracking_food_eaten` varp doesn't change (rsprox 229/00245,
  blue, pink and purple at ticks 510, 603 and 607; 229/02530). Ours: the other six colours follow
  the three recorded ones, and the eat delay is the default 3 ticks (no source gives one).
- Fruit blast, pineapple punch and their Blurberry Bar premades (premade fr' blast, premade p'
  punch) heal 9, leave a cocktail glass and print "You drink the cocktail. It tastes great." (Wiki
  pages of each). rsprox captures: the line is spam, with sound 2401 and human_eat; a pineapple
  punch adds a second spam line, "You feel slightly reinvigorated.", even at full health (rsprox
  948 tick 18256), and a fruit blast sends none (Bandit-HaxUnit's local rsprox
  recording 20261111T225402-5ab63b4 (revision 242) tick 37). The glass
  goes to the first free slot once the drink is gone (`leavesInFreeSlot`): the fruit blast drunk
  from slot 14 left the glass in slot 8, the first free one, and the punch's glass took its own
  slot 11, the first free once drunk. Ours: the premades follow their cocktails' captured lines and
  glass slot (no capture drinks a premade).

The dizzy gnome cocktails and their Blurberry Bar premades are drinks in
`plugins/items/Potions.plugin.js` (tests: `server/tests/alcohol-drinks.test.cjs`). From the Wiki
pages of each (a premade drinks the same as its cocktail): wizard blizzard heals 5 and boosts
Strength by 1 + 6% of the level; short green guy heals 5, Strength 1 + 5%; choc saturday heals 5,
Strength 2 + 5%; blurberry special heals 7, Strength 2 + 5%. All lower Attack by 3 + 2% of the
current level and leave a cocktail glass. rsprox captures (rec 3467 tick 20092, short green guy;
rec 940 tick 10008, drunk dragon): sound 2401, the spam lines "You drink the cocktail. It tastes
great, " (with the trailing space) and "although you feel slightly dizzy.", and at 99 Attack and
Strength, Attack 95 with Strength 104 (short green guy) or 106 (drunk dragon). The Wiki's 2 + 5%
for the drunk dragon gives 105, so ours fits its Strength boost as 2 + 6%; other levels are not
captured. They register through `registerDrink`, so a cocktail is no potion sip (neither capture changes
`tracking_potions_sipped`). The Gnome Restaurant delivery versions (the ones with an Empty option) still do nothing.

The poison chalice (Stankers', by the Coal Trucks) is there too, with one of its Wiki page's seven results
by the page's odds: 9 in 32 heals 15% and gives Thieving +1; 8 lowers Attack, Strength and Defence by 1 and
gives Crafting +1; 7 does nothing; 4 heals 5%; 2 takes 5%; 1 takes up to 49 Hitpoints and 1 to 3 of those
three skills; 1 heals 30% and gives them +4. It leaves a cocktail glass. Damage that would kill is not
taken. No recording drinks one, so three things are ours: the lines are spam, as the kebab's same "very
dodgy" line is (rsprox.net 1104 tick 20583), with no "You drink" line before them; each skill rolls its
own 1 to 3; and the worst result takes the most of 49, 39, 29, 19 and 9 that leaves 3 Hitpoints, which
fits the hits a player reports on the page's talk page.

From the Wiki page of each (test: `server/tests/teas-juices-and-snacks.test.cjs`):

| Item | Does | Leaves |
| --- | --- | --- |
| Nettle tea and its cups, plain or milky | heals 3; 5% run energy unless at full Hitpoints | bowl, empty cup or porcelain cup |
| Damiana tea and its cups, plain or milky | heals 4; 6% run energy unless at full Hitpoints | bowl or empty cup |
| Nettle-water | heals 1 | bowl |
| Chocolatey milk | heals 4 | bucket |
| Winter, spring, autumn, summer sq'irkjuice | 5, 10, 15, 20% run energy; Thieving +0, +1, +2, +3 | beer glass |
| Jug of bad wine | Attack -3 | jug |
| Mint cake | 50% run energy | |
| Tchiki nut paste | heals 5 | |
| Bowl of sweetcorn | heals 1 + 10% of the level, as cooked sweetcorn | bowl |
| Bloody bracer (`Potions.plugin.js`) | heals 2, above the base level too; Prayer -(2 + 4%) | beer glass |
| Elven dawn (`Potions.plugin.js`) | heals 1; Agility +1, Strength -1 | beer glass |
| Magic essence (`Potions.plugin.js`) | Magic +3 | the next dose, then a vial |

Recorded: damiana tea (rsprox.net 4101, revision 237) sends "You drink the bowl of damiana tea." (tick 6204) or "You drink
the cup of damiana tea." (tick 6615) as a game message, and the cup drunk at 99/99 Hitpoints restores no run energy. The
Wiki's page gives its 6% with no such condition; the recording wins. The bowl and the milky teas, whose wording isn't
recorded, follow the cup. The recording plays sound 2401 twice; ours plays it once. The bloody bracer's two spam lines,
glass, heal and drain are in rsprox.net 90 tick 10435 (Leagues V).

The Wiki quotes the lines of the mint cake and the paste. Ours, with no recording found: the other lines; that damiana
tea leaves out "It heals some health."; what the juices,
chocolatey milk, bad wine and elven dawn leave, which follows what they are made in; and the bracer's 4% being of the
current Prayer level, as the other ales' drains are (the recording fits the base level too).

Braindeath 'rum' follows the Wiki's measured drains, which are of the current level: Agility 9% + 3, Attack, Ranged, Prayer
and Herblore 6% + 1, Magic 5% + 1, Defence 8% + 2 (Temporary skill drain, rev 15443586; Temporary skill boost,
rev 15439547). Its page says the stats change after "a small delay" of unknown length; here they change at once.

Not covered: the tea flask, and the other spirits and quest
drinks, which still do nothing.

## Not food here

Items with an Eat option that aren't in the data, each listed with its reason in the test:
handled by another plugin (Poisoned cheese, White pearl, ToA's Honey locust, Castle Wars bandages
use Heal); quest, event and minigame items with their own effects (rock cakes, poison karambwan,
nightshade, Servery food); event sweets and candy; food only eaten in one
area (Vampyrium); unobtainable items; and the whole watermelon, which is sliced first.

## Dwarven rock cake

`plugins/items/RockCake.plugin.js` (members). The cake from Recipe for Disaster's Freeing the
Mountain Dwarf heals nothing and is never used up; it takes no eat delay, so it can be clicked
every tick (rsprox recording 3250, rev 233). Both versions (hot 7509, cooled 7510) hit through
the eating animation (`human_eat`) on the click tick. A click whose bite shows a tick later
(hot Eat 8025, cooled clicks 8149, 8263, 8417) is input arrival, not a rule: the hot Eat at tick
8949 and the hot Guzzle at 8892 land on their click tick.

- **Eat, cooled:** 1 Hitpoint, only above 2 Hitpoints (Wiki, Dwarven rock cake). Sound 1018 and
  the messages "Ow! You nearly broke a tooth!" and "The rock cake resists all attempts to eat
  it." Both are sent at 2 Hitpoints or less too, but then the recordings show no animation and
  no hit.
- **Guzzle, cooled:** 10% of the current Hitpoints rounded down, plus 1, never the last point
  (a 0 hit at 1 Hitpoint). Sound 1018; "You bite hard into the rock cake to guzzle it down."
  and "OW! A terrible shock jars through your skull." (recording 3250 shows hits falling from 10
  to 1 as Hitpoints drop, then a 0 at 1; the formula is the Wiki's.)
- **Eat, hot:** 1 Hitpoint under the same rule, with "Ow! Ow! That's hot!" and "You burn your
  mouth on the hot rock cake." The recording shows no 1018 sound for it.
- **Guzzle, hot:** the cooled cake's damage and sound 1018, with "You bite hard into the hot
  rock cake to guzzle it down." and "OW! A terrible shock jars through your skull, and you burn
  your mouth too." (recording 3250, tick 8892: sounds 1018 and 519, a 1 hit taking 5 Hitpoints
  to 4; the Wiki gives the same damage as the cooled cake).
- **Not done:** the ogre Rock cake (2379), which has no recording and whose Wiki page does not
  give a damage fraction for Eat.

## Guthix rest recipe permission

The [Guthix rest Wiki page](https://oldschool.runescape.wiki/w/Guthix_rest) says
Sanfew's recipe explanation during One Small Favour unlocks both making and
drinking the tea. Making requires 18 Herblore; drinking has no Herblore gate.

One Small Favour owns this permission. Its stage 11 starts before the explanation,
so continuing past the imported Sanfew recipe line persists the false-default
`one-small-favour:guthix-rest-learned` flag. Later quest stages already imply
the lesson was completed, including existing saves without the new flag.
Interrupting the conversation before completing that line does not unlock it.

Potions emits `potions:validate-drink` with `{ player, itemId, allowed, message }`
after its normal area/food checks and before dose consumption, effects or
cooldowns. A content plugin can deny the drink and supply the reason. This keeps
quest rules in their quest plugin and applies to each normal potion entry point.

`tests/guthix-rest-unlock.test.cjs` covers all four doses, early/later stages,
dialogue continuation, denied ingredient preservation and the making-only level
gate. An unlearned player also cannot skip the lesson by handing purchased tea
to Bleemadge and advancing the quest. This correction retains the existing simplified, single-step brewing
recipe; it does not claim the staged live-game tea preparation is implemented.

## Hitpoints orb potion selection

The [Poison Wiki page](https://oldschool.runescape.wiki/w/Poison) describes
preferring stronger remedies, then the least-dosed vessel of the remedy, with
inventory order breaking dose ties. [Venom](https://oldschool.runescape.wiki/w/Venom)
also lists Guthix rest as an applicable partial treatment and puts potions ahead
of other remedies.

The potion handler selects the strongest supported treatment family, then its
least-dosed vessel, retaining the first slot for a dose tie. Selection uses the
registered dose chains; consuming the selected vessel still goes through the
normal drink restrictions, effects, messages, animation and cooldowns.
Guthix rest is available as a partial treatment when no stronger supported
potion is carried.

Relative strength follows the Wiki's increasing poison protection tiers and
explicit anti-venom upgrades. Antipoison/mix, superantipoison/Sanfew, and
Antidote+/mix share their respective treatment strength. Different families at
the same strength retain their existing inventory precedence: their exact live
tie priority has not been established. Non-potion fallback selection and remedies
not yet registered by Potions remain separate work; this does not establish
complete health-orb or poison/venom parity.

`tests/health-orb-potion-selection.test.cjs` checks all pairwise supported tier
comparisons for both afflictions, dose ties, mixes, partial tea, noted items,
unrelated potions and the existing drink cooldown.

## Beer drink feedback

Ordinary Beer uses the potion handler's existing `drink.messages` field. It reports
"You drink the beer. You feel slightly reinvigorated..." followed by
"...and slightly dizzy too.", instead of the generic potion-completion message.

Evidence: [rsprox captures](https://rsprox.net/database), recordings **428** and
**3128** (revision 232), both send these two lines on the drink tick and replace
`beer` with `beer_glass`. The [OSRS Wiki chat-message reference](https://oldschool.runescape.wiki/w/User:Skretzo/Chat_messages)
also lists these lines for Drink Beer. This cache resolves those item gamevals to
1917 and 1919; Beer has the inventory action Drink. Effects, cooldowns, animation
and sound retain the existing drink path.

Regression coverage in `server/tests/consumable-edge-cases.test.cjs` dispatches the
registered drink handler, checks both messages and the returned glass, and checks
that a second beer during the cooldown produces no success feedback or consumption.

## Ale and spirits

The bar's ales and spirits drink through the same potion path as Beer (`Potions.plugin.js`).
Potions answers a registered drink's first op, and also any later op the cache names "Drink".
Karamjan rum's Drink is its fourth op (`inventory:items` op6 on the wire), which the first-op
hook alone missed.

From [rsprox captures](https://rsprox.net/database), by number, and "225402", Bandit-HaxUnit's local rsprox
recording 20261111T225402-5ab63b4 (revision 242), in which one player with base Attack 64, Defence 61,
Strength 58, Magic 70, Cooking 60 and Herblore 50 drinks each in turn:

| Drink | Recording (tick) | Lines (spam) | Slot after | Levels sent |
| --- | --- | --- | --- | --- |
| Asgarnian ale | 3455 | "You drink the ale. You feel slightly reinvigorated..." / "...and slightly dizzy too." | beer glass | |
| Karamjan rum | 4287, 1863 (Leagues) | "You drink the rum. You feel slightly reinvigorated..." / "...and slightly dizzy too." | empty | at 99/99: Attack 95, Strength 104 |
| Rum (28896) | 4101, 4291 | the rum's lines | empty | |
| Wizard's mind bomb | 225402 (9) | "You drink the Wizard's Mind Bomb." / "You feel very strange." | beer glass | Magic 70→73, Attack 64→60, Defence 61→57, Strength 58→55 |
| Greenman's ale | 225402 (48) | "You drink the Greenman's Ale." / "It has a strange taste." | beer glass | Attack 57→53, Defence 57→53, Strength 55→51, Herblore 50→51 |
| Dragon bitter | 225402 (59) | "You drink the Dragon Bitter. You feel slightly reinvigorated..." / "...and slightly dizzy too." | beer glass | Attack 54→50, Strength 52→54 |
| Grog | 225402 (69) | "You drink the grog. ..." / "...and slightly dizzy too." | beer glass | Attack 50→45, Strength 54→57 |
| Chef's delight | 225402 (81) | "You drink the ale. ..." / "...and slightly dizzy too." | beer glass | Attack 45→41, Strength 57→53, Cooking 60→64 |
| Vodka | 225402 (94) | "You drink the vodka. ..." / "...and slightly dizzy too." | empty | Attack 41→38, Strength 53→56 |
| Brandy | 225402 (111) | "You drink the brandy. ..." / "...and slightly dizzy too." | empty | Attack 38→35, Strength 56→59 |
| Whisky | 225402 (121) | "You drink the whisky. ..." / "...and slightly dizzy too." | empty | Attack 35→32, Strength 59→61 |
| Gin | 225402 (129) | "You drink the gin. ..." / "...and slightly dizzy too." | empty | Attack 32→29, Strength 61 (already at the cap) |
| Keg of beer | 225402 (139) | "You chug the keg. You feel reinvigorated...<br>... but extremely drunk too." (one line) | empty | Attack 29→10, Strength 61→65 |

All send sound 2401 (twice for the keg). The keg also sends a camera shake (3, 0, 20, 2), and a
camera reset follows 50 ticks later (tick 189); another keg first restarts the sway. The animation is `human_eat` (829), except the keg's
`viking_keg_drink_full` (1330). The house Greenman's ale and Dragon bitter (`poh_*`,
`rsprox_transcripts/229/00264.txt`) send their stock ale's lines, leave `poh_beer_glass`, and
take 99→94 (Greenman's) and Attack 96→90 (Dragon bitter). The house cider in the same recording
sends "You drink the cider.  You feel slightly reinvigorated..." with two spaces. The five stock
beer captures have one, and the stock Cider isn't captured.

Effects are the Wiki's, and the levels above agree:
- **Ales:** Asgarnian ale and Dragon bitter: Strength +2, Attack -(2 + 5% of current).
- **Chef's delight:** Cooking +(1 + 5%), Attack and Strength -(2 + 5%).
- **Grog:** heals 3, Strength +(1 + 4% of base), Attack -(3 + 5%).
- **Spirits:** heal 5, Strength +(1 + 5% of base), Attack -(3 + 2% of current).
- **Keg of beer:** heals 15, Strength +(2 + 10% of base), Attack -(5 + 50% of current).

Greenman's ale is the exception. The Wiki gives a flat 3, but both captures fit 2 + 4% of current.

Ours:
- The house Beer, Asgarnian ale and Chef's delight are taken to send their stock lines, as the
  captured house Greenman's ale and Dragon bitter do.
- Dwarven stout's lines are the Wiki's.
- Axeman's folly, Slayer's respite, their mature brews and Bandit's brew send the ale line Asgarnian
  ale and Chef's delight send, as no Wiki page or rsprox.net recording gives theirs; the mature
  moonlight mead sends the young mead's ([Potion drink lines](potion-drink-lines.md)).
- The keg's camera sway is filed under the atmospheric camera shake setting.

### Bottle of wine

`food.json`, rec 225402 tick 26:
- two game messages, "You drink the wine." and "It makes you feel a bit dizzy." (at full Hitpoints; see
  [Drinks eaten as food](#drinks-eaten-as-food) for the line when it heals);
- `human_eat` and sound 2401;
- the slot becomes an empty wine bottle;
- Attack 60→57. The Wiki gives heal 14 and Attack -3.

Foods whose option is Drink now send sound 2401, as the wine and the Fruit blast did. Others
keep the eating sound.

Coverage: `server/tests/alcohol-drinks.test.cjs`.

### Varlamore wines, ales and liquor

They drink through the same potion path (`Potions.plugin.js`). Effects and lines come from each
item's Wiki page.

From [rsprox captures](https://rsprox.net/database): rec 4101 (rev 237), tick 1138, drinks a
Blackbird red at 99s. It shows `human_eat`, sound 2401 and two spam lines, "You drink the
Blackbird red." / "Rich flavours flutter across your tongue.". The glass is gone with nothing
left. Attack goes 99→94, Slayer 99→98 and Hunter 99→100. The same recording drinks a Chilhuac
red (tick 2837: Attack 94, Cooking 98, Firemaking 100) and a Tonameyo white (tick 3413: Attack
89→84, a flat 5 rather than 5% of current; Thieving 98; no Prayer change at full Prayer). Both send
the same two-line pattern.

| Drink | Heals | Boost | Drain | Second line |
| --- | --- | --- | --- | --- |
| Blackbird red | 16 | Hunter +1 | Attack -5, Slayer -1 | "Rich flavours flutter across your tongue." |
| Chilhuac red | 16 | Firemaking +1 | Attack -5, Cooking -1 | "You feel a warmth spreading through you." |
| Eclipse red | 16 | Woodcutting +1 | Attack -5, Fletching -1 | "It tastes great, but maybe not 1,000 coins great." |
| Ixcoztic white | 16 | Farming +1 | Attack -5, Herblore -1 | "The citrusy profile perfectly energises your palate." |
| Metztonalli white | 16 | Runecraft +1 | Attack -5, Firemaking -1 | "You find yourself feeling refreshed." |
| Tonameyo white | 16 | restores 1 Prayer | Attack -5, Thieving -1 | "You feel a divine warmth surround you." |
| Chichilihui rosé | 16 | Herblore +1 | Attack -5, Farming -1 | "A graceful calmness settles over you." |
| Imperial rosé | 16 | Slayer +1 | Attack -5, Agility -1 | "You find yourself captivated by the complex flavours." |
| Sunbeam ale | 1 | Agility, Strength +1 | Attack -(1 + 5% of current) | "It tastes wonderful and leaves you feeling energised." |
| Steamforge brew | 1 | Mining, Magic +1 | Attack, Defence -(2 + 5% of current) | "It has an odd metallic taste to it." |
| Trapper's tipple | 1 | Hunter +2 | Strength -1, Attack -2 | "You feel less able to fight said creatures." (first line "You drink the Trapper's Tipple and feel ready to catch some creatures.") |
| Moon-lite | 5 | Strength +(1 + 5%) | Attack -(1 + 5% of current) | "It's very strong and leaves you feeling a bit dizzy." (first line "You drink the Moonlite.") |
| Sun-shine | 5 | Strength +(1 + 5%) | Attack -4 | "It's got quite the kick to it!" (first line "You drink the Sunshine.") |

Ours:
- The ales (Trapper's tipple included), Moon-lite and Sun-shine aren't captured. Their Wiki line is split into two spam messages, as the
  wines' are.
- The ales, Moon-lite and Sun-shine leave nothing, as the captured wines do.
- Principum red, Fortis ash white and Xochipaltic rosé have a Drink op but no documented effect.
  The Wiki says they aren't obtainable, so they're left unhandled.

Coverage: `server/tests/varlamore-drinks.test.cjs`.

## Draynor cabbage

The [Draynor Manor cabbage](https://oldschool.runescape.wiki/w/Cabbage_%28Draynor_Manor%29)
uses a different item id from regular cabbage despite sharing its cache name. It heals one
Hitpoint and boosts Defence by one plus 2% of its base level, rounded down. Its two eat
messages come from the Wiki item page; their live timing has not been captured here.

## Food and run energy

[Gout tuber](https://oldschool.runescape.wiki/w/Gout_tuber) restores 50 run energy
points, and [Purple sweets](https://oldschool.runescape.wiki/w/Purple_sweets) restore 10.
Both use the existing food energy-restoration path, which caps energy at its maximum.
