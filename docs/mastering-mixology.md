# Mastering Mixology

The Alchemical Society's Herblore lab under Aldarin. Players refine herbs into Mox, Aga and Lye paste, mix potions from three levers, finish them at one of three stations and hand them in against orders for resin, which buys the rewards. Behaviour follows the [OSRS Wiki](https://oldschool.runescape.wiki/w/Mastering_Mixology) for XP, resin, order weights, paste per herb and digweed. Ids, messages, animations, sounds, varbits and tick timing come from rsprox captures (https://rsprox.net/database) and the rev 241 cache.

It is one plugin, `server/plugins/minigames/MasteringMixology.plugin.js`, which delegates to one unit per part of the lab in `server/plugins/minigames/mixology/`. The reward shop runs on the generic [omnishop](omnishop.md).

Most Mixology recordings come from Leagues VI worlds, whose relics speed stations up and multiply XP and resin by 8. Timings come from the normal-world recordings: 4184, 4186, 4187, 4191, 4194 and 4197, plus 2762 for the entrance. The Leagues recordings (1107, 4177-4242) were only used for things relics don't change: messages, varbits, the skillshot shape, digweed and the shop. The retort was only recorded on Leagues worlds.

## Layout

| File | What it owns |
| --- | --- |
| `Shared.Mixology.js` | Ids, the potion table (cache enums + data file), the player's varbit-backed state, colours, helpers. |
| `State.Mixology.js` | Persistence and the login sync of every lab varbit, the resin and the orders count. |
| `Area.Mixology.js` | The lab (y 9319 and up) as an Area: the HUD, the stations' idle loops, per-tick work, leaving. |
| `Stairs.Mixology.js` | The staircase both ways, with Clanila's first-time gate (60 Herblore). |
| `Supervisor.Mixology.js` | Supervisor Lalo's transcript variants, the varbit on his "Right, that covers the basics..." line, the shop. |
| `Refiner.Mixology.js` | The refiner (herbs to paste) and the hopper (paste into the mixer). |
| `Mixer.Mixology.js` | The three levers, their mixers and the mixing vessel. |
| `Stations.Mixology.js` | The retort, agitator and alembic: progress, clicks, skillshots, Check. |
| `Orders.Mixology.js` | Orders, the conveyor belt hand-in and its rewards. |
| `Digweed.Mixology.js` | Digweed patches, collecting it, mixing it in, withering. |
| `LabNotes.Mixology.js` | The lab books, the notes' formulas interface, inspecting a finished potion. |
| `RewardShop.Mixology.js` | Mixology Rewards' currencies, descriptions and the potion storage unlock. |
| `Commands.Mixology.js` | `::resin <mox> [aga] [lye]` and `::digweed` (developer). |
| `../data/mastering-mixology.json` | Potions (paste, XP, weight, resin), herb paste values, shop descriptions. |

