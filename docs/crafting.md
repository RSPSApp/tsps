# Crafting

`server/plugins/skills/Crafting.plugin.js` registers the units in `server/plugins/skills/crafting/`:

| Unit | What it covers |
| --- | --- |
| `Shared.Crafting.js` | The skillmulti menu and common make-many loop |
| `Leather.Crafting.js` | Needle on leather, hard leather, dragon leather, snakeskin, Xerician fabric and Hueycoatl hide; studs, kebbit claws, hide shields |
| `PheasantCostume.Crafting.js` | Needle on pheasant tail feathers: the pheasant costume's hat, legs, boots and cape |
| `Gems.Crafting.js` | Cutting gems (with crushing) and amethyst |
| `Jewellery.Crafting.js` | Gold (446) and silver (6) jewellery at a furnace, 'perfect' jewellery, stringing amulets |
| `Glassblowing.Crafting.js` | Glassblowing pipe on molten glass |
| `Pottery.Crafting.js` | Soft clay, potter's wheel, pottery oven |
| `Spinning.Crafting.js` | Spinning wheels and looms |
| `Battlestaves.Crafting.js` | Charged orbs on battlestaves |
| `Limestone.Crafting.js` | A chisel on limestone carves a limestone brick |
| `WallOfFlame.Crafting.js` | Cut onyx and zenyte shards fused at the wall of flame (Temple of Marimbo) into uncut zenyte |
| `Assembly.Crafting.js` | One item used with a tool or another item: crab armour (which can fail), the serpentine helm, the narwhal horn knife, sinew, Broodoo shields, the camphor crate, Bryophyta's staff, the accursed sceptre, oil lanterns, the strung rabbit foot, and blue dye on a black robe or wizard hat |

The recipes are in `server/plugins/skills/data/crafting.json`, items by their generated
`ItemIdentifiers` names (an unknown name throws at load).

The spells that make Crafting materials are the `CraftingSpells` plugin
(`server/plugins/skills/CraftingSpells.plugin.js`, units in `craftingspells/`, data in
`data/crafting-spells.json`). It covers Spin Flax, Tan Leather and Superglass Make on the Lunar
spellbook, and Charge Water/Earth/Fire/Air Orb on the obelisks. The Lunar spells reach it through
the generic `api.onSpellCast` hook (a spellbook spell cast on nothing, by its cache name). Core
dispatches that hook before its own spellbooks. The other Lunar spells are still in core
`LunarSpells.ts`; moving them onto the same hook is a separate change.

