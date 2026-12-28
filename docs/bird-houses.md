# Bird houses

The four Fossil Island bird house spaces (multilocs 30565-30568, varps 1626-1629
`birdhouse_transmit_a`-`d`), built from the OSRS Wiki
([Bird house trapping](https://oldschool.runescape.wiki/w/Bird_house_trapping) and its
[seed table](https://oldschool.runescape.wiki/w/Bird_house_trapping/Seeds)) and checked against
rsprox captures (<https://rsprox.net/database> and <https://rsprox.com/>). The code is
`server/plugins/skills/hunter/Birdhouses.Hunter.js`; its tests are
`server/tests/birdhouses.test.cjs` and the bird house part of
`server/tests/skill-max-level.test.cjs`.

On `rsprox.net`, recording 716 (rev 231) is the one main-game recording; the others (rev 227: 545,
549, 550, 551, 552, 553, 554, 559, 566, 571, 572, 1835, 1839, 1843, 1844, 1849, 1851, 1853, 1863,
1875) are Leagues V and are used for what Leagues does not change (menus, messages, varps, loot
shape), not for XP. On `rsprox.com`, the dismantle summary and scroll-box nest behaviour below are
checked against normal-world rev 241–243 captures.

## What the Wiki says

- Ten low-level seeds or five high-level ones fill a house. Only the herb seeds from ranarr up
  and wildblood seeds are high-level; watermelon, snape grass, whiteberry, poison ivy and white
  lily seeds take ten like the rest.
- Loot: one clockwork, ten raw bird meat ("always dropped to the ground, even if there is space
  in the inventory"), and 30, 40, 50 or 60 feathers. One seed-nest roll (0 to 200 on the skilling
  curve) and five nest-table rolls; the nest-type and clue-nest odds are unchanged by this fix.
- A carried bird house is used first; with none, Build makes one from logs, clockwork, a hammer
  and a chisel on the spot (February 2025 update).
- Reset empties a full house and makes and places a new one reusing its clockwork, one tick
  slower than doing it by hand.

## What the captures show

- Placing a carried house: `human_pickupfloor` (827), synth 2433, the house leaves the
  inventory and the varp changes on the arrival tick, with no message (recordings 571, 1863 and
  the other op1 attempts).
- Building from logs (recording 716): `birdhouse_make` (7057) and synth 2605, the house made two
  ticks later (logs and clockwork out, Crafting XP), then placed a tick after that.
- The seed that fills the house sends the Empty/Reset variant at once (varp 22 -> 24 for a magic
  house, in every attempt), with the messagebox "Your birdhouse trap is now full of seed and will
  start to catch birds."
- Seeds only shows the seed level: "Your birdhouse seed level is: 0/10. It must be full of seed
  before it will start catching birds." (the second sentence in dark red) on an unseeded house
  (recordings 545, 1863, 1875), and "Your birdhouse trap is set and consuming seed. Seed level is: 3/10." on a full one
  (recording 545).
- Interact on a full house opens "Check seed levels." / "Dismantle my trap." / "Dismantle and
  rebuild my trap." / "Do nothing." (recording 716).
- Empty: `human_pickupfloor` and synth 2433 a tick after arrival, ten raw bird meat on the floor
  one tile south of the house, where the player stands facing it (the code drops them under the
  player), the clockwork, feathers and nests in the inventory, the varp back to 0, and a
  filterable (`ChatType.SPAM`) summary line (rev 241–242 normal-world captures on `rsprox.com`:
  [`fbeb42e0`](https://rsprox.com/recordings/fbeb42e043424fc28341e0daa0598370/?from=8466&to=8468#t8467)
  t8467/t8650,
  [`835c79e4`](https://rsprox.com/recordings/835c79e45b2b4b4780a9079678645039/?from=4180&to=4182#t4181)
  t4181,
  [`0b5d4661`](https://rsprox.com/recordings/0b5d4661861b49e6befd05377d173c81/?from=6306&to=6308#t6307)
  t6307,
  [`aef823aa`](https://rsprox.com/recordings/aef823aa5c4a4eda8628931661927485/?from=361&to=363#t362)
  t362): `"You dismantle and discard the trap, retrieving # dead birds, # feathers and # Hunter XP."`
  when zero nests drop (omitting `"0 nests, "`), `"retrieving a nest, # dead birds, ..."` for one
  nest, and `"retrieving # nests, # dead birds, ..."` for two or more. When `X Marks the Spot`
  replaces a clue nest with a scroll box, the accompanying empty bird nest (`5075`) enters the
  inventory (falling back to the floor only when full, unlike the Wiki note that it drops to the
  floor) and counts once toward the summary nest count (rev 241–242 normal-world captures:
  [`3a01727a`](https://rsprox.com/recordings/3a01727a1a714ead809d311fa7e1ed97/?from=2658&to=2660#t2659)
  t2659/t22950,
  [`f25e2442`](https://rsprox.com/recordings/f25e24421fd04274975bcbc9cc9dfa95/?from=587&to=589#t588)
  t588,
  [`b5d86f7d`](https://rsprox.com/recordings/b5d86f7de4cb48b5b2da602037b4677b/?from=5608&to=5610#t5609)
  t5609).
- Reset with no logs (recording 716): the house is emptied as above, then two ticks later "You
  need logs to make a birdhouse."
- Build with no birdhouse to place: "You do not have a birdhouse with the required hunter level to
  build here." (recordings 1849 tick 3081, 1851 ticks 18014 and 18043). Those players held logs, tools and a
  clockwork but no birdhouse; both recordings are from December 2024, before Build could work from logs. Ours says it
  when the only birdhouse held is above the player's Hunter level and there are no logs they can use.

## From the Wiki, shown our way

I found no recording of either of these: a search of rsprox.com and rsprox.net for a warning or a logs prompt gave
none, but not every bird house recording was read through. The rules are the Wiki's
([Bird house trapping](https://oldschool.runescape.wiki/w/Bird_house_trapping)), the words and the order ours.

- Emptying before the 50 minutes are up "will save the clockwork but lose the birdhouse, the remaining seeds, and
  any loot that might have accumulated. A warning message is given". Ours: the warning is an item box ("The
  birdhouse won't be ready for another 20 minutes. Emptying it now only saves the clockwork: the house, its seeds
  and its catch are lost.") and a menu ("Empty the birdhouse early?" / "Empty it." / "No, leave it."), the shape of
  the valuable seeds warning. A house that gets ready while the warning stands is emptied with its catch.
- Reset gives the same warning (ours; the Wiki only describes Reset on a house that is ready), then rebuilds.
- Reset puts down a bird house the player carries before it makes one ("will now use pre-made birdhouses the player is
  carrying before attempting to make one out of materials"), without asking for logs. The clockwork stays with the
  player. Ours: it goes down at the moment the logs would be used, 2 ticks after the emptying, and one above the
  player's Hunter level is passed over for the logs.
- "If the player has multiple types of logs in their inventory, there will still be a prompt for the type of log to
  use." Reset and Build ask "Which logs would you like to use?" on the picture menu. Ours: the words, listing only
  the logs the player has the Hunter and Crafting levels for, and Reset asking before it empties the house, so
  closing the menu changes nothing.

## Not covered

- The seed level while a house is catching counts down one seed per tenth of the 50 minutes;
  only the 3/10 reading is captured.