**Changes outside the plugin:**
- **The generic stand-in shop is gone.** Shop 1234 "Mixology Rewards" (priced in coins, bound to Lalo's op3) is removed from `shops.json`; the omnishop replaces it.
- **`npc-spawns.json`** gains Supervisor Lalo (multinpc 14099) and the lab techs Juatil and Kali, at their captured sites.
- **`CacheDefinitions.getDbRowId(name)` / `getDbRowName(id)`** look DB rows up by gameval name, like `getVarbitId`.

## Cache

**Varps:** 4414-4416 Lye, Aga and Mox resin; 4480 `total_mixology_orders` (hand-ins that filled an order).

**Varbits**

| Varbit | Name | Values |
| --- | --- | --- |
| 11295 | `mm_potion_storage_unlocked` | bought in the shop |
| 11315-11320 | `mm_lab_order_N_type` / `_modifier` | type: enum 5542 index; modifier: 1 Homogenous (agitator), 2 Concentrated (retort), 3 Crystalised (alembic) (enum 5545) |
| 11324-11326 | `mm_lab_mixer_slot_0..2` | 1 mox, 2 aga, 3 lye; slot 0 is the newest pull (multilocs 55392-55394) |
| 11327-11329 | retort, alembic, agitator progress | 0 to `45 - floor(Herblore / 3)` |
| 11330-11333 | `mm_herb_ready_1..4` | digweed patches 55396-55399: NE, SE, SW, NW |
| 11334 | `mm_orders_since_herb` | hand-ins since the last digweed |
| 11335 | `mm_introduction_complete` | Clanila let the player in |
| 11336 | `mm_met_supervisor` | Lalo explained the lab (14099 shows 13921 with Rewards) |
| 11337, 11338 | skillshot hit | agitator, alembic |
| 11339 | `mm_lab_vessel_ready` | the vessel's potion (multiloc 55395) |
| 11340-11342 | station potion | agitator, retort, alembic (multilocs 55390, 55389, 55391) |
| 11431-11433 | `mm_available_mox/aga/lye` | paste in the hopper, up to 3,000 each |

**Potions** are indexed as enum 5542 lists their unfinished items: 1 MMM, 2 MMA, 3 MML, 4 AAA, 5 AAM, 6 AAL, 7 LLL, 8 LLM, 9 LLA, 10 MAL. The vessel and stations' multiloc transforms and the order varbits use the same index. Note that the item ids run AAL before AAM and LLA before LLM. A finished potion is its unfinished id + 10. Levels come from enum 5548. The HUD (882) draws itself from the order and paste varbits (scripts 7063, 7064).

## Captured behaviour

- **Entrance:** Climb-down the first time plays Clanila's entering variant. With 60 base Herblore, her last line sets 11335 and the player goes down as it closes. Climbing either way fades out (fade_overlay, script 948), moves the player two ticks later (to 1388, 9313 or 1388, 2918), fades back in a tick after that, and closes the overlay two ticks later.
- **Supervisor:** the first-time transcript plays until the run-through choice. The Wiki transcript leaves out two lines there ("Now, as you produce these potions..." and "Right, that covers the basics..."). Live sends them (recording 4184) and sets 11336 on the second, after the Continue on the first (recordings 821, 1107). The dumper takes both from the recording. Before then, every machine answers "Hey! I haven't given you permission to do that!".
- **Refiner:** each click refines one herb straight away, then the refiner keeps going every second tick. A player who has just walked up to it waits one tick more (the arrive delay: 4186, ticks 116-118; 4187, ticks 55-57). Clicking again refines one on that tick and starts the rhythm over, so clicking every tick refines one a tick, however many clicks it holds (4179, ticks 1311-1317; 4187, ticks 58 and 59; 821, ticks 365-368, does it by using a herb on it). One lone second click did nothing of its own (4179, ticks 1810-1812: clicks on 1810 and 1811, herbs on 1810 and 1812). A click on the tick the next herb is due doesn't refine a second one: none of the five recordings has two on one tick. Each herb gives `human_alchemy01_mill01_interact01`, its paste (Lantadyme +40 Aga, Harralander +20 Mox) and 6 XP.
- **Hopper:** puts all carried paste in at once: `human_alchemy01_hopper01_interact01`, then a tick later the paste, synth 2739 and a message box, "You deposit the following into the mixer:<br>410 Mox paste<br>...". Varbit `busy` is 1 while that box is up (4186, ticks 129-132; 4187, ticks 103-105). A walk, or another click on something in the world or the inventory (a teleport tablet too), on the tick the paste goes in is ignored, so it does not close the box. A teleport from the spellbook and a logout are not ignored: the teleport goes through and closes the box on that tick. The ignored clicks, and the same wait for a player who was already standing there, are inferred: both recorded players had walked up. A player who has left, died or moved by that tick keeps the paste (ours, no public recording). The two refusals come at once, as before; they were only read on Leagues worlds.
- **Using a herb or unfinished potion on the refiner** is the same click as Operate, with the same walk-up tick and rhythm (821, six uses, and 4179, ticks 4108-4118). The used kind goes in first, then everything else it can refine, slot by slot: with guam, marentill, tarromin, guam and guam in the pack, a used tarromin went in first and the other four followed in order (4179). A kind goes in from its first slot, whichever one was used (821, ticks 310-312 and 366). When several of the used kind lie behind other herbs, all of them going first is ours: no recording shows it. Nor does any show an item it cannot refine; that gets "Nothing interesting happens.", as on any object.
- **Levers:** a pull plays `human_alchemy01_lever01_interact01`, synth 2400 (delay 2), the lever's interact loop, and an animation on all three mixers (mox blue, aga green, lye red): the change to the new colour (`machinery_alchemy01_mixer_blue_to_green01` and so on), the filling from clear again for one that keeps its colour, and the clear loop for an empty one (4186, ticks 138-141). The three levers' idle loops follow a tick later; if another lever is pulled on that tick, they come before its animations (4187, ticks 69-70). A pull turns the player to the lever, or for the aga lever, whose tile they stand on, south to the mixers (4187, ticks 68-70). With three slots set, the vessel takes that potion and plays `vessel01_filling01` on every pull, also when the potion stays the same (4187, tick 69). Taking from the vessel plays `human_pickuptable_walkmerge`, then a tick later synth 2582 and `vessel01_emptying01`. The mixers go back to clear and 10 paste per letter comes out of the hopper. The vessel's varbit clears one tick after that (4186, tick 146), so the emptying plays on the full vessel. A player who has left, died or moved by that first tick gets no potion and keeps the paste (ours, no public recording). When paste is short, a message box lists what is missing.
- **Stations:** see `Stations.Mixology.js`. Progress goes up 1 per tick to `45 - floor(Herblore / 3)`, counting boosted levels (normal worlds: 20 at 75, 12 at 99 and 100; Leagues: 21 at 72, 11 at 102, 8 at 111). Each click on the retort adds 1 more. The alembic's initial cue is counted after four active processing pumps rather than saved progress (see the recovery caveat below) (synth 2655 and its vfx, 30 cycles late); a click on the next tick hits. The agitator cues at progress 2-5, and either of the next two ticks hits. A hit adds a third of the total, then +2 for that tick, and gives 14 XP (the agitator's second hit gives 2 more). Every click while a station works plays its `idle02` and then its `interact01`: the agitator's hits on a normal world (4197, ticks 81 and 82), the rest only read on a Leagues world (1107: a mistimed agitator click, ticks 12443-12444; an alembic hit, 9583, and a mistimed click, 10316; the retort's clicks, 10151-10158). The retort's progress bar stands still and is redrawn every tick (1107, same ticks). A click turns the player to the nearest tile of the station (4197, tick 78). "You start ..." is a spam-type message (4186, tick 160; 4187, tick 115; 4191, tick 141; 4197, tick 78). A miss loses 2. A potion left in a station waits there.
- **Conveyor:** each finished potion fills the first open order that matches both its potion and its modifier. With none matching, the first finished potion goes in unordered. All three orders are redrawn on the same tick. The resin message reads "You are rewarded a/b/c. You now have x/y/z.". A hand-in sends one `mm_conveor_travel_<potion>` projectile, also when it fills two or three orders: the potion named in the first "You deposit some" message (1107, tick 8859; 4202, tick 126; 4209, tick 78, as the maintainers read them; more than one potion at once is only recorded on Leagues worlds). Every player up to three map zones (8 by 8 tiles) from the belt is sent it, the lobby included (4186, ticks 112 and 176; 4187, ticks 38, 42 and 123; 4184, ticks 158, 211 and 216). Only the player who handed in sees NPC 13919 say "<col=389cff>+10 Mox</col>" over the belt for ten ticks.
- **Orders:** each of the three orders is drawn on its own, so the same potion can fill two or three of them. Potions are weighted by the Wiki's order weights, and a modifier is picked evenly. The level gate is the current Herblore level, boosts included. In 14 recordings with 181 draws, 58 draws repeat a potion, against 53.7 expected from independent draws, and the potion counts fit the Wiki weights. In recording 1107 the base level is 62-72 and the shown level 72-82 (the Leagues +10). There, 32 draws ask for a potion above the base level and none above the shown level. The HUD (script 7063) adds "You need level N Herblore for this order" when `stat_base` is below an order's level. No recording has an ordinary temporary boost, so a potion or stew is taken to count the same way.
- **Digweed:** spawning, collecting and mixing it in are described in `Digweed.Mixology.js`. "A herb to the south east has matured..." and "The matured herb has died."
- **Colours:** live picks the message colours from the chatbox's transparency (varbit 4608): <col=6800bf> and <col=0000b2>/<col=06600c>/<col=e00a19> on the opaque chatbox, <col=a53fff> and <col=3366ff>/<col=229628>/<col=ff3045> on the transparent one.

