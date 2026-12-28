# Farming plugin

The loader entry is `Farming.plugin.js`; the parts are in `farming/`, one file each:
`Patches` (every hook, patch actions), `Data` (crop and patch tables), `Model` (growth),
`Services`, `Spells`, `Tithe`, `Guild` and `Hespori`, all `*.Farming.js`. They read
`api.core` through `Core.Farming.js`, which the plugin fills before loading them.

Implemented: player-owned patches, saved offline growth, raking, planting,
watering, disease and cures, harvesting, regrowth, compost bins and bottomless
buckets, saplings, gardener payments, leprechaun storage/noting, seed vault,
seed boxes/herb sacks, contracts and rewards, anima plants, farming spells,
amulets, barbarian Farming, Tithe Farm, and a private Hespori encounter/retrieval
service. The generated cache data identifies 110 grouped patches and 40 Tithe
plots; gameplay tables contain 82 crops. XP follows the server's configured rate.

## Comparison with TSPS PR #141

Compared against [PR #141](https://github.com/RSPSApp/tsps/pull/141) at
`718cb8b24202f221a335dd89148e11c245a4fda7`:

- Its 58 crops are already covered. Its 48 patch locations are now covered too:
  the exporter previously missed Port Phasmatys's flower patch and compost bin
  because their regional models use different object IDs.
- Patch changes now send private object removal/re-add packets after the varbit,
  rebuilding the client's geometry for every map tile of the patch. Unchanged
  patches stay quiet; first visits and reused transmit varbits also refresh.
- Transformed click IDs already resolve through `MapObjects.getPrivateArea`,
  shared by object clicks, item use, and spells. No duplicate tile-only router
  was added.
- Cure/prune now follows the local cache's action and respects the supplied
  item. Wrong tools do not consume a carried cure. Lunar Cure Plant still
  bypasses physical tools.
- Watering cans support water pumps and house pumps/gold sinks, reject damaged
  Trouble Brewing pumps, and report empty cans when watering patches/seedlings.
  Herb picking and plant-pot filling use the corresponding farming animations.
- Existing ultracompost, gardener payments, leprechauns, sacks/baskets,
  flower/scarecrow protection, amulets, newer crops, Tithe, and Hespori remain
  available. The reference's simplified seed counts, harvest lives, compost-bin
  mixing, and growth rules were not substituted for our existing mechanics.

## Levels, XP and growth timing

Crop levels, planting/harvest/check-health XP and seed counts are the Wiki's
[Seeds](https://oldschool.runescape.wiki/w/Seeds) tables and each crop page,
held as explicit rows in `Data.Farming.js`. Planting reads the player's current
Farming level (so boosts count) and refuses a lower level with
`You need level <n> Farming to plant that.` before taking a seed or touching
the patch. Planting XP is deferred for every crop until its health check or
until the patch clears after harvest; clearing a dead crop awards that pending
planting XP. Early spade clearing is enabled only when a patch can grow more
than one crop species, matching the June 2026 Wiki update.

Growth is part of the server's one-tick Farming task. `Model.nextGrowth`
aligns every stage to the Wiki's fixed 5/10/20/40/80/160/320/640-minute cycle
and the player's persistent negative offset; `Model.stageAt` exposes the same
table as a pure stage calculation. The one documented exception is a yew's
five-minute first stage, after which it rejoins the 40-minute tree grid. A
diseased crop pauses for the next slower growth cycle (for example, a herb
stops for 40 minutes), not twice its normal cycle.

`pluginConfig` `"Farming:growthMultiplier"` (default 1, OSRS's speed; a Grid
Master world asks its mode for 5 through `farming:growth-rate`) divides
every crop cycle, regrowth (bushes, fruit trees, cacti..., a willow's branches),
the anima's lifetime and a watered seedling's wait by that number, on the same
grid and offset. A league's farming ticks (Raging Echoes and Demonic Pacts tier 1, the Botanist relic) multiply that per player through `farming:player-growth-rate`, applied as each player's farm is read (`Patches.farmFor`; delayed actions read it first). Weeds, compost bins and Tithe Farm keep their speed. A farm
saved at another rate is brought onto the new one the first time it is read
after a restart: each crop keeps the growth it has done, and the rest of its
stage is rescaled (a stage already overdue rescales its overdue time too, so
the stages it catches up come out as at the old rate). A willow's branch
regrowth since its last cut is rescaled the same way; redwood branches regrow
in fixed ticks, so they are not.

`Data.FORMULAS` makes every probability explicit:

- Disease per cycle: herbs 27/128, fruit trees 18/128, maple 13/128, magic
  9/128 and coral 8/128, all from
  [Disease (Farming)](https://oldschool.runescape.wiki/w/Disease_(Farming)).
  Compost multipliers are 1, 0.5, 0.2 and 0.1; Iasor is 0.2.
- Yield uses the published 256 denominator, 10% magic-secateurs, 5% Farming
  cape and 5% Attas factors.
- Pruning failure is 25%, amulet-of-bounty seed saving is 25%, redwood
  depletion is 1/11 with a 200-tick regrowth, and the compost and belladonna
  tables are named constants.

### Tree seedlings in plant pots

From rsprox captures 127 (rev 227) and 2879 (rev 230) and the index's other sowings:

- A tree seed on a filled plant pot (either way round, gardening trowel carried)
  sends the spam line `You sow a <seed> in the plantpot.<br>It needs watering
  before it will grow.` on the same tick, with no animation or sound. The seed
  and pot go and the seedling takes the first free slot. The seed is named
  "yew/maple tree seed", "Magic Tree seed" and "Spirit Tree seed"; every other
  captured seed keeps its cache name (palm/papaya/orange/dragonfruit/calquat tree
  seed, mahogany/teak seed, crystal acorn). Ours: oak stays "acorn", willow
  follows yew/maple.
- Below the seed's level live opens a message box,
  `You need level <n> Farming to plant that.`, and nothing is sown.
- A watering can on a seedling sends `You water the <seed>.` (spam) with no
  animation; the can and seedling change in place. The seed keeps its cache
  name ("yew seed", "maple seed"), except "magic tree seed" and "spirit tree
  seed"; a hardwood seedling is "the plantpot".

## Fidelity limits

This is **not a verified 1:1 implementation**. The patch planting, harvest,
health-check XP timing, early-clearing rules and named herb transforms were
audited against the current Wiki/cache for issue #2360. In particular:

- Disease, compost, watering, yield, Kronos and barbarian rates live in
  `Data.Farming.js`'s `FORMULAS` table, not inside the model. Published rates
  cite the Wiki; entries marked `ponytail:` are explicit estimates. The
  unpublished watering multiplier, non-listed crop disease rate, Kronos skip
  probability and barbarian training failure probability are still estimates.
  Some yield endpoints and Hespori's special/poison scheduling use the same
  `ponytail:` marker.
- Tree chopping uses the existing Woodcutting plugin's axe and success-rate model.
  Player-grown redwoods have four private chopping spots: each depletes with a
  1/11 roll per successful log and regrows independently after 200 game ticks
  (120 seconds), including time offline. Woodcutting Guild redwoods retain
  Forestry's 440-tick depletion timer and 199-tick respawn.
- Seed-vault storage, contracts, and Tithe rewards use existing
  dialogue menus; their original dedicated interfaces are not reproduced.
  Leprechaun storage uses the native main and side screens described below.
  The native Tithe status overlay is mounted during a run (details below).
- Spirit-tree travel currently links player-grown trees. The ordinary network,
  quest-specific crops/access restrictions, achievement completion, and the
  wider quest/diary progression systems are not implemented by this plugin.
- Bologa's unlock checks equipped items using the cache's Zamorak/Saradomin/Guthix
  affiliation flags. Bandos/Armadyl/Zaros gear uses explicit Wiki-listed families
  and their documented cosmetic/locked/charge forms, including Sanguine Torva
  and quartz-upgraded ancient sceptres. New unlisted families require source
  verification; god allegiance is not inferred from deity-name fragments or
  Prayer bonuses. Mixed affiliations (including Staff of Light/Balance) are refused.
- Belladonna hand protection uses the Wiki's published protective families, resolved to
  unnoted hands-slot cache variants (including recolours). Unlisted new families require
  source verification; protection is not inferred from item names or combat stats.
- Region 25287 could not be decoded by the cache export. Its contents are not
  included in the patch coverage claim. No in-game or smoke tests were run.

## Verification

### Native leprechaun storage

Exchange opens `farming_tools` and `farming_tools_side` as main and side modals,
matching normal-world RSProx recordings 224/00238, 227/01533, 230/02879,
232/03121 and 238/04221/04223. In 238/04221, Exchange at tick60 opens both
screens, enables OP1 on the four quantity selectors and runs the modal background
script on the arrival tick. Cache125/126 and scripts1055-1064/2748-2751 supply
the rows, quantity-dependent ops and packed varbits; enum136 maps watering cans
and enum2193 supplies capacities. All component and varbit IDs resolve by name.

The same saved `farm.tools` and `farm.toolMeta` back the interface and NPC/item
deposits. Counts include the extra-bit fields for tools, buckets and compost.
Magic secateurs stay separate from normal ones; watering cans and bottomless
buckets retain cloned charge metadata. Withdrawals use the inventory's actual
addable amount, including note-stack limits. The shared Bank PIN guard remains
in front of storage and is checked again for native actions. Closed screens,
walk-away, trade/death, logout and stale amount answers cannot transfer items.

The [Tool Leprechaun](https://oldschool.runescape.wiki/w/Tool_Leprechaun) Wiki
supplies storage capacities and noted deposits/withdrawals. Talk-to plays the
generated transcript (`npc-dialogues.json`), whose "Yes please." opens the store
the tick after the chatbox closes; Exchange and Deposit-all still act directly.
The Wiki's Weiss question is answered from the Weiss spawn (npc-spawns 8406), and
Lost City's question appears only while that quest runs. No ordinary-world
recording shows every quantity/Banknotes path: their op order
follows the cache; Banknotes uses the selected quantity, and X remembers a
positive amount for the open session. The amount prompt wording is ours. Produce
noting is unchanged.

Produce noting follows rsprox captures (user recordings, revision 241: potatoes and
weeds at Catherby, potatoes at Ardougne and Falador, grimy guam and tomatoes at
Hosidius, strawberries at the Varlamore leprechaun). On the tick the notes replace
the produce, live sends `The leprechaun exchanges your items for banknotes.` as a
mesbox chat line and opens `objectbox` (193) with the unnoted item at zoom 400 and
the same text. Exchanging a single item reads `The leprechaun exchanges your item for a
banknote.` instead (rsprox.net recording 1851, rev 227, tick 17662: one coconut). The
refusal lines are not in these recordings.

### Other Farming verification

Geomancy refuses casting while attacking or being attacked, before rune
consumption, Magic XP, animation or patch updates. It retains the existing
shared combat definition and ordinary casting checks once combat ends.
RSProx recording 1221 (revision 238, click `magic_spellbook:geomancy` at
tick 5769) supplies the exact refusal text. That recording is a Leagues world;
no League rune-restoration, timing or reward rules are imported. The
[Geomancy article](https://oldschool.runescape.wiki/w/Geomancy) documents
the ordinary 65 Magic, 60 XP and 3 astral/3 nature/8 earth rune cost.
Geomancy uses the native Farming browser described below.

Ordinary tree stumps yield one to four roots at eight-level intervals above
the crop's planting level: oak 15/23/31/39, willow 30/38/46/54, maple
45/53/61/69, yew 60/68/76/84 and magic 75/83/91/99. The current Farming
level when digging includes temporary boosts and drains. Inventory capacity
is checked for the complete reward before clearing the stump.
Source: [Tree roots (Farming)](https://oldschool.runescape.wiki/w/Tree_roots_(Farming)).
Regression checks drive the object interaction with real inventories and
cache definitions, including every threshold, boost/drain, repeat clicks,
missing spades, full inventory and dead/fruit-tree exclusions.

### Tithe Farm seed table

Search asks "What kind of crop will you grow?", with the three seeds and "Nothing", then how many (1-10000). The answer
plays 832 and shows "You grab some seeds." in an item box; the seeds and the box's "Click here to continue" come a tick
later (normal worlds, rsprox 243/971002 t201-t219, 243/976016 t1388-t1406). The refusals (level, another type of seed or
fruit held, no room) are not recorded and keep their lines.

### Tithe Farm plots

The farm has 41 plots: the 40 in `farming-data.json` and one in the south alcove at 1820,3482, a constant in
`Tithe.Farming.js`. `generate-farming-data.ts` keeps only plots from y 3485 up, so the file lacks it. Regenerating it
with today's cache and RuneLite would also change crop timings and patch states.

A player standing beside the plant swings on the click's tick. After a walk, planting swings one tick after the last
step; watering, harvesting and depositing swing two after it, live's arrive delay (`plugins/objects/ArriveDelay.js`).
The plot, the seed or fruit and the XP change on the tick after the swing. A can loses its dose on the swing. An
ordinary watering can used on a Golovanova plant draws its water and plays its sound. The Water option draws nothing
and is silent, and so is a can used on a Bologano or Logavano plant: no public recording shows either.

Each stage lasts 100 ticks from planting, a plant still dry at the end of one dies, and a dead plant leaves an empty
plot 100 ticks later. Grown plants stay.

A deposit lands a tick after its swing too. Reaching the 75th fruit says "You receive a bonus for harvesting fruit
from at least 75 seeds."; the 100th opens the box about the farmer emptying the sack. The overlay shows the counts,
so a smaller deposit says nothing. The sack looks full (loc 27432) from the landing for 19 ticks, then empty again
(27431), for everyone in the run's own area. A deposit in that time starts it again, by inference. A click sent for
the sack as it looked before does nothing, as live ignores one at 4692.

Watering, harvesting and depositing after a walk hold the `busy` varbit (12393) from the swing to the landing, or
until the 100-fruit box closes. Planting never sends it, nor does an action from beside the plant or sack. Each harvest
enters the loot tracker (`loot-tracker:add`, source 15, category 11) with the fruit it gave.

Source: [rsprox.com af6afa0d](https://rsprox.com/recordings/af6afa0d78294779aa9b7d8bdf23f8a5/?from=321&to=333#t322)
(revision 243, normal world, Golovanova only):

- Planting 322/323; after a walk, the last step at 328 and the swing at 329, the same in all 192 walked plantings.
- Watering while standing there 325/326, all 200 of them three ticks after the planting. After a walk, the last step at
  518 and the swing at 520, the same in all 312.
- Harvest: last step 1423, swing 1425, fruit 1426, the same gap in all 120.
- A plant dry at its second stage at 1189, dead at 1289, its plot empty at 1389. All 80 deaths take 100 ticks to clear.
- The alcove plot planted at 1143.
- A deposit of 105 fruit: last step 4689, swing 4691, 100 taken at 4692 for 9,060 XP and 35 points. One of 20 fruit:
  last step 5357, swing 5359, 1,200 XP and 6 points at 5360, with no line.
- The sack full at 4692 and empty at 4711, the one complete sample; full again at 5360, and the player left with it full.
- Busy on and off at 520/521, 1425/1426 and 5359/5360, the same in all 312 walked waterings and 120 harvests; at
  4691/4693 around the box, which a second click on the sack closed. None in the 200 plantings and 200 waterings from
  beside the plant.
- Loot tracker scripts 7197 (15, key, 11, -1) and 7198 (15, key, the fruit, 1) at 1426, the same in all 120 harvests.

By inference: Bologano, Logavano and the Water option follow the same timing, a harvest or deposit from beside the plant
or sack swings at once, and a dead fertilised plant takes 100 ticks to clear. No public recording shows any of these.
The Wiki (Tithe Farm/Strategies) says the Water option right after planting costs a tick more than using the can, since
only the can skips the dibber animation. Ours takes the same time for both.

### Tithe Farm door

Farmer Gricoller asks at the door, from his transcript: no seeds and he sends the player to the table; "Yes, I know
what I'm doing." goes in; "I'm an expert - don't ask me this again." goes in and is remembered
(`farm.tithe.expert`), so the door asks nothing from then on. The first way in says that the minigame teleport is
open. The screen goes dark with the opening sound, the player is through a tick later, and it lights up with the
closing sound a tick after that. The client is busy (varbit 12393) meanwhile: going in from the start until the fade
is gone, going out from the move until the closing sound. Leaving asks nothing, and the run's seeds, fruit, fertiliser and score are gone.

Source: rsprox 243/971002 (in t225-249, out t5367-5379) and 243/976016 (in t1417-1442, out t5878-5889), both normal
worlds and both the expert's answer. In the first, the light comes back a tick later each way. Ours: the items go as
the player is moved, a tick or two before live takes them; "I don't want to do this anymore." only closes the chat, as
no reply is known; and the leaf is not seen to swing as the player steps out.

### Native Tithe status overlay

The revision241 cache resolves `hosidius_strip_farming` to group241 and
`toplevel_osrs_stretch:overlay_hud` to161:8. Entry/relogin mounts this existing
overlay; its onLoad1193 and renderer1195 read `hosidius_tithe_type`4901,
`hosidius_tithe_score`4900 and `hosidius_tithe_rewardpoints`4893. Existing
inventory/varp transmit scripts refresh the fruit icon, batch count and points.
Planting the final seed does not clear the selected crop. Leaving/logging out
closes the interface only if the Tithe group is still mounted, preserving any
replacement HUD. `zeah_tithe_minigame_unlocked`4909 stays unlocked on exit.

Sources: local cache widget241 and scripts1193/1195, plus the
[Tithe Farm](https://oldschool.runescape.wiki/w/Tithe_Farm) batch/point rules.
The local RSProx index has no recording naming this overlay; exact packet timing
is not claimed. Regression checks use real Player inventories and PacketSender
mount tracking for all three crops, relog, last-seed planting, deposit and cleanup.
The reward shop remains a separate interface gap.

Coral yields use the post-19-August-2026 six harvest lives and the published
low/high calculator endpoints: Elkhorn 85/182, Pillar 25/180 and Umbral -50/178.
Sources: [Elkhorn frag](https://oldschool.runescape.wiki/w/Elkhorn_frag),
[Pillar frag](https://oldschool.runescape.wiki/w/Pillar_frag),
[Umbral frag](https://oldschool.runescape.wiki/w/Umbral_frag).
Existing mature saved patches retain their remaining lives; this does not refill
partly harvested patches. The coral regression file covers species-specific
chances, modifiers, final collection, offline/online equivalence and JSON state.

From `server/`:

```powershell
npx.cmd tsc --noEmit
node --test tests/farming-model.test.cjs tests/farming-capture-lines.test.cjs
node --test tests/farming-redwood.test.cjs tests/woodcutting-guild.test.cjs
node --test tests/bologa-blessing.test.cjs tests/belladonna-harvest.test.cjs
node --test tests/farming-coral-yields.test.cjs
node --test tests/farming-herb-sack-withdraw-order.test.cjs tests/herblore.test.cjs
node --test tests/farming-falador-diary-xp.test.cjs
node --test tests/farming-hespori-recoil.test.cjs tests/ring-of-recoil.test.cjs tests/ring-of-suffering.test.cjs
```

Herb-sack Empty uses the canonical Herblore cleaning levels through `herblore:clean`,
so limited inventory space is filled from the lowest-level herb first (including
Huasca before Snapdragon). Regression checks cover both sack variants, partial/repeated
withdrawals and full inventories. Source: [Herb sack](https://oldschool.runescape.wiki/w/Herb_sack).

The sack's lines (rsprox captures, rev 235 normal worlds: 960, 964, 966, 976, 982, 1016, 4293, 4300, 4302):

| Action | Line | Type |
| --- | --- | --- |
| Fill, grimy herbs stored | "You search your inventory for herbs appropriate to put in the sack..." then "You add the herbs to your sack." | spam |
| Fill, no room for any carried herb | the search line, then "You don't have enough space for the herbs." | spam, game |
| Fill, no grimy herb carried | "You have no grimy herbs in your inventory that can be stored in the sack." | game |
| Check | "You look in your herb sack and see:", then "<n> x <herb>" per herb, lowest Herblore level first, or "The herb sack is empty." | game |
| Empty | "You rummage around to see if you can extract any herbs from your herb sack." | spam |
| Empty, inventory full | "You have no space to put any herbs!" | game |
| Empty (inventory or bank), nothing stored | "The herb sack is empty." | game |
| An item other than a grimy herb used on it | "You can't possibly put that in there, it would spoil your sack." | game |

The rummage line is from Leagues V and Grid Master recordings (86, 1723, 3271), where the Forager's pouch empties
with it, naming the herb sack; the spoil line is also in the Wiki's trivia. The silklined sack says "silklined herb
sack" in Check and the empty line (Wiki), and, ours, in the rummage line. Ours: a grimy herb used on a sack with no
room for it gets Fill's "not enough space" line. A seed box emptied into a full inventory adds "You don't have space
in your inventory for that." after its Emptied lines (captures 3911, 4300, 4302, 4307).

Not covered (no capture or Wiki line): a herb used on the sack when it has room (no line here), the closed sack's own
recordings (only the open sack is recorded; the two share these lines here), live's one-tick delay before Check's
lines, what a sack does below 58 Herblore (here Fill finds no room), a sack used on a seed box (here the spoil line),
and a bank Empty when the bank has no room (silent here). Empty from a deposit box (Wiki, 27 September 2018) isn't
here: deposit boxes don't offer any storage item's bank Empty yet.

An open sack also takes grimy herbs picked up from the ground and herbs harvested from a herbiboar,
as it does from patches, whole or not at all for a pickup and per herb for a harvest, while it has room
(30 of each type here, 100 in a silklined sack). A closed sack takes none. Wiki: "will automatically
store any grimy herbs that are picked up", "provided there is space for it". No message is shown, as none is documented.
Open, it also takes grimy herbs looted from a Sailing creature ("herb-sack:gather", Wiki: Herb sack, 6 May 2026), silently.

A pristine spider silk (Sarachnis's) used on a herb sack makes it a silklined herb sack, which stores 100 of each grimy herb
and otherwise works the same, open or closed. The upgrade has no cost or level requirement (Wiki: [Silklined herb sack](https://oldschool.runescape.wiki/w/Silklined_herb_sack)).
Assumed, as no source says: the herbs already in the sack are kept, an open sack stays open, and no message is shown.

The four South Falador allotment/flower/herb patches award 10% extra Farming XP
after the Medium Falador Diary, queried through canonical diary progress. The
bonus follows the acted-on patch; it does not apply to Falador Park trees,
other planes/patches or unrelated Farming awards. Tests cover composting,
planting, harvesting, deferred herb planting XP and incomplete/easy-only diaries.
Source: [South Falador Farm](https://oldschool.runescape.wiki/w/South_Falador_Farm).

The grown Farming Hespori is immune to ordinary-ring and Ring of Suffering recoil.
Its content sets the generic `combat:recoil-immune` policy used by both recoil paths
and by Vengeance (Wiki: Category:Monsters immune to recoil), whose rebound still goes off
but deals nothing; Retribution keeps its reflected-damage behavior. Tests verify
the actual boss wake-up, unchanged flowers, charge conservation and normal recoil.
Source: [Hespori](https://oldschool.runescape.wiki/w/Hespori).

The second command checks the state machine and mocked hooks without server startup
or sockets. It covers every documented crop cycle at its exact stage times (including
yew's five-minute first stage and the 640-minute diseased pause), the planting level
gate and boosted levels, offline/save equivalence, disease/death, mature immunity,
private stump regrowth, herb formulas, critical cache states, Tithe growth/scoring,
null bank tabs, growth cadence, seedling deadlines and nearby patch selection across
region boundaries. Cache-only audits also checked crop item resolution and growing,
diseased, dead, and mature visual values.

Redwood regressions cover independent spots/players, exact tick deadlines between
minute sweeps, saved offline deadlines, old whole-tree stump saves, all sixteen
private branch combinations, upper-floor geometry and a complete Woodcutting
request/log/depletion cycle. Cache revision 241 region 4922 contains four Cut
multilocs named `farming_redwood_tree_patch_1_{2,4,6,8}`, controlled by varbit
7907: healthy value 18 and depleted-spot masks 41–55. Ground and first-floor locs
are refreshed privately when that value changes. The timer uses the ordinary
600 ms server tick; raw packet-capture verification remains outstanding.

An old redwood whole-tree stump save has no branch identity. Its remaining
deadline is preserved for all four spots once, after which they regrow independently.
New planting/clearing starts without old branch deadlines.

To regenerate `plugins/skills/data/farming-data.json` (one crop, patch type, patch or loc per line):

```powershell
node -r ts-node/register/transpile-only scripts/generate-farming-data.ts ../..\runelite
```

Sources: [Farming](https://oldschool.runescape.wiki/w/Farming),
[Disease](https://oldschool.runescape.wiki/w/Disease_(Farming)),
[herb calculator](https://oldschool.runescape.wiki/w/Calculator:Farming/Herbs),
[Tithe Farm](https://oldschool.runescape.wiki/w/Tithe_Farm),
[Hespori](https://oldschool.runescape.wiki/w/Hespori), and the linked crop/tool
pages (OSRS Index's attributed wiki copies were used where direct access failed).
RuneLite supplies timing/varbit interpretation; the local cache supplies object
transforms and map locations. The BSD-2-Clause attribution for the RuneLite-derived
data is kept in the JSON's `source` field.

## Bologa unlock verification

The unlock retains 50 Prayer and a one-time 75,000-coin payment. Equipment,
distance, funds and current Farming state are validated at confirmation;
successful payment requests persistence. Currency is cache item `COINS` (995),
not the non-stackable quest item Coins (617) selected by a name-only lookup.
Equipment affiliation parameters are 40 (Saradomin), 41 (Zamorak), 42 (Guthix).
Only real positive-quantity equipment in its correct cache wear slot counts.

Sources: [Bologa](https://oldschool.runescape.wiki/w/Bologa),
[dialogue transcript](https://oldschool.runescape.wiki/w/Transcript:Bologa),
[god-equipment table](https://oldschool.runescape.wiki/w/God_Wars_Dungeon#God-related_protection),
[Torva variants](https://oldschool.runescape.wiki/w/Torva_armour#Sanguine_torva),
[ancient sceptre upgrades](https://oldschool.runescape.wiki/w/Ancient_sceptre#Quartz_upgrades).
The general blessing-item article additionally mentions 65 Cooking, while the
NPC article and actual dialogue list no Cooking unlock gate; this equipment
change preserves the dialogue's Prayer-only level gate and does not change
grape use/yield rules or introduce a new Cooking requirement.

Tests use real Player, inventory, equipment and cache definitions, driving the
actual Tithe NPC/payment and reward callbacks. Menu rendering and persistence
requests are mocked; live dialogue rendering and packet-capture verification
are not claimed.

## Storage Bank PIN protection

The Seed Vault and Tool Leprechaun storage use the shared `bank-pin:guard`
event before opening menus or moving stored items. Leprechaun Deposit-all and
item-on-NPC tool deposits follow the same guard. Correct entry resumes the
original action, rechecking proximity and the selected tool slot. Produce
noting does not access stored tools and retains its existing behavior.

Sources: [Bank PIN, situations requiring a PIN](https://oldschool.runescape.wiki/w/Bank_PIN#Situations_requiring_a_PIN)
and [Hosidius Rework and Deadman Beta](https://oldschool.runescape.wiki/w/Update:Hosidius_Rework_and_Deadman_Beta).
The regression checks drive the actual shared keypad and storage handlers;
menu rendering and scheduled ticks use the existing Bank PIN test fixture.

## Native Farming menu choices

The Farming chooser translates one-based native option resumes into its displayed
action list. Its interface-action adapter also handles the legacy widget input
before the shared fallback changes the index. The adapter owns only the exact
options widget and a Farming-created current dialogue; other plugins' menus and
the shared DialogueManager are unchanged.
The action stays private to that adapter, so an unrelated widget cannot reach it
through the shared legacy dialogue fallback.

Choices validate bounds, current dialogue/chatbox ownership and player state
before closing the interface. Repeated or stale choices cannot reuse a closed
menu, and a busy/dead/newly placed player cannot accept a pending action. Single
action menus include Cancel for the cache's two-row minimum; empty menus are not
opened. Four entries per page and More options keep their existing order.

`farming-dialogue-input.test.cjs` uses all plugins and real Player, Inventory,
MovementQueue, PacketSender, DialogueManager and NPC.create objects. It sends
native resume/widget packets, advances each player's actual walk-to task and
checks Tithe seed/quantity choices and gardener payment, including capacity,
range, duplicate input and stale/busy-state cases. The
[Tithe Farm Wiki page](https://oldschool.runescape.wiki/w/Tithe_Farm) supplies the
seed types/levels; the existing seed quantities and payment tables are unchanged.
No applicable normal-world capture was found for these menus; option indexing
comes from the cache's options interface and the server's native resume contract.

## Native Geomancy input

Geomancy's cache spellbook widget (`magic_spellbook:geomancy`, 218:150 in this
cache) reaches the Farming handler through `onInterfaceActionClick`, as well as
the existing legacy button hook. Only the Cast action is accepted; a busy or
dead player cannot pay for a cast. The existing combat refusal, spellbook/level
checks, rune consumption and XP award remain in the same handler.

RSProx `238/01221` and `238/04128` identify the widget; the former records
"You can't commune with the land while fighting." Both recordings are special
worlds, so no League resource/timing rules are imported. The
[Geomancy Wiki page](https://oldschool.runescape.wiki/w/Geomancy) supplies the
ordinary 65 Magic requirement, 3 astral/3 nature/8 earth cost and 60 XP.
`farming-geomancy-input.test.cjs` drives widget packets through the real network
dispatcher, with all plugins and real Player/Inventory/PacketSender objects.
The native Geomancy browser is documented in [farming-geomancy.md](../../docs/farming-geomancy.md).

## Compost bin filling (issue #1391)

Using unnoted compostable produce on either bin starts automatic deposits of that
same item until it runs out or the bin reaches 15 items (30 in the Farming Guild).
The existing Farming work queue cancels pending deposits on movement, new world
input, logout, death or a busy interface; every deposit rechecks the inventory and
original bin state. Bin phases count Farming task ticks rather than milliseconds,
so scheduler jitter cannot stretch the two-tick cadence. Each deposit updates the owner's patch varbit and appearance.

The [Wiki's compost-bin change history](https://oldschool.runescape.wiki/w/Compost_bin#Changes)
confirms automatic filling. In rsprox captures, recording **1858** (revision 227,
Leagues V), one use of pineapple on `farming_compost_bin_3` produces
`human_pickuptable` and sound 2441 at tick +2, then consumes one pineapple at +3.
The animation/sound and deposit repeat every two ticks (12 deposits through +25,
the trace window limit). The rev 241 cache maps `human_pickuptable` to sequence
832. This capture covers a regular bin on Leagues; no main-game or Farming Guild
bin capture was found. The shared loop uses the same cadence for both bin sizes.

`tests/farming-compost-inputs.test.cjs` covers automatic filling, cadence, capacity,
selected-item exhaustion, interruption and stale bin/inventory state, alongside
existing ingredient, tier and noted-item checks.

The only production callers of `Services.binAction` are the object and item-on-object
handlers in `Patches.Farming.js`; only item use supplies an ingredient and starts
filling. `UseItemPacketListener.itemOnObject` first validates the selected item and
map object, then calls `MovementQueue.walkToObject`. Its arrival callback checks
`MapObjects.stillStands` before dispatching the Farming item-use hook. Thus bin work
starts after the normal object-reach check; it does not expose a remote command or
endpoint. The work entry retains the arrival position and cancels if the player
moves. Filling awards no XP and needs no separate level-up pause mechanism.

The compost regression fixture advances Farming ticks without advancing the wall
clock. An additional regression varies elapsed milliseconds across early, delayed
and catch-up ticks and verifies the animation/deposit phases remain at +2/+3 and
every two ticks thereafter.

## Cure Plant parity

The [Cure Plant Wiki article](https://oldschool.runescape.wiki/w/Cure_Plant)
specifies 91.5 Farming XP, 60 Magic XP, level 66 Magic and one astral/eight earth
runes. A successful cast now awards the Farming XP through the existing Farming
reward helper after restoring the diseased crop. It retains the crop's stage,
resumes its growth clock, and needs neither secateurs nor a plant-cure potion.
A repeat cast on the healthy crop cannot award XP or consume another cast.

The same article supplies separate refusals for healthy growing crops, fully
grown crops, compost bins, weeds, empty patches and dead crops. These branches
return before consuming runes or awarding XP. Unrelated scenery now reaches the
Wiki's player-spoken refusal instead of being ignored by the patch router.
Other farming spells still leave unrelated scenery unhandled.

`tests/farming-cure-plant.test.cjs` covers both skill awards, herb/tree cures,
repeat casts, insufficient Magic/runes, all six patch refusals and the registered
object-spell hook's unrelated-scenery branch. Nine of its ten checks fail against
the previous implementation; all ten pass with the fix. The complete Farming
regression suite passes 315 checks, including Fertile Soil and Resurrect Crops.

An in-game server check planted a ranarr normally, advanced its growth until it
became diseased, then cast on the actual patch. It consumed one astral/eight
earth runes, changed the crop back to healthy growing, and increased the whole-XP
snapshots by 60 Magic and 91 Farming (the skill system retains fractional XP).
Weed and empty-patch refusals were also observed through normal object casting.
Further checks verified the healthy-crop, compost-bin and player-spoken scenery
refusals without changing runes or XP, then confirmed inventory and XP after relogging.

Evidence for this change is the Wiki, fetched on 27 October 2026. Recordings 75
and 86 are Leagues widget clicks followed by Moonclan teleports, not evidence of
curing a crop; recordings 3254 and 3262 show a Pyromancer using a similarly named
sequence. They are not used to infer Cure Plant's animation, graphics, timing,
sounds or interface packet order. Those details remain unverified against live
OSRS; no claim of complete visual or timing parity is made.
## Hespori attacks and vines

R3282 records one player on a Grid Master world (revision 234.1), with 14 farming
fights and 121 attacks between ticks 217 and 1755. R1695 records the quest Hespori
on a normal world (revision 226.1) and supplies the only recorded escape used here
(1 of 1). Timings below are game ticks. Projectile and graphic delays are client
cycles. [RSProx R3282](https://rsprox.net/download/3282) · [RSProx R1695](https://rsprox.net/download/1695)

| Behaviour | Observation and source |
| --- | --- |
| Attack rhythm | The first attack comes three ticks after rise sequence 8221, then attacks are six ticks apart. R3282 has 14 first attacks and 107 gaps. |
| Spore volley | Sequence 8224 launches two 1639 projectiles at 30–60 and 55–85 cycles. Both use angle 8, progress 64 and heights 98/58. Both splats land at +2 in 61 of 61 volleys in R3282, including 220→222 and 499→501. |
| Wave | Sequence 8223 launches 1640 at 90–120 cycles, angle 8, progress 64, heights 340/158. The attack tick sends player graphic 1641 at height 124 and sound 4063, both with delay 120. One splat lands at +4 in 59 of 59 waves in R3282, including 226→230 and 511→515. |
| Vine throw | Sequence 8223 sends 1642 with the wave shape and sound 4062 with delay zero. The throw deals no direct damage. R3282 tick 553 (1 of 1). |
| Vine landing | At +4 the player is held and receives the red game message, spotanim 1643 at height 124 and sound 4065, both with delay zero. R3282 ticks 553→557 and R1695 ticks 10686→10690. The farming recording begins the message with “The Hespori” where the Wiki begins with “Hespori”. |
| Vine in flight at death | The throw lands after the boss's death sequence. R3282 has death sequence 8225 at 555, the landing at 557 and the kill count at 559 (1 of 1). The would-be expiry at 567 has no player hitsplat. TSPS preserves its cleanup on encounter completion. The exact retail release tick is unknown. |
| Escape | The first five ticks with a move or attack click each produce one loosen message and sound 4057. The sixth frees the player. In R1695, four NPC attack inputs at 10694 and four at 10695 produce one line and sound on each tick, followed by the escape at 10696. The Wiki mechanics section agrees, and its strategy section says “7 times”. TSPS retains its existing break-free wording. [Hespori Wiki](https://oldschool.runescape.wiki/w/Special:PermanentLink/15403580) |
| Attacks while held | R1695 shows a spore volley at 10692 while the player is held, with both splats at 10694. |
| Hold duration | The Wiki gives ten ticks without an escape. An expiry impact is unobserved in both recordings. [Hespori Wiki revision 15403580](https://oldschool.runescape.wiki/w/Special:PermanentLink/15403580) |
| Poison | R3282 ticks 234 and 1045 show the poison message and varp 102 changing from 0 to 16 on the impact tick of a damaging volley. This represents starting damage of four, as in the Wiki infobox. |

**Estimates**

- From the tenth attack onward, an eligible attack has a 1-in-4 chance to throw
  vines, at most once per fight. One of four tenth attacks threw vines, no
  ninth attack did, and none of the 14 fights reached an eleventh attack. The
  Wiki strategy's “30–40 seconds” is compatible with the one throw at 34
  seconds. R3282 also shows fights of comparable length without a throw.
- Expiry retains the 40–50 damage roll. The Wiki specifies 40+ and neither
  recording establishes an upper bound or distribution.
- The ten-tick expiry clock starts on landing. The recording shows when the
  hold takes effect and the Wiki supplies the duration. Neither gives an
  expiry timestamp.
- Poison retains a 1-in-8 chance per damaging hit. Both eligible volleys
  applied poison, each with two damaging splats. The other damage ticks were
  already poisoned or under antipoison. These observations cannot isolate a
  per-hit chance.

The quest fight shares the same attack controller. R1695 also shows
quest-specific projectiles 1964 and 1967 and spotanim 1968. They are a lead for
separate quest work.

# Leagues VI Echo Hespori

The orb's Yes resets the player's Hespori patch (Wiki: any seed planted is lost) and
starts the Echo in a private copy of the cave: `EchoHespori.Farming.js` runs its own
fight (6-tick spores and magic, the quarter vine wave, fourteen praying flowers at
75/50/25%), while this file keeps the entrance, the kill and the harvest. At the kill
the player returns to the cave and the patch holds the harvest (the normal table's
roll and any nature's recurve), cleared as a normal Hespori's is but without Farming
experience. A harvest saved apart by the earlier placeholder (`farming:echo-hespori-loot`)
moves into the patch at the next login. Deaths go to Arno as in the normal fight.
Facts, sources and recorded differences: docs/echo-hespori.md.

Source: [Echo Hespori](https://oldschool.runescape.wiki/w/Hespori_(Echo)).

## Making a scarecrow

From rsprox captures (local 1000341 ticks 12816-12849 and 1846, both revision 227 Leagues) and
the Wiki ([Scarecrow](https://oldschool.runescape.wiki/w/Scarecrow),
[Hay sack](https://oldschool.runescape.wiki/w/Hay_sack)):

| Step | Response |
|---|---|
| Empty sack on a Hay bale / Hay bales / Haystack | Sack becomes a Hay sack in its slot; anim 832, sound 2584 (delay 10), spam "You fill the sack with straw." |
| Bronze spear on the Hay sack (level 23) | Hay sack (6058); sound 2584; spam "You stick the bronze spear through the hay sack." |
| Watermelon on it (level 23) | Scarecrow; spam "You stick a watermelon on top of the hay sack.", game "This would be ideal for scaring birds!", 25 Farming XP |
| Any other spear, poisoned bronze too | Refused: "Waste this spear on a scarecrow? I think not - maybe I should find a bronze spear instead." (Wiki trivia) |

Both crafting steps take the first spear/sack/watermelon carried, not the clicked copy, and put
the result in the first free slot (1846 ticks 11682 and 11685).

Hay locs are matched by exact name, so Shayzien locs aren't hay. Ours: the level-23 refusal
uses the generic "You need level 23 Farming."; neither source gives its text.

`node --test tests/farming-scarecrow-making.test.cjs`