Levels, XP and materials come from the [OSRS Wiki](https://oldschool.runescape.wiki/w/Crafting).
Ids come from the rev 241 cache. Animations and graphics are named by their cache gamevals in
the data files. Spin Flax, Superglass Make and Tan Leather each use their own spotanim
(quest_lunar_magic_flax_strim, quest_lunar_magic_superglass, lunar_tan_leather), cast with
core's Lunar animation lunar_human_magic_summon2.

## The make-many loop

Every captured method follows the same pattern, counted from the tick the player picks an item in
the skillmulti menu. The start animation and sound play on one tick. The first item comes on a later
tick, then one more every few ticks, and each item replays the animation. Walking, opening an
interface or running out of materials stops it.

| Method | Menu (mode, title) | Start | First item | Every | Animation, sound | Message |
| --- | --- | --- | --- | --- | --- | --- |
| Leather | 0, "How many do you wish to make?" | 0 | 2 | 3 | human_leather_crafting | "You make a leather body." |
| Gems | 12, "How many gems would you like to cut?" | - | 1 | 2 | human_*cutting, 2586 | "You cut the diamond." (spam) |
| Glassblowing | 0, "How many do you wish to make?" | 0 | 2 | 3 | human_glassblowing, 2724 (delay 10) | "You make a beer glass." |
| Spinning wheel | 16, "What would you like to spin?" ("How many would you like to spin?" with one product) | 0 | 2 | 2 | human_spinningwheel_60, 2590, wheel loc anim spinningwheel | none |
| Loom | 35, "How many would you like to weave?" | 0 | 3 | 3 | farming_useloom, 2587 (delay 2) | none |
| Potter's wheel | 0, "How many do you wish to make?" | 0 | 2 | 3 | human_potterywheel, 2588 | bowl/set-of-cups shaping message (spam) |
| Pottery oven | 9, "What would you like to fire in the oven?" | 0 | 6 | 7 | potteryoven_quick, 2725 | bowl/cup put and remove messages (spam) |
| Gold/silver furnace | interface 446 / 6 | 0 | 2 | 3 | human_furnace, 2725 | none |
| Assembly, 2 ticks or more (ours) | 0, "How many would you like to make?", only when more than one can be made | - | 1 | the Wiki's ticks | the recipe's | "You make a crab helmet." (spam) |

## Captured facts (rsprox captures)

Recording ids refer to the capture database at https://rsprox.net/database.

- **Gems** (recordings 1875, 2246, 4211): the menu offers only the gem used, up to the number carried.
  A semi-precious gem can fail: "You mis-hit the chisel and smash the jade to pieces!" (spam), the
  item crushed_gemstone (1633), and sound 2589 as well as 2586. Below the level (recordings 1102,
  1723), the tick after the click brings an item box with the uncut gem, "You need a Crafting
  level of 20 to cut sapphires." ("to cut jade."); the plural is `plural` in `crafting.json`.
- **Glassblowing** (recording 1842): all eight items are always listed, labelled Beer glass, Candle lantern,
  Oil lamp, Vial, Fishbowl, Unpowered staff orb, Lantern lens, Light orb. Picking one above the
  player's level answers "You need level 87 Crafting to make a light orb." and makes nothing.
- **Spinning wheel** (recording 3467, rev 235): the menu lists what the carried materials make. With flax
  that is Linen yarn, then Bow string. With one product (wool only, recording 1105, Leagues) the
  title is "How many would you like to spin?". The animation, sound and wheel animation start on
  the choice tick in 4 of 7 windows (the other 3 a tick later, as the click landed late) and the
  first item comes 2 ticks after them. Older recordings (69, 89, 1718; Leagues) used a different
  label set. Linen yarn is 16 Crafting XP and a bolt of linen 20 (Wiki); the recording's stat
  packets don't give per-item XP.
- **Loom** (recording 3467, `fossil_loom`): with linen yarn the menu offers only Bolt of linen; each bolt uses
  2 yarn. Weaving starts on the choice tick (6 of 7 windows) and the first bolt is 3 ticks later.
  A `spinningwheel` loc animation two tiles away in 2 windows is a nearby wheel, not the loom. Building the Fossil Island loom (recording 73: oak plank, "You build the loom.",
  varbit fossil_loom 0→1) is not implemented.
- **Gold jewellery** (recordings 1102, 1104, 1105): human_furnace and 2725 play on the click, and the item
  comes 2 ticks later. Both gold and silver menus read the make quantity from varp 2224
  (scripts 3599, 2928); an All click writes its 28 cap (script 2930), while 0 selects X and shows its "?"
  (script 2929). Opening on All writes min(28, carried bars), as live does (rsprox 1001757,
  1002732, 1001630), while a 'perfect' gold bar with no plain gold bar opens on 1 (rsprox 1002252
  t1561, 1002185 t9330). A menu opens on its last chosen quantity, or on All when none has been chosen,
  and remembers that choice for the session ([Update: Halloween 2017 & Make-All](https://oldschool.runescape.wiki/w/Update:Halloween_2017_%26_Make-All);
  the per-menu memory until disconnect follows Smithing's anvil). The click also sets varbit
  crafting_gold_item_lasttype (recording 1851) to
  the button's value in enum 4318, which the menu's script (`crafting_gold_checkgem`) reads to
  highlight the last item.
- **Silver jewellery** (recording 102): a silver bar on a furnace opens silver_crafting in the main modal.
  Choosing the tiara made one 2 ticks later. Products, levels and moulds are cache script
  1596's, and the quantity is varp 2224 (scripts 3599, 2928), the same as gold. The click sets
  crafting_silver_item_lasttype to the button's value in enum 4319 (tiara 18).
- **Stringing amulets** (recordings 91, 1105, 1135, 1843, 1854, 1858): a ball of wool on an
  unstrung amulet strings it the tick after the click, with "You put some string on your amulet."
  (spam) and no animation. With several carried, rev 238 opens a "How many would you like to
  string?" menu (recording 4211); no capture shows that loop, so one is strung per use.
- **Gem sickles** (ruby: recordings 102 and 1637, Yes at ticks 4380 and 6134; diamond: recording 4288
  ticks 22092-22094): a gem used on a silver sickle (b) opens the chat menu "Craft a ruby sickle?" with
  "Yes." and "No.". On Yes, that tick: "You embed the ruby into the sickle." as a mesbox line and
  an item box with the new sickle, the gem's cutting animation (887 ruby, 886 diamond), sound 2586
  and the Crafting XP; the gem and the sickle go and the new sickle takes the first empty slot (the gem's, in all three).
  The quest that wants the sickle allows it (`crafting:gem-sickle-allowed`, answered by Sins of the
  Father from Vertida's logs to the flail, A Taste of Hope once started, The Blood Moon Rises in its
  preparations).
- **Limestone bricks** (recording 261 tick 35, recording 690 ticks 294-303, rev 229): a chisel used
  on limestone (either way round) carves one brick per use, on the tick of the use, with no menu.
  The brick takes the first limestone's slot, whichever limestone was used (recording 690 tick 300:
  used on slot 14, brick in slot 12); `human_limestonecutting` plays, "You use the chisel on the
  limestone and carve it into a building block." is spam, 6 Crafting XP, no sound. The Wiki gives
  level 12.
- **Wall of flame fuse** (ticks; rsprox 1157 rev 237.1, raw sha256 3efbb079...b484: use 3260, prompt 3262, choice 3266,
  messages 3268, 3271, 3274; rsprox 3342 rev 235.1, raw sha256 35030e04...232e: no greegree use 4251 and box 4252, one pair
  use 4451, prompt 4452, choice 4454, message 4456): onyx or a zenyte shard used on the wall (4765/4766, the Ape Atoll pit; the
  Between a Rock mine's walls 5977-5980 share the name and are not fuse walls) with no
  greegree gives the statement box "You must be a zombie monkey to withstand the heat of the firepit<br>long enough to fuse
  zenyte." one tick later. With it, one pair gives "Fuse your onyx and zenyte shard?" ("Yes - fuse them." / "Don't fuse any of
  my gems!"); several give "Fuse all of your onyx and zenyte shards?" ("Yes - fuse them all." / "Fuse only one." / "Don't fuse
  any of my gems!"). Each fuse: the captured message, one uncut zenyte, one onyx and one shard out, one fuse per 3 ticks. The
  Wiki gives Monkey Madness II, Crafting 70 and 15 XP. Not captured: the animation, the requirement refusals. "Fuse only one."
  is inferred from its label.

## Wiki-only (no capture)

- **Gem sickles**: 20 (emerald), 26 (ruby) and 32 (diamond) Crafting XP and a chisel (Wiki:
  Emerald/Ruby/Diamond sickle (b)). The emerald has no capture: its menu, message and animation
  (889) follow the ruby and diamond.
- **Pre-nature amulet**: magic string used on an unstrung emerald amulet makes a pre-nature
  amulet for 4 Crafting XP. Wool on the same amulet makes an ordinary emerald amulet. The selected
  material determines the result; the existing one-item stringing path is reused, with no separate
  timing capture for magic string.

- Amethyst cutting (15 bolt tips, 15 arrowtips, 5 javelin tips, 8 dart tips; 60 XP, 2 ticks).
- Battlestaves: first staff 3 ticks after the choice, then every 2.
- Charge Water/Earth/Fire/Air Orb on the obelisks: repeats every 6 ticks (the Wiki's autocast speed).
- Crush chance: the Wiki's low/high values (opal 128/250, jade 100/245, red topaz 90/240) on the
  skilling curve. A Jeweller's chisel adds 20% and has a 10% chance to cut two.
- Studs, kebbit claws and hide shields, and the snakeskin, Xerician and Hueycoatl items.
- **Splitbark** (#6292; Wiki: Splitbark armour and each piece's Creation table): a needle or a
  costume needle on bark or fine cloth opens the leather menu with the five pieces in the order of
  Wizard Jalarast's captured menu. Each takes bark and fine cloth (helm 2, body 4, legs 3,
  gauntlets 1, boots 1), at Crafting 61/62/62/60/60 for 124/248/186/62/62 XP, every 3 ticks.
  The costume needle needs no thread (Wiki: Costume needle, 2 October 2024 changelog). Ours:
  the menu's maximum (the fewer of bark and cloth), the animation, the "You make ..." line and a
  reel lasting five pieces follow leather; no recording shows splitbark being crafted.
- **Pheasant costume** ([issue #7609](https://github.com/RSPSApp/tsps/issues/7609); Wiki:
  [Pheasant costume](https://oldschool.runescape.wiki/w/Pheasant_costume),
  [Pheasant tail feathers](https://oldschool.runescape.wiki/w/Pheasant_tail_feathers) and each
  piece's Creation table): a needle with thread, or a costume needle with none, on pheasant tail
  feathers opens one menu with the four pieces. Every piece takes 15 feathers, Crafting 2 and 15
  XP, every 3 ticks. The menu order (Hat, Legs, Boots, Cape) is the issue's expected behaviour;
  no Wiki page gives a make-x order. No recording shows the craft, so not captured for the
  pheasant and following leather are the menu title, mode and maximum, the animation
  (`human_leather_crafting`), the "You make ..." lines ("a pheasant hat", "a pair of pheasant
  legs"), the five-piece thread reel, leather's 4-tick skilling delay, and the refusals for no
  thread, fewer than 15 feathers, no inventory space and a members world (the anvil's line).
  `pheasant` is its own make-x kind, so Production Prodigy does not batch costumes; its 25%
  banked extra still applies to each produced piece. Each piece is a Forestry collection-log
  item and is recorded as obtained when crafted. The Wiki's clip (`Crafting pheasant costume
  pieces.mp4`) shows only the sewing pose.
- The Lunar spells:
  - Spin Flax: up to 5 flax per cast, 15 Crafting XP each.
  - Tan Leather: up to 5 hides per cast, now including cowhide and snake hide.
  - Superglass Make: soda ash, seaweed, swamp weed or giant seaweed (giant seaweed counts as 6), 10 Crafting XP per sand. Bonus glass averages 1.3 per sand (1.6 with giant seaweed), and glass that doesn't fit is dropped.
- Messages marked `ponytail:` in the code (low-level refusals, nothing to spin) are placeholders until
  captured.
- **Items made by using one item with another** ([issue #8342](https://github.com/RSPSApp/tsps/issues/8342);
  `Assembly.Crafting.js`, data `assembly`). Each product's Wiki page and Creation table, revisions read 2026-12-19:
  - Crab helmet (15381216) and crab claw (15381218): a chisel on a fresh crab shell or claw, Crafting 15, 32.5 XP,
    3 ticks. A failed roll gives a broken crab shell (15184774) or claw (15184773) and no XP. The chance is the
    skilling curve at 40/240, which Mod Ash gives as 15% at level 1 and 94% at 99. Both Creation tables note
    "Partial completion of Freeing Pirate Pete", and Fresh crab shell (15304632) says that is what opens the
    Mogre Camp, whose crabs drop the shells and claws (they are untradeable). So the chisel answers from
    Pirate Pete's stage 80, when Nung opens the crab pen (Freeing Pirate Pete 15431181), or once Pete is freed.
    The stage comes from Recipe for Disaster's `recipe-for-disaster:rescue-status` query, which now answers each
    rescue's `stage` too. Before it the use gets the default answer, as a needle on cured yak-hide does before The
    Fremennik Isles' stage: no capture shows a refusal line.
  - Serpentine helm (15421762): a chisel on a serpentine visage, 52, 120 XP, 1 tick.
  - Narwhal horn knife (15368275): a chisel on a narwhal horn, 51, 73 XP, 0 ticks. It does a knife's work here.
  - Sinew (15303474): a knife on a damaged monkey tail, 10, 15 XP, 1 tick.
  - Broodoo shields (15261109): a hammer on a tribal mask with 2 snakeskins and 8 nails of any kind, 35, 100 XP,
    0 ticks. The poison, disease and combat masks each make their shield with 10 charges, with that shield's
    cache sequence (`human_shield_crafting_poison`, `_disease`, `_combat`).
  - Camphor crate (15231354): a hammer or a chisel on camphor logs, with both carried (or an Imcando hammer
    wielded) and 4 adamantite nails, 62, 50 XP, 2 ticks.
  - Bryophyta's staff (15354514): Bryophyta's essence and a battlestaff, either way round, 62, no XP, 3 ticks.
  - Accursed sceptre (15316849): the Skull of Vet'ion on Thammaron's sceptre (u), 85, no XP, 1 tick. On the
    (au) sceptre it makes the (au) accursed sceptre: ours, the reverse of the sceptre's Dismantle.
  - Oil lantern (15383178): an oil lantern frame with an oil lamp, or with an empty one for an empty lantern,
    26, 50 XP, 2 ticks.
  - Strung rabbit foot (15423839): a ball of wool on a rabbit foot, 37, 4 XP, 2 ticks.
  - Blue wizard robe (15322365) and hat: blue dye on a black robe or a wizard hat, 1, 2.5 XP, free-to-play,
    0 ticks.

  No rsprox recording shows any of these being made (searched by each recipe's item ids and by chat words), so
  these are ours: the chat lines, the level box (the snelm one), the "You need ..." refusals, and every sequence
  but the shields'. A chisel uses `human_opalcutting`, as snelms do; the knife `human_fletching`, the crate
  `human_woodcrafting_hammer`, the staff `human_battlestaff_crafting`; the sceptre, lanterns, rabbit foot and dye
  none. A 0-tick recipe makes its item at once and a 1-tick one on the next tick. Longer ones make one every
  that many ticks from the tick after the click, as gems do, with the make menu when more than one can be made.
- `tests/crafting-assembly.test.cjs` loads every plugin and uses each pair of items of every Wiki Crafting recipe
  made from carried items alone (`tests/fixtures/crafting-item-on-item-wiki.json`, from the Wiki's Bucket API) on
  each other. It lists the ones nothing answers, with the reason: quest steps answered only at their stage, Lunar
  spells, the fishing crane object, and the two below. Its player has no quest progress, so the quest-gated
  recipes on that list, crab armour among them, also check that their gates hold.

## Other plugins touched

- **Sheep Shearer** had its own wool-only spinning wheel handler. It is removed, and the wheels are
  Crafting's.
- **Recipe for Disaster** had a stand-in that turned every pipe-on-glass use into a fishbowl (6668,
  the water-filled one). It is removed. Murphy now takes the empty fishbowl (6667) that glassblowing
  makes, as the Wiki's quest guide asks for.
- **Lunar spells:** Spin Flax, Superglass Make and Tan Leather moved out of core `LunarSpells.ts`
  into the plugin. Their rune costs now follow the Wiki: Spin Flax takes an astral, 2 nature and 5 air;
  Superglass Make 2 astral, 6 fire and 10 air; Tan Leather 2 astral, a nature and 5 fire. The old
  water/law costs meant none of them could be cast.

## Not done

- Gem sickles: the Wiki's Crafting levels (48/56/64) are marked unverified, so none is checked;
  the refusal without a chisel is ours (no capture).
- Golem crafting (Wyrmscraig) and fixing the Dorgesh-Kaan lamps: separate follow-ups.
- Limestone bricks never fail: the Wiki says a heavy-handed carve below level 40 makes a rock
  (1.5 XP), but nothing gives the rate or the line. The level-12 refusal line is ours.
- Limestone bricks: two uses sent in one tick both carve on that tick. Recording 690 tick 302 answered
  the second one tick later; one capture, cause unknown.
- Confliction gauntlets: they must be made in a bank (recording 3342 shows the prompt and lines), and nothing
  checks for a bank yet. The Medallion of the Deep needs Sailing's waterlogged journal.
- Broodoo shields are made with their 10 charges, but the shields' effect in combat is not done.
- Recipes made by using an item on an object (a facility) are not in the coverage test.
- Pottery: the cup crack rate, exact crack messages, messages for other pottery types and
  full-inventory cup behaviour still need capture evidence. Cups retain their previous guaranteed
  firing success until their rate is established. Tassie's initial teaching dialogue still supplies
  its first unfired lid; reviewing that lesson is a separate quest dialogue interaction.

## Pottery production parity

The wheel and oven previously made one item immediately (or offered a one-item dialogue),
so players could bypass the production delay and could not select a batch. Both now open the
native quantity menu before spending materials. Shaping checks the Crafting level; firing has no
level requirement. A batch stops on movement, interface opening, logout, death or exhausted
materials. Cancellation before a result leaves that input unspent.

Evidence checked for this interaction:

- **Recording 3121**, normal world, rev 232: soft clay on the wheel opens mode 0 with the title
  "How many do you wish to make?", quantity limited to the three clay carried, and ordered
  choices Pot, Pie dish, Bowl, Plant pot, Set of cups, Pot lid. **Recording 331** confirms the
  no-materials message box, "You don't have anything suitable to craft with."
- **Recordings 1757 and 1858**, Leagues, rev 227: shaping starts with `human_potterywheel`
  and sound 2588, consumes clay and produces a bowl two ticks after starting, then repeats
  at three-tick intervals, restarting the next shaping animation on the preceding result tick. A set of cups produces four separate unfired cups from one clay.
  Bowl/set-of-cups shaping messages are reproduced, on the spam channel as recorded. The oven offers mode 9, the title
  "What would you like to fire in the oven?", and the full ordered recipe list. Cup firing
  starts at ticks 0 and 7, with results six ticks after each start; bowl firing has the same
  six-tick result delay. `potteryoven_quick`, sound 2725 and the recorded bowl/cup put/remove
  messages accompany firing. **Recording 1098**, Leagues, rev 237, confirms the bowl delay,
  messages and oven animation. Leagues XP values are not used as normal-world XP evidence.
  Choosing pottery the player doesn't carry answers with a message box, "You don't have any
  bowls which need firing." (recordings 1757, 1098; pots in 1098). In recording 1098 neither the
  wheel nor the oven offers a pot lid before One Small Favour teaches it.
- **rsprox.com** `3fb34705c86849ce9aa3354f17c92055` t2675-t2778 (pie dishes) and
  `7f3bb30ef5774ffe830869429df59511` t5343-t5361 (pot lids): their own shaping, put and remove lines,
  on the spam channel. No recording shows a pot's or a plant pot's, so those two stay silent.
- **Soft clay** (recordings 1692, 73, 86, 1098): water on clay sends "You mix the clay and
  water.<br>You now have some soft workable clay." on the spam channel.
- The [unfired bowl creation table](https://oldschool.runescape.wiki/w/Unfired_bowl) gives
  three ticks for shaping. The [pot](https://oldschool.runescape.wiki/w/Pot) and
  [empty cup](https://oldschool.runescape.wiki/w/Empty_cup) creation tables give seven ticks
  for firing. These normal-game rates agree with the recorded production intervals.
- The [Crafting pottery table](https://oldschool.runescape.wiki/w/Crafting#Pottery) supplies
  levels, XP, four cups per clay, membership and the One Small Favour requirement for pot lids.
  The existing quest advances to stage 34 when Tassie's lesson finishes. The wheel queries
  that quest stage through the quest runtime and then offers the level-25 pot-lid recipe.
  Pot lids now use ordinary oven production and award the table's 20 firing XP; the quest's
  separate instant-firing shortcut has been removed.
- The [pot's success section](https://oldschool.runescape.wiki/w/Pot#Success_chance) confirms
  cracking at low levels and guaranteed success from level 13. The
  [oven discussion](https://oldschool.runescape.wiki/w/Talk:Pottery_Oven#Success_chance_of_firing_pottery)
  supplies estimated skilling-curve values 180/800 for non-cup pottery and no firing level
  requirement. These are crowdsourced estimates, not exact Jagex rates. A crack consumes the
  input without a product or XP; the [unfired bowl page](https://oldschool.runescape.wiki/w/Unfired_bowl)
  confirms those consequences. The discussion explicitly leaves cups unconfirmed.

The active cache confirms sequences 883 (`human_potterywheel`) and 1317
(`potteryoven_quick`), native quantity-menu group 270, and the recipe item identifiers.
Recipe additions are plugin-owned data; no generated exports changed.

Regression coverage exercises the registered handlers, menu order/quantities, item and XP
changes, level/membership/quest gates, deterministic crack outcomes, cancellation (including a
completed one-step move), and the removed quest firing shortcut. All twelve new regressions fail
with the original pottery/recipe/quest implementation. The focused Crafting and neighbouring
quest checks pass after the fix (69 checks). The full server suite passed 8,585 checks; its only
failure was `ai-bots.test.cjs`, blocked by a missing `standardwebhooks` dependency, also
reproduced against the base implementation. Final focused checks were rerun after review adjustments.

In-game verification uses the ordinary wheel menu, item-on-oven menu and native item/quantity
selection. Two bowls consume two clay for 36 Crafting XP; two firings produce two bowls for
30 XP after their delays. Additional checks cover pot-lid shaping/firing after a declared quest
prerequisite fixture, four cups per clay, and movement cancellation. This is an interaction check,
not a One Small Favour quest playthrough or a visual client review.
