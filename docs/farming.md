# Farming patches

How farming patches answer clicks: the animation, sound and line of each action and the tick it
happens on. The plugin is `server/plugins/skills/farming/` (`Patches.Farming.js` for patches,
`Services.Farming.js` for compost bins and gardeners, `Hespori.Farming.js` for the Hespori patch).

Sources: rsprox captures (https://rsprox.net/database) of live OSRS, revisions 224-238. Most farming
recordings are Leagues V worlds (127, 545-552, 571, 819, 1723, 1834-1885, 3282); main-game ones are
86, 238, 239, 312, 1098-1149, 1533, 1837, 3121 and 3276. Leagues recordings are used for lines,
animations, sounds and timing, never for XP. Ids are the rev 241 cache's.

Ticks count from the player's arrival at the patch.

## Patch actions

| Action | Tick 0 | Later | Lines |
| --- | --- | --- | --- |
| Rake | | swing `farming_raking` (2273) + sound 2442 at +2, then every 4 ticks; each swing after the first pulls a weed for 4 XP; with a full inventory the weed is lost and raking goes on (recorded 2026-12-17, two allotments) | none, full inventory included; no rake: "You need a rake to weed a farming patch." |
| Plant a seed | `farming_seed_dibbing` (2291), bare-handed `farming_seed_dibbing_nodib` (10721), sound 2432, seeds removed | +3: patch, XP, line | spam "You plant a tarromin seed in the herb patch.", "You plant 3 potato seeds in the allotment.", "You plant a Bittercap mushroom spore in the bittercap mushroom patch." |
| Plant a sapling | `human_dig` (830), sound 1470 | +1: sapling for an empty pot (`plantpot_empty`, 5350; rsprox local 1001562, rev 241), patch, XP, line | spam "You plant the yew sapling in the tree patch.", "the magic tree sapling", "the palm tree sapling in the fruit tree patch.", hardwood: "You plant the plantpot in the hardwood tree patch.", "You plant the Spirit Tree sapling." |
| Compost | `farming_pour_water` (2283), sound 2427 | +2: bucket emptied, patch, XP, line | game "You treat the tree patch with ultracompost." (the patch's name, the compost's name) |
| Fill a plant pot (the Empty plant pot, 5350: Wiki) | `farming_trowel_shortdig` (11121) | +2: filled pot | "You can only fill a plantpot from an empty farming patch.", "This patch needs weeding first." |
| Inspect | | | game "This is a fruit tree patch. The soil has been treated with ultracompost. The patch has Palm tree growing in it and is at state 3/6." Empty: "The patch is empty and weeded." / "The patch needs weeding." Grown: "The patch (Crystal tree) is fully grown." Protected: a second line, "A nearby gardener is looking after this patch for you." |
| Check health | | | spam "You examine the tree for signs of disease and find that it is in perfect health." ("the Spirit Tree", "the Calquat Tree", "the potato cactus"), then the Hespori seed roll |
| Dig up | confirm "Are you sure you want to dig up this patch?" / "Yes, I want to clear it for new crops." / "No, I want to leave it as it is." | `human_dig` + 1470 at 0 and +3, cleared at +5 | spam "You start digging the farming patch..." then "You have successfully cleared this patch for new crops."; stumps: "You start digging up the (fruit) tree stump." / "You dig up the (fruit) tree stump."; a stump that regrows mid-dig ends the dig at +5 with the animation reset and gamemessage "You are too late - the tree has already regrown.", the tree kept (rsprox.net local 1000118 tick 358; fruit trees ours); no spade: "You need a spade to clear a farming patch." |
| Wrong-state items (rsprox.net local 1000104, 1000253, 1000278, 1000296, 1000340, 1000454, 819) | | | all game, nothing used: a seed on weeds "This patch needs weeding first."; plant cure on an empty patch "This farming patch is empty.", on a growing crop "This patch doesn't need curing." (a weedy patch and a grown crop take the same, ours); an unpotted tree seed on its patch "You can only plant calquat tree seeds in a plantpot.", "willow tree seeds" (local 1000296), "Magic Tree seeds" (local 1000296, 1000253), "a crystal acorns" (other trees: "<crop> tree seeds", ours); a rake with no weeds "This bush patch doesn't need weeding right now." (the patch's name); compost on the hespori patch "This patch won't benefit from that kind of treatment." (Fertile Soil refuses with it before its runes go, ours) |
| Chop without an axe | | | tree patches: "You need an axe to chop down this tree.<br>You do not have an axe which you have the woodcutting level to use."; fruit and crystal trees: "...that you have the Woodcutting level to use." |
| Chop down a grown tree (local 1000118 tick 600; rsprox 1853 ticks 612-616, Leagues V) | the axe swing and "You swing your axe at the tree." | the felling roll: the patch turns to its stump, sequence -1 and sound 2734 on the same tick, and the chop ends | tree patches: nothing past the last "You get some ... logs."; fruit trees (no logs): spam "You chop down the fruit tree." (only a Leagues V recording has it). A redwood spot running out is not captured and keeps its earlier ending |
| Cut a willow branch (local 1000402 ticks 31153-31165) | secateurs on the checked willow: `pruning_high` (2277), sound 2440 | +3: the branch, the patch value, line | spam "You cut a branch from the willow tree."; none grown: game "There are no branches ready to cut yet." (ours) |

## Willow branches

Wiki (Willow branch, Willow tree (Farming)): a farmed willow has no branches until its health is checked, then grows
one every 5 minutes (at the world's growth rate) up to 6; chopped to a stump it has none, and they start again from
none when it grows back. Auguste's sapling (Enlightened Journey) is planted as a willow (Wiki: Auguste's sapling).
rsprox local 1000402 shows the count in the patch value: 22 after Check-health (tick 883), 197 down to 192 as the
1st to 6th branch grows (970-1470), a step back up for each cut (31156, 31165). Recorded difference: that recording
grew a branch about every 100 ticks (one minute), not the Wiki's five; ours follows the Wiki. A full tree starts the
next regrowth at a cut (ours). A checked willow saved before the count existed keeps all six.

## Harvests

Each swing repeats every 3 ticks; the produce comes `delay` ticks after its swing.

| Patch | Swing | Delay | Lines |
| --- | --- | --- | --- |
| Allotment, hops | `human_dig` + 1470 | 1 | spam "You begin to harvest the allotment." on the click; game "The allotment is now empty." |
| Herb | `picking_low` (2282) | 1 | "You begin to harvest the herb patch." / "The herb patch is now empty." |
| Fruit tree | `picking_high` (2280) | 2, sound 2437 with the fruit | spam "You pick a coconut." each pick |
| Mushroom | `farming_pick_mushroom` (2292) + 2437 | 2 | spam "You pick a Bittercap mushroom." |
| Belladonna | `picking_low` + 2437 | 3 | spam "You pick some Deadly Nightshade." |
| Flower | `farming_pick_mushroom` + 2437 | 3 | none |
| Crystal tree | the axe's swing, spam "You swing your axe at the tree." | 4, sound 2541 | spam "You shatter the crystal tree into crystal shards." |

When the inventory fills: spam "You have run out of inventory space.", on the tick the last slot fills.

## Watering cans on a water source (rsprox 1108, 127, 1855, 3267, 3275)

A can used on the source fills **that can** on the click's own tick (after the walk): `human_pickuptable`
(832), sound 2609, spam line, and the can becomes Watering can(8) (5340), from empty or part-filled alike.
Then the **other empty cans fill by themselves**, lowest slot first, one every 4 ticks with the same swing,
sound and line, and no input between: one click in 3275 (tick 28243) fills slots 9 to 18 at 28252, 28256 ...
28288, and 3267 fills slots 7 and 8 at 1076 and 1080 from one click on the barrel. Only plain empty
`Watering can`s are taken (part-filled cans and the 10-stack in 3275 slot 5 never are; Gricoller's can is not captured and is left out too). Any
other click, walking away or using another item ends the chain; a later click starts it again from that can.

| Source (loc) | Line |
| --- | --- |
| Fountain (879, 7143) | spam "You fill the watering can from the fountain." |
| Water barrel (8702) | spam "You fill the watering can from the water barrel." |
| Water pump (52646) | spam "You fill the watering can." |
| Well (46805) | message box "If I drop my watering can down there I don't think I'm likely to get it back."; the can stays empty |

Other sources (sink, gold sink, pump and drain, pump and tub) are not captured: they use the pump's plain line.

## Compost bins (rsprox captures: recording 1858, local 1000103, 1000105, 1000324, 1000343, 1000444, 1000448, 1000451)

- **Fill:** `human_pickuptable` (832) + 2441, the item a tick later, every two ticks. A player who
  walked to the bin starts two ticks after arriving; one already standing at it animates on the
  click's tick (local 1000451 t409, 1000448 t8592, 1000444 t22038, 1000324 t6782).
- **Weeds** all go in at once, as many as the bin has room for, two ticks after the animation
  (local 1000103 t712-716: 15; 1000324 t2035-2042: 10, t6786-6788: the last one; Wiki, Weeds).
- **Clicking again** cancels the loop, as any click does; a click on that same loop (same bin,
  action and item) picks it back up where it was; a click with another item starts at that loop's
  next step, and a loop paused by a level-up pop-up starts afresh. Ours: no capture clicks a bin mid-loop.
- **Close:** `human_push` (810) + 2428 and spam "You close the compost bin.", then a tick later game "The contents have begun to rot." and the bin closes.
- **Open:** `human_push` + 2429 and spam "You open the compost bin.", the bin opening a tick later.
- **Take compost:** `human_pickuptable` + 2436, the bucket filled a tick later, every four ticks. It starts
  two ticks after arriving, or a tick after the click when already standing at the bin (local 1000451 t317, t385;
  1000105 t441). A bucket used again while the take runs scoops a tick after that click too, so
  re-clicking every two ticks fills a bucket every two ticks (the reporter's live video on issue 6815,
  https://youtu.be/vC6WvpjA9UM). Ours: a click on the tick between a scoop and its bucket keeps that
  bucket's tick, so clicking every tick is also one bucket per two ticks.

## Charcoal furnaces

`farming/Charcoal.Farming.js`: the two furnaces on Hosidius' beach (locs 14837 and 14838) make juniper charcoal. From the Wiki
([Charcoal furnace](https://oldschool.runescape.wiki/w/Charcoal_furnace?oldid=15201190)): up to 60 juniper logs, 600 coins for Smoggy
and a tinderbox to light them, 50 charcoal a log. A burn starts at 1% and gains 1% on each of the player's 10-minute farming ticks,
the allotments' clock and speed, so 99 ticks, online or not. A world or league that speeds up crops speeds it up too.

- **State:** the persisted attribute `charcoal-furnaces` holds `{ logs }` a filled furnace, plus `percent`, `nextAt` and `period` while it
  burns, plus `percent` 100 when it is done.
- **Varbits:** the furnaces draw on 4771 and 4772 (`farming_transmit_a`, `_b`), as many patches do. 0 is empty, 1 filled, 2 to 101 burning
  and 102 to 127 done (cache multiloc table), so a burn's value is taken to be its percentage plus 2, and 2
  itself (0%) is never shown. The Hosidius allotments are within 64 tiles, so
  `syncNearby` looks the furnaces up with the patches and shows the nearest user of each varbit.
- **Words:** no recording shows a furnace. Check, and a use that cannot work, show the Wiki's examine of the state; Smoggy's fee line is
  his transcript's; his Astral Contact answer with nothing in the burners is recording 1698's.
- **Start:** the Wiki page says a burn starts at 1%; a player on its talk page read 0% right after lighting one. This follows the page.
- **Ours:** the log count or percentage after the examine, one use putting in every log that fits, the fee taken when the furnace is lit
  and without asking, no animation, sound or XP, and Smoggy's answers to an Astral Contact while
  something burns or is done (the Check text) or lies unlit (his recorded line).

`node --test tests/charcoal-dynamite.test.cjs`.

## Bottomless compost bucket (rsprox captures, local recordings 1001537, 1001562, 1001663, 1001664, 1001928)

- **Pour** on a patch: seq 8197 (`farming_pour_water_bottomlessbucket`) and sound 2427 at once; two ticks
  later the patch's compost varbit and "You treat the allotment with ultracompost." (lowercase type).
- **Uses left:** in the same tick and before the treat line, a game message when the pour leaves
  100, 50, 20 or 10 down to 2 uses ("Your bottomless compost bucket has 7 uses of ultracompost
  remaining."), 1 ("... has a single use of ultracompost remaining.") or 0 ("Your bottomless compost
  bucket has run out of compost!", and the item turns back into the empty bucket, 22994).
- **Check:** an object box with the filled bucket: "Your bottomless compost bucket is currently holding
  500 uses of ultracompost." Empty: "Your compost bucket is currently empty." (Wiki transcript).
- **Fill** (op on the bucket) or compost on it: a count prompt "How many Ultracompost would you like to
  fill with? (1 - N)", N the clicked noted stack (2,000 in recordings 1001663/1001928) up to the room
  left (two uses a bucket, 10,000 uses). On an empty bucket the answer opens an object box (empty
  bucket): "Filling the bucket with compost will make the bucket untradeable. ... ALL remaining compost
  inside it will be LOST." then "Do you wish to proceed?" Yes./No. On Yes: noted compost gets "As you
  deposit noted buckets of compost into your bottomless compost bucket, you mysteriously receive noted
  empty buckets back.", sound 2584, and an object box with the filled bucket: "You fill your bottomless
  compost bucket with 250 buckets of ultracompost. Your bottomless compost bucket now contains a total
  of 500 uses." One bucket reads "a single bucket of" (Wiki transcript).
- Wiki transcript only: "You don't have any compost to fill your bottomless compost bucket with.",
  "Your bottomless compost bucket contains [type]. Sadly you don't have any more to fill it with any
  further.", "... already contains [type]. You cannot fill it with [type].", and the fullness lines
  ("is just about full", "is full", "is now full!").

## Gardeners

Pay makes the protection offer below straight away. An option that names a direction, such as "Pay (north)", is about
that patch only (the [Wiki](https://oldschool.runescape.wiki/w/Dantaera): she "will only look after the north and south
patch"), matched as in the "which one" question below. A gardener's patches are the ones within reach of the tile where
they belong, wherever they have wandered. Talk-to opens the gardener's menu
(`Gardeners.Farming.js`), and Trade opens the Farming Supplies shop.

- **Talk-to** (rsprox captures: Elstan local 1001683 tick 9331 and 1002189 tick 1506, Dantaera, Lyra): "Select an
  option" with "Would you look after my crops for me?", "Can you give me any farming advice?", "Can you sell me
  something?" and "I'll come back another time.". Each answer starts with the player saying it.
  - "Would you look after my crops for me?":
    - **More than one patch:** the gardener answers "I might - which one were you thinking of?", then offers the
      patches named by their Pay directions: "The northern allotment|The southern allotment" (Dantaera, 1000296;
      Wiki, Marisi: "The northeastern allotment").
    - **A crop with a price:** "If you like, but I want one basket of tomatoes for that.", then "Okay, it's a
      deal.|No, that's too much.|Okay, it's a deal and don't ask again.". The deal plays "Okay, it's a deal.", takes
      the payment as Pay does, and gives "That'll do nicely, sir. ..." (Wiki; Lyra and Fayeth in the rsprox.net
      index). "Don't ask again" turns the confirmation off once the deal is done. If the payment has left the
      inventory by then, the answer is "I'm afraid I don't have any of those at the moment." / "Well, I'm not
      wasting my time for free.".
    - **Recorded difference:** Aub says "That'll do nicely, <player name>." (1001562). The server follows the Wiki's
      sir/madam.
    - **Whose patches:** a Farming Guild gardener whose Pay option names its patch ("Pay (Redwood tree)") looks after
      that patch type only. Any other patch belongs to the nearest gardener who could look after it, so Alan, Nikkie,
      Taylor, Alexandra and each Fossil Island squirrel keep to their own. A gardener reaches patches within 10 tiles,
      except Alan, who looks after the Guild's allotments, cactus and bush only and reaches 15 tiles (the cactus is
      13 tiles from his spawn, the southern allotment 11; Wiki, Alan (Farming Guild)). His question is "I might -
      which patch were you thinking of?" with "The Cactus Patch|The Northern Allotment Patch|The Southern Allotment
      Patch|The Bush Patch" (Transcript:Alan (Farming Guild)).
    - **Wiki answers** (Transcript:Kragen, Transcript:Fayeth): "No, that's too much." and an empty inventory give
      "Well, I'm not wasting my time for free.", after "I'm afraid I don't have any (enough) of those at the
      moment." when the player has none (or not enough). Other states have their own lines:
      - nothing planted: "You don't have any seeds planted in that patch. ..." (a sapling, for a tree);
      - already protected: "I don't know what you're talking about - I'm already looking after that patch for
        you." / "Oh sorry, I forgot.";
      - fully grown, dead or diseased: their own lines.
    - A single payment is "one ...": "I want one sack of onions for that." (Elstan, Lyra), and "Pay one basket of
      tomatoes?" on Pay.
  - A tree gardener whose tree has grown asks "Would you chop my tree down for me?" (Wiki, Transcript:Fayeth), which
    leads into Pay's felling offer. A gardener that has both a grown tree and a patch to protect asks both, as
    Alexandra's Wiki menu does.
  - A gardener whose page asks in other words keeps them: Chet's is "Would you look after my coral for me?" (below).
  - The advice is a random tip from the gardener's Wiki transcript, then the menu again.
  - Selling: the gardener says "That depends on whether I have it to sell. What is it that you're looking for?" and
    the Continue opens the Farming Supplies shop (Fayeth 1000149 tick 1863, Garth 03030 tick 4108). Since 25
    September 2024 every farmer who protects crops sells through that shop (Wiki, Elstan's changes).
  - During Fairytale I the quest plays its own menu, with "Are you a member of the Group of Advanced Gardeners?"
    first (1001455 tick 779). The other four are answered as here, and the advice returns to the quest's menu. Ours: with
    a grown tree that menu offers to chop it down too; the quest's Wiki page only has the crops question.
- **Recorded difference:** live's Farming Supplies holds 500 of each item, listed dibber, rake, trowel, watering
  can, plant pot, compost, plant cure (1000149, 03030). `shops.json` has a 2,000,000,000 stock in another order.
- **A grown tree:** "Pay 200 Coins to have your tree chopped down?" (Yes./No.).
- **Protection:** "Pay 25 coconuts?" (Yes./No./Yes, and don't ask again.), then spam "You pay the gardener 25 coconuts to protect the patch." and the gardener's "That'll do nicely, sir. Leave it with me - I'll make sure that patch grows for you." Without the payment the gardener says "I want 25 coconuts for that."
- **Other answers:** "That patch is already fully grown! I don't know what you want me to do with it!" and, with no sapling in a tree patch, "You don't have a sapling planted in that patch. Plant one and I might agree to look after it for you."

### The Coral Nurseries

Two coral patches (58711 at 3294,8860 and 58710 at 3299,8860, plane 1) under the Great Conch's eastern dock, with Chet, the
farmer who looks after both, and a diving Tool Leprechaun ([Wiki](https://oldschool.runescape.wiki/w/Coral_Nurseries),
[Chet](https://oldschool.runescape.wiki/w/Chet)). The steps are in
[loc-teleports.md](loc-teleports.md#crossings-with-no-recording-of-their-own); the rules here are in
`server/plugins/quests/troubledtortugans/Nurseries.TroubledTortugans.js`.

- **Before Troubled Tortugans is done** Chet only talks, and a click on either patch (or anything used on it) gets "Leave
  the coral nurseries alone please.". Finishing the quest opens the patches.
- **His first talk after the quest** is a one-off greeting, then his menu. It sets varbit 18334
  (`conch_coral_patches_unlocked`), which turns him (multinpc 15061) from 15062 into 15063, the farmer with Pay (east), Pay
  (west) and Trade. That the talk sets it is ours: in RSProx 235/3456 it is still 0 for the 184 ticks recorded after the
  quest is finished.
- **His menu** is the gardeners' with his own words (Transcript:Chet): "Would you look after my coral for me?", "I suppose.
  Which nursery were you thinking of?", "The eastern nursery.|The western nursery." and, for one with nothing in it, "You
  haven't put any frags in that nursery yet. ...". He gives no advice. The rest of the protection talk is the other
  gardeners' (his transcript has none), and Trade opens the same Farming Supplies.
- **Walking only:** the player cannot run anywhere down there, whatever they wear.
- **Where they stand:** Chet's tile and his two tiles of wandering are the Wiki's map. The leprechaun, "just north of the two
  coral patches", has no map: 3294,8863 is read off the Wiki's picture of the nurseries.
- **The coral reef** west of the patches has a [Medallion fragment](medallion-of-the-deep.md).
- **Not done:** what happens to a player who takes the diving gear off down there (no source says).

## Hespori (recording 3282)

- **Harvest a grown Hespori:** a tick later game "The Hespori doesn't take kindly to your attempt to harvest it.", sound 4059, the player is moved to (1246, 10085) in front of the patch, and the fight starts.
- **Entangle:** game `<col=ef1020>The Hespori entangles you in some vines!</col>` with spotanim `hespori_vine_impact` (tick 557).
- **Flowers alive:** the Hespori can still be attacked: each attack is a 0 with no damage XP and "The Hespori is currently immune to your attacks." (268 times over 3282, 910496, 910501 and 910522; "The hespori" in the quest, 1695 and 101). A shot in flight as they wake lands in full (3282 ticks 233 -> 235). Thralls do nothing until they are dead (Wiki: the flowers "keep it invulnerable"). The next set (three in all, at the start and at 66% and 33% health, Wiki) wakes with a hit on the Hespori once every flower of the last one is dead.
- **Kill:** about 4 ticks after `hespori_death`, game "Your Hespori kill count is: <col=ff0000>N</col>." (varp `total_hespori_kills`, counted through Combat Achievements), then "Fight duration: <col=ff0000>m:ss</col> (new personal best)" or "Fight duration: <col=ff0000>m:ss</col>. Personal best: m:ss"; a tie is not a new best (tick 481). Nothing else is said. Ten kills, harvest line to kill-count line: 50 ticks "0:29", 47 "0:28" (twice), 63 "0:37" (twice), 54 "0:32", 65 "0:38", 51 "0:30", 56 "0:33", 60 "0:35", so ours prints `floor((ticks * 600 - 1) / 1000)` seconds.
- **Combat Achievements** (`HesporiAchievements.Farming.js`, from the tasks' Wiki pages; no recording has one, so no failure line is sent). They are for the Farming Guild's Hespori, not the quest's or the Echo:
  - Hesporisn't: the last hit of a special attack kills it, or a shot whose bolt's enchantment went off. A spell cast by hand with the special armed isn't one, and the Ancient Warriors' weapons don't count. An Arkan blade's last hit is its burn.
  - Weed Whacker: a set of four flowers dead within 5 seconds (8 ticks) of the first one's death. It finishes as the fourth dies.
  - Plant-Based Diet: no prayer point lost between the start of the fight and its last hitpoint, even one restored at once, except what a thrall costs.
- **Clear after the fight:** spam "You start digging the farming patch...", `human_dig` + 1470 at 0 and +3, then at +5 the loot and spam "You have successfully cleared this patch for new crops.". No spade: "You need a spade to clear a farming patch."; fewer than two free slots: message box "You need at least two free spaces in your inventory to clear this patch."

## Seed box (rsprox captures 960, 966, 982, 1022, 1029, 3883, 3906, 4222, 4293, 4295)

- Fill answers one `Stored N x <Seed> in your seed box.` line per kind stored; with no seed to store it says
  `You have no seeds that will fit in the seed box.` (960). `You don't have space in your seed box for that.` is also
  recorded on Fill (966, 974); the captures do not show its trigger, so ours sends it when the box takes none of the
  seeds carried because its six kind slots are full (and for a seed used on such a box).
- Empty answers `Emptied N x <Seed> to your inventory.` per kind; the native bank Empty op answers
  `Your seed box is now empty.` or `Your seed box is already empty.` (1029).
- Check opens `hosidius_seedbox` (modal over `seed_box`, six slots, the `busy` varbit set while open). Ops 1-5 are
  `Withdraw 1`, `Withdraw 3`, `Withdraw 4`, `Withdraw X`, `Withdraw All` (each prints the Emptied line), op 10 examines
  the seed. Close lists `The seed box contains:` then `N x <Seed>.` per kind (3906, 1022).
- Slot order: the box is six fixed slots. Kinds keep the order they were stored in (4222: Fill stored Belladonna,
  Potato cactus, Poison ivy, Cactus, Magic, Watermelon and the window and Close list them so); a kind withdrawn in full
  leaves its slot empty (`slot=4, id=-1`, 4293), and the next new kind fills that slot (4293: Snapdragon in slot 4).
  Empty follows the same order (3883: Toadflax, Avantoe, Cadantine, Kwuarm, Snapdragon, Irit). From rev 238 the slots
  carry DEPTH1 and DRAGTARGET and `interface_inv_init`'s fifth argument is 1; a drag of slot 1 onto slot 0 swaps the
  two (4222, one `if_buttond` and the `update_inv_partial` naming both). A drop on an empty slot moves the kind there
  (ours: not recorded). Boxes saved before the order was kept list their kinds by item id.
- Used on a patch, the box plants the first stored seed, in slot order, that suits the patch (Wiki: Seed box, 3 June
  2026; no recording shows a planting). With none, a mesbox: `Your seed box does not contain any seeds that can be
  planted in this patch.` (4222, herb patch). On a tree patch, which takes saplings, `Nothing interesting happens.`
  (4222). Ours: the first seed of the patch's type is the one tried, and the planting then answers as that seed used
  from the inventory would (weeds, level, tool, seed count).
- The Wiki's Seed_box page (fetched this session) says Check lists the contents in chat; the captures show the window
  instead, so the captures are followed.

## Lumbridge Swamp shed tools

In rsprox capture 3174 (rev 232, ticks 71–160), taking the shed's `farming_shed_tools`
with neither tool opens “Which would you like to take?” with Rake, Spade and Both. Choosing
Spade gives a spade and the spam line “You 'borrow' a spade.” Taking again gives a rake with
its corresponding spam line; with both held the game line is “You've already got a spade and
a rake.” Ours: Both gives each missing tool with the individual lines and requires room for
both; the full-inventory message and outcomes, the rake menu choice, and having only a rake
are not captured.

## Tithe Farm bot

The `tithe_farm` script (plan `tithe_farm_solo`) takes the best seeds its level allows, keeps 16 plants going in a loop of plots (always the one that has
waited longest, water before fruit), fills its cans in the quiet moments and deposits 100 fruit at a time. What it knows is `Facts.Tithe.Farming.js`, read
as `sdk.data.server.bossFight("Tithe Farm")`; how a plant is doing it reads from the plant's own options.
