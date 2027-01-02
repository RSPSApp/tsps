# Hunter

`Hunter.plugin.js` attaches hooks only; each activity is a module in this folder and reaches the
server through `api.core`. One shared tick task (`Runtime.Hunter.js`) drives cancellable actions, trap
lifetimes, creature respawns and session timers. Attribute state (birdhouses, crab traps, drift
nets, rumours, pursuit charges) is persisted and restored on login.

## Implemented

- **Trap families** (`Traps.Hunter.js`, `Rabbits.Hunter.js`, `Broavs.Hunter.js`): bird snares, box traps, deadfalls,
  net traps (swamp/orange/red/black/tecu salamanders), magic boxes/imp banking, monkey deadfall,
  rabbit snares flushed by ferret, and pitfalls with teasing (`Pitfalls.Hunter.js`).
- **Sandworm castings** (`Sandworms.Hunter.js`): Dig with a spade and bucket at 15 Hunter; a bucket of sandworms (10 XP, 59% at 15 to 70% at 99) or else sand (Wiki). Dig animation and messages are ours. Take-grubs on the bucket gives 1 to 5 sandworms and the bucket back (Wiki; the even odds are ours).
- **Imp-in-a-box** (`MagicBoxes.Hunter.js`): use it on an item, or "Bank" opens the Imp Release
  Negotiation Form (widget 478, rsprox recording 2256). The imp banks two items or stacks, then
  becomes a magic box. It refuses under Tele Block, above Wilderness level 30, in the Chambers of
  Xeric and the Theatre of Blood (each raid answers for itself) and for the items the Wiki lists
  (https://oldschool.runescape.wiki/w/Imp-in-a-box). The refusal messages are not
  captured; the form closing after the second item and the Deposit click being op 1 are assumed,
  not recorded.
- **Bait and scent**: tars, spicy tomato/minced meat, jerboa tail and kebbit baits (3% bonus for
  the matching creature), smoke from a lit/bruma torch or auto-applied anti-odour salt (2%).
  Ownership, per-kind trap limits (extra in the Wilderness), expiry/collapse and preflighted
  inventory transactions are enforced centrally.
  Investigate on a laid trap sends a bait line and a scent line: "This trap has been set without
  any bait." then "This trap hasn't been smoked." (box and net traps, rsprox captures rec 1108,
  local 1000275/1000405/1000412, rev 227/237, Leagues V/VI worlds only) or "Your scent lingers around this trap." (deadfall,
  local 1002597/1002600, rev 242). The lines for a baited or smoked trap are not recorded (ours).
- **Tracking** (`Tracking.Hunter.js`): five pursuit species, noose wand catches, ring of pursuit with
  10 persisted charges, trail varbits sent to the client. The wand must be worn: without it the kebbit runs off and the
  trail is gone (Wiki, Noose wand; rsprox 75, tick 14749). The polar kebbit's lines, animation, sounds and catch in one tick
  are from rsprox 75 (rev 227, Leagues V, ticks 14704-14805); the other creatures' are ours. Live also has the player
  inspect the tunnel the tracks come out of; here the next tracks show at once. An Inspect there
  plays animation 5216 and answers two ticks later; here it answers at once, without it.
- **Catching** (`Catching.Hunter.js`, `LuckyLoot.Hunter.js`): falconry, four butterflies, sunlight/moonlight
  moths with barehand and net curves, twelve impling species with rebuilt Wiki loot tables,
  released-butterfly boosts, and Lucky jars resolved through `hunter:lucky-loot` or the local
  reward-casket tables.
- **Hunter's mixes** (`Catching.registerMixes`): Drink on the six two-dose butterfly and moth mixes,
  registered with the Potions plugin (`potions:register`) so they share its doses and 3-tick delay,
  without its eating delay (`eatingDelay: false`; Wiki: no eating or attack delay), and kept out of
  the chugging barrel (`chuggable: false`; Wiki: Chugging barrel).
  Each dose gives the jar's own bonus (`bonus`) to the drinker and, in a multicombat area, to up to
  three other players within two tiles who accept aid (Wiki "Hunter's mix" and each mix's page).
  The last dose leaves a butterfly jar. A moonlight moth mix drink sends "You drink some of your
  potion." before the doses-left line (rev 241 rsprox_transcripts/241/900128.txt ticks 12 and 15,
  `data/potion-drink-lines.json`); the other five have no recorded drink, so they send only the
  doses-left line. Making the
  mixes (jar + raw hunter meat with a pestle and mortar) and their Empty option (no source says what it
  leaves) are not implemented.
- **Birdhouses** (`Birdhouses.Hunter.js`): nine tiers, crafting, seeding (hop/herb/allotment/flower/
  bush), 50-minute wall-clock growth, nest/ring/egg/clue-nest/scroll-box rewards, reset.
- **Aerial fishing** (`Aerial.Hunter.js`): cormorant hire, king worms/fish offcuts/whole-fish feeding,
  Molch pearls, golden tench, spirit flakes, Rada's blessing, fish cutting and clue bottles.