## From the Wiki, not the captures

- XP per potion (190-365), with an unordered potion giving a third. Resin per potion, with an unordered potion giving 10 of its best resin (lye over aga over mox). The +20%/+40% bonus for filling two or three orders at once. Order weights. Paste per herb. Hopper capacity. Digweed doubling a potion's XP and resin, lasting 20 seconds, and withering when the player leaves the lab.
- Captured hand-ins agree with these: 63 XP and 10 Mox for an unordered Mammoth-might mix (4197), and the Leagues totals divide back to the Wiki's resin × 1.4.

## Approximations

These aren't in the captures, so they are reasoned from what is:
- **Digweed spawn rule.** The count reached somewhere between 9 and 12 at levels 72-80 and 4 to 7 at 100+ before a herb matured, a few ticks after a hand-in. The threshold here is drawn from that range by level, and the herb matures 1-15 ticks after the hand-in that reaches it.
- **Alembic recovery after a mistimed click.** The Wiki's seventh-pump retry is modelled as a cue after seven following active processing updates, retaining the existing delayed-cue response window. Counting resets on leaving/restarting, while the saved potion hit prevents a second bonus. Recovery timing is not independently captured: the active-update/pump phase is an explicit implementation approximation, not a new raw retail tick/cycle claim. Only one recovery is scheduled per continuous work session; further opportunities and passive expiry without a mistimed click are not established.
- **Uncaptured messages:**
  - an empty refiner: "You have nothing that can be refined."
  - a vessel potion above the player's level: "You need a Herblore level of N to mix that potion."
  - nothing to deposit on the belt: "You don't have any finished potions to deposit."
  - no space for a vessel potion: "You don't have enough inventory space."
  - the agitator and alembic's "not carrying" line, by analogy with the retort's: "...that can be homogenised."
  - digweed withering removes it silently.