- **Herbiboar** (`Herbiboar.Hunter.js`): five starts, cache-derived trail graph, fossil/numulite
  inspections, tunnel flush, 1-4 herbs by Herblore level with magic secateurs, Herbi pet.
- **Drift net fishing** (`DriftNets.Hunter.js`): Ceto or the tunnel beside her (daily/permanent numulite;
  the sea floor is reached by the rowboats in `plugins/areas/FossilIslandUnderwater.plugin.js`), two anchors,
  Annette's 2,000-net storage, active chase and passive capture, fish/fossil/clue rewards and
  bank-for-5-numulite, 44 Hunter/47 Fishing level-gated.
- **Crab traps** (`Crabs.Hunter.js`): red, blue and rainbow traps, built once with Construction. A crab only the
  trapper sees comes up near a baited trap and walks to it 15 ticks after the bait (rainbow 25). The lid falls for
  everyone nearby 3 ticks after that, 4 at the Pandemonium's third and fifth trap, and the trap is full 3 ticks later. Emptying is at once and
  sends the loc again, lid up. The trap baits itself 3 ticks after, or sooner with a click, without looking at the
  Hunter level. Bait can't be taken out. Leaving, dying or logging out empties the traps. Timings from rsprox captures
  3834 (rev 235), rsprox.com e4743648d0064c71a0e470612b472269 and fd0bac444d80456e8e231693d3fd0b26 (rev 243), the waits
  from the Wiki, and when the crab emerges and starts to drop from its animations' lengths in the cache. Ours: the messages, where the crab comes up, the building animation and the walk on the other islands.
  Crushing a crab is Herblore's (docs/herblore.md, "Grinding"), cutting one Cooking's (docs/cooking.md).
- **Dungeon** (`Dungeon.Hunter.js`): seven Chambers of Xeric bats and the Neypotzli moss-lizard rope traps (docs/moons-of-peril.md).
- **Rumours** (`Rumours.Hunter.js`): six guild hunters, eligibility and consecutive-rumour settings,
  rare-part pity/outfit rates, four loot sacks, quetzal-whistle blueprints and guild armour.
- **Broavs** (`Broavs.Hunter.js`): While Guthix Sleeps pit trapping, wild broav capture, hunting-expert
  training, release and pick-up.