- **Not modelled:** unfinished potions refined into paste keep no vial (the captures only show herbs).

## Rewards

The shop sells everything at the cache's prices. Buying potion storage sets 11295. The [alchemist's amulet](alchemists-amulet.md) grants 50 initial charges and supports charging, extra doses and uncharging. Potion storage is the bank section. An open reagent pouch supplies secondaries while mixing next to a bank. The apprentice, adept and expert packs open into noted 3-dose potions; the weights are the wiki's Drop Rate Project estimates.

## Chugging barrel Drink

Drinking from an assembled barrel drinks one dose of each stored potion in the barrel's order
(`plugins/items/ChuggingBarrel.plugin.js`). Facts from rsprox captures 4236 and 4242:

- The drink plays the swig animation (11645) and one synth sound (9491, delay 30) per click, however many
  potions drink.
- Each stored potion is checked on its own, one after another. One that cannot be drunk (a divine potion at
  10 Hitpoints or fewer: "You need more than 10 hitpoints to survive the power of a divine potion.") sends its
  message and keeps its dose; the other potions still drink. In 4242 the five-potion barrel drank three with two
  divine potions refused, and the potion counter rose by three.
- Away from a bank: "You must be near a bank to use that barrel."; an empty barrel: "You have no potions in
  your barrel that you can drink." (4236).

What happens when every stored potion is refused was not captured; no swig, sound or delay starts then.

## Prescription goggles

`Goggles.Mixology.js`. Wiki (https://oldschool.runescape.wiki/w/Prescription_goggles): worn, they give a 10% chance to save a secondary ingredient when mixing potions, with no message. Herblore offers each mix to `herblore:mix` before it takes anything and the goggles set what they keep to nothing.

- **Worn:** `mm_alchemist_hat` and `mm_alchemist_hat_alt`, the two worn items (the Wiki says the focused and unfocused variants both apply the effect; which id is which was not checked). Only worn items count.
- **Once per potion:** one roll covers the whole mix. A save keeps every copy the recipe takes: the Wiki's example is 20 Zulrah's scales kept on a four-dose anti-venom (5 a dose).
- **What counts as a secondary:** an ingredient after the first that is not a potion or a vial. That covers the Wiki's list: the herb of an antidote+ (unf) or antidote++ (unf) (made from a vial of coconut milk), weapon poison++'s nightshade and poison ivy berries, a haemostatic dressing's squid paste and cotton yarn, a barbarian potion's caviar or roe, and a super combat potion's or anti-venom+'s torstol. The torstol potion (unf) also counts there, and keeps the vial it came in. Unfinished potions made from a vial of water, and the other potions' primaries, are not secondaries.
- **Never saved:** crystal dust (divine potions). Serum 207 has no recipe here yet.
- **Not captured:** the live recordings that wear the goggles (rev 237, Leagues) only show the equip itself; the saving is server-side and silent, so its rules come from the Wiki page alone.
- **Assumed:** the goggles page names weapon poison++ only; weapon poison and weapon poison+ count here as any other secondary ("most potions").

## Outfit styles (Change)

`Outfit.Mixology.js`, data in `outfitStyles` of `plugins/minigames/data/mastering-mixology.json`. The prescription goggles, Alchemist labcoat and Alchemist pants each have a second look (the goggles focused or unfocused, the labcoat and pants with an apron: Wiki, Alchemist's outfit). The gloves have no Change option in the cache.

- **Captured** (rsprox recording 4210, rev 238, Leagues world): inventory Change swaps the piece for its other look in the same slot (`mm_alchemist_hat` <-> `mm_alchemist_hat_alt`, tick 1995; labcoat ticks 2387 and 2400; pants ticks 2402 and 2404), with the game message "You adjust the style of your <name>." and synth sound 2238 (equip_fun), on the click's tick. Nothing else changes.
- **Inventory only:** the cache gives no worn Change option, and the Wiki's goggles page says the change is made in the inventory.
- Both goggle looks keep the secondary saving (see Prescription goggles above).

## Alchemist's signet chest

The chest by the basement stairs (loc `alchemist_signet_chest` at 1386, 9315), `SignetChest.Mixology.js`.
Wiki ([Chest (alchemist's signet)](https://oldschool.runescape.wiki/w/Chest_(alchemist%27s_signet))): Open uses
up one alchemist's signet and gives four stacks: a noted aldarium, one roll of the secondaries and seeds table
(out of 25), one noted grimy herb of the useful herb table and two noted grimy herbs of the combat herb table
(each out of 16: the Wiki's 1/3.2, 1/4, 1/4, 1/5.3).

rsprox captures (recording 4185, rev 238, Leagues VI; 8 clicks: 3 opens, 5 refusals), ticks from the first response:

- 0: `human_openchest` and sound 52 (delay 10), "The alchemist's signet fits perfectly into an indent on the
  chest, causing it to open...", varbit `busy` 1.
- 1: the loot line, the chest open (`alchemist_signet_chest_open`), the signet gone and the loot.
- 2: sound 51 (delay 15). 3: the chest closed, `busy` 0.
- No signet: sound 2402 and a message box, "The chest appears tightly locked, but it has a ring shaped indent
  on the front of it...". Signets but under four free slots: a message box, "You need at least four free
  inventory spaces to take anything from this chest." Both set `busy` 1 with the box and `busy` 0 when it is
  dismissed (ticks 34/36, 101/105, 1081/1084, 1122/1124).

Ours: the signet is checked before the free slots (no capture has neither); a refusal box closed by walking
away also clears `busy`.