- **Goats** (`Goats.Hunter.js`): the goat pit on Wyrmscraig, from 60 Hunter and Sheep Herder. Spikes and a cattleprod
  from the supplies beside Geoff, one set of spikes a pit, goats driven in with the cattleprod (20 XP) or dragged across
  with Telekinetic Grab or Dark Lure (10 XP), 16 to 24 to a pit by Hunter level, then 100 to 179 XP and a horn or a fur
  for each goat cleared, one a tick. See [Goat hunting](#goat-hunting).
- **Free bird snare** (`Supplies.Hunter.js`): Take on the Isle of Souls bird snare loc
  (`hunting_bird_snare_for_taking`, 2167,2981) plays human_pickupfloor and gives one bird snare with
  sound 2582 a tick later; holding three it says "You already have plenty of those." (rsprox.net
  recording 70, rev 227 Leagues V, ticks 2603-2627). Only the inventory counts, and the cap of three is
  the one recorded boundary (refused at 3, taken at 2); the full-inventory reply is not recorded.
- **Pets**: baby chinchompas, Herbi, Quetzin and Mr McGroot roll from `hunter:success`; spawns for the
  Varlamore creatures/moths, guild NPCs and tecu salamanders live in `npc-spawns.json`.

## Approximations and known limits

Catch curves use the Wiki's published success-chart low/high values with the 256-roll
interpolation in `Context.probability`. Where the Wiki publishes no numbers, the code carries a
`ponytail:` comment naming the estimate:

- Tatty-fur quality, Herbiboar's 1/100 tracking failure, birdhouse clue-nest pre-rolls
  (1-30/1500, marked approximate on the Wiki), drift-net scare odds/passive timing/fossil
  amounts, aerial pearl and clue rates, and rumour rare-part rates are estimates.
- Drift-net shoals are scared into swimming to the nearest non-full net and caught on arrival;
  they cannot get stuck on rocks, each other or the player.
- Pitfall prey follows the player (the engine's NPC follow) and attacks on contact, for about 100 ticks
  (larupia capture: teased at 252, gave up at 355). Ours: the 16-tile range. Sunlight/moonlight antelopes
  use the Wiki's flat 255/255 chart.
- Lucky jars only give one clue-table roll; another plugin may answer `hunter:lucky-loot`.
- Letvek and Stymphalak have no usable rev237 assets and are excluded. Aerial
  fishing uses king worms/fish offcuts because fish chunks and javelin heads are absent.
- Box traps need Eagles' Peak from stage 6, when Nickolaus teaches them at the camp (the Wiki asks
  for partial completion); quest plugins answer `quest:is-complete`, or the fallback reads
  `quest.<key>.stage >= 2`. Tracking, box traps, Herbiboar and a full drift-net cycle have been
  played through with the agent MCP; most other methods have not.

## Goat hunting

Sources: the Wiki ([Goat hunting](https://oldschool.runescape.wiki/w/Goat_hunting),
[Goat Pit](https://oldschool.runescape.wiki/w/Goat_Pit), [Wyrmscraig Goat](https://oldschool.runescape.wiki/w/Wyrmscraig_Goat),
Geoff and his transcript), the cache, a rev 243 recording that dkmako made and described in
[#10149](https://github.com/RSPSApp/tsps/issues/10149) (the supplies, 6 goats prodded in, 23 dragged in with Telekinetic Grab,
29 cleared, Geoff's first talk), and these videos read frame by frame, as no recording of the pit was found on rsprox.net or
rsprox.com: [A](https://www.youtube.com/watch?v=wc0hPraqFVs), [B](https://www.youtube.com/watch?v=-vwOJXV4JOE),
[C](https://www.youtube.com/watch?v=M6AFjSvRW3U), [D](https://www.youtube.com/watch?v=vqsyNaqv2sg),
[E](https://www.youtube.com/watch?v=YaEaYKDkKh8), [F](https://www.youtube.com/watch?v=coR3ZnzgqM8).

- **The pit** is the player's own: loc 62343 (`goat_pit`) turns on varbit 15726 (`goat_pit_state`: 0 empty, 1 lined, 2 one
  goat, 3 some, 4 full). It shares varp 5706 with the spikes (15724), the count (15725) and Geoff's introduction (15727).
  All of it is saved, as Geoff's bit has to be.
- **The goats** are shared, and somebody else's goat can't be taken over while it moves. They live where #10149 saw them, within
  three tiles of home, and are back there nine ticks after they go. Their options are off from the edge of the pit until then.
- **The supplies** (#10149): animation 832, sound 2582, the item and the line on one tick.
- **Lining** (#10149): the line comes with animation 14474; two ticks later one set of spikes is used, with sound 12044.
- **Prod** (#10149; A 2:43 to 2:53, B 4:10 and 6:33): the goat bleats (12037) and runs from the tick after, two tiles a tick, to
  the middle of the pit's side. A tick after it gets there it screams (12042), the tick after that it leaps (14461), and two
  ticks later it counts. It goes in from a row beside the pit too. A goat not sent at the pit runs up to five tiles, less when
  the ground stops it: #10149's two went five tiles to the water and four to a blocked tile.
- **Spells** (#10149; C 6:36 to 7:14, B 7:01 to 9:00): when the spell lands and the line from the goat to the caster crosses
  the pit, the goat bleats (12037) and is dragged to the side of the pit nearest to it, 30 client cycles a tile (an exact
  move), and leaps with 14463 a tick after it gets there, without a scream. The pit may be lined while the spell flies. Dark
  Lure lands when Telekinetic Grab would, 46 client cycles after the cast and 10 more a tile, its hit (1884, height 124) and
  sound (5031) sent with the cast: rsprox.net 1858 (rev 227, on implings), ticks 33510, 33875 and 34006. Its leap is the one
  in Jagex's launch clip (Wiki file "Wyrmscraig Launches July 29! (19).gif"), compared with the cache's frames.
- **No sharp spikes** (#10149): a prodded goat goes to the edge and stops there; the tick after, as it turns to the pit, comes
  "You need to replace the spikes in the pit."
- **Shouts:** the sounds go to the player alone and come every time (#10149), the shouts only sometimes. Counted in #10149
  and A to C: "BAAAAAH!" 8 of 15, "Baaaaaaaaaaa!" 5 of 11 and "Baaaa?" 10 of 37, here one in two, one in two and one in four.
- **On its way** a goat goes in whatever happens to the pit: 25 can end up in a pit for 24 (B 7:41 to 8:08).
- **Clearing** (#10149; A 2:03 to 2:14): the first goat on the click's own tick, breaking the spikes, then one a tick, each with
  animation 827 and sound 2582. A full pack ends it, and the rest stay in the pit.
- **Geoff** has introduced himself as the player's last line opens (#10149), so leaving before that starts him over.
- **Rumours:** Gilman, Cervus and Teco, with Sheep Herder and 62 Sailing; a hoof at 1/48, sure by the 96th goat (90 in the
  guild hunter outfit). Never in a league, as the Wiki names no region for it.

Ours, as I found no source:

- A prod reaches a pit up to five tiles off (as far as a goat runs; four is the furthest seen), when the goat is no further to
  the side than it is from it.
- A goat pulled by a spell without the pit in between comes up to five tiles closer, and no further than beside the caster.
- A full pit does as an unlined one, and the spells as the prod does: the goat stops at the edge, where the line comes.
  A pit lined while such a goat is still on its way takes it after all.
- Dark Lure drags, bleats and leaps as #10149 saw Telekinetic Grab do.
- A player on the tile a prodded goat leaps from holds it up, as players do any NPC here; after 10 ticks the goat gives up.
- "You need some wooden spikes to line the pit.", the refusal below 60 Hunter, Inspect on a lined pit with no goats, and what
  the spikes' supply says to a full pack. The spikes can't be banked (Wiki, Wooden spikes); the line for it is the one other such
  items have.
- A second Telekinetic Grab within five ticks waits for the first to end, unless the player clicks on something else in the world.
  If its goat has wandered more than ten tiles off by then, the player walks up to it first, as for a fresh click.
  The spell's own five ticks are B 4:02's.
- Dark Lure keeps its 17 ticks between casts here too (Wiki, Dark Lure: "10.2 second cooldown"; the twelve casts of rsprox.net
  1858 are 19 or more apart), and one clicked sooner only stops a walk. In Jagex's clip (19) two on goats are about nine ticks apart.
- When a player had goats in the pit before talking to Geoff, he has introduced himself as his last line opens.

Left out: a failed prod. Jagex's design post spoke of "roughly 15% at Level 60 Hunter", but nothing since the release shows a
well-aimed goat refusing. Also left out: shipping a goat to Port Sarim for 1,000 Sailing XP (Wiki, Wyrmscraig Goat).

## Trap, catch and trail feedback

From rsprox captures (box traps 119, 120, 1104, 1108, 1871, 4002, 4051; bird snares 70, 1102, 1788;
net traps 1108, 1115, 1128, 1858; deadfalls 1105, 1757; pitfalls 1108, 1757, 1858; broav pit 1698;
butterflies and moths 95, 1634, 3279, 4051; herbiboar 127, 552, 554, 1858; bird houses 545-572):

- Laying: the lay animation, the set-up sound (box 2636, bird snare 2646, net 2644, deadfall 2645)
  and `You begin setting up the trap.` (`... a trap.` for nets and deadfalls) come at once, all
  spam. A box trap or snare goes on the floor until its loc replaces it (2 and 3 ticks); a tree or
  boulder shows its setting loc and the trap stands a tick later. Reset lays again three ticks
  after the dismantle. Every laid snare and box trap stands at rotation 2 (17,987 of 17,993 in the index).
- Bird snares laid in a row go by the skilling timer (local 1002659 ticks 339-354, 566-581, 1009-1016): a snare
  standing sets it to 4, and the next one clicked while it runs, or on the tick it is up, stands when it is up, with
  the line but no set-up animation or sound. Once it has run out a snare takes its 3 ticks again. Ours: a timer
  another skill left counts the same. No recording shows box traps laid in a row, so they keep their 2 ticks.
- Deadfalls leave their 5212 animation to play out (about 4 ticks) after setting up, baiting and
  dismantling: live sends no reset (`keepsAnimation`; the user's rsprox recording
  pyre-fur-and-smallpouch-1, rev 242, and 1105, 1108, 1757). Other traps still reset when the action
  ends. Baiting one says `You lay the jerboa tail beneath the deadfall as bait.` (the same recording;
  other deadfall baits take the same line).
- Each trap state sends the cache's `add_overlaytimer_loc` timer: yellow while it waits, green on a
  catch, red when it failed.
- A catch shows the creature's trapping loc (the cache's `_full_` loc renamed `_trapping_`, or
  `_catching_` for saplings; box traps add the side opposite the one the creature came from) and a miss the failing
  loc, with the trap's sound; the full or failed loc follows two ticks later. No message is sent.
  A missed deadfall shows its failing loc for 3 ticks, then the bare boulder, free to set again (rsprox 242/911691
  tick 8757, set again at 8774; 242/920303 tick 17415; 242/920514 tick 5150; kebbits, other players' traps). Ours:
  pyre foxes the same, as no recording has one missed, and the bait is left where the trap was.
  Since the 7 October 2026 update a missed net trap then stands as the cache's `hunting_sapling_up_reset_<colour>`
  and `hunting_sapling_net_reset_<colour>` locs (Dismantle, Reset) two ticks after the failing loc (rsprox
  241/911545 tick 1969 to 1971, 242/911710 6882 to 6884, 242/912180 1566 to 1568; all normal members worlds). The
  100 ticks before it collapses come from the Wiki (Net trap page), not a recording: in all three the player has walked out of
  view before the trap could collapse. Dismantle returns the rope and net; Reset sets the trap again.
- A bird lands before that, caught or missed: it reaches the snare, plays `bird_landontrap` (5171) 3 ticks later and the
  trapping or failing loc shows a tick after (rev 230-243: 496 catches, 408 misses). Live hops it onto the snare in one
  tick; ours walks the last tile or two.
- A caught bird is back 6 ticks after it is gone (local 1002659 and every other recorded one), a butterfly 7 (7,391 of
  7,397). Chinchompas and embertailed jerboas take 7 (Wiki infoboxes: [Chinchompa](https://oldschool.runescape.wiki/w/Chinchompa_(Hunter)),
  [Embertailed jerboa](https://oldschool.runescape.wiki/w/Embertailed_jerboa)); recorded difference: 38 of 42 chinchompas came back
  after 6, and recording 4002's (rev 237) jerboas after 49. Ours: 7 for ferrets too (one recorded, 6), and the older 10
  for moths and the other traps' prey (none recorded).
- Check and Dismantle: the trap's own animation (5212, or 5207 for snares and nets), then two ticks
  later sound 2632, `You dismantle the trap.` and `You've caught a <creature>.` (spam), then whatever the
  catch completes (local 1002659 tick 600). Where the rest goes depends on the trap (rsprox captures): a box trap's
  rumour part comes before the lines (8 of 8 in 1104, 1108, 1118, 1129 and 4002) and its other lines after; a deadfall's
  catch completes before them (22 of 23 in 1105, 1108 and 1757; its one recorded part came between the two lines, ours
  before); nets and pitfalls send everything after. Pitfalls
  send the dismantle line at once and `You've caught a <creature>!` a tick later. Collapses:
  `The box trap that you laid has collapsed.`, `The net trap that you set has collapsed.` (spam),
  `The bird snare that you laid has fallen over.` (game), `The deadfall trap that you constructed has
  collapsed.` (game; 1108 tick 19220).
- Setting a deadfall without logs or a knife says `You need some logs and a knife to set a deadfall
  trap.` (the user's rev 242 recording 20261112T001359 tick 36; 1108 ticks 17710, 18947).
- A deadfall keeps its log 3 times in 4 (Wiki, 19 August 2026 update), decided as it stands and with no message
  (kept 22 of 30 times in rsprox 242/900294, 900297 and 900298). Pitfalls always use theirs.
- A deadfall's log can come from a carried or worn log basket (or forestry basket), open or closed, when the inventory
  has none (Wiki, 23 September 2026 update). A kept log stays where it was. No other trap uses the basket.
- A deadfall first looks for prey 13 ticks after it stands (`firstLureTicks`). In recordings after the 19 August 2026
  update prey first heads for it then and it closes from tick 14; before it, from ticks 20 and 21. The Wiki gives the
  same 7 ticks off, as 15 to 8. Later looks keep the shared pace.
- A third deadfall says `You can only have two deadfall traps set up at a time.` (rsprox 242/900298 tick 32; the limit
  is two at every level, one before the 19 August 2026 update). Snares, box traps and net traps share `You may set up
  only <n> traps at a time at your Hunter level.` (242/920233 tick 3046, 237/1108 tick 22055, 227/910445 tick 1697).
  No recording has a pitfall, rabbit snare, magic box or monkey trap refused, so they use the shared line too.
- Barehanded butterflies and moths resolve on arrival: `hunting_impling_catch`, the creature's
  `_out_spot_anim` graphic and sound 7870 (45 cycles late), `You catch and release the <name>.`
  The sapphire glacialis, netted or barehanded, says `You release the sapphire glacialis butterfly.`
  One league-world recording says `You release the sunlight moth.` (1108 tick 24157); ours still says
  `You catch and release the sunlight moth.`
- Netted butterflies and moths resolve on arrival too, as impling net throws do (95, 1757, 1858: swing,
  sound and XP on one tick). Every butterfly or moth throw plays `ii_human_net_throw_oldnet` (6606;
  the magic net's is 6605) and sound 2623, hit or miss (local 105662, 106000; no capture has a magic net). A
  miss says nothing, plays `flapping_1` (1999), then follows the creature and tries again 4 ticks
  later until it is caught, the creature is gone or the player does something
  else; sound and timing are as reported for captures 1001961 and 1001959 (rev 242). No capture in the
  public index shows a missed throw. Ours: barehanded misses do the same (none is captured), and
  clicking again throws no sooner than 2 ticks after the last throw. A catch without a jar releases the
  creature as the barehanded catch does — its `_out_spot_anim` graphic, sound 7870 and the spam line
  `You catch and release the <name>.` — and it is gone a tick later; a jarred catch takes it off the
  map the same way without the release graphic: `You manage to catch the butterfly and place it in a
  jar.` (game message, local 101140). Ours for a jarred moth: `You catch the creature in a jar.` (no capture
  covers it).
- Herbiboar trails: the bush-search animation, then the object's line two ticks later; the harvest is
  `pruning_high` with the herbiboar waking, then sound 1641, the herbs and two game messages.

## Pitfalls

From rsprox captures (spined larupia: a main-game capture, rev 242, `hunter/larupia`; graahk 1108, 1858;
kyatt 1757; sunlight antelope 1108, 4046, 4051, Leagues worlds) and the Wiki ([Pitfall trapping](https://oldschool.runescape.wiki/w/Pitfall_trapping)):

- Each pit is the map's 2x2 multiloc (`hunting_pitfall_1..18`) on its own varbit
  (`hunt_pitfall_state<n>`): 0 Pit, 1 Spiked pit, 2 collapsing, 3 or 4 full. The loc never changes,
  so Trap, Jump and Dismantle route to the pit from either side.
- Every state change sends script 6678 at the pit's coord; a set pit then gets the yellow
  `add_overlaytimer_coord` timer (301 ticks) and a full one the green (141; 143 on Leagues worlds). An untouched set pit
  collapses after 300 ticks: varbit 0 and `The pitfall trap that you constructed has collapsed.`
- Tease: `hunting_teasing_animal` with sound 2524, no message. Without a teasing stick or spear:
  `I don't want to lose a finger by poking it. Maybe I should get a professional teasing implement instead.`
- The player lands three tiles from where they jumped, on the far side of the pit.
- Catch, in ticks after the jump: the creature steps one tile at a time onto the loc's coord, along its
  row or column: from 2 tiles at +5 and +6, from 3 at +3, +5, +6, from 4 at +3, +5, +7, +8 (larupia
  tick 506). Two ticks after the last step the varbit goes to 2 and it plays its fall (5234, antelopes
  10928) with graphic 933 or 935 and pit sound 2638. Three ticks later the pit shows full, with the
  creature's sound (larupia and graahk 667, kyatt 836, sunlight antelope 7890): 3 when the jump runs
  the loc's own way ((rotation + 2) % 4, north = 0), with graphic 933; 4 the other way, with 935. The
  creature goes then and is back at its spawn a tick later. The same pit catches the next creature at
  once (1757, ticks 19124 and 19143; larupia ticks 201 and 229).
- Miss (1108, tick 21487; larupia, tick 422): a step towards the pit at +3; at +5
  `hunter_bigcat_leap_npc` (5231), sound 2619 and the creature's two `leaptrap` projectiles; at +7 the
  creature is beyond the pit, knocks a player standing there back two tiles (5206, sound 513) and
  follows on. That creature won't use that pit again, even teased afresh, until it is caught: the player
  still jumps, and three ticks later gets `The larupia won't jump the same pit twice in a row.` (larupia
  ticks 438 and 471). Ours: antelopes use the cache's `unicorn_rework_leap_npc` (10929); no antelope
  miss is captured.
- A full pit left alone collapses with the same message about 140 ticks after it filled, the catch lost
  (larupia ticks 519 and 659). Not copied: on Leagues worlds live also sent it after the pit was
  dismantled.

## Impling catching

From rsprox captures (main game 1342, 1389, 1510, 2520; Leagues 92, 95, 164, 1757, 1823, 1858)
and the Wiki ([Implings](https://oldschool.runescape.wiki/w/Implings),
[Baby impling](https://oldschool.runescape.wiki/w/Baby_impling)):

- A catch resolves on the tick the player reaches the impling (most attempts by a player already
  in reach land on the click's own tick, most others one tick later): the net throw
  (`ii_human_net_throw_oldnet`, 6606) or barehanded grab (`hunting_impling_catch`, 7171), sound
  2623, the message, the jar or loot and the XP arrive together.
- The impling plays `ii_impling_caught` (6615) and is removed two ticks later, in every attempt
  whose window shows the removal (1342; Leagues 92, 95, 1858).
- Messages: "You manage to catch the impling and squeeze it into a jar.", "You manage to catch the
  impling and acquire some loot." (barehanded without a jar, outside Puro-Puro), "You don't have
  an empty impling jar in which to keep an impling.", "You need a Hunter level of at least # to
  catch this impling." (with " barehanded" when no net is wielded), and "You'll need to clear
  some space in your pack to catch this impling without a jar."
- Puro-Puro's fixed spawns return 50 ticks after removal for earth and essence implings and 7
  ticks for the others (Wiki). Puro-Puro needs a jar for every catch; outside it a barehanded
  catch without a jar is looted at once.

Impling jar supplies: [Anchovy oil, revision 15186565](https://oldschool.runescape.wiki/w/Anchovy_oil?oldid=15186565) describes eight anchovy paste used on an empty vial with a sieve; [Imp repellent, revision 15185078](https://oldschool.runescape.wiki/w/Imp_repellent?oldid=15185078) gives the flowers, unboostable Herblore 3 and 5 XP. [Impling jar, revision 15183926](https://oldschool.runescape.wiki/w/Impling_jar?oldid=15183926) describes one repellent followed by one butterfly jar at the Rimmington still. The existing Herblore plugin applies its Druidic Ritual gate to the flower mix; its applicability to this recipe is not established here. As a conservative server policy, either still refuses swamp tar while Rimmington holds repellent, and Rimmington refuses repellent while the player has stored lamp oil; retail collision behavior has not been captured.

Not reproduced: the two main-game barehanded loot catches gave 14 (earth, 1510) and 16 (essence,
2520) Hunter XP, against the Wiki's overworld 27 and 29; no source explains it, so the
Wiki value stays. 
Roaming spawns ([Implings](https://oldschool.runescape.wiki/w/Implings)):

- Puro-Puro (`minigames/impetuousimpulses/Roaming.ImpetuousImpulses.js`): each point holds an
  invisible impling that manifests after the existing 200 ticks and is replaced two ticks after
  capture, rolling its tier's Wiki table. The embedded Puro-Puro map in
  [Implings revision 15360701](https://oldschool.runescape.wiki/w/Implings?oldid=15360701)
  supplies 10 low, 12 mid and two high precursor points. The high points are (2576, 4336) and
  (2610, 4301); the previous extra points (2570, 4298) and (2610, 4338) are uncorroborated.
  That revision's prose instead says 21 low/12 mid/two high, contradicting its map; eleven
  additional low points are not invented. The map's integer X/Y descriptions match its marker
  centers offset by half a tile. This is plugin-owned spawn configuration, not a generated
  NPC-definition export.
- The same Wiki revision explicitly says implings cross obstacles including water and magical
  wheat. Roaming Puro-Puro implings use the existing movement clipping opt-out. The estimated
  wander radius remains eight, capped by each point's distance to the cache-backed interior
  rectangle (2562..2621, 4290..4349) to contain ordinary spawn-centered wandering. This cap is a
  server containment choice, not evidence for retail radius or a forced-displacement boundary.
  Overworld movement remains outside this change. The Wiki's two-minute
  invisibility claim carries a confirmation-needed qualification; this change preserves the
  server's timers rather than establishing retail timing.
- Overworld (`Overworld.Hunter.js`, driven by the shared tick): every 30 minutes the previous
  implings are removed and 4 high, N (5-10) mid and 2N low implings appear at random points from
  the cache's map data, invisible for two minutes, plus a crystal impling in Prifddinas. A caught
  one is gone until the next cycle. Not in: the Wiki's fixed low-tier points (ten, and Zanaris
  marketplace) have no coordinates here, and the wander radius (8) is an estimate. The imp
  defenders (npc 5738) freeing jarred implings are not in.

The same flight rule also applies to the 51 fixed Puro-Puro implings loaded by the world spawn
definitions. The existing `npc:added` event applies it after the loader has set each NPC's
position and radius, covering deferred activation on ordinary entry. Radius never grows:
the fixed default of five is capped by the same interior rectangle (edge points at 2563 or 2620
can otherwise target across the enclosing walls). The broader Hunter realm rectangle remains
2560..2623, 4288..4351. This is the same server containment inference as for roaming.
The Hunter-owned fixed return path is preserved: two ticks of the caught animation, then seven
hidden ticks for baby/young/gourmet/eclectic or 50 for earth/essence before returning visibly
to the original spawn. The existing native suite now also loads the actual world definitions,
activates the fixed population, checks real wheat collision and NPC/realm controls, dispatches
Catch, and completes both seven- and 50-tick return paths through another ordinary Catch.
Actor placement/equipment/levels/approach and successful RNG are supplied. Natural random
wandering, client rendering and generic impling teleport/expiry timing remain unverified.
The Wiki also distinguishes obstacles drawn as minimap lines. Cache242 supplies 244 unique
wall-type placements, all on the enclosing edges x2561/2622 or y4289/4350 (raw records can
repeat when preceding cases load the same map). The native fixture checks actual
wall orientations and player collision on all four edges, every fixed/roaming destination
square's interior containment, and the real coordinator/queue with supplied extreme rolls.
The interior cap prevents ordinary spawn-centered wandering across those walls; it does not
provide generic wall collision after forced displacement or establish overworld wall parity.

The existing `impetuous-impulses.test.cjs` suite includes a native roaming route: real plugin
startup, cache-backed Puro-Puro magical wheat, movement queues with player/ordinary-NPC collision
controls, packet-listener Catch dispatch, jar conversion, and real task-owned removal,
replacement and manifestation. It supplies actor location/levels/equipment, approach and
successful catch RNG. It does not prove natural random wandering, client rendering, travel,
retail timing or imp-defender behavior. Run from `server/` after building:
`node --test tests/impetuous-impulses.test.cjs`.

On cache revision 242, immutable source `9ae5d54ff3a1312f3326bbd97977d20862c9b6dc` passed all
22 suite tests plus three `movement-stopping.test.cjs` controls in HF. The identical roaming
fixture on baseline `718926828fcb000dcd314641844f2f70ba7d6ac1` exposed 26 instead of 24 points,
clipped flight and the missing replacement flag (four leaf failures plus a parent summary).
At cached wheat 25026, (2579,4331) to (2580,4331), the player and ordinary NPC stayed blocked;
the roaming impling was blocked before and crossed after. The fixed run also passed jar
conservation on a repeated Catch and an invisible replacement, plus removal and manifestation
completion. Source, compiled output and all 28 cache-file checks were unchanged. These results
qualify that revision; later source integrations need their own relevant validation.

## Sources

Requirements, drop tables and success charts come from the [OSRS Wiki](https://oldschool.runescape.wiki/w/Hunter)
and were checked against the rev237 cache with the `dump:*` scripts. Tracking trail
coordinates/varbits adapt [Void](https://github.com/GregHib/void)'s data (BSD-3, see
`Tracking.LICENSE`); Herbiboar search coordinates adapt RuneLite's herbiboar plugin (BSD-2, see
`Herbiboar.LICENSE`); leap/rabbit spotanims use RuneLite `SpotanimID` ids. Earlier trap work used
Near-Reality as a behaviour sketch; no code from it is used (it has no license).

Check: `yarn build && node --test tests/skill-max-level.test.cjs` from `server/`.

## Drift-net clue rewards

The [OSRS Wiki's drift net fishing reward table](https://oldschool.runescape.wiki/w/Drift_net_fishing)
specifies pufferfish when a successful medium-clue roll cannot award another clue. The harvest
now retains that outcome when the medium-clue capacity is reached in inventory or bank, and
when a clue has already been rolled earlier in the same harvest. Previously those successful
rolls instead chose an ordinary fish from the level-dependent table.

The reward path still checks the fossil pre-roll before the clue roll. An empty fossil roll
stays empty, as the Wiki's cited explanation specifies. A failed clue roll still selects an
ordinary fish. The server's explicit clue-vessel opt-out continues to skip the clue roll and
select fish; its existing quest-dependent scroll-box conversion and capacity rules are preserved.

Regression coverage exercises the real reward generator with the shared clue-capacity policy,
both inventory and bank ownership, and repeated clue wins within a harvest. Five regressions
failed before the fix. A native harvest regression takes the generated rewards through the
registered object interaction and collection dialogue. Rare clue-roll branches are selected
deterministically in regressions; no direct drift-net reward capture was found in the indexed
recordings, so these changes rely on the Wiki rather than a recording ID.

A live check used supplied ordinary equipment and skills plus Bone Voyage completion as setup:
Ceto charged 200 numulite, setting a net consumed one net, one passive catch at level 99 gave
77 Fishing XP and no Hunter XP, and taking the harvest delivered one oyster and cleared the
net. This checks the normal collection path; the rare clue outcomes were verified by the
regressions, not by that live catch.

## Jar generator and Elnock equipment payment

[Jar generator, revision 15367163](https://oldschool.runescape.wiki/w/Jar_generator?oldid=15367163)
specifies 100% charge, 3% per impling jar and 1% per butterfly jar, with the generator disappearing
when exhausted. Charges are stored on the item and survive bank cloning. The final output replaces
the exhausted item, so it can fit in that slot in a full bag. Earlier uses require an empty slot;
refused uses preserve charge. Its `Impling-jar`, `Butterfly-jar`, `Check` and `Destroy` options are
confirmed by revision 242's `ii_jar_generator` item (11258); Destroy uses the existing shared item
handler. Exact Check, insufficient-charge, full-bag and recharge dialogue wording is not recorded;
the plugin supplies functional messages. The charge arithmetic comes from the Wiki, without a
captured generation event. The initial RSProx item-11258 query found no matches; this is not proof
that no relevant recording exists.

The Wiki specifies one owned generator and a choice to recharge the existing one for the same
payment when requesting another. Elnock detects it in carried equipment/inventory or non-search
bank tabs, asks for confirmation, and checks the current item and full payment again. Charge
updates affect that instance rather than creating another. A generator lost on an unsafe death
is not kept or dropped. Safe deaths preserve it.

The equipment payment recipes require all three listed stacks. The imported Elnock transcript
explicitly uses **and**: three baby/two young/one gourmet for repellent; three gourmet/two earth/one
essence for the net; three essence/two eclectic/one nature for the generator. Cache structs
1240–1242 bind those item/count pairs; the earlier plugin incorrectly treated them as alternatives.
The separate offer exchanging one filled jar of any type for three empty jars remains a choice
of a single jar. Generated dialogue data is unchanged.

Validation extends `impetuous-impulses.test.cjs` for cumulative payment and refusal
conservation, and `small-conversions-preset-copies.test.cjs` for registered Trade/Confirm and jar
actions with real Player/Inventory, seeded bank/skills and a registered Hunter catch. The recharge
choice uses the real dialogue handler. Seeded actors, positions and deterministic catch RNG are
supplied setup; these checks do not establish natural travel, packet/client rendering, precise
retail wording or a complete death sequence. From `server/`, after building and obtaining the
matching cache, run `node --test tests/impetuous-impulses.test.cjs` and
`node --test tests/small-conversions-preset-copies.test.cjs`. The PR retains the observed execution
results and their validated revisions.


## Combined net trap item (#7612)

The current cache's stackable Net trap (`ItemIdentifiers.NET_TRAP`, 34631) can be used on a
Young tree or carried while selecting Set-trap, for all five salamander trap kinds. Each setup
consumes one item when it commits; Check, Dismantle, Reset, collapse and cleanup preserve that
combined item. The adjacent cache ID 34632 is a bank placeholder, not another usable trap.

[Net trap (item), revision 15383848](https://oldschool.runescape.wiki/w/Net_trap_(item)?oldid=15383848)
and [Net trap, revision 15401667](https://oldschool.runescape.wiki/w/Net_trap?oldid=15401667)
describe the 7 October 2026 change: combine one rope and one small fishing net at 29 Hunter,
with no XP, to make the reusable item. It cannot be unpacked. Combining works in either order
and checks the complete inventory exchange before removing anything. The combined item is
required for Set-trap: separate rope and net must be combined first. Combining is refused on
free-to-play worlds before checking the Hunter level or spending inputs, using FreeToPlay's
existing members-item line. The no-trap and Hunter-level refusal wording remains TSPS-authored;
no new message, animation or timing capture is claimed.

`server/tests/hunter-net-traps.test.cjs` retains the caught/failed loc, sound, timing and collapse
checks from #4992 and adds item setup, stack accounting, all five level gates, cancellation,
replay/owner/count limits, full-bag retrieval, private-area recovery and combination controls.
These use actual Player/inventory/loc and Hunter action logic with isolated map/world fan-out;
they are not a full World or client-render test. The original native item-on-tree failure was
reproduced beside the natural swamp tree, with a separate-component Set-trap control from the
original implementation. That historical control is not a supported current setup route.
Other Hunter approximations above remain unchanged.
